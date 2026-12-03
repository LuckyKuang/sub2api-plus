package httputil

import (
	"context"
	"net"
	"net/http"
	"time"
)

type ingressConnKey struct{}
type ingressTransportKey struct{}

type ingressTransport struct {
	started time.Time
	abort   func()
}

func GatewayIngressConnContext(ctx context.Context, conn net.Conn) context.Context {
	return context.WithValue(ctx, ingressConnKey{}, conn)
}

// WithGatewayIngressTransport runs below response writer decorators. An
// HTTP/1.x deadline closes its socket even between writes. HTTP/2 deadlines
// are scoped to one stream and wake a stalled body read and response write.
func WithGatewayIngressTransport(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		transport := ingressTransport{started: time.Now()}
		if conn, ok := ctx.Value(ingressConnKey{}).(net.Conn); ok && r.ProtoMajor == 1 {
			transport.abort = func() { _ = conn.Close() }
		} else {
			controller := http.NewResponseController(w)
			transport.abort = func() {
				now := time.Now()
				_ = controller.SetWriteDeadline(now)
				_ = controller.SetReadDeadline(now)
			}
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(ctx, ingressTransportKey{}, transport)))
	})
}

func GatewayIngressTransport(ctx context.Context) (time.Time, func()) {
	transport, ok := ctx.Value(ingressTransportKey{}).(ingressTransport)
	if !ok {
		return time.Now(), func() {}
	}
	return transport.started, transport.abort
}
