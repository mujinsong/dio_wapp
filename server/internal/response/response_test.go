package response

import (
	"encoding/json"
	"fmt"
	"testing"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/go-sql-driver/mysql"
)

func TestErrorIncludesRequestID(t *testing.T) {
	ctx := app.NewContext(0)
	ctx.Set("request_id", "request-1234")
	Error(ctx, 400, "invalid_request", "invalid request")

	var payload struct {
		Error struct {
			Code      string `json:"code"`
			RequestID string `json:"request_id"`
		} `json:"error"`
	}
	if err := json.Unmarshal(ctx.Response.Body(), &payload); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if payload.Error.Code != "invalid_request" || payload.Error.RequestID != "request-1234" {
		t.Fatalf("unexpected error payload: %+v", payload)
	}
}

func TestFromErrorMapsMySQLConflictAndBusyErrors(t *testing.T) {
	cases := []struct {
		name       string
		err        error
		wantStatus int
		wantCode   string
	}{
		{
			name:       "duplicate entry",
			err:        fmt.Errorf("create group: %w", &mysql.MySQLError{Number: 1062, Message: "Duplicate entry"}),
			wantStatus: 409,
			wantCode:   "resource_conflict",
		},
		{
			name:       "lock wait timeout",
			err:        &mysql.MySQLError{Number: 1205, Message: "Lock wait timeout exceeded"},
			wantStatus: 503,
			wantCode:   "database_busy",
		},
		{
			name:       "deadlock",
			err:        fmt.Errorf("tx: %w", &mysql.MySQLError{Number: 1213, Message: "Deadlock found"}),
			wantStatus: 503,
			wantCode:   "database_busy",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ctx := app.NewContext(0)
			FromError(ctx, tc.err)
			if ctx.Response.StatusCode() != tc.wantStatus {
				t.Fatalf("expected status %d, got %d", tc.wantStatus, ctx.Response.StatusCode())
			}
			var payload struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.Unmarshal(ctx.Response.Body(), &payload); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			if payload.Error.Code != tc.wantCode {
				t.Fatalf("expected code %q, got %q", tc.wantCode, payload.Error.Code)
			}
		})
	}
}
