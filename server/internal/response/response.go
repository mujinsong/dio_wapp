package response

import (
	"errors"

	"dio_wapp/server/internal/xerr"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
	"github.com/go-sql-driver/mysql"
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
	var mysqlErr *mysql.MySQLError
	if errors.As(err, &mysqlErr) {
		switch mysqlErr.Number {
		case 1062:
			Error(c, consts.StatusConflict, "resource_conflict", "resource already exists or conflicts")
			return
		case 1205, 1213:
			Error(c, consts.StatusServiceUnavailable, "database_busy", "database is busy, please retry")
			return
		}
	}

	Error(c, consts.StatusInternalServerError, "internal_error", "internal server error")
}
