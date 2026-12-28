//go:build unit || !integration

package dto

import (
	"encoding/json"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/stretchr/testify/require"
)

// docs/USAGE_TIMING.md: both reader APIs expose independent nullable bytes;
// zero is observed and strict token time must never fill historical gaps.
func TestUsageLogFromService_FirstByteIndependentForUserAndAdmin(t *testing.T) {
	zero, observed, token := 0, 125, 2500
	for _, firstByte := range []*int{nil, &zero, &observed} {
		log := &service.UsageLog{FirstByteMs: firstByte, FirstTokenMs: &token, TimingVersion: 1}
		for _, result := range []any{UsageLogFromService(log), UsageLogFromServiceAdmin(log)} {
			raw, err := json.Marshal(result)
			require.NoError(t, err)
			var body map[string]any
			require.NoError(t, json.Unmarshal(raw, &body))
			value, present := body["first_byte_ms"]
			require.True(t, present)
			if firstByte == nil {
				require.Nil(t, value)
			} else {
				require.Equal(t, float64(*firstByte), value)
			}
			require.Equal(t, float64(2500), body["first_token_ms"])
		}
	}
}

func TestUsageLogFromService_IncludesOpenAIWSMode(t *testing.T) {
	t.Parallel()

	wsLog := &service.UsageLog{
		RequestID:    "req_1",
		Model:        "gpt-5.3-codex",
		OpenAIWSMode: true,
	}
	httpLog := &service.UsageLog{
		RequestID:    "resp_1",
		Model:        "gpt-5.3-codex",
		OpenAIWSMode: false,
	}

	require.True(t, UsageLogFromService(wsLog).OpenAIWSMode)
	require.False(t, UsageLogFromService(httpLog).OpenAIWSMode)
	require.True(t, UsageLogFromServiceAdmin(wsLog).OpenAIWSMode)
	require.False(t, UsageLogFromServiceAdmin(httpLog).OpenAIWSMode)
}

func TestUsageLogFromService_NormalizesMissingCompletionMetadata(t *testing.T) {
	log := &service.UsageLog{}

	userDTO := UsageLogFromService(log)
	adminDTO := UsageLogFromServiceAdmin(log)

	require.Equal(t, service.UsageCompletionUnknown, userDTO.CompletionStatus)
	require.Equal(t, service.UsageSourceUnknown, userDTO.UsageSource)
	require.Equal(t, service.UsageCompletionUnknown, adminDTO.CompletionStatus)
	require.Equal(t, service.UsageSourceUnknown, adminDTO.UsageSource)
}

func TestUsageLogFromService_PreservesNativeCompactionAndStream(t *testing.T) {
	t.Parallel()

	log := &service.UsageLog{
		RequestID:          "resp_compaction",
		Model:              "gpt-5.6-sol",
		RequestType:        service.RequestTypeStream,
		Stream:             true,
		NativeCompactionV2: true,
	}

	userDTO := UsageLogFromService(log)
	adminDTO := UsageLogFromServiceAdmin(log)
	require.Equal(t, "stream", userDTO.RequestType)
	require.True(t, userDTO.Stream)
	require.True(t, userDTO.NativeCompactionV2)
	require.Equal(t, "stream", adminDTO.RequestType)
	require.True(t, adminDTO.Stream)
	require.True(t, adminDTO.NativeCompactionV2)
}

func TestUsageLogFromService_PrefersRequestTypeForLegacyFields(t *testing.T) {
	t.Parallel()

	log := &service.UsageLog{
		RequestID:    "req_2",
		Model:        "gpt-5.3-codex",
		RequestType:  service.RequestTypeWSV2,
		Stream:       false,
		OpenAIWSMode: false,
	}

	userDTO := UsageLogFromService(log)
	adminDTO := UsageLogFromServiceAdmin(log)

	require.Equal(t, "ws_v2", userDTO.RequestType)
	require.True(t, userDTO.Stream)
	require.True(t, userDTO.OpenAIWSMode)
	require.Equal(t, "ws_v2", adminDTO.RequestType)
	require.True(t, adminDTO.Stream)
	require.True(t, adminDTO.OpenAIWSMode)
}

