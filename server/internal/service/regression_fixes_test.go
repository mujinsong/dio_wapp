package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"dio_wapp/server/internal/model"
	"dio_wapp/server/internal/xerr"
)

func TestExpirePendingOrdersSkipsPoisonPillAndProcessesRemaining(t *testing.T) {
	db := newCatalogDBForTest(t)
	agency := model.Agency{Name: "超时事务所", Status: model.MemberStatusNormal}
	db.Create(&agency)
	group := model.IdolGroup{AgencyID: agency.ID, Name: "超时团", Status: model.MemberStatusNormal}
	db.Create(&group)
	user := model.User{OpenID: "expiry_fan", PointsBalance: 20, Status: model.UserStatusNormal}
	db.Create(&user)
	db.Create(&model.AgencyPointAccount{AgencyID: agency.ID, UserID: user.ID, Balance: 20})
	// Poison-pill goods already at MaxGoodsStock so restoring stock fails with 409 goods_stock_limit
	poisonGoods := model.Goods{AgencyID: agency.ID, GroupID: group.ID, Name: "满库存商品", PricePoints: 10, Stock: MaxGoodsStock, Status: model.GoodsStatusOnSale}
	normalGoods := model.Goods{AgencyID: agency.ID, GroupID: group.ID, Name: "正常商品", PricePoints: 15, Stock: 3, Status: model.GoodsStatusOnSale}
	db.Create(&poisonGoods)
	db.Create(&normalGoods)

	now := time.Now()
	t1 := now.Add(-3 * time.Hour)
	t2 := now.Add(-2 * time.Hour)
	t3 := now.Add(-1 * time.Hour)
	poisonOrder := model.ExchangeOrder{OrderNo: "POISON-1", AgencyID: agency.ID, GroupID: group.ID, UserID: user.ID, GoodsID: poisonGoods.ID, GoodsName: poisonGoods.Name, PointsCost: 10, Status: model.ExchangeOrderStatusPending, RedeemTokenHash: tokenHash("poison-token-1"), ExpiresAt: &t1}
	validOrder1 := model.ExchangeOrder{OrderNo: "VALID-1", AgencyID: agency.ID, GroupID: group.ID, UserID: user.ID, GoodsID: normalGoods.ID, GoodsName: normalGoods.Name, PointsCost: 15, Status: model.ExchangeOrderStatusPending, RedeemTokenHash: tokenHash("valid-token-1"), ExpiresAt: &t2}
	validOrder2 := model.ExchangeOrder{OrderNo: "VALID-2", AgencyID: agency.ID, GroupID: group.ID, UserID: user.ID, GoodsID: normalGoods.ID, GoodsName: normalGoods.Name, PointsCost: 15, Status: model.ExchangeOrderStatusPending, RedeemTokenHash: tokenHash("valid-token-2"), ExpiresAt: &t3}
	db.Create(&poisonOrder)
	db.Create(&validOrder1)
	db.Create(&validOrder2)

	shop := NewShopService(db, agency.ID)
	// limit=1 forces cursor paging across batches; poisonOrder must not starve validOrder1 or validOrder2
	expiredCount, err := shop.ExpirePendingOrders(context.Background(), now, 1)
	if err == nil {
		t.Fatal("expected poison-pill error to be reported")
	}
	if expiredCount != 2 {
		t.Fatalf("expected 2 valid orders to expire despite poison pill, got %d", expiredCount)
	}
	var refreshedNormal model.Goods
	db.First(&refreshedNormal, normalGoods.ID)
	if refreshedNormal.Stock != 5 {
		t.Fatalf("expected normalGoods stock restored to 5, got %d", refreshedNormal.Stock)
	}
	var account model.AgencyPointAccount
	db.Where("agency_id = ? AND user_id = ?", agency.ID, user.ID).First(&account)
	if account.Balance != 50 {
		t.Fatalf("expected balance refunded to 50, got %d", account.Balance)
	}
}

