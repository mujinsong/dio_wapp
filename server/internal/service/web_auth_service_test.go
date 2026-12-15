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

func assertWebAuthErrorCode(t *testing.T, err error, code string) {
	t.Helper()
	var appErr *xerr.Error
	if !errors.As(err, &appErr) || appErr.Code != code {
		t.Fatalf("expected error code %q, got %v", code, err)
	}
}

func TestWebRegisterAndPasswordLoginLifecycle(t *testing.T) {
	svc, db := newAuthServiceForTest(t, nil)
	ctx := context.Background()

	// Pre-create an active agency so registration seeds its point account.
	agency := model.Agency{Name: "测试事务所", Status: model.MemberStatusNormal}
	if err := db.Create(&agency).Error; err != nil {
		t.Fatal(err)
	}

	// Reject weak password and invalid username.
	_, err := svc.RegisterWithPassword(ctx, "ab", "Passw0rd1", "短用户名")
	assertWebAuthErrorCode(t, err, "invalid_username")
	_, err = svc.RegisterWithPassword(ctx, "Fan_01", "onlyletters", "弱密码")
	assertWebAuthErrorCode(t, err, "weak_password")

	res, err := svc.RegisterWithPassword(ctx, "  Fan_01 ", "Passw0rd1", "小偶像粉丝")
	if err != nil {
		t.Fatalf("register: %v", err)
	}
	if res.Token == "" || !res.User.HasPassword || res.User.HasWeChat {
		t.Fatalf("unexpected web user flags: %+v", res.User)
	}
	if res.User.Username != "fan_01" || res.User.Nickname != "小偶像粉丝" {
		t.Fatalf("unexpected registered user profile: %+v", res.User)
	}
	if !strings.HasPrefix(res.User.OpenID, "web:") {
		t.Fatalf("expected synthetic web openid, got %q", res.User.OpenID)
	}

	// Duplicate username returns 409 username_exists (case-insensitive).
	_, err = svc.RegisterWithPassword(ctx, "FAN_01", "Passw0rd2", "重复")
	assertWebAuthErrorCode(t, err, "username_exists")

	// Wrong password and unknown user both return invalid_credentials.
	_, err = svc.LoginWithPassword(ctx, "fan_01", "WrongPass99")
	assertWebAuthErrorCode(t, err, "invalid_credentials")
	_, err = svc.LoginWithPassword(ctx, "missing_user", "Passw0rd1")
	assertWebAuthErrorCode(t, err, "invalid_credentials")

	loggedIn, err := svc.LoginWithPassword(ctx, "FAN_01", "Passw0rd1")
	if err != nil {
		t.Fatalf("login with password: %v", err)
	}
	if loggedIn.User.ID != res.User.ID || loggedIn.User.Username != "fan_01" {
		t.Fatalf("login returned different user: %+v", loggedIn.User)
	}

	// Disabled user blocked.
	if err := db.Model(&model.User{}).Where("id = ?", res.User.ID).Update("status", model.UserStatusDisabled).Error; err != nil {
		t.Fatal(err)
	}
	_, err = svc.LoginWithPassword(ctx, "fan_01", "Passw0rd1")
	assertWebAuthErrorCode(t, err, "user_disabled")
}

func TestWeChatUserBindPasswordAndUpdateProfileSyncsSameAccount(t *testing.T) {
	svc, db := newAuthServiceForTest(t, nil)
	ctx := context.Background()

	wxRes, err := svc.Login(ctx, "mock:wx_fan_sync")
	if err != nil {
		t.Fatalf("wechat login: %v", err)
	}
	if wxRes.User.HasPassword || !wxRes.User.HasWeChat {
		t.Fatalf("expected wechat-only user flags, got %+v", wxRes.User)
	}

	// Add points via agency account to verify Web login sees identical balance.
	agency := model.Agency{Name: "同步事务所", Status: model.MemberStatusNormal}
	if err := db.Create(&agency).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.AgencyPointAccount{AgencyID: agency.ID, UserID: wxRes.User.ID, Balance: 88}).Error; err != nil {
		t.Fatal(err)
	}

	updated, err := svc.SetOrChangePassword(ctx, wxRes.User.ID, "SyncFan01", "", "InitPass123")
	if err != nil {
		t.Fatalf("bind password: %v", err)
	}
	if !updated.HasPassword || !updated.HasWeChat || updated.Username != "syncfan01" || updated.PointsBalance != 88 {
		t.Fatalf("unexpected bound user DTO: %+v", updated)
	}

	// Change password: wrong current fails, valid current succeeds.
	_, err = svc.SetOrChangePassword(ctx, wxRes.User.ID, "", "WrongPass123", "NextPass123")
	assertWebAuthErrorCode(t, err, "invalid_current_password")

	if _, err := svc.SetOrChangePassword(ctx, wxRes.User.ID, "", "InitPass123", "NextPass123"); err != nil {
		t.Fatalf("change password: %v", err)
	}
	_, err = svc.LoginWithPassword(ctx, "syncfan01", "InitPass123")
	assertWebAuthErrorCode(t, err, "invalid_credentials")

	passRes, err := svc.LoginWithPassword(ctx, "syncfan01", "NextPass123")
	if err != nil {
		t.Fatalf("login after password rotation: %v", err)
	}
	if passRes.User.ID != wxRes.User.ID || passRes.User.PointsBalance != 88 {
		t.Fatalf("password login did not sync account/points: %+v", passRes.User)
	}

	profRes, err := svc.UpdateProfile(ctx, wxRes.User.ID, "现场小粉丝")
	if err != nil {
		t.Fatalf("update profile: %v", err)
	}
	if profRes.Nickname != "现场小粉丝" {
		t.Fatalf("expected updated nickname, got %+v", profRes)
	}
	_, err = svc.UpdateProfile(ctx, wxRes.User.ID, "   ")
	assertWebAuthErrorCode(t, err, "invalid_nickname")
}