func TestUsageCleanupTaskFromService_RequestTypeMapping(t *testing.T) {
	t.Parallel()

	requestType := int16(service.RequestTypeStream)
	task := &service.UsageCleanupTask{
		ID:     1,
		Status: service.UsageCleanupStatusPending,
		Filters: service.UsageCleanupFilters{
			RequestType: &requestType,
		},
	}

	dtoTask := UsageCleanupTaskFromService(task)
	require.NotNil(t, dtoTask)
	require.NotNil(t, dtoTask.Filters.RequestType)
	require.Equal(t, "stream", *dtoTask.Filters.RequestType)
}

func TestRequestTypeStringPtrNil(t *testing.T) {
	t.Parallel()
	require.Nil(t, requestTypeStringPtr(nil))
}

func TestUsageLogFromService_ExposesServiceTierAndKeepsDiagnosticsAdminOnly(t *testing.T) {
	t.Parallel()

	serviceTier := "priority"
	responseTier := "default"
	inboundEndpoint := "/v1/chat/completions"
	upstreamEndpoint := "/v1/responses"
	log := &service.UsageLog{
		RequestID:             "req_3",
		Model:                 "gpt-5.4",
		ServiceTier:           &serviceTier,
		RequestedServiceTier:  &serviceTier,
		ResponseServiceTier:   &responseTier,
		InboundEndpoint:       &inboundEndpoint,
		UpstreamEndpoint:      &upstreamEndpoint,
		AccountRateMultiplier: f64Ptr(1.5),
	}

	userDTO := UsageLogFromService(log)
	adminDTO := UsageLogFromServiceAdmin(log)

	// Users receive the recorded service tier for the upstream-compatible cost
	// tooltip, while request/response diagnostics remain administrator-only.
	userJSON, err := json.Marshal(userDTO)
	require.NoError(t, err)
	var userBody map[string]any
	require.NoError(t, json.Unmarshal(userJSON, &userBody))
	require.Equal(t, "priority", userBody["service_tier"])
	require.Equal(t, "fast", userBody["billing_service_tier"])
	require.Equal(t, true, userBody["request_fast_enabled"])
	for _, raw := range []string{"requested_service_tier", "response_service_tier"} {
		require.NotContains(t, userBody, raw)
	}
	adminJSON, err := json.Marshal(adminDTO)
	require.NoError(t, err)
	require.Contains(t, string(adminJSON), `"requested_service_tier":"priority"`)
	require.Contains(t, string(adminJSON), `"response_service_tier":"default"`)
	require.Contains(t, string(adminJSON), `"billing_service_tier":"fast"`)
	require.NotNil(t, userDTO.InboundEndpoint)
	require.Equal(t, inboundEndpoint, *userDTO.InboundEndpoint)
	require.Nil(t, userDTO.UpstreamEndpoint)
	require.NotNil(t, adminDTO.ServiceTier)
	require.Equal(t, serviceTier, *adminDTO.ServiceTier)
	require.NotNil(t, adminDTO.InboundEndpoint)
	require.Equal(t, inboundEndpoint, *adminDTO.InboundEndpoint)
	require.NotNil(t, adminDTO.UpstreamEndpoint)
	require.Equal(t, upstreamEndpoint, *adminDTO.UpstreamEndpoint)
	require.NotNil(t, adminDTO.AccountRateMultiplier)
	require.InDelta(t, 1.5, *adminDTO.AccountRateMultiplier, 1e-12)
}

func TestUsageLogFromService_EffectivePlatformContract(t *testing.T) {
	t.Parallel()

	openAIGroup := &service.Group{Platform: service.PlatformOpenAI}
	compositeGroup := &service.Group{Platform: service.PlatformComposite}
	openAIAccount := &service.Account{Platform: service.PlatformOpenAI}
	anthropicAccount := &service.Account{Platform: service.PlatformAnthropic}
	cases := []struct {
		name string
		log  *service.UsageLog
		want any
	}{
		{name: "concrete group wins", log: &service.UsageLog{Group: openAIGroup, Account: anthropicAccount}, want: service.PlatformOpenAI},
		{name: "composite uses OpenAI account", log: &service.UsageLog{Group: compositeGroup, Account: openAIAccount}, want: service.PlatformOpenAI},
		{name: "composite uses non-OpenAI account", log: &service.UsageLog{Group: compositeGroup, Account: anthropicAccount}, want: service.PlatformAnthropic},
		{name: "missing group uses account", log: &service.UsageLog{Account: openAIAccount}, want: service.PlatformOpenAI},
		{name: "composite without account stays unknown", log: &service.UsageLog{Group: compositeGroup}, want: nil},
		{name: "missing associations stay unknown", log: &service.UsageLog{}, want: nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			for _, result := range []any{UsageLogFromService(tc.log), UsageLogFromServiceAdmin(tc.log)} {
				raw, err := json.Marshal(result)
				require.NoError(t, err)
				var body map[string]any
				require.NoError(t, json.Unmarshal(raw, &body))
				value, present := body["effective_platform"]
				require.True(t, present)
				require.Equal(t, tc.want, value)
			}
		})
	}
}

