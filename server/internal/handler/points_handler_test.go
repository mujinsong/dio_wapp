package handler

import (
	"context"
	"strconv"
	"testing"

	"dio_wapp/server/internal/middleware"
	"dio_wapp/server/internal/model"
	"dio_wapp/server/internal/service"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
	"github.com/cloudwego/hertz/pkg/route/param"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestApprovePointGrantAllowsEmptyBody(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	if err := db.AutoMigrate(
		&model.Agency{},
		&model.IdolGroup{},
		&model.User{},
		&model.UserCredential{},
		&model.WebLoginTicket{},
		&model.AgencyPointAccount{},
		&model.StaffMember{},
		&model.AdminMember{},
		&model.PointGrantRequest{},
		&model.PointLedger{},
		&model.StaffPointDailyUsage{},
	); err != nil {
		t.Fatalf("migrate db: %v", err)
	}
	agency := model.Agency{Name: "测试事务所", Status: model.MemberStatusNormal}
	db.Create(&agency)
	group := model.IdolGroup{AgencyID: agency.ID, Name: "测试团", Status: model.MemberStatusNormal}
	db.Create(&group)
	staff := model.User{OpenID: "handler_staff", Status: model.UserStatusNormal}
	leader := model.User{OpenID: "handler_leader", Status: model.UserStatusNormal}
	fan := model.User{OpenID: "handler_fan", Status: model.UserStatusNormal}
	db.Create(&staff)
	db.Create(&leader)
	db.Create(&fan)
	db.Create(&model.StaffMember{AgencyID: agency.ID, GroupID: group.ID, UserID: staff.ID, Role: model.StaffRoleStaff, Status: model.MemberStatusNormal})
	db.Create(&model.StaffMember{AgencyID: agency.ID, GroupID: group.ID, UserID: leader.ID, Role: model.StaffRoleTeamLeader, Status: model.MemberStatusNormal})
	grant := model.PointGrantRequest{
		AgencyID:        agency.ID,
		GroupID:         group.ID,
		UserID:          fan.ID,
		SubmittedBy:     staff.ID,
		GrantMode:       model.PointGrantModeManual,
		Points:          10000,
		RequestStatus:   model.ApprovalStatusPending,
		ClientRequestID: "empty_body_approve_01",
	}
	db.Create(&grant)

	authSvc := service.NewAuthService(db, nil, nil, nil, "测试事务所")
	pointsSvc := service.NewPointsService(db, authSvc)
	h := NewPointsHandler(pointsSvc)

	rc := app.NewContext(0)
	rc.Set(middleware.UserIDKey, leader.ID)
	rc.Params = param.Params{{Key: "id", Value: strconv.FormatUint(grant.ID, 10)}}
	h.ApprovePointGrant(context.Background(), rc)

	if rc.Response.StatusCode() != consts.StatusOK {
		t.Fatalf("expected 200 on empty-body approve, got %d: %s", rc.Response.StatusCode(), string(rc.Response.Body()))
	}
}