func TestExpiredOrderRedeemAndQRLazilyRefundPointsAndStock(t *testing.T) {
	db := newCatalogDBForTest(t)
	agency := model.Agency{Name: "懒过期事务所", Status: model.MemberStatusNormal}
	db.Create(&agency)
	group := model.IdolGroup{AgencyID: agency.ID, Name: "懒过期团", Status: model.MemberStatusNormal}
	db.Create(&group)
	fan := model.User{OpenID: "lazy_fan", PointsBalance: 100, Status: model.UserStatusNormal}
	staff := model.User{OpenID: "lazy_staff", Status: model.UserStatusNormal}
	db.Create(&fan)
	db.Create(&staff)
	db.Create(&model.AgencyPointAccount{AgencyID: agency.ID, UserID: fan.ID, Balance: 100})
	db.Create(&model.StaffMember{AgencyID: agency.ID, GroupID: group.ID, UserID: staff.ID, Role: model.StaffRoleStaff, Status: model.MemberStatusNormal})
	goods := model.Goods{AgencyID: agency.ID, GroupID: group.ID, Name: "限定徽章", PricePoints: 30, Stock: 2, Status: model.GoodsStatusOnSale}
	db.Create(&goods)

	shop := NewShopService(db, agency.ID)
	shop.SetOrderRedeemTTL(time.Hour)
	ctx := context.Background()

	// Case 1: CreateRedeemQRCode on expired order lazily expires & refunds
	ex1, err := shop.ExchangeGoods(ctx, fan.ID, goods.ID, "lazy_qr_order_01", 30)
	if err != nil {
		t.Fatalf("exchange 1: %v", err)
	}
	past := time.Now().Add(-time.Minute)
	db.Model(&model.ExchangeOrder{}).Where("id = ?", ex1.Order.ID).Update("expires_at", &past)

	_, err = shop.CreateRedeemQRCode(ctx, fan.ID, ex1.Order.ID)
	var appErr *xerr.Error
	if !errors.As(err, &appErr) || appErr.Code != "order_expired" {
		t.Fatalf("expected order_expired on CreateRedeemQRCode, got %v", err)
	}
	var order1 model.ExchangeOrder
	db.First(&order1, ex1.Order.ID)
	if order1.Status != model.ExchangeOrderStatusExpired {
		t.Fatalf("expected order1 to be lazily transitioned to expired, got %s", order1.Status)
	}

	// Case 2: RedeemOrderByStaff on expired order lazily expires & refunds
	ex2, err := shop.ExchangeGoods(ctx, fan.ID, goods.ID, "lazy_redeem_02", 30)
	if err != nil {
		t.Fatalf("exchange 2: %v", err)
	}
	qr, err := shop.CreateRedeemQRCode(ctx, fan.ID, ex2.Order.ID)
	if err != nil {
		t.Fatalf("create redeem qr: %v", err)
	}
	db.Model(&model.ExchangeOrder{}).Where("id = ?", ex2.Order.ID).Update("expires_at", &past)

	_, err = shop.RedeemOrderByStaff(ctx, staff.ID, qr.Payload, "staff_redeem_lazy_01")
	if !errors.As(err, &appErr) || appErr.Code != "order_expired" {
		t.Fatalf("expected order_expired on RedeemOrderByStaff, got %v", err)
	}
	var order2 model.ExchangeOrder
	db.First(&order2, ex2.Order.ID)
	if order2.Status != model.ExchangeOrderStatusExpired {
		t.Fatalf("expected order2 to be lazily transitioned to expired, got %s", order2.Status)
	}
	var refreshedGoods model.Goods
	db.First(&refreshedGoods, goods.ID)
	if refreshedGoods.Stock != 2 {
		t.Fatalf("expected stock fully refunded to 2, got %d", refreshedGoods.Stock)
	}
	var account model.AgencyPointAccount
	db.Where("agency_id = ? AND user_id = ?", agency.ID, fan.ID).First(&account)
	if account.Balance != 100 {
		t.Fatalf("expected points fully refunded to 100, got %d", account.Balance)
	}
}

func TestRedeemOrderRejectsMalformedTokenFormat(t *testing.T) {
	db := newCatalogDBForTest(t)
	shop := NewShopService(db, 1)
	for _, token := range []string{"", "has space", "bad\ntoken", strings.Repeat("a", 129)} {
		_, err := shop.RedeemOrderByStaff(context.Background(), 1, token, "redeem_format_01")
		var appErr *xerr.Error
		if !errors.As(err, &appErr) || appErr.Code != "invalid_redeem_token" {
			t.Fatalf("token %q expected invalid_redeem_token, got %v", token, err)
		}
	}
}