// docs/protocols/OPENAI_RESPONSES.md: the user-safe tri-state must use only the
// final requested tier, never upstream response, billing, model, or cost hints.
func TestUsageLogFromService_RequestFastEnabledContract(t *testing.T) {
	t.Parallel()
	str := func(value string) *string { return &value }
	cases := []struct {
		name string
		tier *string
		want any
	}{
		{name: "historical absence", want: nil},
		{name: "captured empty", tier: str(""), want: nil},
		{name: "whitespace", tier: str(" \t "), want: nil},
		{name: "priority", tier: str("priority"), want: true},
		{name: "fast normalized", tier: str(" FAST "), want: true},
		{name: "priority normalized", tier: str(" Priority "), want: true},
		{name: "default", tier: str("default"), want: false},
		{name: "auto", tier: str(" AUTO "), want: false},
		{name: "flex", tier: str("flex"), want: false},
		{name: "future provider value", tier: str("turbo"), want: nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			for _, otherTier := range []string{"priority", "default", ""} {
				log := &service.UsageLog{
					Model:                "gpt-5.4",
					RequestedServiceTier: tc.tier,
					ResponseServiceTier:  &otherTier,
					ServiceTier:          &otherTier,
					ActualCost:           123,
				}
				for _, result := range []any{UsageLogFromService(log), UsageLogFromServiceAdmin(log)} {
					raw, err := json.Marshal(result)
					require.NoError(t, err)
					var body map[string]any
					require.NoError(t, json.Unmarshal(raw, &body))
					value, present := body["request_fast_enabled"]
					require.True(t, present, "unknown state must be explicit JSON null")
					require.Equal(t, tc.want, value)
				}
				userRaw, err := json.Marshal(UsageLogFromService(log))
				require.NoError(t, err)
				var userBody map[string]any
				require.NoError(t, json.Unmarshal(userRaw, &userBody))
				for _, private := range []string{"requested_service_tier", "response_service_tier", "account", "account_rate_multiplier"} {
					require.NotContains(t, userBody, private)
				}
			}
		})
	}
}

// docs/protocols/OPENAI_RESPONSES.md: both user and admin cost details expose
// the normalized billable tier, never an inferred or raw provider value.
func TestUsageLogFromService_BillingServiceTierContract(t *testing.T) {
	t.Parallel()
	str := func(value string) *string { return &value }
	cases := []struct {
		name string
		tier *string
		want any
	}{
		{name: "historical absence", want: nil},
		{name: "captured empty", tier: str(""), want: nil},
		{name: "whitespace", tier: str(" \t "), want: nil},
		{name: "priority", tier: str("priority"), want: "fast"},
		{name: "fast normalized", tier: str(" FAST "), want: "fast"},
		{name: "default", tier: str("default"), want: "standard"},
		{name: "standard", tier: str("Standard"), want: "standard"},
		{name: "auto", tier: str("AUTO"), want: "standard"},
		{name: "scale", tier: str("scale"), want: "standard"},
		{name: "flex", tier: str("flex"), want: "flex"},
		{name: "ultrafast", tier: str("ultrafast"), want: "ultrafast"},
		{name: "unrecognized provider value", tier: str("provider-tier"), want: nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			log := &service.UsageLog{Model: "gpt-5.4", ServiceTier: tc.tier}
			for _, result := range []any{UsageLogFromService(log), UsageLogFromServiceAdmin(log)} {
				raw, err := json.Marshal(result)
				require.NoError(t, err)
				var body map[string]any
				require.NoError(t, json.Unmarshal(raw, &body))
				value, present := body["billing_service_tier"]
				require.True(t, present, "missing billing tier must be explicit JSON null")
				require.Equal(t, tc.want, value)
			}
		})
	}
}

