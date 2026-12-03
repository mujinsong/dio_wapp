package response

import (
	"errors"

	"dio_wapp/server/internal/xerr"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

func Error(c *app.RequestContext, status int, code string, message string) {
	if _, exists := c.Get(ErrorKey); !exists {
		c.Set(ErrorKey, xerr.New(status, code, message))
	}
	errorPayload := map[string]any{
		"code":    code,
		"message": message,
	}
	if requestID, ok := c.Get("request_id"); ok {
		if value, valid := requestID.(string); valid && value != "" {
			errorPayload["request_id"] = value
		}
	}
	c.JSON(status, map[string]any{"error": errorPayload})
}

const ErrorKey = "response_error"

func FromError(c *app.RequestContext, err error) {
	if err != nil {
		c.Set(ErrorKey, err)
	}
	var appErr *xerr.Error
	if errors.As(err, &appErr) {
		Error(c, appErr.Status, appErr.Code, appErr.Message)
		return
	}

	Error(c, consts.StatusInternalServerError, "internal_error", "internal server error")
}
