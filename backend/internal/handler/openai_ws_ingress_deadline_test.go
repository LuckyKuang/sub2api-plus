//go:build unit

package handler

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ingress"
	coderws "github.com/coder/websocket"
	"github.com/stretchr/testify/require"
	"go.uber.org/zap"
)

func TestOpenAIWSIngressDeadlineAppliesPerTurn(t *testing.T) {
	const timeout = 250 * time.Millisecond
	handlerCtx := make(chan error, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := coderws.Accept(w, r, nil)
		if err != nil {
			handlerCtx <- err
			return
		}
		defer conn.CloseNow()
		ctx, deadlines := newOpenAIWSIngressDeadline(ingress.WithTimeout(r.Context(), timeout), conn, zap.NewNop())
		defer deadlines.close()
		if _, _, err = conn.Read(ctx); err != nil {
			handlerCtx <- err
			return
		}
		deadlines.start(1, time.Now())
		err = conn.Write(ctx, coderws.MessageText, []byte(`{"type":"response.completed"}`))
		deadlines.finish(1)
		if err != nil {
			handlerCtx <- err
			return
		}
		if _, _, err = conn.Read(ctx); err != nil {
			handlerCtx <- err
			return
		}
		deadlines.start(2, time.Now())
		deadlines.retry()
		<-ctx.Done()
		handlerCtx <- context.Cause(ctx)
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	conn, _, err := coderws.Dial(ctx, "ws"+strings.TrimPrefix(server.URL, "http"), nil)
	require.NoError(t, err)
	defer conn.CloseNow()
	create := []byte(`{"type":"response.create"}`)
	require.NoError(t, conn.Write(ctx, coderws.MessageText, create))
	_, data, err := conn.Read(ctx)
	require.NoError(t, err)
	require.JSONEq(t, `{"type":"response.completed"}`, string(data))
	time.Sleep(timeout + 40*time.Millisecond)
	require.NoError(t, conn.Write(ctx, coderws.MessageText, create))
	_, _, err = conn.Read(ctx)
	require.Error(t, err)
	require.False(t, errors.Is(err, context.DeadlineExceeded))
	require.ErrorIs(t, <-handlerCtx, ingress.ErrDeadline)
}
