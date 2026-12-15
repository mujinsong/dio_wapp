package redislock

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"testing"
	"time"
)

func TestLockerAllowRateAndAcquireWithRedis(t *testing.T) {
	addr := os.Getenv("TEST_REDIS_ADDR")
	if addr == "" {
		t.Skip("set TEST_REDIS_ADDR to run Redis integration tests")
	}
	locker := New(addr, os.Getenv("TEST_REDIS_PASSWORD"), 0)
	defer locker.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := locker.Ping(ctx); err != nil {
		t.Fatalf("ping redis: %v", err)
	}

	rateKey := fmt.Sprintf("dio:test:rate:%d", time.Now().UnixNano())
	for i := 0; i < 2; i++ {
		allowed, err := locker.AllowRate(ctx, rateKey, 2, 5*time.Second)
		if err != nil {
			t.Fatalf("allow rate attempt %d returned error: %v", i+1, err)
		}
		if !allowed {
			t.Fatalf("allow rate attempt %d was unexpectedly rejected", i+1)
		}
	}
	allowed, err := locker.AllowRate(ctx, rateKey, 2, 5*time.Second)
	if err != nil {
		t.Fatalf("rate limit rejection must not return error (got %v)", err)
	}
	if allowed {
		t.Fatal("expected request over rate limit to be rejected")
	}

	lockKey := fmt.Sprintf("dio:test:lock:%d", time.Now().UnixNano())
	release, acquired, err := locker.Acquire(ctx, lockKey, 2*time.Second, 50*time.Millisecond)
	if err != nil || !acquired {
		t.Fatalf("acquire initial lock: acquired=%v err=%v", acquired, err)
	}
	_, secondAcquired, err := locker.Acquire(ctx, lockKey, 2*time.Second, 50*time.Millisecond)
	if err != nil || secondAcquired {
		t.Fatalf("expected busy lock contention, acquired=%v err=%v", secondAcquired, err)
	}
	if err := release(ctx); err != nil {
		t.Fatalf("release lock: %v", err)
	}
	release2, reacquired, err := locker.Acquire(ctx, lockKey, 2*time.Second, 50*time.Millisecond)
	if err != nil || !reacquired {
		t.Fatalf("reacquire after release: acquired=%v err=%v", reacquired, err)
	}
	_ = release2(ctx)
}

func TestLockerCircuitBreakerFastFailsWhenRedisUnavailable(t *testing.T) {
	addr := "127.0.0.1:1"
	if ln, err := net.Listen("tcp", "127.0.0.1:0"); err == nil {
		addr = ln.Addr().String()
		_ = ln.Close()
	}
	locker := New(addr, "", 0)
	defer locker.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Pre-canceled caller context must not poison the Redis circuit breaker.
	canceledCtx, cancelNow := context.WithCancel(context.Background())
	cancelNow()
	if _, err := locker.AllowRate(canceledCtx, "rate:cb", 10, time.Minute); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled on canceled ctx, got %v", err)
	}

	// First live failure opens the 5s circuit breaker.
	if _, err := locker.AllowRate(ctx, "rate:cb", 10, time.Minute); err == nil {
		t.Fatal("expected initial call to closed port to fail")
	}

	start := time.Now()
	_, err := locker.AllowRate(ctx, "rate:cb", 10, time.Minute)
	elapsed := time.Since(start)
	if !errors.Is(err, ErrUnavailable) {
		t.Fatalf("expected ErrUnavailable from open breaker on AllowRate, got %v", err)
	}
	if elapsed >= 50*time.Millisecond {
		t.Fatalf("expected fast-fail <50ms from AllowRate, took %v", elapsed)
	}

	start = time.Now()
	_, _, err = locker.Acquire(ctx, "lock:cb", time.Second, 200*time.Millisecond)
	elapsed = time.Since(start)
	if !errors.Is(err, ErrUnavailable) {
		t.Fatalf("expected ErrUnavailable from open breaker on Acquire, got %v", err)
	}
	if elapsed >= 50*time.Millisecond {
		t.Fatalf("expected fast-fail <50ms from Acquire, took %v", elapsed)
	}
}
