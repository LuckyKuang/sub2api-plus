//go:build unit

package service

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

const (
	p1MessagesCreatedFrame = `data: {"type":"response.created","response":{"id":"resp_p1","object":"response","model":"gpt-5.4","status":"in_progress","output":[]}}` + "\n\n"
	p1MessagesPartialFrame = `data: {"type":"response.output_text.delta","output_index":0,"content_index":0,"delta":"partial"}` + "\n\n"
)

func forwardP1MessagesStream(t *testing.T, cfg *config.Config, reader io.ReadCloser) (*httptest.ResponseRecorder, *gin.Context, error) {
	t.Helper()
	body := []byte(`{"model":"gpt-5.4","max_tokens":32,"messages":[{"role":"user","content":"hello"}],"stream":true}`)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	upstream := &httpUpstreamRecorder{resp: &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": []string{"text/event-stream"}},
		Body:       reader,
	}}
	svc := &OpenAIGatewayService{cfg: cfg, httpUpstream: upstream}
	_, err := svc.ForwardAsAnthropic(context.Background(), c, rawChatCompletionsTestAccount(), body, "", "")
	return recorder, c, err
}

func TestForwardAsAnthropicInterruptedAfterPartialOutputWritesOneSSEError(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, tc := range []struct {
		name      string
		tail      string
		readErr   error
		keepalive int
	}{
		{name: "eof", readErr: io.EOF},
		{name: "eof with keepalive", readErr: io.EOF, keepalive: 15},
		{name: "done without terminal", tail: "data: [DONE]\n\n", readErr: io.EOF},
		{name: "read error", readErr: io.ErrUnexpectedEOF},
		{name: "upstream canceled", readErr: context.Canceled},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg := rawChatCompletionsTestConfig()
			cfg.Gateway.StreamKeepaliveInterval = tc.keepalive
			reader := &errTailReader{data: []byte(p1MessagesCreatedFrame + p1MessagesPartialFrame + tc.tail), err: tc.readErr}
			recorder, _, err := forwardP1MessagesStream(t, cfg, reader)
			if tc.readErr == io.EOF {
				require.ErrorContains(t, err, "missing terminal event")
			} else {
				require.ErrorIs(t, err, tc.readErr)
			}
			var failoverErr *UpstreamFailoverError
			require.False(t, errors.As(err, &failoverErr), "partial output must never replay on another account")
			body := recorder.Body.String()
			require.Equal(t, 1, strings.Count(body, "event: error"), "connected client receives exactly one SSE error: %q", body)
			require.Contains(t, body, `"text":"partial"`)
			require.NotContains(t, body, "event: message_stop")
			require.Contains(t, body, "Upstream stream interrupted")
		})
	}
}

func TestForwardAsAnthropicInterruptedAfterClientCancelWritesNoError(t *testing.T) {
	gin.SetMode(gin.TestMode)
	body := []byte(`{"model":"gpt-5.4","max_tokens":32,"messages":[{"role":"user","content":"hello"}],"stream":true}`)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	writer := &cancelOnFirstWriteResponseWriter{cancel: cancel}
	c, _ := gin.CreateTestContext(writer)
	c.Request = httptest.NewRequestWithContext(ctx, http.MethodPost, "/v1/messages", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	upstream := &httpUpstreamRecorder{resp: &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": []string{"text/event-stream"}},
		Body:       &errTailReader{data: []byte(p1MessagesCreatedFrame + p1MessagesPartialFrame), err: io.ErrUnexpectedEOF},
	}}
	svc := &OpenAIGatewayService{cfg: rawChatCompletionsTestConfig(), httpUpstream: upstream}

	_, err := svc.ForwardAsAnthropic(ctx, c, rawChatCompletionsTestAccount(), body, "", "")

	require.ErrorIs(t, err, io.ErrUnexpectedEOF)
	require.ErrorIs(t, ctx.Err(), context.Canceled)
	require.Contains(t, writer.body.String(), `"text":"partial"`)
	require.NotContains(t, writer.body.String(), "event: error")
	require.Zero(t, c.GetInt(OpsUpstreamStatusCodeKey))
	events, _ := c.Get(OpsUpstreamErrorsKey)
	require.Empty(t, events)
}

func TestForwardAsAnthropicIdleAfterPartialOutputWritesOneSSEError(t *testing.T) {
	gin.SetMode(gin.TestMode)
	cfg := rawChatCompletionsTestConfig()
	cfg.Gateway.StreamDataIntervalTimeout = 1
	reader, writer := io.Pipe()
	defer func() { _ = writer.Close() }()
	go func() {
		_, _ = io.WriteString(writer, p1MessagesCreatedFrame+p1MessagesPartialFrame)
	}()

	recorder, _, err := forwardP1MessagesStream(t, cfg, reader)

	require.ErrorContains(t, err, "stream data interval timeout")
	var failoverErr *UpstreamFailoverError
	require.False(t, errors.As(err, &failoverErr))
	body := recorder.Body.String()
	require.Equal(t, 1, strings.Count(body, "event: error"), "idle interruption must be visible exactly once: %q", body)
	require.Contains(t, body, `"text":"partial"`)
	require.NotContains(t, body, "event: message_stop")
	require.Contains(t, body, "Upstream stream interrupted")
}
