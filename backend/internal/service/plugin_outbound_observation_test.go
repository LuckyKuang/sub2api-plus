//go:build unit

package service

import (
	"context"
	"net"
	"net/http"
	"strings"
	"testing"

	pluginv1 "github.com/LuckyKuang/sub2api-plus/pkg/pluginapi/v1"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/test/bufconn"
)

type outboundObservationPlugin struct {
	pluginv1.UnimplementedTransportPluginServer
	startHeaders chan http.Header
	failAfter    bool
}

func (p *outboundObservationPlugin) Forward(stream pluginv1.TransportPlugin_ForwardServer) error {
	first, err := stream.Recv()
	if err != nil {
		return err
	}
	headers := http.Header{}
	if start := first.GetStart(); start != nil {
		for key, values := range start.Headers {
			if values != nil {
				headers[key] = append([]string(nil), values.Values...)
			}
		}
	}
	p.startHeaders <- headers
	if p.failAfter {
		return context.DeadlineExceeded
	}
	for {
		frame, err := stream.Recv()
		if err != nil {
			return err
		}
		if frame.GetBodyEnd() {
			break
		}
	}
	if err := stream.Send(&pluginv1.ForwardResponse{Frame: &pluginv1.ForwardResponse_Start{Start: &pluginv1.ForwardResponseStart{StatusCode: http.StatusOK}}}); err != nil {
		return err
	}
	return stream.Send(&pluginv1.ForwardResponse{Frame: &pluginv1.ForwardResponse_End{End: &pluginv1.ForwardResponseEnd{}}})
}

func newOutboundObservationPlugin(t *testing.T, failAfter bool) *pluginRuntime {
	t.Helper()
	listener := bufconn.Listen(1024 * 1024)
	t.Cleanup(func() { _ = listener.Close() })
	server := grpc.NewServer()
	pluginv1.RegisterTransportPluginServer(server, &outboundObservationPlugin{startHeaders: make(chan http.Header, 1), failAfter: failAfter})
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(server.Stop)
	connection, err := grpc.NewClient("passthrough:///plugin-outbound-observation", grpc.WithTransportCredentials(insecure.NewCredentials()), grpc.WithContextDialer(func(ctx context.Context, _ string) (net.Conn, error) {
		return listener.DialContext(ctx)
	}))
	require.NoError(t, err)
	t.Cleanup(func() { _ = connection.Close() })
	return &pluginRuntime{api: pluginv1.NewTransportPluginClient(connection), done: make(chan struct{})}
}

func TestPluginCommitsObservationOnlyWhenStartIsSent(t *testing.T) {
	account := &Account{ID: 91, Platform: PlatformOpenAI, Type: AccountTypeAPIKey}
	for _, tc := range []struct {
		name       string
		prepare    bool
		cancel     bool
		failAfter  bool
		wantCommit bool
	}{
		{name: "candidate commits at Start send", prepare: true, wantCommit: true},
		{name: "no candidate never commits", prepare: false, wantCommit: false},
		{name: "local failure before Start does not commit", prepare: true, cancel: true, wantCommit: false},
		{name: "post-Start error keeps gateway snapshot", prepare: true, failAfter: true, wantCommit: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			runtime := newOutboundObservationPlugin(t, tc.failAfter)
			ctx, observation := beginOutboundObservation(t.Context())
			ctx = WithOutboundIdentityScope(ctx, nil)
			ctx = WithAccountOutboundIdentity(ctx, account)
			req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://chatgpt.com/backend-api/codex/responses", strings.NewReader(`{"model":"gpt-5"}`))
			require.NoError(t, err)
			req.Header.Set("User-Agent", "codex_cli_rs/0.180.0 (Ubuntu 24.04; x86_64) xterm-256color")
			if tc.prepare {
				req = prepareAccountOutboundRequest(req, account)
			}
			if tc.cancel {
				canceled, cancel := context.WithCancel(req.Context())
				cancel()
				req = req.WithContext(canceled)
			}
			require.True(t, runtime.beginRequest())
			response, roundTripErr := runtime.roundTrip(req.Context(), req, "", account)
			if response != nil && response.Body != nil {
				_ = response.Body.Close()
			}
			runtime.finishRequest()
			if tc.failAfter {
				require.Error(t, roundTripErr)
			} else if !tc.cancel {
				require.NoError(t, roundTripErr)
			}
			snapshot := observation.snapshot()
			if !tc.wantCommit {
				require.Nil(t, snapshot)
				return
			}
			require.NotNil(t, snapshot)
			require.Equal(t, OutboundNative, snapshot.Transport)
			require.Equal(t, "gateway_send", snapshot.Evidence)
			require.Equal(t, "codex_cli_rs/0.180.0 (Ubuntu 24.04; x86_64) xterm-256color", snapshot.UserAgent)
		})
	}
}