func TestWebQRLoginLifecycleAndReplayProtection(t *testing.T) {
	svc, db := newAuthServiceForTest(t, nil)
	ctx := context.Background()

	wxRes, err := svc.Login(ctx, "mock:wx_qr_user")
	if err != nil {
		t.Fatal(err)
	}

	qr, err := svc.CreateWebLoginQRCode(ctx)
	if err != nil {
		t.Fatalf("create web login QR: %v", err)
	}
	if qr.Ticket == "" || !strings.HasPrefix(qr.Payload, WebLoginQRPrefix) || !strings.HasPrefix(qr.QRImage, "data:image/png;base64,") {
		t.Fatalf("unexpected web login QR payload: ticket=%q payload=%q", qr.Ticket, qr.Payload)
	}

	// Before confirmation, poll returns pending.
	pending, err := svc.PollWebLogin(ctx, qr.Ticket)
	if err != nil {
		t.Fatalf("poll pending: %v", err)
	}
	if pending.Status != model.WebLoginStatusPending || pending.Token != "" {
		t.Fatalf("expected pending without token, got %+v", pending)
	}

	// Confirm via miniprogram payload.
	if err := svc.ConfirmWebLogin(ctx, wxRes.User.ID, qr.Payload); err != nil {
		t.Fatalf("confirm web login: %v", err)
	}
	// Replay confirm fails.
	err = svc.ConfirmWebLogin(ctx, wxRes.User.ID, qr.Payload)
	assertWebAuthErrorCode(t, err, "web_login_already_used")

	// Poll consumes ticket and returns JWT + UserDTO.
	confirmed, err := svc.PollWebLogin(ctx, qr.Ticket)
	if err != nil {
		t.Fatalf("poll confirmed: %v", err)
	}
	if confirmed.Status != model.WebLoginStatusConfirmed || confirmed.Token == "" || confirmed.User == nil || confirmed.User.ID != wxRes.User.ID {
		t.Fatalf("unexpected confirmed poll result: %+v", confirmed)
	}

	// Second poll cannot replay JWT; ticket is now expired.
	replayed, err := svc.PollWebLogin(ctx, qr.Ticket)
	if err != nil {
		t.Fatalf("replay poll: %v", err)
	}
	if replayed.Status != model.WebLoginStatusExpired || replayed.Token != "" {
		t.Fatalf("expected expired status on replay poll, got %+v", replayed)
	}

	// Expired QR cannot be confirmed or polled as pending.
	expiredQR, err := svc.CreateWebLoginQRCode(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.WebLoginTicket{}).Where("1 = 1").Update("expires_at", time.Now().Add(-time.Minute)).Error; err != nil {
		t.Fatal(err)
	}
	err = svc.ConfirmWebLogin(ctx, wxRes.User.ID, expiredQR.Payload)
	assertWebAuthErrorCode(t, err, "web_login_expired")
	expiredPoll, err := svc.PollWebLogin(ctx, expiredQR.Ticket)
	if err != nil || expiredPoll.Status != model.WebLoginStatusExpired {
		t.Fatalf("expected expired status for expired ticket, got %+v err=%v", expiredPoll, err)
	}

	// Disabled user cannot confirm.
	activeQR, err := svc.CreateWebLoginQRCode(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.User{}).Where("id = ?", wxRes.User.ID).Update("status", model.UserStatusDisabled).Error; err != nil {
		t.Fatal(err)
	}
	err = svc.ConfirmWebLogin(ctx, wxRes.User.ID, activeQR.Payload)
	assertWebAuthErrorCode(t, err, "user_disabled")
}
