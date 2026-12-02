package service

import (
	"context"
	"database/sql"
	"time"

	"dio_wapp/server/internal/model"
	"dio_wapp/server/internal/xerr"
	"gorm.io/gorm"
)

type ReconciliationIssue struct {
	Kind     string `json:"kind"`
	ID       uint64 `json:"id"`
	Code     string `json:"code"`
	Severity string `json:"severity"`
	Message  string `json:"message"`
}

type ReconciliationPage struct {
	Kind       string                `json:"kind"`
	Checked    int                   `json:"checked"`
	NextCursor uint64                `json:"next_cursor"`
	HasMore    bool                  `json:"has_more"`
	CheckedAt  time.Time             `json:"checked_at"`
	Issues     []ReconciliationIssue `json:"issues"`
}

// Each bounded page uses one database snapshot. Different pages are not a global snapshot.
func (s *AdminReportService) Reconcile(ctx context.Context, operatorID, agencyID uint64, kind string, cursor uint64, limit int) (ReconciliationPage, error) {
	result := ReconciliationPage{Kind: kind, CheckedAt: time.Now(), Issues: []ReconciliationIssue{}}
	if agencyID == 0 || (kind != "accounts" && kind != "orders" && kind != "stock") || limit < 1 || limit > 50 {
		return result, xerr.New(400, "invalid_reconciliation", "agency, kind or limit is invalid")
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	opts := &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead}
	if s.db.Dialector.Name() != "mysql" {
		opts = &sql.TxOptions{ReadOnly: true}
	}
	err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		allowed, err := (&AuthService{db: tx}).HasAdminAgency(ctx, operatorID, agencyID)
		if err != nil {
			return err
		}
		if !allowed {
			return xerr.New(403, "admin_forbidden", "admin has no permission for this agency")
		}
		var entity any = &model.User{}
		if kind == "orders" {
			entity = &model.ExchangeOrder{}
		}
		if kind == "stock" {
			entity = &model.Goods{}
		}
		query := tx.Model(entity).Where("id > ?", cursor)
		if kind != "accounts" {
			query = query.Where("agency_id = ?", agencyID)
		}
		var ids []uint64
		if err := query.Order("id ASC").Limit(limit + 1).Pluck("id", &ids).Error; err != nil {
			return err
		}
		result.HasMore = len(ids) > limit
		if result.HasMore {
			ids = ids[:limit]
		}
		if len(ids) == 0 {
			return nil
		}
		addFor := func(id uint64) addReconciliationIssue {
			return func(code, severity, message string) {
				result.Issues = append(result.Issues, ReconciliationIssue{kind, id, code, severity, message})
			}
		}
		switch kind {
		case "accounts":
			err = reconcileAccountsBatch(tx, agencyID, ids, addFor)
		case "orders":
			err = reconcileOrdersBatch(tx, agencyID, ids, addFor)
		case "stock":
			err = reconcileStockBatch(tx, agencyID, ids, addFor)
		}
		if err != nil {
			return err
		}
		result.Checked = len(ids)
		result.NextCursor = ids[len(ids)-1]
		return nil
	}, opts)
	if err != nil {
		return ReconciliationPage{}, err
	}
	return result, nil
}

type addReconciliationIssue func(string, string, string)

type batchTrailStats struct {
	OwnerID uint64 `gorm:"column:owner_id"`
	Count   int64  `gorm:"column:count"`
	Delta   int64  `gorm:"column:delta"`
	Invalid int64  `gorm:"column:invalid"`
	FirstID uint64 `gorm:"column:first_id"`
	LastID  uint64 `gorm:"column:last_id"`
}

type batchGapCount struct {
	OwnerID uint64 `gorm:"column:owner_id"`
	Gaps    int64  `gorm:"column:gaps"`
}

