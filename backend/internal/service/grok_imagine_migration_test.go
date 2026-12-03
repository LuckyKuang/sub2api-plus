//go:build unit || !integration

package service

import (
	"bytes"
	"context"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestForwardGrokImaginePublicMigration(t *testing.T) {
	// Legacy requests migrate only at the public API boundary. Explicit Image 2.0
	// and saved mappings keep their meaning. A failing request or a response from
	// a custom origin cannot produce provider-native billing evidence.
	for _, tt := range []struct {
		name, base, path, body, mapping, wantModel, wantQuality, ticks, responseHost string
		endpoint                                                                     GrokMediaEndpoint
		status                                                                       int
		wantCost                                                                     float64
		oauth                                                                        bool
	}{
		{
			name: "legacy generation billed from receipt", base: "https://api.x.ai/v1",
			path: "/images/generations", endpoint: GrokMediaEndpointImagesGenerations,
			body:      `{"model":"grok-imagine","prompt":"cat","resolution":"2k","quality":"medium"}`,
			wantModel: "grok-imagine-image-2.0", wantQuality: "low", ticks: "600000000", wantCost: 0.06,
		},
		{
			name: "regional legacy edit falls back when receipt is malformed", base: "https://us-east-1.api.x.ai/v1",
			path: "/images/edits", endpoint: GrokMediaEndpointImagesEdits,
			body:      `{"model":"grok-imagine-image-quality","prompt":"edit","resolution":"1.5k","images":[{"url":"https://example.test/a.png"},{"url":"https://example.test/b.png"}]}`,
			wantModel: "grok-imagine-image-2.0", wantQuality: "low", ticks: "4.5", wantCost: 0.07,
		},
		{
			name: "native empty quality uses auto generation", base: "https://api.x.ai/v1",
			path: "/images/generations", endpoint: GrokMediaEndpointImagesGenerations,
			body:      `{"model":"grok-imagine-image-2.0","prompt":"cat"}`,
			wantModel: "grok-imagine-image-2.0", ticks: "-7", wantCost: 0.04,
		},
		{
			name: "OAuth media uses public API and migrates legacy Pro", base: "https://api.x.ai/v1", oauth: true,
			path: "/images/generations", endpoint: GrokMediaEndpointImagesGenerations,
			body:      `{"model":"grok-imagine-image-pro","prompt":"cat"}`,
			wantModel: "grok-imagine-image-2.0", wantQuality: "low", ticks: "400000000", wantCost: 0.04,
		},
		{
			name: "native auto edit falls back to medium plus input", base: "https://api.x.ai/v1",
			path: "/images/edits", endpoint: GrokMediaEndpointImagesEdits,
			body:      `{"model":"grok-imagine-image-2.0","prompt":"edit","quality":"auto","image":{"url":"https://example.test/a.png"}}`,
			wantModel: "grok-imagine-image-2.0", wantQuality: "auto", ticks: "null", wantCost: 0.07,
		},
		{
			name: "explicit account mapping wins", base: "https://api.x.ai/v1",
			path: "/images/generations", endpoint: GrokMediaEndpointImagesGenerations,
			body: `{"model":"grok-imagine","prompt":"cat"}`, mapping: "grok-imagine-image",
			wantModel: "grok-imagine-image", ticks: "600000000",
		},
		{
			name: "custom destination keeps legacy wire contract", base: "https://api.x.ai.example.test/v1",
			path: "/images/generations", endpoint: GrokMediaEndpointImagesGenerations,
			body:      `{"model":"grok-imagine","prompt":"cat"}`,
			wantModel: "grok-imagine-image-quality", ticks: "600000000",
		},
		{
			name: "redirect from public API cannot supply cost from a custom host", base: "https://api.x.ai/v1",
			path: "/images/generations", endpoint: GrokMediaEndpointImagesGenerations,
			body:      `{"model":"grok-imagine","prompt":"cat"}`,
			wantModel: "grok-imagine-image-2.0", wantQuality: "low", ticks: "600000000",
			responseHost: "https://example.test",
		},
		{
			name: "provider error yields no usage", base: "https://api.x.ai/v1",
			path: "/images/generations", endpoint: GrokMediaEndpointImagesGenerations,
			body: `{"model":"grok-imagine","prompt":"cat"}`, status: http.StatusBadRequest,
			wantModel: "grok-imagine-image-2.0", wantQuality: "low", ticks: "600000000",
		},
	} {
		t.Run(tt.name, func(t *testing.T) {
			gin.SetMode(gin.TestMode)
			recorder := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(recorder)
			c.Request = httptest.NewRequest(http.MethodPost, "/v1"+tt.path, strings.NewReader(tt.body))
			account := &Account{ID: 61, Platform: PlatformGrok, Type: AccountTypeAPIKey, Concurrency: 1,
				Credentials: map[string]any{"api_key": "fixture", "base_url": tt.base}}
			if tt.oauth {
				account.Type = AccountTypeOAuth
				account.Status = StatusActive
				account.Schedulable = true
				account.Credentials = map[string]any{
					"access_token": "fixture", "refresh_token": "fixture-refresh",
					"base_url":   "https://cli-chat-proxy.grok.com/v1",
					"expires_at": time.Now().Add(2 * time.Hour).UTC().Format(time.RFC3339),
				}
			}
			if tt.mapping != "" {
				account.Credentials["model_mapping"] = map[string]any{"grok-imagine-image-quality": tt.mapping}
			}
			status := tt.status
			if status == 0 {
				status = http.StatusOK
			}
			response := &http.Response{StatusCode: status,
				Body: io.NopCloser(strings.NewReader(`{"data":[{"url":"https://example.test/out.png"}],"usage":{"cost_in_usd_ticks":` + tt.ticks + `}}`))}
			if tt.responseHost != "" {
				response.Request = httptest.NewRequest(http.MethodPost, tt.responseHost+tt.path, nil)
			}
			upstream := &httpUpstreamRecorder{resp: response}
			svc := &OpenAIGatewayService{httpUpstream: upstream, grokTokenProvider: NewGrokTokenProvider(nil, nil)}
			result, err := svc.ForwardGrokMedia(c.Request.Context(), c, account, tt.endpoint, "", []byte(tt.body), "application/json")
			require.NotNil(t, upstream.lastReq, "request was never sent: %v", err)
			require.Equal(t, tt.base+tt.path, upstream.lastReq.URL.String())
			require.Equal(t, "Bearer fixture", upstream.lastReq.Header.Get("Authorization"))
			require.Empty(t, upstream.lastReq.Header.Get("X-XAI-Token-Auth"))
			require.Equal(t, tt.wantModel, gjson.GetBytes(upstream.lastBody, "model").String())
			require.Equal(t, tt.wantQuality, gjson.GetBytes(upstream.lastBody, "quality").String())
			if tt.status != 0 {
				require.Error(t, err)
				require.Nil(t, result)
				return
			}
			require.NoError(t, err)
			require.Equal(t, tt.wantModel, result.UpstreamModel)
			require.Equal(t, 1, result.ImageCount)
			if tt.wantCost == 0 {
				require.Nil(t, result.grokImagineCost)
				return
			}
			require.NotNil(t, result.grokImagineCost)
			require.InDelta(t, tt.wantCost, *result.grokImagineCost, 1e-10)
		})
	}
}

func TestGrokImagineMultipartQualityAndBillingOverrides(t *testing.T) {
	// Keep explicit multipart quality. Provider price is used only when there
	// is no configured group or channel override, and keeps the image rate.
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	require.NoError(t, writer.WriteField("model", "grok-imagine-image-2.0"))
	require.NoError(t, writer.WriteField("quality", "medium"))
	require.NoError(t, writer.WriteField("image_url", "https://example.test/a.png"))
	require.NoError(t, writer.Close())
	out, contentType, err := prepareGrokMediaForwardBody(GrokMediaEndpointImagesEdits, body.Bytes(), writer.FormDataContentType())
	require.NoError(t, err)
	require.Equal(t, "application/json", contentType)
	require.Equal(t, "medium", gjson.GetBytes(out, "quality").String())

	svc := &OpenAIGatewayService{billingService: newTestBillingService()}
	const model = "grok-imagine-image-2.0"
	providerPrice, groupPrice := 0.04, 0.09
	result := &OpenAIForwardResult{ImageEndpoint: true, ImageCount: 1, ImageSize: "1K", grokImagineCost: &providerPrice}
	ctx := context.Background()
	groupID := int64(77)
	key := &APIKey{GroupID: &groupID, Group: &Group{ID: groupID}}
	cost := svc.calculateOpenAIImageCost(ctx, model, key, result, 2)
	require.InDelta(t, 0.04, cost.TotalCost, 1e-10)
	require.InDelta(t, 0.08, cost.ActualCost, 1e-10)
	svc.resolver = newOpenAIImageChannelPricingResolverForTest(t, 77, model, 0.11)
	cost = svc.calculateOpenAIImageCost(ctx, model, key, result, 2)
	require.InDelta(t, 0.11, cost.TotalCost, 1e-10)
	key.Group.ImagePrice1K = &groupPrice
	cost = svc.calculateOpenAIImageCost(ctx, model, key, result, 2)
	require.InDelta(t, 0.09, cost.TotalCost, 1e-10)
}
