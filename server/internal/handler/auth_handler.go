package handler

import (
	"context"
	"strings"

	"dio_wapp/server/internal/middleware"
	"dio_wapp/server/internal/response"
	"dio_wapp/server/internal/service"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

type AuthHandler struct {
	authService *service.AuthService
	jwtManager  *service.JWTManager
}

type wechatLoginRequest struct {
	Code string `json:"code"`
}

type registerRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Nickname string `json:"nickname"`
}

type passwordLoginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type pollWebLoginRequest struct {
	Ticket string `json:"ticket"`
}

type confirmWebLoginRequest struct {
	QRToken string `json:"qr_token"`
}

type setOrChangePasswordRequest struct {
	Username        string `json:"username"`
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

type updateProfileRequest struct {
	Nickname string `json:"nickname"`
}

func NewAuthHandler(authService *service.AuthService, jwtManager *service.JWTManager) *AuthHandler {
	return &AuthHandler{authService: authService, jwtManager: jwtManager}
}

func (h *AuthHandler) WechatLogin(ctx context.Context, c *app.RequestContext) {
	var req wechatLoginRequest
	if err := c.BindAndValidate(&req); err != nil {
		response.Error(c, consts.StatusBadRequest, "invalid_request", "invalid request body")
		return
	}
	req.Code = strings.TrimSpace(req.Code)
	if req.Code == "" {
		response.Error(c, consts.StatusBadRequest, "invalid_code", "code is required")
		return
	}

	result, err := h.authService.Login(ctx, req.Code)
	if err != nil {
		response.FromError(c, err)
		return
	}

	c.JSON(consts.StatusOK, result)
}

func (h *AuthHandler) Me(ctx context.Context, c *app.RequestContext) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, consts.StatusUnauthorized, "missing_token", "missing authorization token")
		return
	}

	user, err := h.authService.Me(ctx, userID)
	if err != nil {
		response.FromError(c, err)
		return
	}

	c.JSON(consts.StatusOK, map[string]any{"user": user})
}

func (h *AuthHandler) Register(ctx context.Context, c *app.RequestContext) {
	var req registerRequest
	if err := c.BindAndValidate(&req); err != nil {
		response.Error(c, consts.StatusBadRequest, "invalid_request", "invalid request body")
		return
	}
	result, err := h.authService.RegisterWithPassword(ctx, req.Username, req.Password, req.Nickname)
	if err != nil {
		response.FromError(c, err)
		return
	}
	c.JSON(consts.StatusOK, result)
}

func (h *AuthHandler) PasswordLogin(ctx context.Context, c *app.RequestContext) {
	var req passwordLoginRequest
	if err := c.BindAndValidate(&req); err != nil {
		response.Error(c, consts.StatusBadRequest, "invalid_request", "invalid request body")
		return
	}
	result, err := h.authService.LoginWithPassword(ctx, req.Username, req.Password)
	if err != nil {
		response.FromError(c, err)
		return
	}
	c.JSON(consts.StatusOK, result)
}

func (h *AuthHandler) CreateWebLoginQRCode(ctx context.Context, c *app.RequestContext) {
	qr, err := h.authService.CreateWebLoginQRCode(ctx)
	if err != nil {
		response.FromError(c, err)
		return
	}
	c.JSON(consts.StatusOK, map[string]any{"web_login": qr})
}

func (h *AuthHandler) PollWebLogin(ctx context.Context, c *app.RequestContext) {
	var req pollWebLoginRequest
	if err := c.BindAndValidate(&req); err != nil {
		response.Error(c, consts.StatusBadRequest, "invalid_request", "invalid request body")
		return
	}
	result, err := h.authService.PollWebLogin(ctx, req.Ticket)
	if err != nil {
		response.FromError(c, err)
		return
	}
	c.JSON(consts.StatusOK, map[string]any{"poll": result})
}

func (h *AuthHandler) ConfirmWebLogin(ctx context.Context, c *app.RequestContext) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, consts.StatusUnauthorized, "missing_token", "missing authorization token")
		return
	}
	var req confirmWebLoginRequest
	if err := c.BindAndValidate(&req); err != nil {
		response.Error(c, consts.StatusBadRequest, "invalid_request", "invalid request body")
		return
	}
	if err := h.authService.ConfirmWebLogin(ctx, userID, req.QRToken); err != nil {
		response.FromError(c, err)
		return
	}
	c.JSON(consts.StatusOK, map[string]any{"ok": true})
}

func (h *AuthHandler) SetOrChangePassword(ctx context.Context, c *app.RequestContext) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, consts.StatusUnauthorized, "missing_token", "missing authorization token")
		return
	}
	var req setOrChangePasswordRequest
	if err := c.BindAndValidate(&req); err != nil {
		response.Error(c, consts.StatusBadRequest, "invalid_request", "invalid request body")
		return
	}
	user, err := h.authService.SetOrChangePassword(ctx, userID, req.Username, req.CurrentPassword, req.NewPassword)
	if err != nil {
		response.FromError(c, err)
		return
	}
	c.JSON(consts.StatusOK, map[string]any{"user": user})
}

func (h *AuthHandler) UpdateProfile(ctx context.Context, c *app.RequestContext) {
	userID, ok := middleware.CurrentUserID(c)
	if !ok {
		response.Error(c, consts.StatusUnauthorized, "missing_token", "missing authorization token")
		return
	}
	var req updateProfileRequest
	if err := c.BindAndValidate(&req); err != nil {
		response.Error(c, consts.StatusBadRequest, "invalid_request", "invalid request body")
		return
	}
	user, err := h.authService.UpdateProfile(ctx, userID, req.Nickname)
	if err != nil {
		response.FromError(c, err)
		return
	}
	c.JSON(consts.StatusOK, map[string]any{"user": user})
}
