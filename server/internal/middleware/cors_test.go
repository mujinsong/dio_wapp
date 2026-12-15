package middleware

import (
	"context"
	"testing"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

func TestCORSMiddlewareHandlesAllowedAndDisallowedOrigins(t *testing.T) {
	mw := CORS(map[string]struct{}{
		"http://localhost:5173": {},
	})

	// Allowed preflight OPTIONS
	optAllowed := app.NewContext(0)
	optAllowed.Request.SetMethod(consts.MethodOptions)
	optAllowed.Request.Header.Set("Origin", "http://localhost:5173")
	mw(context.Background(), optAllowed)
	if optAllowed.Response.StatusCode() != consts.StatusNoContent {
		t.Fatalf("expected 204 for allowed OPTIONS, got %d", optAllowed.Response.StatusCode())
	}
	if got := string(optAllowed.Response.Header.Peek("Access-Control-Allow-Origin")); got != "http://localhost:5173" {
		t.Fatalf("expected Access-Control-Allow-Origin header, got %q", got)
	}
	if !optAllowed.IsAborted() {
		t.Fatal("expected preflight OPTIONS to abort")
	}

	// Disallowed preflight OPTIONS
	optBlocked := app.NewContext(0)
	optBlocked.Request.SetMethod(consts.MethodOptions)
	optBlocked.Request.Header.Set("Origin", "https://evil.example")
	mw(context.Background(), optBlocked)
	if optBlocked.Response.StatusCode() != consts.StatusForbidden {
		t.Fatalf("expected 403 for disallowed OPTIONS, got %d", optBlocked.Response.StatusCode())
	}
	if got := string(optBlocked.Response.Header.Peek("Access-Control-Allow-Origin")); got != "" {
		t.Fatalf("expected no CORS header for disallowed origin, got %q", got)
	}

	// Disallowed normal GET passes through without CORS headers
	getBlocked := app.NewContext(0)
	getBlocked.Request.SetMethod(consts.MethodGet)
	getBlocked.Request.Header.Set("Origin", "https://evil.example")
	mw(context.Background(), getBlocked)
	if getBlocked.IsAborted() {
		t.Fatal("normal GET from disallowed origin should not abort at CORS layer")
	}
	if got := string(getBlocked.Response.Header.Peek("Access-Control-Allow-Origin")); got != "" {
		t.Fatalf("expected no CORS header on GET from disallowed origin, got %q", got)
	}
}
