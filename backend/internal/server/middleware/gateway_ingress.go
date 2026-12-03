package middleware

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ctxkey"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/httputil"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ingress"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ip"
	"github.com/gin-gonic/gin"
)

func GatewayIngress(trusted ip.TrustedProxyConfiguration, lookup func(context.Context, string) time.Duration) gin.HandlerFunc {
	return func(c *gin.Context) {
		domain := gatewayIngressDomain(c.Request, trusted)
		ctx := ingress.WithDomain(c.Request.Context(), domain)
		c.Request = c.Request.WithContext(ctx)
		timeout := lookup(ctx, domain)
		if timeout <= 0 {
			c.Next()
			return
		}
		if gatewayIngressUsesTurnDeadline(c) {
			c.Request = c.Request.WithContext(ingress.WithTimeout(ctx, timeout))
			c.Next()
			return
		}
		started, abort := httputil.GatewayIngressTransport(ctx)
		requestID, _ := ctx.Value(ctxkey.ClientRequestID).(string)
		path := c.FullPath()
		ctx, stop := ingress.ArmDeadline(ctx, started.Add(timeout), func() {
			abort()
			slog.Info("gateway.ingress_domain_timeout", "reason", "ingress_domain_timeout",
				"request_id", requestID, "endpoint", path, "domain", domain, "timeout", timeout)
		})
		defer stop()
		c.Request = c.Request.WithContext(ctx)
		if ctx.Err() != nil {
			c.Abort()
			return
		}
		c.Next()
	}
}

func gatewayIngressUsesTurnDeadline(c *gin.Context) bool {
	if c.Request.Method != http.MethodGet || !strings.EqualFold(c.Request.Header.Get("Upgrade"), "websocket") {
		return false
	}
	switch c.FullPath() {
	case "/v1/responses", "/responses", "/backend-api/codex/responses":
		return true
	default:
		return false
	}
}

func gatewayIngressDomain(r *http.Request, trusted ip.TrustedProxyConfiguration) string {
	if domain := ingress.DomainFromAuthority(r.Host); domain != "" {
		return domain
	}
	forwarded := r.Header.Values("X-Forwarded-Host")
	if len(forwarded) == 1 && trusted.DirectPeerTrusted(r.RemoteAddr) {
		return ingress.DomainFromAuthority(forwarded[0])
	}
	return ""
}
