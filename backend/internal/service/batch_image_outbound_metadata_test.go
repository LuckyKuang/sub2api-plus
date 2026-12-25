//go:build unit

package service

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestGeminiBatchCreateCommitsOnlyCreateRequest(t *testing.T) {
	var mu sync.Mutex
	uploadSnapshots := []*OutboundMetadata{}
	createSnapshots := []*OutboundMetadata{}
	createHeaders := []http.Header{}
	ctx, observation := beginOutboundObservation(t.Context())
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		switch {
		case strings.HasPrefix(r.URL.Path, "/upload/"):
			uploadSnapshots = append(uploadSnapshots, observation.snapshot())
			_, _ = w.Write([]byte(`{"file":{"name":"files/input","uri":"https://example.invalid/input","mimeType":"application/jsonl"}}`))
		case strings.Contains(r.URL.Path, ":batchGenerateContent"):
			createSnapshots = append(createSnapshots, observation.snapshot())
			createHeaders = append(createHeaders, r.Header.Clone())
			_, _ = w.Write([]byte(`{"name":"batches/created","state":"JOB_STATE_PENDING"}`))
		case r.URL.Path == "/v1beta/batches/created":
			_, _ = w.Write([]byte(`{"name":"batches/created","state":"JOB_STATE_PENDING"}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()

	account := &Account{ID: 1, Platform: PlatformGemini, Type: AccountTypeAPIKey, Credentials: map[string]any{"api_key": "test-key"}}
	ctx = WithAccountOutboundIdentity(ctx, account)
	client := NewGeminiBatchHTTPClient(server.URL, server.Client())
	provider := NewGeminiAPIBatchImageProvider(client)
	job := &BatchImageJob{BatchID: "batch-1", Model: "gemini-2.5-flash-image"}
	input := BatchImageInput{
		BatchID: "batch-1",
		Model:   "gemini-2.5-flash-image",
		Items:   []BatchImageInputItem{{CustomID: "item-1", Prompt: "a cat"}},
	}

	submitted, err := provider.Submit(ctx, job, account, input)
	require.NoError(t, err)
	require.Equal(t, "batches/created", submitted.ProviderJobName)
	mu.Lock()
	require.Len(t, uploadSnapshots, 1)
	require.Nil(t, uploadSnapshots[0], "the upload helper must not commit task evidence")
	require.Len(t, createSnapshots, 1)
	snapshot := createSnapshots[0]
	require.NotNil(t, snapshot)
	require.Equal(t, OutboundNative, snapshot.Transport)
	require.Equal(t, "gateway_send", snapshot.Evidence)
	require.False(t, snapshot.TierKnown)
	require.Equal(t, createHeaders[0].Get("User-Agent"), snapshot.UserAgent)
	require.Equal(t, "test-key", createHeaders[0].Get("x-goog-api-key"))
	mu.Unlock()

	statusCtx, statusObservation := beginOutboundObservation(t.Context())
	statusCtx = WithAccountOutboundIdentity(statusCtx, account)
	_, err = provider.Get(statusCtx, &BatchImageJob{ProviderJobName: batchImageStringPtr("batches/created")}, account)
	require.NoError(t, err)
	require.Nil(t, statusObservation.snapshot(), "status queries must not commit task evidence")
}
