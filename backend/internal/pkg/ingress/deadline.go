package ingress

import (
	"context"
	"errors"
	"time"
)

var ErrDeadline = errors.New("gateway ingress domain timeout")

type timeoutKey struct{}
type deadlineContextKey struct{}

func WithTimeout(ctx context.Context, timeout time.Duration) context.Context {
	return context.WithValue(ctx, timeoutKey{}, timeout)
}

func Timeout(ctx context.Context) time.Duration {
	timeout, _ := ctx.Value(timeoutKey{}).(time.Duration)
	return timeout
}

// TimedOut retains the cause when a caller detaches work for usage settlement.
func TimedOut(ctx context.Context) bool {
	if ctx == nil {
		return false
	}
	if errors.Is(context.Cause(ctx), ErrDeadline) {
		return true
	}
	deadlineCtx, _ := ctx.Value(deadlineContextKey{}).(context.Context)
	return deadlineCtx != nil && errors.Is(context.Cause(deadlineCtx), ErrDeadline)
}

// ArmDeadline cancels the request and aborts its transport at the absolute
// deadline. Stop waits for an in-flight abort before the caller can reuse it.
func ArmDeadline(parent context.Context, deadline time.Time, abort func()) (context.Context, func()) {
	ctx, cancel := context.WithCancelCause(parent)
	expire := func() {
		cancel(ErrDeadline)
		if context.Cause(ctx) == ErrDeadline {
			abort()
		}
	}
	remaining := time.Until(deadline)
	if remaining <= 0 {
		expire()
		return context.WithValue(ctx, deadlineContextKey{}, ctx), func() {}
	}
	aborted := make(chan struct{})
	timer := time.AfterFunc(remaining, func() {
		defer close(aborted)
		expire()
	})
	return context.WithValue(ctx, deadlineContextKey{}, ctx), func() {
		if !timer.Stop() {
			<-aborted
		}
		cancel(nil)
	}
}
