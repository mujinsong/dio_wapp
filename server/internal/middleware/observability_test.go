package middleware

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"strings"
	"testing"

	"dio_wapp/server/internal/response"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/app/middlewares/server/recovery"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

func TestNormalizedRequestIDAcceptsSafeValueAndReplacesUnsafeValue(t *testing.T) {
	if got := normalizedRequestID("request-1234"); got != "request-1234" {
		t.Fatalf("safe request id changed: %s", got)
	}
	for _, unsafe := range []string{"short", "request id with spaces", "request-id\nforged-log"} {
		got := normalizedRequestID(unsafe)
		if got == unsafe || len(got) < 8 {
			t.Fatalf("unsafe request id was not replaced: %q", got)
		}
	}
}

func TestRequestObservabilitySetsCorrelationAndSecurityHeaders(t *testing.T) {
	requestContext := app.NewContext(0)
	requestContext.Request.Header.Set(requestIDHeader, "client-request-123")
	requestContext.Request.Header.SetMethod("GET")
	requestContext.Request.SetRequestURI("/api/v1/test")
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))

	RequestObservability(logger)(context.Background(), requestContext)

	if got := string(requestContext.Response.Header.Peek(requestIDHeader)); got != "client-request-123" {
		t.Fatalf("unexpected response request id: %q", got)
	}
	if got := string(requestContext.Response.Header.Peek("Cache-Control")); got != "no-store" {
		t.Fatalf("unexpected cache control: %q", got)
	}
	if got := string(requestContext.Response.Header.Peek("X-Content-Type-Options")); got != "nosniff" {
		t.Fatalf("unexpected content type protection: %q", got)
	}
}

func TestRequestObservabilityLogsInternalErrorDetails(t *testing.T) {
	var buf bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&buf, nil))
	requestContext := app.NewContext(0)
	requestContext.Request.Header.Set(requestIDHeader, "err-req-1234")
	requestContext.Request.Header.SetMethod("POST")
	requestContext.Request.SetRequestURI("/api/v1/fail")
	requestContext.SetHandlers([]app.HandlerFunc{
		RequestObservability(logger),
		func(_ context.Context, c *app.RequestContext) {
			response.FromError(c, errors.New("db connection reset"))
		},
	})
	requestContext.Next(context.Background())

	logged := buf.String()
	if !strings.Contains(logged, "db connection reset") || !strings.Contains(logged, "err-req-1234") {
		t.Fatalf("expected error details and request_id in log, got %q", logged)
	}
}

func TestRequestObservabilityLogsUserIDAndPanicRecoveryReturnsJSON(t *testing.T) {
	var buf bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&buf, nil))
	requestContext := app.NewContext(0)
	requestContext.Request.Header.Set(requestIDHeader, "panic-req-1234")
	requestContext.Request.Header.SetMethod("GET")
	requestContext.Request.SetRequestURI("/api/v1/panic")
	requestContext.SetHandlers([]app.HandlerFunc{
		RequestObservability(logger),
		recovery.Recovery(recovery.WithRecoveryHandler(PanicRecoveryHandler(logger))),
		func(_ context.Context, c *app.RequestContext) {
			c.Set(UserIDKey, uint64(42))
			panic("boom")
		},
	})
	requestContext.Next(context.Background())

	if requestContext.Response.StatusCode() != consts.StatusInternalServerError {
		t.Fatalf("expected 500 on panic, got %d", requestContext.Response.StatusCode())
	}
	body := string(requestContext.Response.Body())
	if !strings.Contains(body, `"code":"internal_error"`) || !strings.Contains(body, `"request_id":"panic-req-1234"`) {
		t.Fatalf("expected JSON error with request_id, got %q", body)
	}
	logged := buf.String()
	if !strings.Contains(logged, "user_id=42") || !strings.Contains(logged, "http_panic_recovered") {
		t.Fatalf("expected user_id and panic log, got %q", logged)
	}
}

func TestRequestObservabilityLogsDirectResponseErrorCode(t *testing.T) {
	var buf bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&buf, nil))
	requestContext := app.NewContext(0)
	requestContext.Request.Header.Set(requestIDHeader, "direct-err-1234")
	requestContext.Request.Header.SetMethod("POST")
	requestContext.Request.SetRequestURI("/api/v1/rate")
	requestContext.SetHandlers([]app.HandlerFunc{
		RequestObservability(logger),
		func(_ context.Context, c *app.RequestContext) {
			response.Error(c, consts.StatusTooManyRequests, "rate_limited", "too many requests")
		},
	})
	requestContext.Next(context.Background())

	logged := buf.String()
	if !strings.Contains(logged, "error_code=rate_limited") {
		t.Fatalf("expected error_code=rate_limited in log, got %q", logged)
	}
}
