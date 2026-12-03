package service

import (
	"context"
	"errors"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
)

const (
	AccountExtraOpenAIImageGeneration = "openai_image_generation_enabled"
	OpenAINoImageAccountMessage       = "No account in this group supports this image generation request"
	OpenAIWSImageReconnectMessage     = "This connection's account does not support image generation. Reconnect to use an image-capable account."
)

var ErrOpenAIAccountImageGenerationDisabled = errors.New("image generation is disabled for this account")

// OpenAIImageGenerationDisabled is an account routing veto. Older accounts
// have no setting and retain their existing image capabilities.
func (a *Account) OpenAIImageGenerationDisabled() bool {
	if a == nil || !a.IsOpenAI() {
		return false
	}
	enabled, configured := a.Extra[AccountExtraOpenAIImageGeneration].(bool)
	return configured && !enabled
}

func openAIAccountImageGenerationVetoed(ctx context.Context, account *Account, model string) bool {
	if !account.OpenAIImageGenerationDisabled() {
		return false
	}
	_, imageSizeRouted := openAIImageSizeRoutingFromContext(ctx)
	return imageSizeRouted || OpenAIImageGenerationIntentFromContext(ctx) ||
		isOpenAIImageGenerationModel(model) || isOpenAIImageGenerationModel(canonicalOpenAIAccountSchedulingModel(account, model))
}

// OpenAIImageGenerationDisabledForPool checks persistent configuration before
// admission. A configured image account remains a candidate for this check
// even while busy or cooling down. The scheduler handles runtime availability.
func (s *OpenAIGatewayService) OpenAIImageGenerationDisabledForPool(
	ctx context.Context,
	groupID *int64,
	model string,
	endpoint OpenAIEndpointCapability,
	images OpenAIImagesCapability,
	requireCompact bool,
) bool {
	if s == nil || s.accountRepo == nil {
		return false
	}
	includeGrouped := s.cfg != nil && s.cfg.RunMode == config.RunModeSimple
	queryGroupID := groupID
	if includeGrouped {
		queryGroupID = nil
	}
	accounts, err := s.accountRepo.ListModelAvailabilityCandidates(ctx, queryGroupID, []string{PlatformOpenAI}, includeGrouped)
	if err != nil {
		return false
	}
	disabledCandidate := false
	source, _ := CompositeRouteSourceFromContext(ctx)
	publicModel, hasPublicModel := RequestedPublicModelFromContext(ctx)
	for i := range accounts {
		account := &accounts[i]
		if !openAIAccountMatchesRequestConfiguration(account, model, endpoint, "", requireCompact) ||
			!openAIOAuthSessionPolicyAllowsSchedulingGroup(account, groupID) ||
			!account.supportsOpenAIImageCapabilityType(images) {
			continue
		}
		if source == CompositeRouteSourceAccount && hasPublicModel && !explicitModelMappingClaims(*account, publicModel) {
			continue
		}
		if !account.OpenAIImageGenerationDisabled() {
			return false
		}
		disabledCandidate = true
	}
	return disabledCandidate
}