func reconcileAccountsBatch(tx *gorm.DB, agencyID uint64, userIDs []uint64, addFor func(uint64) addReconciliationIssue) error {
	var users []model.User
	if err := tx.Where("id IN ?", userIDs).Find(&users).Error; err != nil {
		return err
	}
	userMap := make(map[uint64]model.User, len(users))
	for _, user := range users {
		userMap[user.ID] = user
	}

	var accounts []model.AgencyPointAccount
	if err := tx.Where("agency_id = ? AND user_id IN ?", agencyID, userIDs).Find(&accounts).Error; err != nil {
		return err
	}
	accountMap := make(map[uint64]model.AgencyPointAccount, len(accounts))
	for _, account := range accounts {
		accountMap[account.UserID] = account
	}

	var statsRows []batchTrailStats
	if err := tx.Model(&model.PointLedger{}).
		Select("user_id AS owner_id, COUNT(*) AS count, COALESCE(SUM(delta_points),0) AS delta, COALESCE(SUM(CASE WHEN before_points + delta_points <> after_points THEN 1 ELSE 0 END),0) AS invalid, MIN(id) AS first_id, MAX(id) AS last_id").
		Where("agency_id = ? AND user_id IN ?", agencyID, userIDs).
		Group("user_id").
		Scan(&statsRows).Error; err != nil {
		return err
	}
	statsMap := make(map[uint64]batchTrailStats, len(statsRows))
	boundaryIDs := make([]uint64, 0, len(statsRows)*2)
	activeUserIDs := make([]uint64, 0, len(statsRows))
	for _, row := range statsRows {
		statsMap[row.OwnerID] = row
		if row.Count > 0 {
			activeUserIDs = append(activeUserIDs, row.OwnerID)
			boundaryIDs = append(boundaryIDs, row.FirstID)
			if row.LastID != row.FirstID {
				boundaryIDs = append(boundaryIDs, row.LastID)
			}
		}
	}

	ledgerMap := make(map[uint64]model.PointLedger, len(boundaryIDs))
	if len(boundaryIDs) > 0 {
		var boundaryLedgers []model.PointLedger
		if err := tx.Where("id IN ?", boundaryIDs).Find(&boundaryLedgers).Error; err != nil {
			return err
		}
		for _, ledger := range boundaryLedgers {
			ledgerMap[ledger.ID] = ledger
		}
	}

	gapsMap := make(map[uint64]int64, len(activeUserIDs))
	if len(activeUserIDs) > 0 {
		var gapRows []batchGapCount
		if err := tx.Raw(`SELECT user_id AS owner_id, COUNT(*) AS gaps FROM (
			SELECT user_id, before_points, LAG(after_points) OVER (PARTITION BY user_id ORDER BY id) AS previous_after
			FROM point_ledgers WHERE agency_id = ? AND user_id IN ?
		) AS trail WHERE previous_after IS NOT NULL AND before_points <> previous_after GROUP BY user_id`, agencyID, activeUserIDs).Scan(&gapRows).Error; err != nil {
			return err
		}
		for _, row := range gapRows {
			gapsMap[row.OwnerID] = row.Gaps
		}
	}

	for _, userID := range userIDs {
		user, ok := userMap[userID]
		if !ok {
			continue
		}
		add := addFor(userID)
		stats := statsMap[userID]
		account, hasAccount := accountMap[userID]
		if !hasAccount {
			if stats.Count > 0 {
				add("account_missing", "error", "存在积分流水，但事务所积分账户缺失")
			} else if user.PointsBalance != 0 {
				add("baseline_missing", "warning", "历史余额尚无账户及流水，需要人工核对期初值")
			}
			continue
		}
		if account.Balance != user.PointsBalance {
			add("balance_mirror", "error", "账户余额与用户显示余额不一致")
		}
		if stats.Count == 0 {
			if account.Balance != 0 {
				add("baseline_missing", "warning", "非零积分余额没有历史流水，需要人工核对期初值")
			}
			continue
		}
		first := ledgerMap[stats.FirstID]
		last := ledgerMap[stats.LastID]
		if stats.Invalid != 0 || first.BeforePoints+stats.Delta != account.Balance || last.AfterPoints != account.Balance {
			add("points_trail", "error", "积分流水计算、累计值或最后余额与账户不一致")
		}
		if gapsMap[userID] != 0 {
			add("points_chain", "error", "相邻积分流水的前后余额不连续")
		}
	}
	return nil
}