func TestUsageLogFromService_UsesRequestedModelAndKeepsUpstreamAdminOnly(t *testing.T) {
	t.Parallel()

	upstreamModel := "claude-sonnet-4-20250514"
	upstreamResponseModel := "claude-sonnet-4-20250513"
	upstreamModelMismatch := true
	log := &service.UsageLog{
		RequestID:             "req_4",
		Model:                 upstreamModel,
		RequestedModel:        "claude-sonnet-4",
		UpstreamModel:         &upstreamModel,
		UpstreamResponseModel: &upstreamResponseModel,
		UpstreamModelMismatch: &upstreamModelMismatch,
	}

	userDTO := UsageLogFromService(log)
	adminDTO := UsageLogFromServiceAdmin(log)

	require.Equal(t, "claude-sonnet-4", userDTO.Model)
	require.Equal(t, "claude-sonnet-4", adminDTO.Model)

	userJSON, err := json.Marshal(userDTO)
	require.NoError(t, err)
	require.NotContains(t, string(userJSON), "upstream_model")
	require.NotContains(t, string(userJSON), "upstream_response_model")
	require.NotContains(t, string(userJSON), "upstream_model_mismatch")

	adminJSON, err := json.Marshal(adminDTO)
	require.NoError(t, err)
	require.Contains(t, string(adminJSON), `"upstream_model":"claude-sonnet-4-20250514"`)
	require.Contains(t, string(adminJSON), `"upstream_response_model":"claude-sonnet-4-20250513"`)
	require.Contains(t, string(adminJSON), `"upstream_model_mismatch":true`)
}

func TestUsageLogFromService_KeepsUserBillingAndIPWithoutAdminCostFields(t *testing.T) {
	t.Parallel()

	ipAddress := "203.0.113.10"
	accountRateMultiplier := 1.5
	accountStatsCost := 0.21
	log := &service.UsageLog{
		RequestID:             "req_user_visible_billing",
		Model:                 "gpt-5.4",
		InputCost:             0.01,
		OutputCost:            0.02,
		CacheCreationCost:     0.03,
		CacheReadCost:         0.04,
		TotalCost:             0.10,
		ActualCost:            0.08,
		RateMultiplier:        0.8,
		IPAddress:             &ipAddress,
		AccountRateMultiplier: &accountRateMultiplier,
		AccountStatsCost:      &accountStatsCost,
	}

	userDTO := UsageLogFromService(log)
	require.Equal(t, 0.01, userDTO.InputCost)
	require.Equal(t, 0.02, userDTO.OutputCost)
	require.Equal(t, 0.03, userDTO.CacheCreationCost)
	require.Equal(t, 0.04, userDTO.CacheReadCost)
	require.Equal(t, 0.10, userDTO.TotalCost)
	require.Equal(t, 0.08, userDTO.ActualCost)
	require.Equal(t, 0.8, userDTO.RateMultiplier)
	require.NotNil(t, userDTO.IPAddress)
	require.Equal(t, ipAddress, *userDTO.IPAddress)

	userJSON, err := json.Marshal(userDTO)
	require.NoError(t, err)
	require.NotContains(t, string(userJSON), "account_rate_multiplier")
	require.NotContains(t, string(userJSON), "account_stats_cost")
	require.NotContains(t, string(userJSON), "account_cost")
}

func TestUsageLogFromService_UsersSeeRequestedReasoningEffortOnly(t *testing.T) {
	t.Parallel()

	requested := "max"
	forwarded := "xhigh"
	log := &service.UsageLog{
		RequestID:                "req_effort",
		Model:                    "gpt-5.4",
		ReasoningEffort:          &forwarded,
		RequestedReasoningEffort: &requested,
	}

	userDTO := UsageLogFromService(log)
	adminDTO := UsageLogFromServiceAdmin(log)

	require.NotNil(t, userDTO.ReasoningEffort)
	require.Equal(t, requested, *userDTO.ReasoningEffort)
	require.NotNil(t, adminDTO.ReasoningEffort)
	require.Equal(t, requested, *adminDTO.ReasoningEffort)
	require.NotNil(t, adminDTO.UpstreamReasoningEffort)
	require.Equal(t, forwarded, *adminDTO.UpstreamReasoningEffort)

	userJSON, err := json.Marshal(userDTO)
	require.NoError(t, err)
	require.Contains(t, string(userJSON), `"reasoning_effort":"max"`)
	require.NotContains(t, string(userJSON), "upstream_reasoning_effort")
	require.NotContains(t, string(userJSON), "requested_reasoning_effort")

	adminJSON, err := json.Marshal(adminDTO)
	require.NoError(t, err)
	require.Contains(t, string(adminJSON), `"reasoning_effort":"max"`)
	require.Contains(t, string(adminJSON), `"upstream_reasoning_effort":"xhigh"`)
}

