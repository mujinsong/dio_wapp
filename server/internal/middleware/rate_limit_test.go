package middleware

import (
	"context"
	"errors"
	"testing"
	"time"

	"dio_wapp/server/internal/service"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

type rateStoreStub struct {
	allowed bool
	err     error
	key     string
	limit   int
	window  time.Duration
}

func (s *rateStoreStub) AllowRate(_ context.Context, key string, limit int, window time.Duration) (bool, error) {
	s.key = key
	s.limit = limit
	s.window = window
	return s.allowed, s.err
}

func TestFixedWindowLimiterResetsAndBoundsEntries(t *testing.T) {
	limiter := NewFixedWindowLimiter(2, time.Minute, 2)
	now := time.Now()
	if !limiter.allow("user-1", now) || !limiter.allow("user-1", now) {
		t.Fatal("expected requests inside the limit to pass")
	}
	if limiter.allow("user-1", now) {
		t.Fatal("expected request over the limit to be rejected")
	}
	if !limiter.allow("user-2", now.Add(5*time.Second)) {
		t.Fatal("expected second key to pass")
	}
	if !limiter.allow("user-3", now.Add(10*time.Second)) {
		t.Fatal("expected oldest entry to be evicted instead of locking out new keys")
	}
	if len(limiter.entries) > 2 {
		t.Fatalf("expected entries to stay bounded at maxEntries=2, got %d", len(limiter.entries))
	}
	if _, stillHasOldest := limiter.entries["user-1"]; stillHasOldest {
		t.Fatal("expected earliest-expiring key user-1 to be evicted")
	}
	if !limiter.allow("user-1", now.Add(time.Minute)) {
		t.Fatal("expected expired window to reset")
	}
	if !limiter.allow("user-3", now.Add(2*time.Minute)) {
		t.Fatal("expected expired entries to be cleaned")
	}
}

func TestNormalizeRateIPKeyNormalizesIPv6To64(t *testing.T) {
	a := normalizeRateIPKey("2001:db8:abcd:0012::1")
	b := normalizeRateIPKey("2001:db8:abcd:0012:ffff:ffff:ffff:ffff")
	if a != b || a != "2001:db8:abcd:12::/64" {
		t.Fatalf("expected IPv6 addresses in same /64 to share key, got %q and %q", a, b)
	}
	if got := normalizeRateIPKey("::ffff:203.0.113.5"); got != "203.0.113.5" {
		t.Fatalf("expected IPv4-mapped IPv6 to normalize to IPv4, got %q", got)
	}
	if got := normalizeRateIPKey(""); got != "unknown" {
		t.Fatalf("expected empty IP to map to unknown, got %q", got)
	}
}

func TestParseJWTAndRateLimitStopBeforeDownstreamAuthCheck(t *testing.T) {
	jwtManager := service.NewJWTManager("01234567890123456789012345678901", time.Hour)
	token, err := jwtManager.Sign(77)
	if err != nil {
		t.Fatalf("generate jwt: %v", err)
	}
	limiter := NewFixedWindowLimiter(1, time.Minute, 10)
	downstreamCalls := 0
	runOnce := func() int {
		rc := app.NewContext(0)
		rc.Request.Header.Set("Authorization", "Bearer "+token)
		rc.SetHandlers([]app.HandlerFunc{
			ParseJWT(jwtManager),
			limiter.ByUser(),
			func(ctx context.Context, c *app.RequestContext) {
				downstreamCalls++
				c.SetStatusCode(consts.StatusOK)
			},
		})
		rc.Next(context.Background())
		return rc.Response.StatusCode()
	}

	if status := runOnce(); status != consts.StatusOK {
		t.Fatalf("expected first request 200, got %d", status)
	}
	if status := runOnce(); status != consts.StatusTooManyRequests {
		t.Fatalf("expected second request 429, got %d", status)
	}
	if downstreamCalls != 1 {
		t.Fatalf("expected rate-limited request to skip downstream user check, got %d calls", downstreamCalls)
	}
}

func TestDistributedLimiterUsesSharedStore(t *testing.T) {
	store := &rateStoreStub{allowed: false}
	limiter := NewDistributedFixedWindowLimiter(7, 2*time.Minute, 10, "dio:rate:test", store)
	if limiter.allowRequest(context.Background(), "user-42", time.Now()) {
		t.Fatal("expected distributed store rejection")
	}
	if store.key != "dio:rate:test:user-42" || store.limit != 7 || store.window != 2*time.Minute {
		t.Fatalf("unexpected distributed request: %+v", store)
	}
}

func TestDistributedLimiterFallsBackLocally(t *testing.T) {
	store := &rateStoreStub{err: errors.New("redis unavailable")}
	limiter := NewDistributedFixedWindowLimiter(1, time.Minute, 10, "dio:rate:test", store)
	now := time.Now()
	if !limiter.allowRequest(context.Background(), "user-42", now) {
		t.Fatal("expected first fallback request to pass")
	}
	if limiter.allowRequest(context.Background(), "user-42", now) {
		t.Fatal("expected local fallback limit to apply")
	}
}