func TestCatalogDeleteAndDisableGroupCleanPendingRequestsAndAllowOffSaleEdit(t *testing.T) {
	db := newCatalogDBForTest(t)
	authSvc := &AuthService{db: db}
	agency := model.Agency{Name: "目录事务所", Status: model.MemberStatusNormal}
	db.Create(&agency)
	adminGoods := NewAdminGoodsService(db, authSvc)
	approvals := NewGoodsApprovalService(db, authSvc, agency.ID)
	reports := NewAdminReportService(db, authSvc)
	group1 := model.IdolGroup{AgencyID: agency.ID, Name: "一团", Status: model.MemberStatusNormal}
	group2 := model.IdolGroup{AgencyID: agency.ID, Name: "二团", Status: model.MemberStatusNormal}
	db.Create(&group1)
	db.Create(&group2)
	admin := model.User{OpenID: "cat_admin", Status: model.UserStatusNormal}
	staff := model.User{OpenID: "cat_staff", Status: model.UserStatusNormal}
	leader := model.User{OpenID: "cat_leader", Status: model.UserStatusNormal}
	db.Create(&admin)
	db.Create(&staff)
	db.Create(&leader)
	db.Create(&model.AdminMember{AgencyID: agency.ID, UserID: admin.ID, Status: model.MemberStatusNormal})
	for _, g := range []uint64{group1.ID, group2.ID} {
		db.Create(&model.StaffMember{AgencyID: agency.ID, GroupID: g, UserID: staff.ID, Role: model.StaffRoleStaff, Status: model.MemberStatusNormal})
		db.Create(&model.StaffMember{AgencyID: agency.ID, GroupID: g, UserID: leader.ID, Role: model.StaffRoleTeamLeader, Status: model.MemberStatusNormal})
	}

	ctx := context.Background()
	// 1. Delete request succeeds even after stock changes
	gDel, err := adminGoods.CreateGoods(ctx, admin.ID, AdminGoodsInput{
		AgencyID: agency.ID, GroupID: group1.ID, Name: "待删徽章", PricePoints: 10, Stock: 5, Status: model.GoodsStatusOnSale, RequestID: "cat_create_gdel_01",
	})
	if err != nil {
		t.Fatalf("create gDel: %v", err)
	}
	delReq, err := approvals.Submit(ctx, staff.ID, StaffGoodsRequestInput{
		GroupID: group1.ID, GoodsID: gDel.ID, Action: model.GoodsChangeActionDelete, RequestID: "del_req_stock_01",
	})
	if err != nil {
		t.Fatalf("submit delete req: %v", err)
	}
	db.Model(&model.Goods{}).Where("id = ?", gDel.ID).Update("stock", 4)
	if _, err := approvals.Review(ctx, leader.ID, delReq.ID, true, "批准删除"); err != nil {
		t.Fatalf("expected delete approval to succeed after stock change, got %v", err)
	}

	// 2. Admin DeleteGoods auto-rejects pending request and clears conflict_key
	gAdminDel, err := adminGoods.CreateGoods(ctx, admin.ID, AdminGoodsInput{
		AgencyID: agency.ID, GroupID: group1.ID, Name: "管理员删除商品", PricePoints: 20, Stock: 2, Status: model.GoodsStatusOnSale, RequestID: "cat_create_gadmindel_01",
	})
	if err != nil {
		t.Fatalf("create gAdminDel: %v", err)
	}
	updReq, err := approvals.Submit(ctx, staff.ID, StaffGoodsRequestInput{
		GroupID: group1.ID, GoodsID: gAdminDel.ID, Action: model.GoodsChangeActionUpdate,
		Name: "管理员删除商品改名", PricePoints: 25, Stock: 2, Status: model.GoodsStatusOnSale, RequestID: "upd_req_admin_del_01",
	})
	if err != nil {
		t.Fatalf("submit update req: %v", err)
	}
	if err := adminGoods.DeleteGoods(ctx, admin.ID, gAdminDel.ID); err != nil {
		t.Fatalf("admin delete goods: %v", err)
	}
	var storedUpd model.GoodsChangeRequest
	db.First(&storedUpd, updReq.ID)
	if storedUpd.RequestStatus != model.ApprovalStatusRejected || storedUpd.ConflictKey != nil {
		t.Fatalf("expected pending request auto-rejected with nil conflict_key, got %+v", storedUpd)
	}

	// 3. DeleteGroup auto-rejects pending requests, excludes disabled-group goods from LowStockGoodsCount, and still allows off_sale edit
	gGroup2, err := adminGoods.CreateGoods(ctx, admin.ID, AdminGoodsInput{
		AgencyID: agency.ID, GroupID: group2.ID, Name: "二团低库存商品", PricePoints: 20, Stock: 2, Status: model.GoodsStatusOnSale, RequestID: "cat_create_ggroup2_01",
	})
	if err != nil {
		t.Fatalf("create gGroup2: %v", err)
	}
	group2Req, err := approvals.Submit(ctx, staff.ID, StaffGoodsRequestInput{
		GroupID: group2.ID, GoodsID: gGroup2.ID, Action: model.GoodsChangeActionUpdate,
		Name: "二团改名", PricePoints: 20, Stock: 2, Status: model.GoodsStatusOnSale, RequestID: "upd_req_group2_01",
	})
	if err != nil {
		t.Fatalf("submit group2 req: %v", err)
	}
	if err := adminGoods.DeleteGroup(ctx, admin.ID, group2.ID); err != nil {
		t.Fatalf("delete group2: %v", err)
	}
	var storedGroup2Req model.GoodsChangeRequest
	db.First(&storedGroup2Req, group2Req.ID)
	if storedGroup2Req.RequestStatus != model.ApprovalStatusRejected || storedGroup2Req.ConflictKey != nil {
		t.Fatalf("expected group2 pending request auto-rejected, got %+v", storedGroup2Req)
	}
	overview, err := reports.Overview(ctx, admin.ID, agency.ID, "", "")
	if err != nil {
		t.Fatalf("overview: %v", err)
	}
	if overview.Metrics.LowStockGoodsCount != 0 {
		t.Fatalf("expected disabled group's goods excluded from LowStockGoodsCount, got %d", overview.Metrics.LowStockGoodsCount)
	}
	updated, err := adminGoods.UpdateGoods(ctx, admin.ID, gGroup2.ID, AdminGoodsInput{
		AgencyID: agency.ID, GroupID: group2.ID, Name: gGroup2.Name, PricePoints: 20, Stock: 2,
		Status: model.GoodsStatusOffSale, ExpectedUpdatedAt: &gGroup2.UpdatedAt,
	})
	if err != nil || updated.Status != model.GoodsStatusOffSale {
		t.Fatalf("expected UpdateGoods to off_sale on disabled group to succeed, got %+v %v", updated, err)
	}
}

