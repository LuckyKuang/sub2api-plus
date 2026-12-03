package handler

import (
	"context"
	"sync"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ingress"
	coderws "github.com/coder/websocket"
	"go.uber.org/zap"
)

type openAIWSIngressDeadline struct {
	mu       sync.Mutex
	ctx      context.Context
	cancel   context.CancelCauseFunc
	timeout  time.Duration
	abort    func()
	turn     int
	stopTurn func()
}

func newOpenAIWSIngressDeadline(ctx context.Context, conn *coderws.Conn, log *zap.Logger) (context.Context, *openAIWSIngressDeadline) {
	timeout := ingress.Timeout(ctx)
	if timeout <= 0 {
		return ctx, nil
	}
	ctx, cancel := context.WithCancelCause(ctx)
	return ctx, &openAIWSIngressDeadline{
		ctx: ctx, cancel: cancel, timeout: timeout,
		abort: func() {
			cancel(ingress.ErrDeadline)
			_ = conn.CloseNow()
			log.Warn("gateway.ingress_domain_timeout",
				zap.String("domain", ingress.Domain(ctx)),
				zap.Duration("timeout", timeout))
		},
	}
}

func (d *openAIWSIngressDeadline) start(turn int, startedAt time.Time) {
	if d == nil {
		return
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.stopTurn != nil {
		if d.turn == turn {
			return
		}
		// Ingress modes serialize response.create. The next accepted turn
		// may race the previous terminal notification in passthrough mode.
		d.stopTurn()
	}
	d.turn = turn
	_, d.stopTurn = ingress.ArmDeadline(d.ctx, startedAt.Add(d.timeout), d.abort)
}

func (d *openAIWSIngressDeadline) finish(turn int) {
	if d == nil {
		return
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.turn == turn && d.stopTurn != nil {
		d.stopTurn()
		d.stopTurn = nil
	}
}

func (d *openAIWSIngressDeadline) retry() {
	if d != nil {
		d.mu.Lock()
		// A new upstream attempt numbers the same pending turn from one.
		d.turn = 1
		d.mu.Unlock()
	}
}

func (d *openAIWSIngressDeadline) close() {
	if d == nil {
		return
	}
	d.cancel(nil)
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.stopTurn != nil {
		d.stopTurn()
	}
}
