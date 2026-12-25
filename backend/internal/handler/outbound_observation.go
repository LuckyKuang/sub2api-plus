package handler

import (
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/gin-gonic/gin"
)

// beginGatewayOutboundObservation establishes the request-scoped dispatch
// observation before forwarding. Creating an empty scope has no side effects,
// so ingress authentication and security-audit ordering stay unchanged.
func beginGatewayOutboundObservation(c *gin.Context) {
	if c == nil || c.Request == nil {
		return
	}
	c.Request = c.Request.WithContext(service.WithOutboundObservation(c.Request.Context(), c))
}
