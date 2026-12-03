//go:build unit

package middleware

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/httputil"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ingress"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ip"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestGatewayIngressDomainAuthority(t *testing.T) {
	trusted := ip.InspectTrustedProxyConfiguration(true, []string{"192.0.2.1"})
	for _, tt := range []struct {
		name, authority, peer string
		forwarded             []string
		want                  string
	}{
		{"normalize validated Host", "A.Example.:443", "192.0.2.1:1234", []string{"b.example"}, "a.example"},
		{"trusted fallback", "10.0.0.1:8080", "192.0.2.1:1234", []string{"b.example"}, "b.example"},
		{"untrusted fallback", "10.0.0.1:8080", "192.0.2.2:1234", []string{"b.example"}, ""},
		{"ambiguous proxy headers", "10.0.0.1", "192.0.2.1:1234", []string{"a.example", "b.example"}, ""},
		{"forwarded chain", "10.0.0.1", "192.0.2.1:1234", []string{"a.example,b.example"}, ""},
		{"invalid authority", "a.example:bad", "192.0.2.2:1234", nil, ""},
	} {
		t.Run(tt.name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodGet, "/", nil)
			r.Host, r.RemoteAddr = tt.authority, tt.peer
			r.Header["X-Forwarded-Host"] = tt.forwarded
			require.Equal(t, tt.want, gatewayIngressDomain(r, trusted))
		})
	}
}

func TestGatewayIngressCutsActiveStreamAndPreservesOtherRequests(t *testing.T) {
	for _, http2 := range []bool{false, true} {
		t.Run(fmt.Sprintf("http2=%t", http2), func(t *testing.T) {
			router := gin.New()
			router.Use(GatewayIngress(ip.TrustedProxyConfiguration{}, func(_ context.Context, domain string) time.Duration {
				if domain == "a.example" {
					return 350 * time.Millisecond
				}
				return 0
			}))
			streamingPeer := make(chan string, 1)
			releaseHeld := make(chan struct{})
			router.GET("/v1/held", func(c *gin.Context) {
				// Wait past context cancellation so the client genuinely tests
				// the transport cutoff, including before response headers.
				<-releaseHeld
			})
			router.GET("/v1/stream", func(c *gin.Context) {
				streamingPeer <- c.Request.RemoteAddr
				c.Header("Content-Type", "text/event-stream")
				ticker := time.NewTicker(20 * time.Millisecond)
				defer ticker.Stop()
				for {
					if _, err := c.Writer.WriteString("data: live\n\n"); err != nil {
						return
					}
					c.Writer.Flush()
					select {
					case <-ticker.C:
					case <-c.Request.Context().Done():
						return
					}
				}
			})
			router.GET("/v1/slow", func(c *gin.Context) {
				select {
				case <-time.After(475 * time.Millisecond):
					c.String(http.StatusOK, "%s %s", ingress.Domain(c.Request.Context()), c.Request.RemoteAddr)
				case <-c.Request.Context().Done():
				}
			})
			router.GET("/v1/quick", func(c *gin.Context) {
				c.String(http.StatusOK, "%s", ingress.Domain(c.Request.Context()))
			})

			srv := httptest.NewUnstartedServer(httputil.WithGatewayIngressTransport(httputil.WithWriteTimeout(router, time.Second)))
			srv.Config.ConnContext = httputil.GatewayIngressConnContext
			srv.EnableHTTP2 = http2
			if http2 {
				srv.StartTLS()
			} else {
				srv.Start()
			}
			defer srv.Close()
			defer close(releaseHeld)
			client := srv.Client()
			client.Timeout = 3 * time.Second
			request := func(host, path string) *http.Request {
				req, err := http.NewRequest(http.MethodGet, srv.URL+path, nil)
				require.NoError(t, err)
				req.Host = host
				return req
			}
			fast, err := client.Do(request("a.example", "/v1/quick"))
			require.NoError(t, err)
			data, err := io.ReadAll(fast.Body)
			require.NoError(t, err)
			fast.Body.Close()
			require.Equal(t, "a.example", string(data))

			req := request("a.example", "/v1/stream")
			if !http2 {
				req.Header.Set("Upgrade", "websocket") // This is an HTTP-only route.
			}
			resp, err := client.Do(req)
			require.NoError(t, err)
			defer resp.Body.Close()
			peer := <-streamingPeer
			other, err := client.Do(request("b.example", "/v1/slow"))
			require.NoError(t, err)
			defer other.Body.Close()
			data, err = io.ReadAll(other.Body)
			require.NoError(t, err)
			require.Contains(t, string(data), "b.example ")
			if http2 {
				require.Equal(t, "b.example "+peer, string(data))
			}
			events, err := io.ReadAll(resp.Body)
			require.Error(t, err)
			require.NotErrorIs(t, err, context.DeadlineExceeded)
			require.Contains(t, string(events), "data: live")

			held, err := client.Do(request("a.example", "/v1/held"))
			if held != nil {
				held.Body.Close()
			}
			require.Error(t, err)
			require.NotErrorIs(t, err, context.DeadlineExceeded)

			// A stalled request must disconnect before the handler sends headers.
			slow, err := client.Do(request("a.example", "/v1/slow"))
			if slow != nil {
				slow.Body.Close()
			}
			require.Error(t, err)
			require.NotErrorIs(t, err, context.DeadlineExceeded)
		})
	}
}