func reconcileStockBatch(tx *gorm.DB, agencyID uint64, goodsIDs []uint64, addFor func(uint64) addReconciliationIssue) error {
	var goodsList []model.Goods
	if err := tx.Where("id IN ?", goodsIDs).Find(&goodsList).Error; err != nil {
		return err
	}
	goodsMap := make(map[uint64]model.Goods, len(goodsList))
	for _, goods := range goodsList {
		goodsMap[goods.ID] = goods
	}

	var statsRows []batchTrailStats
	if err := tx.Model(&model.StockMovement{}).
		Select("goods_id AS owner_id, COUNT(*) AS count, COALESCE(SUM(delta_stock),0) AS delta, COALESCE(SUM(CASE WHEN before_stock + delta_stock <> after_stock THEN 1 ELSE 0 END),0) AS invalid, MIN(id) AS first_id, MAX(id) AS last_id").
		Where("agency_id = ? AND goods_id IN ?", agencyID, goodsIDs).
		Group("goods_id").
		Scan(&statsRows).Error; err != nil {
		return err
	}
	statsMap := make(map[uint64]batchTrailStats, len(statsRows))
	boundaryIDs := make([]uint64, 0, len(statsRows)*2)
	activeGoodsIDs := make([]uint64, 0, len(statsRows))
	for _, row := range statsRows {
		statsMap[row.OwnerID] = row
		if row.Count > 0 {
			activeGoodsIDs = append(activeGoodsIDs, row.OwnerID)
			boundaryIDs = append(boundaryIDs, row.FirstID)
			if row.LastID != row.FirstID {
				boundaryIDs = append(boundaryIDs, row.LastID)
			}
		}
	}

	movementMap := make(map[uint64]model.StockMovement, len(boundaryIDs))
	if len(boundaryIDs) > 0 {
		var boundaryMovements []model.StockMovement
		if err := tx.Where("id IN ?", boundaryIDs).Find(&boundaryMovements).Error; err != nil {
			return err
		}
		for _, movement := range boundaryMovements {
			movementMap[movement.ID] = movement
		}
	}

	gapsMap := make(map[uint64]int64, len(activeGoodsIDs))
	if len(activeGoodsIDs) > 0 {
		var gapRows []batchGapCount
		if err := tx.Raw(`SELECT goods_id AS owner_id, COUNT(*) AS gaps FROM (
			SELECT goods_id, before_stock, LAG(after_stock) OVER (PARTITION BY goods_id ORDER BY id) AS previous_after
			FROM stock_movements WHERE agency_id = ? AND goods_id IN ?
		) AS trail WHERE previous_after IS NOT NULL AND before_stock <> previous_after GROUP BY goods_id`, agencyID, activeGoodsIDs).Scan(&gapRows).Error; err != nil {
			return err
		}
		for _, row := range gapRows {
			gapsMap[row.OwnerID] = row.Gaps
		}
	}

	for _, goodsID := range goodsIDs {
		goods, ok := goodsMap[goodsID]
		if !ok {
			continue
		}
		add := addFor(goodsID)
		stats := statsMap[goodsID]
		if stats.Count == 0 {
			if goods.Stock != 0 {
				add("baseline_missing", "warning", "非零库存没有历史流水，需要人工核对期初库存")
			}
			continue
		}
		first := movementMap[stats.FirstID]
		last := movementMap[stats.LastID]
		if stats.Invalid != 0 || first.BeforeStock+stats.Delta != goods.Stock || last.AfterStock != goods.Stock {
			add("stock_trail", "error", "库存流水计算、累计值或最后库存与商品不一致")
		}
		if gapsMap[goodsID] != 0 {
			add("stock_chain", "error", "相邻库存流水的前后数量不连续")
		}
	}
	return nil
}