func TestUsageLogFromService_OmitsUpstreamReasoningEffortWhenUnmapped(t *testing.T) {
	t.Parallel()

	effort := "high"
	log := &service.UsageLog{
		RequestID:                "req_effort_same",
		Model:                    "gpt-5.4",
		ReasoningEffort:          &effort,
		RequestedReasoningEffort: &effort,
	}

	adminDTO := UsageLogFromServiceAdmin(log)
	require.NotNil(t, adminDTO.ReasoningEffort)
	require.Equal(t, effort, *adminDTO.ReasoningEffort)
	require.Nil(t, adminDTO.UpstreamReasoningEffort)

	adminJSON, err := json.Marshal(adminDTO)
	require.NoError(t, err)
	require.NotContains(t, string(adminJSON), "upstream_reasoning_effort")

	// Persistent mode: omitted upstream_reasoning_effort when unmapped, preserved when downgraded
	persistent := "persistent"
	samePersistent := UsageLogFromServiceAdmin(&service.UsageLog{
		RequestID:                "req_persistent_same",
		Model:                    "gpt-6.3-astra",
		ReasoningEffort:          &persistent,
		RequestedReasoningEffort: &persistent,
	})
	require.NotNil(t, samePersistent.ReasoningEffort)
	require.Equal(t, "persistent", *samePersistent.ReasoningEffort)
	require.Nil(t, samePersistent.UpstreamReasoningEffort)

	downgradedPersistent := UsageLogFromServiceAdmin(&service.UsageLog{
		RequestID:                "req_persistent_capped",
		Model:                    "gpt-6.3-astra",
		ReasoningEffort:          &effort,
		RequestedReasoningEffort: &persistent,
	})
	require.NotNil(t, downgradedPersistent.ReasoningEffort)
	require.Equal(t, "persistent", *downgradedPersistent.ReasoningEffort)
	require.NotNil(t, downgradedPersistent.UpstreamReasoningEffort)
	require.Equal(t, "high", *downgradedPersistent.UpstreamReasoningEffort)

	// Distinct non-ceiling values ("none" vs "persistent") must not collide as equal
	none := "none"
	distinctNonCeiling := UsageLogFromServiceAdmin(&service.UsageLog{
		RequestID:                "req_none_vs_persistent",
		Model:                    "gpt-6.3-astra",
		ReasoningEffort:          &persistent,
		RequestedReasoningEffort: &none,
	})
	require.NotNil(t, distinctNonCeiling.UpstreamReasoningEffort)
	require.Equal(t, "persistent", *distinctNonCeiling.UpstreamReasoningEffort)
}

func TestUsageLogFromService_FallsBackToLegacyModelWhenRequestedModelMissing(t *testing.T) {
	t.Parallel()

	log := &service.UsageLog{
		RequestID: "req_legacy",
		Model:     "claude-3",
	}

	userDTO := UsageLogFromService(log)
	adminDTO := UsageLogFromServiceAdmin(log)

	require.Equal(t, "claude-3", userDTO.Model)
	require.Equal(t, "claude-3", adminDTO.Model)
}

