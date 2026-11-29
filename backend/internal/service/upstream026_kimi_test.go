//go:build unit

package service

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func TestUpstream026KimiK31ProRoutingAndReasoning(t *testing.T) {
	for _, model := range []string{"k3.1-pro", "k3.1-pro-highspeed", "kimi/k3.1-pro", "moonshot/kimi-k3.1-pro-highspeed"} {
		t.Run(model, func(t *testing.T) {
			platform, recognized := DetectModelPlatform(model)
			require.True(t, recognized)
			require.Equal(t, PlatformKimi, platform)
			require.False(t, isOpenAIOAuthServableModel(model))
			require.Equal(t, ThinkingProtocolPassbackRequired, ResolveThinkingProtocol(model))
			require.True(t, supportsOpenAIReasoningEffortMax(model))

			descriptor := newConfiguredCodexModelDescriptor(model)
			require.NotNil(t, descriptor.DefaultReasoningLevel)
			require.Equal(t, "high", *descriptor.DefaultReasoningLevel)
			levels := make([]string, 0, len(descriptor.SupportedReasoningLevels))
			for _, level := range descriptor.SupportedReasoningLevels {
				levels = append(levels, level.Effort)
			}
			require.Equal(t, []string{"low", "high", "max"}, levels)

			account := &Account{Platform: PlatformKimi, Type: AccountTypeAPIKey}
			filtered, err := filterOpenAIResponsesNoneReasoningEffortForAccount(account,
				[]byte(`{"model":"public-kimi","reasoning":{"effort":"none","summary":"auto"}}`))
			require.NoError(t, err)
			require.False(t, gjson.GetBytes(filtered, "reasoning.effort").Exists())
			require.Equal(t, "auto", gjson.GetBytes(filtered, "reasoning.summary").String())
		})
	}
	for _, model := range []string{"k3.1-pro-preview", "other-k3.1-pro", "k3.1-pro-highspeed-v2"} {
		_, recognized := DetectModelPlatform(model)
		require.False(t, recognized, model)
		require.True(t, isOpenAIOAuthServableModel(model), model)
		require.Equal(t, ThinkingProtocolUnknown, ResolveThinkingProtocol(model), model)
		require.False(t, supportsOpenAIReasoningEffortMax(model), model)
	}
}

func TestUpstream026KimiK31ProPreservesExplicitPrices(t *testing.T) {
	catalog := newStubPricingServiceFromJSON(t, `{
		"k3.1-pro": {"litellm_provider":"moonshot", "input_cost_per_token":0.000002, "output_cost_per_token":0.000006},
		"k3.1-pro-highspeed": {"litellm_provider":"moonshot", "input_cost_per_token":0, "output_cost_per_token":0}
	}`)
	billing := platformFallbackTestBilling(catalog)
	price, err := billing.GetModelPricingForPlatform(context.Background(), PlatformKimi, "k3.1-pro")
	require.NoError(t, err)
	requirePlatformFallbackRates(t, price, 2e-6, 6e-6)
	require.Empty(t, price.FallbackModel)
	price, err = billing.GetModelPricingForPlatform(context.Background(), PlatformKimi, "k3.1-pro-highspeed")
	require.NoError(t, err)
	requirePlatformFallbackRates(t, price, 0, 0)
	require.Empty(t, price.FallbackModel)
}