func TestPointCorrectionReleasesStaffDailyUsageAndMissingUsageDoesNotFail(t *testing.T) {
	db := newCatalogDBForTest(t)
	authSvc := &AuthService{db: db}
	points := NewPointsService(db, authSvc)

	agency := model.Agency{Name: "额度事务所", Status: model.MemberStatusNormal}
	db.Create(&agency)
	group := model.IdolGroup{AgencyID: agency.ID, Name: "额度团", Status: model.MemberStatusNormal}
	db.Create(&group)
	staff := model.User{OpenID: "quota_staff", Status: model.UserStatusNormal}
	leader := model.User{OpenID: "quota_leader", Status: model.UserStatusNormal}
	fan := model.User{OpenID: "quota_fan", Status: model.UserStatusNormal}
	db.Create(&staff)
	db.Create(&leader)
	db.Create(&fan)
	db.Create(&model.StaffMember{AgencyID: agency.ID, GroupID: group.ID, UserID: staff.ID, Role: model.StaffRoleStaff, Status: model.MemberStatusNormal})
	db.Create(&model.StaffMember{AgencyID: agency.ID, GroupID: group.ID, UserID: leader.ID, Role: model.StaffRoleTeamLeader, Status: model.MemberStatusNormal})

	ctx := context.Background()
	qrToken, _ := randomToken()
	db.Create(&model.IdentityQRToken{TokenHash: tokenHash(qrToken), UserID: fan.ID, ExpiresAt: time.Now().Add(time.Minute)})
	addRes, err := points.AddByStaff(ctx, staff.ID, agency.ID, group.ID, qrToken, 500, "错加测试", "quota_add_01")
	if err != nil {
		t.Fatalf("staff add: %v", err)
	}
	corr, err := points.SubmitPointCorrection(ctx, staff.ID, addRes.GrantRequestID, "多录了积分需要冲正", "quota_corr_01")
	if err != nil {
		t.Fatalf("submit correction: %v", err)
	}
	if _, err := points.ReviewPointCorrection(ctx, leader.ID, corr.ID, true, "核实冲正"); err != nil {
		t.Fatalf("approve correction: %v", err)
	}
	var usage model.StaffPointDailyUsage
	if err := db.Where("staff_id = ?", staff.ID).First(&usage).Error; err != nil {
		t.Fatalf("load usage: %v", err)
	}
	if usage.ReservedPoints != 0 {
		t.Fatalf("expected daily usage released back to 0 after approved correction, got %d", usage.ReservedPoints)
	}

	// Rejecting a legacy pending grant without a StaffPointDailyUsage row should succeed cleanly
	legacyGrant := model.PointGrantRequest{
		AgencyID: agency.ID, GroupID: group.ID, UserID: fan.ID, SubmittedBy: staff.ID,
		GrantMode: model.PointGrantModeManual, Points: 10000, RequestStatus: model.ApprovalStatusPending,
		ClientRequestID: "legacy_pending_01", CreatedAt: time.Now().AddDate(0, 0, -5),
	}
	db.Create(&legacyGrant)
	rejected, err := points.ReviewPointGrant(ctx, leader.ID, legacyGrant.ID, false, "历史异常申请驳回")
	if err != nil || rejected.RequestStatus != model.ApprovalStatusRejected {
		t.Fatalf("expected legacy grant rejection without usage row to succeed, got %+v %v", rejected, err)
	}
}
