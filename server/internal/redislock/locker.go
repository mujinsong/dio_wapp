package redislock

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"sync/atomic"
	"time"

	"github.com/redis/go-redis/v9"
)

const (
	retryInterval        = 25 * time.Millisecond
	circuitBreakerWindow = 5 * time.Second
)

var ErrUnavailable = errors.New("redis temporarily unavailable")

var unlockScript = redis.NewScript(`
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`)

var rateLimitScript = redis.NewScript(`
local count = redis.call("INCR", KEYS[1])
if count == 1 or redis.call("PTTL", KEYS[1]) < 0 then
  redis.call("PEXPIRE", KEYS[1], ARGV[2])
end
if count <= tonumber(ARGV[1]) then
  return 1
end
return 0
`)

type Locker struct {
	client    *redis.Client
	openUntil atomic.Int64
}

func New(addr string, password string, db int) *Locker {
	return &Locker{client: redis.NewClient(&redis.Options{
		Addr:         addr,
		Password:     password,
		DB:           db,
		MaxRetries:   1,
		DialTimeout:  500 * time.Millisecond,
		ReadTimeout:  500 * time.Millisecond,
		WriteTimeout: 500 * time.Millisecond,
	})}
}

func (l *Locker) Ping(ctx context.Context) error {
	err := l.client.Ping(ctx).Err()
	if err == nil {
		l.recordSuccess()
	}
	return err
}

func (l *Locker) Close() error {
	return l.client.Close()
}

func (l *Locker) AllowRate(ctx context.Context, key string, limit int, window time.Duration) (bool, error) {
	if l.circuitOpen() {
		return false, ErrUnavailable
	}
	if err := ctx.Err(); err != nil {
		return false, err
	}
	result, err := rateLimitScript.Run(ctx, l.client, []string{key}, limit, window.Milliseconds()).Int64()
	if err != nil {
		l.recordResult(err)
		return false, err
	}
	l.recordSuccess()
	return result == 1, nil
}

func (l *Locker) Acquire(ctx context.Context, key string, ttl time.Duration, wait time.Duration) (func(context.Context) error, bool, error) {
	if l.circuitOpen() {
		return nil, false, ErrUnavailable
	}
	token, err := lockToken()
	if err != nil {
		return nil, false, err
	}
	deadline := time.Now().Add(wait)

	for {
		if l.circuitOpen() {
			return nil, false, ErrUnavailable
		}
		if err := ctx.Err(); err != nil {
			return nil, false, err
		}
		acquired, err := l.client.SetNX(ctx, key, token, ttl).Result()
		if err != nil {
			l.recordResult(err)
			return nil, false, err
		}
		l.recordSuccess()
		if acquired {
			release := func(releaseCtx context.Context) error {
				return unlockScript.Run(releaseCtx, l.client, []string{key}, token).Err()
			}
			return release, true, nil
		}
		if wait <= 0 || time.Now().After(deadline) {
			return nil, false, nil
		}

		remaining := time.Until(deadline)
		delay := retryInterval
		if remaining < delay {
			delay = remaining
		}
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil, false, ctx.Err()
		case <-timer.C:
		}
	}
}

func (l *Locker) circuitOpen() bool {
	until := l.openUntil.Load()
	return until > 0 && time.Now().UnixNano() < until
}

func (l *Locker) recordSuccess() {
	if l.openUntil.Load() != 0 {
		l.openUntil.Store(0)
	}
}

func (l *Locker) recordResult(err error) {
	if err == nil || errors.Is(err, redis.Nil) {
		l.recordSuccess()
		return
	}
	if errors.Is(err, context.Canceled) {
		return
	}
	l.openUntil.Store(time.Now().Add(circuitBreakerWindow).UnixNano())
}

func lockToken() (string, error) {
	bytes := make([]byte, 16)
	if _, err := rand.Read(bytes); err != nil {
		return "", err
	}
	return hex.EncodeToString(bytes), nil
}
