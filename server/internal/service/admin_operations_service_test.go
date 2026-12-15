package service

import (
	"bytes"
	"context"
	"errors"
	"strconv"
	"strings"
	"testing"
	"time"

	"dio_wapp/server/internal/model"
	"dio_wapp/server/internal/xerr"
)

func TestAdminOperationsFiltersPaginatesAndExportsSafely(t *testing.T) {
	db := newCatalogDBForTest(t)
	now := time.Now()
	agency := model.Agency{Name: "明细事务所", Status: model.MemberStatusNormal}
	admin := model.User{OpenID: "operations_admin", Nickname: "管理员", Status: model.UserStatusNormal}
	staff := model.User{OpenID: "operations_staff", Nickname: "员工", Status: model.UserStatusNormal}
	target := model.User{OpenID: "operations_target", Nickname: "=HYPERLINK(\"bad\")", Status: model.UserStatusNormal}
	outsider := model.User{OpenID: "operations_outsider", Nickname: "无权限", Status: model.UserStatusNormal}
	for _, value := range []any{&agency, &admin, &staff, &target, &outsider} {
		if err := db.Create(value).Error; err != nil {
			t.Fatalf("create operations fixture: %v", err)
		}
	}
	group := model.IdolGroup{AgencyID: agency.ID, Name: "明细团体", Status: model.MemberStatusNormal}
	if err := db.Create(&group).Error; err != nil {
		t.Fatalf("create group: %v", err)
	}
	if err := db.Create(&model.AdminMember{AgencyID: agency.ID, UserID: admin.ID, Status: model.MemberStatusNormal}).Error; err != nil {
		t.Fatalf("create admin permission: %v", err)
	}
	if err := db.Create(&model.StaffMember{AgencyID: agency.ID, GroupID: group.ID, UserID: staff.ID, DisplayName: "售票员工", Role: model.StaffRoleStaff, Status: model.MemberStatusNormal}).Error; err != nil {
		t.Fatalf("create staff membership: %v", err)
	}
	saleOne := "OPS-SALE-001"
	saleTwo := "OPS-SALE-002"
	grants := []model.PointGrantRequest{
		{AgencyID: agency.ID, GroupID: group.ID, UserID: target.ID, SubmittedBy: staff.ID, GrantMode: model.PointGrantModeTicket, SaleNo: &saleOne, TicketUnitPrice: 60, TicketCount: 2, TotalAmount: 120, Points: 120, PaymentMethod: "wechat", Remark: "+SUM(1,1)", RequestStatus: model.ApprovalStatusApproved, ClientRequestID: "operations_grant_01", CreatedAt: now},
		{AgencyID: agency.ID, GroupID: group.ID, UserID: target.ID, SubmittedBy: staff.ID, GrantMode: model.PointGrantModeTicket, SaleNo: &saleTwo, TicketUnitPrice: 100, TicketCount: 100, TotalAmount: 10000, Points: 10000, PaymentMethod: "cash", RequestStatus: model.ApprovalStatusPending, ClientRequestID: "operations_grant_02", CreatedAt: now},
		{AgencyID: agency.ID, GroupID: group.ID, UserID: target.ID, SubmittedBy: staff.ID, GrantMode: model.PointGrantModeManual, Points: 20, RequestStatus: model.ApprovalStatusRejected, ClientRequestID: "operations_grant_03", CreatedAt: now},
	}
	for index := range grants {
		if err := db.Create(&grants[index]).Error; err != nil {
			t.Fatalf("create grant: %v", err)
		}
	}
	goods := model.Goods{AgencyID: agency.ID, GroupID: group.ID, Name: "限定商品", PricePoints: 30, Stock: 2, Status: model.GoodsStatusOnSale}
	if err := db.Create(&goods).Error; err != nil {
		t.Fatalf("create goods: %v", err)
	}
	redeemedAt := now
	orders := []model.ExchangeOrder{
		{OrderNo: "OPS-ORDER-001", AgencyID: agency.ID, GroupID: group.ID, UserID: target.ID, GoodsID: goods.ID, GoodsName: goods.Name, PointsCost: 30, Status: model.ExchangeOrderStatusRedeemed, RedeemTokenHash: "operations_hash_1", RedeemedBy: staff.ID, RedeemedAt: &redeemedAt, CreatedAt: now},
		{OrderNo: "OPS-ORDER-002", AgencyID: agency.ID, GroupID: group.ID, UserID: target.ID, GoodsID: goods.ID, GoodsName: goods.Name, PointsCost: 30, Status: model.ExchangeOrderStatusPending, RedeemTokenHash: "operations_hash_2", CreatedAt: now},
	}
	for index := range orders {
		if err := db.Create(&orders[index]).Error; err != nil {
			t.Fatalf("create order: %v", err)
		}
	}

	service := NewAdminOperationsService(db, &AuthService{db: db})
	base := AdminOperationFilter{AgencyID: agency.ID, DateFrom: now.Format(adminReportDateLayout), DateTo: now.Format(adminReportDateLayout), Status: "all", Limit: 1}
	first, err := service.ListSales(context.Background(), admin.ID, base)
	if err != nil {
		t.Fatalf("list first sales page: %v", err)
	}
	if len(first.Items) != 1 || !first.HasMore || first.NextCursor == 0 {
		t.Fatalf("unexpected first sales page: %+v", first)
	}
	base.Cursor = first.NextCursor
	second, err := service.ListSales(context.Background(), admin.ID, base)
	if err != nil || len(second.Items) != 1 || second.Items[0].ID >= first.Items[0].ID {
		t.Fatalf("unexpected second sales page: page=%+v err=%v", second, err)
	}
	pendingFilter := base
	pendingFilter.Cursor = 0
	pendingFilter.Limit = 20
	pendingFilter.Status = model.ApprovalStatusPending
	pendingFilter.Keyword = "OPS-SALE-002"
	pending, err := service.ListSales(context.Background(), admin.ID, pendingFilter)
	if err != nil || len(pending.Items) != 1 || pending.Items[0].RequestStatus != model.ApprovalStatusPending {
		t.Fatalf("sale filters failed: page=%+v err=%v", pending, err)
	}
	orderFilter := AdminOperationFilter{AgencyID: agency.ID, DateFrom: base.DateFrom, DateTo: base.DateTo, Status: model.ExchangeOrderStatusRedeemed, Keyword: "限定商品", Limit: 20}
	orderPage, err := service.ListOrders(context.Background(), admin.ID, orderFilter)
	if err != nil || len(orderPage.Items) != 1 || orderPage.Items[0].OrderNo != orders[0].OrderNo || orderPage.Items[0].RedeemerName != staff.Nickname {
		t.Fatalf("order filters failed: page=%+v err=%v", orderPage, err)
	}

	exported, err := service.ExportCSV(context.Background(), admin.ID, "sales", AdminOperationFilter{AgencyID: agency.ID, DateFrom: base.DateFrom, DateTo: base.DateTo, Status: "all"})
	if err != nil {
		t.Fatalf("export sales csv: %v", err)
	}
	if !bytes.HasPrefix(exported.Content, []byte{0xEF, 0xBB, 0xBF}) {
		t.Fatal("CSV export is missing UTF-8 BOM")
	}
	csvText := string(exported.Content)
	if !strings.Contains(csvText, "'=HYPERLINK") || !strings.Contains(csvText, "'+SUM") {
		t.Fatalf("CSV formula values were not escaped: %s", csvText)
	}
	for _, expected := range []string{"售券积分", "手动发放", "微信", "现金", "已通过", "待审批", "已驳回", "未冲正"} {
		if !strings.Contains(csvText, expected) {
			t.Fatalf("sales CSV missing Chinese label %q: %s", expected, csvText)
		}
	}

	ordersExported, err := service.ExportCSV(context.Background(), admin.ID, "orders", AdminOperationFilter{AgencyID: agency.ID, DateFrom: base.DateFrom, DateTo: base.DateTo, Status: "all"})
	if err != nil {
		t.Fatalf("export orders csv: %v", err)
	}
	ordersCSV := string(ordersExported.Content)
	for _, expected := range []string{"已核销", "待核销"} {
		if !strings.Contains(ordersCSV, expected) {
			t.Fatalf("orders CSV missing Chinese label %q: %s", expected, ordersCSV)
		}
	}

	wildcardPage, err := service.ListOrders(context.Background(), admin.ID, AdminOperationFilter{
		AgencyID: agency.ID, DateFrom: base.DateFrom, DateTo: base.DateTo, Status: "all", Keyword: "%", Limit: 20,
	})
	if err != nil || len(wildcardPage.Items) != 0 {
		t.Fatalf("expected LIKE wildcard to be escaped, got page=%+v err=%v", wildcardPage, err)
	}

	// Verify expanded keyword matching (numeric user_id, group name, redeemer display_name) and group_id filter.
	byRedeemer, err := service.ListOrders(context.Background(), admin.ID, AdminOperationFilter{
		AgencyID: agency.ID, GroupID: group.ID, DateFrom: base.DateFrom, DateTo: base.DateTo, Status: "all", Keyword: "售票员工", Limit: 20,
	})
	if err != nil || len(byRedeemer.Items) != 1 || byRedeemer.Items[0].OrderNo != orders[0].OrderNo {
		t.Fatalf("expected order search by redeemer display_name to match, got page=%+v err=%v", byRedeemer, err)
	}
	byUserID, err := service.ListSales(context.Background(), admin.ID, AdminOperationFilter{
		AgencyID: agency.ID, GroupID: group.ID, DateFrom: base.DateFrom, DateTo: base.DateTo, Status: "all", Keyword: strconv.FormatUint(target.ID, 10), Limit: 20,
	})
	if err != nil || len(byUserID.Items) != 3 {
		t.Fatalf("expected sales search by numeric user_id to match 3 rows, got page=%+v err=%v", byUserID, err)
	}
	byGroupName, err := service.ListOrders(context.Background(), admin.ID, AdminOperationFilter{
		AgencyID: agency.ID, DateFrom: base.DateFrom, DateTo: base.DateTo, Status: "all", Keyword: "明细团体", Limit: 20,
	})
	if err != nil || len(byGroupName.Items) != 2 {
		t.Fatalf("expected orders search by group name to match 2 rows, got page=%+v err=%v", byGroupName, err)
	}
	otherGroupFilter, err := service.ListSales(context.Background(), admin.ID, AdminOperationFilter{
		AgencyID: agency.ID, GroupID: group.ID + 999, DateFrom: base.DateFrom, DateTo: base.DateTo, Status: "all", Limit: 20,
	})
	if err != nil || len(otherGroupFilter.Items) != 0 {
		t.Fatalf("expected non-matching group_id filter to return 0 rows, got page=%+v err=%v", otherGroupFilter, err)
	}

	// Verify limit=5000 cannot bypass the 100-row API pagination cap on list endpoints.
	if _, _, clampedLimit, err := service.validateFilter(context.Background(), admin.ID, &AdminOperationFilter{
		AgencyID: agency.ID, DateFrom: base.DateFrom, DateTo: base.DateTo, Status: "all", Limit: maxAdminOperationExportRows,
	}, true, false); err != nil || clampedLimit != 100 {
		t.Fatalf("expected non-export limit=5000 clamped to 100, got limit=%d err=%v", clampedLimit, err)
	}

	_, err = service.ListOrders(context.Background(), outsider.ID, orderFilter)
	var appErr *xerr.Error
	if !errors.As(err, &appErr) || appErr.Code != "admin_forbidden" {
		t.Fatalf("expected admin permission error, got %v", err)
	}
}

func TestCSVCellEscapesLeadingFormulaCharacters(t *testing.T) {
	for _, value := range []string{"=1+1", "+SUM(A1)", "-2+3", "@cmd", "  =trimmed"} {
		if escaped := csvCell(value); !strings.HasPrefix(escaped, "'") {
			t.Fatalf("formula-like cell was not escaped: %q", value)
		}
	}
	if escaped := csvCell("normal text"); escaped != "normal text" {
		t.Fatalf("normal CSV cell changed: %q", escaped)
	}
}

func TestCSVLabelTranslatesKnownValuesAndPassesUnknownThrough(t *testing.T) {
	if got := csvLabel("unknown_status", orderStatusLabels); got != "unknown_status" {
		t.Fatalf("expected unknown label passthrough, got %q", got)
	}
	if got := csvLabel("=formula_status", orderStatusLabels); got != "'=formula_status" {
		t.Fatalf("expected unknown formula-like label escaped, got %q", got)
	}
	if got := csvLabel(model.ExchangeOrderStatusExpired, orderStatusLabels); got != "已过期" {
		t.Fatalf("expected expired label, got %q", got)
	}
}