func TestUsageLogFromService_IncludesImageBillingMetadataForUserAndAdmin(t *testing.T) {
	t.Parallel()

	imageSize := "4K"
	inputSize := "1024x1024"
	outputSize := "3840x2160"
	source := "output"
	log := &service.UsageLog{
		RequestID:          "req_image_metadata",
		Model:              "gpt-image-2",
		ImageCount:         2,
		ImageSize:          &imageSize,
		ImageInputSize:     &inputSize,
		ImageOutputSize:    &outputSize,
		ImageSizeSource:    &source,
		ImageSizeBreakdown: map[string]int{"4K": 2},
	}

	userDTO := UsageLogFromService(log)
	adminDTO := UsageLogFromServiceAdmin(log)

	for _, got := range []*UsageLog{userDTO, &adminDTO.UsageLog} {
		require.Equal(t, 2, got.ImageCount)
		require.NotNil(t, got.ImageSize)
		require.Equal(t, imageSize, *got.ImageSize)
		require.NotNil(t, got.ImageInputSize)
		require.Equal(t, inputSize, *got.ImageInputSize)
		require.NotNil(t, got.ImageOutputSize)
		require.Equal(t, outputSize, *got.ImageOutputSize)
		require.NotNil(t, got.ImageSizeSource)
		require.Equal(t, source, *got.ImageSizeSource)
		require.Equal(t, map[string]int{"4K": 2}, got.ImageSizeBreakdown)
	}
}

func TestUsageLogFromService_PreservesHistoricalMissingImageSize(t *testing.T) {
	t.Parallel()

	log := &service.UsageLog{
		RequestID:  "req_legacy_image_missing_size",
		Model:      "gpt-image-2",
		ImageCount: 1,
		ImageSize:  nil,
	}

	dto := UsageLogFromService(log)
	require.Equal(t, 1, dto.ImageCount)
	require.Nil(t, dto.ImageSize)
	require.Nil(t, dto.ImageInputSize)
	require.Nil(t, dto.ImageOutputSize)
	require.Nil(t, dto.ImageSizeSource)
	require.Nil(t, dto.ImageSizeBreakdown)

	body, err := json.Marshal(dto)
	require.NoError(t, err)
	require.Contains(t, string(body), `"image_size":null`)
	require.NotContains(t, string(body), `"image_size":"2K"`)
}

func f64Ptr(value float64) *float64 {
	return &value
}

func TestUsageLogServiceTierJSONDistinguishesHistoryAndAbsence(t *testing.T) {
	for _, tc := range []struct {
		value               *string
		requested, response string
	}{
		{nil, `"requested_service_tier":null`, `"response_service_tier":null`},
		{new(string), `"requested_service_tier":""`, `"response_service_tier":""`},
	} {
		log := &service.UsageLog{RequestedServiceTier: tc.value, ResponseServiceTier: tc.value}
		adminJSON, err := json.Marshal(UsageLogFromServiceAdmin(log))
		require.NoError(t, err)
		require.Contains(t, string(adminJSON), tc.requested)
		require.Contains(t, string(adminJSON), tc.response)
		userJSON, err := json.Marshal(UsageLogFromService(log))
		require.NoError(t, err)
		for _, raw := range []string{"service_tier", "requested_service_tier", "response_service_tier"} {
			require.NotContains(t, string(userJSON), `"`+raw+`"`)
		}
		require.Contains(t, string(userJSON), `"billing_service_tier":null`)
	}
}

func TestUsageLogOutboundEvidenceAdminOnlyAndUnknownHistory(t *testing.T) {
	inbound := "codex-tui/0.166.0"
	log := &service.UsageLog{UserAgent: &inbound}
	require.Equal(t, "unknown", UsageLogFromServiceAdmin(log).OutboundTransport)
	require.Nil(t, UsageLogFromServiceAdmin(log).OutboundMetadata)
	log.Outbound = &service.OutboundMetadata{Transport: service.OutboundCodexCLIBridge, Evidence: "gateway_send", CLIVersion: "0.165.0", UserAgent: "codex_cli_rs/0.164.0", ClientVersion: "0.164.0", TierKnown: true, ServiceTier: "priority"}
	userJSON, err := json.Marshal(UsageLogFromService(log))
	require.NoError(t, err)
	require.NotContains(t, string(userJSON), "outbound_")
	admin := UsageLogFromServiceAdmin(log)
	require.Equal(t, "codex_cli_bridge", admin.OutboundTransport)
	require.Equal(t, "0.165.0", admin.OutboundMetadata.CLIVersion)
	require.Equal(t, "0.164.0", admin.OutboundMetadata.ClientVersion, "executable version is independent from trusted identity")
	require.Equal(t, inbound, *admin.UserAgent)
}