func reconcileOrdersBatch(tx *gorm.DB, agencyID uint64, orderIDs []uint64, addFor func(uint64) addReconciliationIssue) error {
	var orders []model.ExchangeOrder
	if err := tx.Where("id IN ?", orderIDs).Find(&orders).Error; err != nil {
		return err
	}
	orderMap := make(map[uint64]model.ExchangeOrder, len(orders))
	for _, order := range orders {
		orderMap[order.ID] = order
	}

	var ledgers []model.PointLedger
	if err := tx.Where("reference_id IN ? AND type IN ?", orderIDs, []string{PointLedgerExchangeCost, PointLedgerOrderRefund}).Find(&ledgers).Error; err != nil {
		return err
	}
	costsByOrder := make(map[uint64][]model.PointLedger, len(orderIDs))
	refundsByOrder := make(map[uint64][]model.PointLedger, len(orderIDs))
	for _, row := range ledgers {
		if row.Type == PointLedgerExchangeCost {
			costsByOrder[row.ReferenceID] = append(costsByOrder[row.ReferenceID], row)
		} else if row.Type == PointLedgerOrderRefund {
			refundsByOrder[row.ReferenceID] = append(refundsByOrder[row.ReferenceID], row)
		}
	}

	var movements []model.StockMovement
	if err := tx.Where("reference_id IN ? AND type IN ?", orderIDs, []string{model.StockMovementExchange, model.StockMovementOrderCancel, model.StockMovementOrderExpire}).Find(&movements).Error; err != nil {
		return err
	}
	movementsByOrder := make(map[uint64][]model.StockMovement, len(orderIDs))
	for _, row := range movements {
		movementsByOrder[row.ReferenceID] = append(movementsByOrder[row.ReferenceID], row)
	}

	for _, orderID := range orderIDs {
		order, ok := orderMap[orderID]
		if !ok {
			continue
		}
		add := addFor(orderID)
		costs := costsByOrder[orderID]
		refunds := refundsByOrder[orderID]
		validLedger := func(row model.PointLedger, delta int64) bool {
			return row.UserID == order.UserID && row.AgencyID == agencyID && row.GroupID == order.GroupID && row.DeltaPoints == delta && row.BeforePoints+row.DeltaPoints == row.AfterPoints
		}
		if len(costs) != 1 || !validLedger(costs[0], -order.PointsCost) {
			add("order_cost", "error", "订单扣分流水缺失、重复或金额及归属不一致")
		}
		refunded := order.Status == model.ExchangeOrderStatusCanceled || order.Status == model.ExchangeOrderStatusExpired
		if refunded {
			if len(refunds) != 1 || order.RefundLedgerID == nil || refunds[0].ID != *order.RefundLedgerID || !validLedger(refunds[0], order.PointsCost) {
				add("order_refund", "error", "已取消或过期订单的退款流水不一致")
			}
		} else if len(refunds) != 0 || order.RefundLedgerID != nil {
			add("unexpected_refund", "error", "未退款状态的订单存在退款记录")
		}
		if !refunded && order.Status != model.ExchangeOrderStatusPending && order.Status != model.ExchangeOrderStatusRedeemed {
			add("order_status", "error", "订单状态无效")
		}

		costCount, refundCount := 0, 0
		valid := true
		for _, row := range movementsByOrder[orderID] {
			if row.GoodsID != order.GoodsID || row.AgencyID != agencyID || row.GroupID != order.GroupID || row.BeforeStock+row.DeltaStock != row.AfterStock {
				valid = false
			}
			if row.Type == model.StockMovementExchange {
				costCount++
				valid = valid && row.DeltaStock == -1
			} else {
				refundCount++
				valid = valid && row.DeltaStock == 1 && ((order.Status == model.ExchangeOrderStatusCanceled && row.Type == model.StockMovementOrderCancel) || (order.Status == model.ExchangeOrderStatusExpired && row.Type == model.StockMovementOrderExpire))
			}
		}
		expectedRefunds := 0
		if refunded {
			expectedRefunds = 1
		}
		if !valid || costCount != 1 || refundCount != expectedRefunds {
			add("order_stock", "error", "订单扣库存或退库存记录不一致")
		}
	}
	return nil
}
