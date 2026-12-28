package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/cnoauth"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/antigravity"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/claude"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/geminicli"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/outboundidentity"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/zcode"
	"github.com/tidwall/gjson"
)

const (
	upstreamModelsBodyLimit             int64 = 8 << 20
	modelsDevRegistryURL                      = "https://models.dev/api.json"
	modelsDevRegistryTTL                      = 6 * time.Hour
	UpstreamModelMetadataExtraKey             = "upstream_model_metadata"
	UpstreamModelMetadataIncompleteCode       = "upstream_model_metadata_incomplete"
	UpstreamModelMetadataPartialCode          = "upstream_model_metadata_partial"

	vertexPublisherModelsPageSize    = 300
	vertexPublisherModelsMaxPages    = 20
	vertexGooglePublisherModelPrefix = "publishers/google/models/"
)

type UpstreamModelMetadata struct {
	ID                       string                     `json:"id"`
	DisplayName              string                     `json:"display_name,omitempty"`
	Description              string                     `json:"description,omitempty"`
	Reasoning                *bool                      `json:"reasoning,omitempty"`
	DefaultReasoningLevel    string                     `json:"default_reasoning_level,omitempty"`
	SupportedReasoningLevels []string                   `json:"supported_reasoning_levels,omitempty"`
	InputModalities          []string                   `json:"input_modalities,omitempty"`
	ContextWindow            int64                      `json:"context_window,omitempty"`
	MaxContextWindow         int64                      `json:"max_context_window,omitempty"`
	MaxOutputTokens          int64                      `json:"max_output_tokens,omitempty"`
	CodexToolCapabilities    map[string]json.RawMessage `json:"codex_tool_capabilities,omitempty"`
}

type UpstreamModelMetadataSnapshot struct {
	Source   string                           `json:"source"`
	SyncedAt string                           `json:"synced_at"`
	Models   map[string]UpstreamModelMetadata `json:"models"`
}

type UpstreamModelCatalog struct {
	Models               []string                         `json:"models"`
	Metadata             map[string]UpstreamModelMetadata `json:"metadata,omitempty"`
	Warnings             []UpstreamModelSyncWarning       `json:"warnings,omitempty"`
	DiscoverySource      string                           `json:"discovery_source,omitempty"`
	GrokModelDiagnostics *GrokModelDiagnostics            `json:"grok_model_diagnostics,omitempty"`
}

type UpstreamModelSyncWarning struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type modelsDevProvider struct {
	ID     string                    `json:"id"`
	Name   string                    `json:"name"`
	API    string                    `json:"api"`
	Models map[string]modelsDevModel `json:"models"`
}

type modelsDevModel struct {
	ID               string                     `json:"id"`
	Name             string                     `json:"name"`
	Description      string                     `json:"description"`
	Reasoning        *bool                      `json:"reasoning"`
	ReasoningOptions []modelsDevReasoningOption `json:"reasoning_options"`
	Modalities       modelsDevModalities        `json:"modalities"`
	Limit            modelsDevLimit             `json:"limit"`
}

type modelsDevReasoningOption struct {
	Type   string `json:"type"`
	Values []any  `json:"values"`
}

type modelsDevModalities struct {
	Input  []string `json:"input"`
	Output []string `json:"output"`
}

type modelsDevLimit struct {
	Context int64 `json:"context"`
	Output  int64 `json:"output"`
}

func (a *Account) SetUpstreamModelMetadataSnapshot(snapshot UpstreamModelMetadataSnapshot) {
	if a == nil {
		return
	}
	if a.Extra == nil {
		a.Extra = make(map[string]any)
	}
	a.Extra[UpstreamModelMetadataExtraKey] = snapshot
}

func (a *Account) GetUpstreamModelMetadataSnapshot() *UpstreamModelMetadataSnapshot {
	if a == nil || a.Extra == nil {
		return nil
	}
	raw, ok := a.Extra[UpstreamModelMetadataExtraKey]
	if !ok || raw == nil {
		return nil
	}
	body, err := json.Marshal(raw)
	if err != nil {
		return nil
	}
	var snapshot UpstreamModelMetadataSnapshot
	if err := json.Unmarshal(body, &snapshot); err != nil || len(snapshot.Models) == 0 {
		return nil
	}
	return &snapshot
}

func (a *Account) GetUpstreamModelMetadata(modelID string) (UpstreamModelMetadata, bool) {
	snapshot := a.GetUpstreamModelMetadataSnapshot()
	if snapshot == nil {
		return UpstreamModelMetadata{}, false
	}
	metadata, ok := snapshot.Models[strings.TrimSpace(modelID)]
	return metadata, ok
}

// UpstreamModelSyncErrorKind classifies model sync failures for safe HTTP mapping.
type UpstreamModelSyncErrorKind string

const (
	// UpstreamModelSyncErrorConfiguration means the account or server configuration cannot perform the sync.
	UpstreamModelSyncErrorConfiguration UpstreamModelSyncErrorKind = "configuration"
	// UpstreamModelSyncErrorUnsupported means the account format is intentionally unsupported for live model sync.
	UpstreamModelSyncErrorUnsupported UpstreamModelSyncErrorKind = "unsupported"
	// UpstreamModelSyncErrorUpstream means the configured upstream failed or returned an unusable response.
	UpstreamModelSyncErrorUpstream UpstreamModelSyncErrorKind = "upstream"
	// UpstreamModelSyncErrorInternal means local persistence or service state failed after a valid upstream response.
	UpstreamModelSyncErrorInternal UpstreamModelSyncErrorKind = "internal"
)

// UpstreamModelSyncError keeps internal failure details wrapped while exposing a safe client message.
type UpstreamModelSyncError struct {
	Kind       UpstreamModelSyncErrorKind
	Message    string
	StatusCode int
	Err        error
}

func (e *UpstreamModelSyncError) Error() string {
	if e == nil {
		return ""
	}
	if e.Err == nil {
		return e.Message
	}
	return e.Message + ": " + e.Err.Error()
}

func (e *UpstreamModelSyncError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Err
}

// SafeMessage returns the sanitized message that can be sent to API clients.
func (e *UpstreamModelSyncError) SafeMessage() string {
	if e == nil || strings.TrimSpace(e.Message) == "" {
		return "Failed to sync upstream models"
	}
	return e.Message
}

func newUpstreamModelSyncConfigError(message string, err error) error {
	return &UpstreamModelSyncError{Kind: UpstreamModelSyncErrorConfiguration, Message: message, Err: err}
}

func newUpstreamModelSyncUnsupportedError(message string, err error) error {
	return &UpstreamModelSyncError{Kind: UpstreamModelSyncErrorUnsupported, Message: message, Err: err}
}

func newUpstreamModelSyncUpstreamError(message string, err error) error {
	return &UpstreamModelSyncError{Kind: UpstreamModelSyncErrorUpstream, Message: message, Err: err}
}

func newUpstreamModelSyncInternalError(message string, err error) error {
	return &UpstreamModelSyncError{Kind: UpstreamModelSyncErrorInternal, Message: message, Err: err}
}

// FetchUpstreamSupportedModels fetches only live model IDs. The admin sync path
// uses SyncUpstreamModelCatalog so capability metadata can also be persisted.
func (s *AccountTestService) FetchUpstreamSupportedModels(ctx context.Context, account *Account) ([]string, error) {
	models, _, _, err := s.fetchUpstreamModelList(ctx, account)
	return models, err
}

// SyncUpstreamModelCatalog fetches the account's live model list, enriches
// missing capability fields from the provider registry used by the upstream,
// and persists a normalized account snapshot when complete metadata is available.
//
// Persistence is per-model: models with complete capability fields are saved even
// when other IDs in the same sync remain incomplete. An incomplete warning is
// still returned so admins can tell ID sync succeeded without a full capability
// snapshot. When no model is complete, the existing account snapshot is left
// untouched.
func (s *AccountTestService) SyncUpstreamModelCatalog(ctx context.Context, account *Account) (*UpstreamModelCatalog, error) {
	if s == nil {
		return nil, newUpstreamModelSyncConfigError("Account test service is not configured", nil)
	}
	owner, ownerErr := requestCredentialAccount(ctx, account)
	if ownerErr != nil {
		return nil, ownerErr
	}
	if owner == nil {
		return nil, newUpstreamModelSyncConfigError("Account is required", nil)
	}
	if owner.IsShadow() {
		owner, ownerErr = resolveCredentialAccount(ctx, s.accountRepo, owner)
		if ownerErr != nil {
			return nil, newUpstreamModelSyncConfigError("Model discovery credential owner is unavailable", ownerErr)
		}
	}
	// Publish only on the acquired credential owner, never its shadow row.
	originalAccount := owner
	account, err := snapshotCNControlAccount(owner)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid model discovery credential owner", err)
	}
	deepSeekHarnessCatalog := usesDeepSeekHarnessModels(account)
	if deepSeekHarnessCatalog {
		token := account.GetOpenAIProtocolAPIKey()
		if account.Type == AccountTypeOAuth {
			token = account.GetCredential("access_token")
		}
		ctx = withRequestCredentialOwner(WithOutboundIdentityScope(ctx, nil), account, token)
	}
	ctx = WithAccountOutboundIdentity(ctx, account)
	if isZhipuStartPlan(account) {
		return s.syncZhipuStartPlanCatalog(ctx, account)
	}
	started := time.Now().UTC()
	models, body, observedOwner, observedRequest, err := s.fetchUpstreamModelListWithRequest(ctx, account)
	var grokObservation *GrokCatalogObservation
	if account.IsGrok() {
		observation := buildGrokCatalogObservation(observedOwner, observedRequest, started, models, err)
		grokObservation = &observation
	}
	liveListAvailable := err == nil
	if err != nil {
		configuredModels := configuredUpstreamModelsForCapabilitySync(account)
		if !upstreamModelListEndpointUnsupported(err) || len(configuredModels) == 0 {
			s.keepGrokCatalogFailure(ctx, account, grokObservation)
			return nil, err
		}
		if grokObservation != nil {
			grokObservation.Attempt.Status = grokCatalogStatusConfiguredFallback
			grokObservation.Attempt.ErrorCode = "http_error"
			grokObservation.Models = nil
		}
		if saveErr := s.saveGrokCatalogObservation(ctx, account, grokObservation); saveErr != nil {
			return nil, newUpstreamModelSyncInternalError("Failed to save upstream model catalog", saveErr)
		}
		models = configuredModels
		body = nil
		slog.Info("upstream model list endpoint unavailable; using configured models for capability sync",
			"account_id", upstreamModelSyncAccountID(account),
			"platform", upstreamModelSyncPlatform(account),
			"status_code", upstreamModelSyncStatusCode(err),
			"model_count", len(models),
		)
	} else if saveErr := s.saveGrokCatalogObservation(ctx, account, grokObservation); saveErr != nil {
		return nil, newUpstreamModelSyncInternalError("Failed to save upstream model catalog", saveErr)
	}
	if grokObservation != nil && grokCatalogOwnerMatches(originalAccount, grokObservation.owner) {
		rememberGrokObservedSnapshot(originalAccount, parseGrokObservedModels(account.Extra))
	}
	catalog := &UpstreamModelCatalog{Models: models, Metadata: make(map[string]UpstreamModelMetadata)}
	if account != nil && account.IsGrok() {
		if grokObservation != nil && grokObservation.Attempt.Status == grokCatalogStatusConfiguredFallback {
			catalog.DiscoverySource = "configured_fallback"
			catalog.Warnings = append(catalog.Warnings, UpstreamModelSyncWarning{
				Code:    "grok_model_catalog_configured_fallback",
				Message: "The upstream model list was unavailable; configured IDs were used only for capability enrichment.",
			})
		} else if liveListAvailable {
			catalog.DiscoverySource = "upstream"
		}
	}
	if len(body) > 0 {
		_, directMetadata, parseErr := extractUpstreamModelCatalog(body, account != nil && account.IsGrok())
		if parseErr == nil {
			catalog.Metadata = directMetadata
		}
	}
	if account.Platform == PlatformKimi && (account.IsDomesticOAuth() || isKimiCodingBaseURL(account.GetOpenAIFormatBaseURL())) {
		applyKimiCodingReasoningDefaults(body, catalog.Metadata)
	}

	if deepSeekHarnessCatalog {
		_, metadata, _ := extractDeepSeekHarnessCatalog(body, "")
		catalog.Metadata = metadata
	}
	if account.Platform == PlatformStepFun {
		catalog.Metadata = extractStepFunMetadata(body)
	}

	// Capability enrichment also covers concrete model_mapping targets. Admins may
	// whitelist models that the live /models list omitted; those still need registry
	// metadata so Codex catalogs can advertise reasoning and modalities.
	enrichIDs := dedupeAndSortModelIDs(append(append([]string{}, models...), configuredUpstreamModelsForCapabilitySync(account)...))
	// Dedicated image/video generators are not Codex agent catalog entries and often
	// omit context windows in public registries. Keep them out of completeness checks
	// so they do not mask successful agent-model capability sync.
	capabilityIDs := capabilitySyncModelIDs(enrichIDs)

	source := "upstream"
	if account.Platform != PlatformStepFun && upstreamCatalogNeedsRegistry(capabilityIDs, catalog.Metadata) {
		if registryMetadata, registryErr := s.fetchModelsDevMetadata(ctx, account, enrichIDs); registryErr == nil {
			for modelID, fallback := range registryMetadata {
				current := catalog.Metadata[modelID]
				merged, changed := mergeUpstreamModelMetadata(current, fallback)
				catalog.Metadata[modelID] = merged
				if changed {
					source = "models.dev"
				}
			}
		} else {
			slog.Warn("upstream model capability metadata enrichment failed",
				"account_id", upstreamModelSyncAccountID(account),
				"platform", upstreamModelSyncPlatform(account),
				"error", registryErr,
			)
		}
	}

	completeMetadata := completeUpstreamModelMetadataSubset(capabilityIDs, catalog.Metadata)
	if account.Platform == PlatformStepFun && liveListAvailable {
		// Step-Code treats the authenticated catalog as authoritative, including
		// ID-only rows. Preserve every discovered chat ID without inventing missing
		// capabilities or replacing them with a third-party registry's guesses.
		completeMetadata = make(map[string]UpstreamModelMetadata, len(catalog.Metadata))
		for id, metadata := range catalog.Metadata {
			completeMetadata[id] = metadata
		}
	}
	persistedCapabilities := false
	if len(completeMetadata) > 0 && account != nil && account.ID > 0 && s.accountRepo != nil {
		// Retain known metadata only for models still listed or explicitly mapped.
		if previous := account.GetUpstreamModelMetadataSnapshot(); previous != nil {
			retainedModels := capabilityIDs
			if !liveListAvailable {
				retainedModels = append([]string(nil), capabilityIDs...)
				for modelID := range previous.Models {
					retainedModels = append(retainedModels, modelID)
				}
			}
			for _, modelID := range retainedModels {
				old, exists := previous.Models[modelID]
				if !exists {
					continue
				}
				if entry, ok := completeMetadata[modelID]; ok {
					if entry.CodexToolCapabilities == nil {
						entry.CodexToolCapabilities = make(map[string]json.RawMessage)
					}
					applyCodexToolCapabilities(entry.CodexToolCapabilities, old.CodexToolCapabilities, false)
					completeMetadata[modelID] = entry
				} else {
					completeMetadata[modelID] = old
				}
			}
		}
		snapshot := UpstreamModelMetadataSnapshot{
			Source:   source,
			SyncedAt: time.Now().UTC().Format(time.RFC3339),
			Models:   completeMetadata,
		}
		updates := map[string]any{UpstreamModelMetadataExtraKey: snapshot}
		if observedOwner == nil {
			observedOwner = account
		}
		persisted, err := persistCNControlExtra(ctx, s.accountRepo, observedOwner, updates)
		if err != nil || !persisted {
			return nil, newUpstreamModelSyncInternalError("Model metadata credential owner changed or could not be saved", err)
		}
		account.SetUpstreamModelMetadataSnapshot(snapshot)
		originalSnapshot, snapshotErr := snapshotCNControlAccount(originalAccount)
		if snapshotErr == nil && sameRequestCredentialGrant(originalSnapshot, observedOwner) {
			originalAccount.SetUpstreamModelMetadataSnapshot(snapshot)
		}
		persistedCapabilities = true
	}

	if upstreamCatalogNeedsRegistry(capabilityIDs, catalog.Metadata) {
		if persistedCapabilities {
			catalog.Warnings = append(catalog.Warnings, UpstreamModelSyncWarning{
				Code:    UpstreamModelMetadataPartialCode,
				Message: "Some model capabilities were saved; remaining models are still incomplete.",
			})
		} else {
			catalog.Warnings = append(catalog.Warnings, UpstreamModelSyncWarning{
				Code:    UpstreamModelMetadataIncompleteCode,
				Message: "Model IDs were synced, but capability metadata is incomplete.",
			})
		}
	}
	return catalog, nil
}

func upstreamModelSyncStatusCode(err error) int {
	var syncErr *UpstreamModelSyncError
	if errors.As(err, &syncErr) {
		return syncErr.StatusCode
	}
	return 0
}

func upstreamModelListEndpointUnsupported(err error) bool {
	statusCode := upstreamModelSyncStatusCode(err)
	return statusCode == http.StatusNotFound || statusCode == http.StatusMethodNotAllowed
}

func configuredUpstreamModelsForCapabilitySync(account *Account) []string {
	if account == nil {
		return nil
	}
	models := make([]string, 0)
	for requestedModel, mappedModel := range account.GetModelMapping() {
		// Antigravity 运行时补齐的默认透传不是管理员配置的目标，上游目录未列出时不应拉低能力同步完整度。
		if account.isAntigravityInjectedDefaultPassthrough(requestedModel, mappedModel) {
			continue
		}
		mappedModel = strings.TrimSpace(mappedModel)
		if mappedModel == "" || strings.Contains(mappedModel, "*") {
			continue
		}
		models = append(models, mappedModel)
	}
	return dedupeAndSortModelIDs(models)
}

func capabilitySyncModelIDs(modelIDs []string) []string {
	filtered := make([]string, 0, len(modelIDs))
	for _, modelID := range modelIDs {
		modelID = strings.TrimSpace(modelID)
		if modelID == "" || isCodexDedicatedMediaModel(modelID) {
			continue
		}
		filtered = append(filtered, modelID)
	}
	return filtered
}

func upstreamModelSyncAccountID(account *Account) int64 {
	if account == nil {
		return 0
	}
	return account.ID
}

func upstreamModelSyncPlatform(account *Account) string {
	if account == nil {
		return ""
	}
	return account.Platform
}

func upstreamCatalogNeedsRegistry(models []string, metadata map[string]UpstreamModelMetadata) bool {
	for _, modelID := range models {
		modelID = strings.TrimSpace(modelID)
		model, ok := metadata[modelID]
		if !ok || !upstreamModelMetadataIsComplete(model) {
			return true
		}
	}
	return false
}

func upstreamModelMetadataIsUseful(metadata UpstreamModelMetadata) bool {
	return strings.TrimSpace(metadata.DisplayName) != "" ||
		strings.TrimSpace(metadata.Description) != "" ||
		metadata.Reasoning != nil ||
		len(metadata.SupportedReasoningLevels) > 0 ||
		len(metadata.InputModalities) > 0 ||
		len(metadata.CodexToolCapabilities) > 0 ||
		metadata.ContextWindow > 0 ||
		metadata.MaxContextWindow > 0 ||
		metadata.MaxOutputTokens > 0
}

// upstreamModelMetadataIsComplete reports whether a snapshot entry is safe to
// persist and later prefer over local Codex name-based fallbacks.
func upstreamModelMetadataIsComplete(metadata UpstreamModelMetadata) bool {
	if metadata.Reasoning == nil {
		return false
	}
	if len(normalizeCodexInputModalities(metadata.InputModalities)) == 0 {
		return false
	}
	if metadata.ContextWindow <= 0 {
		return false
	}
	if *metadata.Reasoning && len(normalizeReasoningLevels(metadata.SupportedReasoningLevels)) == 0 {
		return false
	}
	return true
}

func completeUpstreamModelMetadataSubset(
	modelIDs []string,
	metadata map[string]UpstreamModelMetadata,
) map[string]UpstreamModelMetadata {
	if len(metadata) == 0 {
		return nil
	}
	complete := make(map[string]UpstreamModelMetadata)
	for _, modelID := range modelIDs {
		modelID = strings.TrimSpace(modelID)
		if modelID == "" {
			continue
		}
		entry, ok := metadata[modelID]
		if !ok || !upstreamModelMetadataIsComplete(entry) {
			continue
		}
		if strings.TrimSpace(entry.ID) == "" {
			entry.ID = modelID
		}
		complete[modelID] = entry
	}
	if len(complete) == 0 {
		return nil
	}
	return complete
}

func mergeUpstreamModelMetadata(primary, fallback UpstreamModelMetadata) (UpstreamModelMetadata, bool) {
	merged := primary
	changed := false
	if strings.TrimSpace(merged.ID) == "" && strings.TrimSpace(fallback.ID) != "" {
		merged.ID = strings.TrimSpace(fallback.ID)
		changed = true
	}
	if strings.TrimSpace(merged.DisplayName) == "" && strings.TrimSpace(fallback.DisplayName) != "" {
		merged.DisplayName = strings.TrimSpace(fallback.DisplayName)
		changed = true
	}
	if strings.TrimSpace(merged.Description) == "" && strings.TrimSpace(fallback.Description) != "" {
		merged.Description = strings.TrimSpace(fallback.Description)
		changed = true
	}
	if merged.Reasoning == nil && fallback.Reasoning != nil {
		reasoning := *fallback.Reasoning
		merged.Reasoning = &reasoning
		changed = true
	}
	if (merged.Reasoning == nil || *merged.Reasoning) && strings.TrimSpace(merged.DefaultReasoningLevel) == "" && strings.TrimSpace(fallback.DefaultReasoningLevel) != "" {
		merged.DefaultReasoningLevel = strings.TrimSpace(fallback.DefaultReasoningLevel)
		changed = true
	}
	if (merged.Reasoning == nil || *merged.Reasoning) && len(merged.SupportedReasoningLevels) == 0 && len(fallback.SupportedReasoningLevels) > 0 {
		merged.SupportedReasoningLevels = append([]string(nil), fallback.SupportedReasoningLevels...)
		changed = true
	}
	if len(merged.InputModalities) == 0 && len(fallback.InputModalities) > 0 {
		merged.InputModalities = append([]string(nil), fallback.InputModalities...)
		changed = true
	}
	if merged.ContextWindow <= 0 && fallback.ContextWindow > 0 {
		merged.ContextWindow = fallback.ContextWindow
		// Keep the registry's context limits together. A direct upstream default
		// without an explicit maximum remains the conservative ceiling.
		if merged.MaxContextWindow <= 0 {
			merged.MaxContextWindow = fallback.MaxContextWindow
		}
		changed = true
	}
	if merged.MaxOutputTokens <= 0 && fallback.MaxOutputTokens > 0 {
		merged.MaxOutputTokens = fallback.MaxOutputTokens
		changed = true
	}
	return merged, changed
}

func (s *AccountTestService) fetchModelsDevMetadata(
	ctx context.Context,
	account *Account,
	modelIDs []string,
) (map[string]UpstreamModelMetadata, error) {
	if s == nil || s.httpUpstream == nil || account == nil {
		return nil, fmt.Errorf("model metadata registry is not configured")
	}
	registry, err := s.fetchModelsDevRegistry(ctx, account)
	if err != nil {
		return nil, err
	}
	provider, ok := matchModelsDevProvider(registry, upstreamModelRegistryBaseURL(account))
	if !ok {
		return nil, fmt.Errorf("no model metadata provider matches account base URL")
	}

	metadata := make(map[string]UpstreamModelMetadata)
	for _, modelID := range modelIDs {
		modelID = strings.TrimSpace(modelID)
		model, found := provider.Models[modelID]
		if !found {
			for candidateID, candidate := range provider.Models {
				if strings.EqualFold(strings.TrimSpace(candidateID), modelID) || strings.EqualFold(strings.TrimSpace(candidate.ID), modelID) {
					model = candidate
					found = true
					break
				}
			}
		}
		if !found {
			continue
		}
		entry := upstreamMetadataFromModelsDevModel(modelID, model)
		if upstreamModelMetadataIsUseful(entry) {
			metadata[modelID] = entry
		}
	}
	return metadata, nil
}

func (s *AccountTestService) fetchModelsDevRegistry(ctx context.Context, account *Account) (map[string]modelsDevProvider, error) {
	now := time.Now()
	s.modelMetadataRegistryMu.Lock()
	if len(s.modelMetadataRegistry) > 0 && now.Sub(s.modelMetadataRegistryAt) < modelsDevRegistryTTL {
		cached := s.modelMetadataRegistry
		s.modelMetadataRegistryMu.Unlock()
		return cached, nil
	}
	s.modelMetadataRegistryMu.Unlock()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, modelsDevRegistryURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	resp, err := s.doUpstreamModelsRequest(req, account)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return nil, fmt.Errorf("model metadata registry returned HTTP %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, upstreamModelsBodyLimit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(body)) > upstreamModelsBodyLimit {
		return nil, fmt.Errorf("model metadata registry response exceeds %d bytes", upstreamModelsBodyLimit)
	}
	var registry map[string]modelsDevProvider
	if err := json.Unmarshal(body, &registry); err != nil {
		return nil, fmt.Errorf("parse model metadata registry: %w", err)
	}
	if len(registry) == 0 {
		return nil, fmt.Errorf("model metadata registry is empty")
	}

	s.modelMetadataRegistryMu.Lock()
	s.modelMetadataRegistry = registry
	s.modelMetadataRegistryAt = now
	s.modelMetadataRegistryMu.Unlock()
	return registry, nil
}

func upstreamMetadataFromModelsDevModel(modelID string, model modelsDevModel) UpstreamModelMetadata {
	levels := reasoningLevelsFromModelsDevOptions(model.ReasoningOptions)
	reasoning := model.Reasoning
	if reasoning == nil && len(levels) > 0 {
		inferred := true
		reasoning = &inferred
	}
	metadata := UpstreamModelMetadata{
		ID:                       strings.TrimSpace(modelID),
		DisplayName:              strings.TrimSpace(model.Name),
		Description:              strings.TrimSpace(model.Description),
		Reasoning:                reasoning,
		SupportedReasoningLevels: levels,
		InputModalities:          normalizeCodexInputModalities(model.Modalities.Input),
		ContextWindow:            model.Limit.Context,
		MaxContextWindow:         model.Limit.Context,
		MaxOutputTokens:          model.Limit.Output,
	}
	if len(levels) > 0 {
		metadata.DefaultReasoningLevel = levels[0]
	}
	if strings.TrimSpace(model.ID) != "" {
		metadata.ID = strings.TrimSpace(model.ID)
	}
	return metadata
}

func reasoningLevelsFromModelsDevOptions(options []modelsDevReasoningOption) []string {
	levels := make([]string, 0)
	for _, option := range options {
		if !strings.EqualFold(strings.TrimSpace(option.Type), "effort") {
			continue
		}
		for _, value := range option.Values {
			if value == nil {
				levels = append(levels, "none")
				continue
			}
			if effort, ok := value.(string); ok {
				levels = append(levels, effort)
			}
		}
	}
	return normalizeReasoningLevels(levels)
}

func upstreamModelRegistryBaseURL(account *Account) string {
	if account == nil {
		return ""
	}
	switch {
	case usesDeepSeekHarnessModels(account):
		return DefaultDeepseekBaseURL
	case account.IsOpenAI() || account.IsMultiProtocolAPIKey():
		return account.GetOpenAIFormatBaseURL()
	case account.IsGrok():
		return account.GetGrokBaseURL()
	case account.IsGemini():
		return account.GetGeminiBaseURL(geminicli.AIStudioBaseURL)
	case account.IsAnthropic():
		if baseURL := strings.TrimSpace(account.GetCredential("base_url")); baseURL != "" {
			return baseURL
		}
		return "https://api.anthropic.com"
	case account.Platform == PlatformAntigravity:
		return account.GetGeminiBaseURL(geminicli.AIStudioBaseURL)
	default:
		return strings.TrimSpace(account.GetCredential("base_url"))
	}
}

func matchModelsDevProvider(registry map[string]modelsDevProvider, accountBaseURL string) (modelsDevProvider, bool) {
	if provider, ok := matchModelsDevProviderByAPIURL(registry, accountBaseURL); ok {
		return provider, true
	}
	return matchModelsDevProviderByKnownHost(registry, accountBaseURL)
}

func matchModelsDevProviderByAPIURL(registry map[string]modelsDevProvider, accountBaseURL string) (modelsDevProvider, bool) {
	accountBaseURL = normalizeModelRegistryBaseURL(accountBaseURL)
	if accountBaseURL == "" {
		return modelsDevProvider{}, false
	}
	var best modelsDevProvider
	bestScore := -1
	for _, provider := range registry {
		providerBaseURL := normalizeModelRegistryBaseURL(provider.API)
		if providerBaseURL == "" {
			continue
		}
		if accountBaseURL != providerBaseURL &&
			!strings.HasPrefix(accountBaseURL, providerBaseURL+"/") &&
			!strings.HasPrefix(providerBaseURL, accountBaseURL+"/") {
			continue
		}
		if len(providerBaseURL) > bestScore {
			best = provider
			bestScore = len(providerBaseURL)
		}
	}
	return best, bestScore >= 0
}

// matchModelsDevProviderByKnownHost covers first-party hosts whose models.dev
// entries omit the `api` field (notably the official OpenAI provider). Custom
// compatible gateways must still match by API URL so same-named models are not
// cross-attributed across vendors.
func matchModelsDevProviderByKnownHost(registry map[string]modelsDevProvider, accountBaseURL string) (modelsDevProvider, bool) {
	host := modelRegistryHostname(accountBaseURL)
	if host == "" {
		return modelsDevProvider{}, false
	}
	providerID := ""
	switch host {
	case "api.anthropic.com":
		providerID = "anthropic"
	case "api.openai.com", "chatgpt.com":
		providerID = "openai"
	case "opencode.ai":
		providerID = "opencode-go"
	case "ollama.com", "www.ollama.com":
		// 实测 models.dev registry（api.json）：provider ID 是 `ollama-cloud`
		// （不是 "ollama"），且其 api 字段为 https://ollama.com/v1 —— 常规
		// base 走上方 API-URL 匹配即可命中；本 case 兜底 registry 形态漂移
		// （api 字段缺失/变更）或非常规路径形式，避免官方 host 静默丢元数据。
		providerID = "ollama-cloud"
	default:
		return modelsDevProvider{}, false
	}
	provider, ok := registry[providerID]
	if !ok || len(provider.Models) == 0 {
		return modelsDevProvider{}, false
	}
	if strings.TrimSpace(provider.ID) == "" {
		provider.ID = providerID
	}
	return provider, true
}

func modelRegistryHostname(raw string) string {
	normalized := normalizeModelRegistryBaseURL(raw)
	if normalized == "" {
		return ""
	}
	parsed, err := url.Parse(normalized)
	if err != nil {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(parsed.Hostname()))
}

func normalizeModelRegistryBaseURL(raw string) string {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return ""
	}
	path := strings.TrimRight(parsed.Path, "/")
	if strings.HasSuffix(strings.ToLower(path), "/models") {
		path = strings.TrimRight(path[:len(path)-len("/models")], "/")
	}
	return strings.ToLower(parsed.Scheme) + "://" + strings.ToLower(parsed.Host) + path
}

func (s *AccountTestService) fetchUpstreamModelList(ctx context.Context, account *Account) ([]string, []byte, *Account, error) {
	models, body, owner, _, err := s.fetchUpstreamModelListWithRequest(ctx, account)
	return models, body, owner, err
}

func (s *AccountTestService) fetchUpstreamModelListWithRequest(ctx context.Context, account *Account) ([]string, []byte, *Account, *http.Request, error) {
	var observedRequest *http.Request
	if s == nil {
		return nil, nil, nil, observedRequest, newUpstreamModelSyncConfigError("Account test service is not configured", nil)
	}
	if account == nil {
		return nil, nil, nil, observedRequest, newUpstreamModelSyncConfigError("Account is required", nil)
	}
	if account.IsShadow() {
		var err error
		account, err = resolveCredentialAccount(ctx, s.accountRepo, account)
		if err != nil {
			return nil, nil, nil, observedRequest, newUpstreamModelSyncConfigError("Model discovery credential owner is unavailable", err)
		}
	}
	account, err := snapshotCNControlAccount(account)
	if err != nil {
		return nil, nil, nil, observedRequest, newUpstreamModelSyncConfigError("Model discovery credential owner is invalid", err)
	}
	if _, err := account.StrictProxyURL(); err != nil {
		return nil, nil, account, observedRequest, newUpstreamModelSyncConfigError("Model discovery configured proxy is invalid", err)
	}

	if account.Platform == PlatformAntigravity && account.Type != AccountTypeAPIKey {
		models, body, err := s.fetchAntigravityOAuthUpstreamModels(ctx, account)
		return models, body, account, observedRequest, err
	}

	if s.httpUpstream == nil {
		return nil, nil, account, observedRequest, newUpstreamModelSyncConfigError("Upstream HTTP client is not configured", nil)
	}
	if isZhipuStartPlan(account) {
		models, body, owner, err := s.fetchZhipuStartPlanModels(ctx, account)
		return models, body, owner, nil, err
	}

	if account.IsGemini() && account.IsVertexServiceAccount() {
		models, err := s.fetchVertexGeminiUpstreamModels(ctx, account)
		return models, nil, account, observedRequest, err
	}

	req, err := s.buildUpstreamModelsRequest(ctx, account)
	if err != nil {
		return nil, nil, account, observedRequest, err
	}

	observedRequest = req
	body, err := s.readUpstreamModelsResponse(req, account)
	observedOwner := cnControlRequestOwner(req.Context(), account)
	if transmittedOwner, ownerErr := requestCredentialAccount(req.Context(), account); ownerErr == nil && transmittedOwner != nil {
		observedOwner = transmittedOwner
	}
	if projectOwner, ok := req.Context().Value(projectTokenRequestOwnerKey{}).(*Account); ok {
		observedOwner = projectOwner
	}
	if err != nil {
		return nil, nil, observedOwner, observedRequest, err
	}
	body, err = filterDeepSeekNativeModelList(req.Context(), observedOwner, body)
	if err != nil {
		return nil, nil, observedOwner, observedRequest, newUpstreamModelSyncUpstreamError("Upstream model list response was not valid JSON", err)
	}

	extractModels := extractUpstreamModelIDs
	if account.IsGrok() {
		extractModels = extractGrokUpstreamModelIDs
	}
	if account.Platform == PlatformStepFun {
		extractModels = extractStepFunModelIDs
	}
	credentialAccount, ownerErr := requestCredentialAccount(req.Context(), account)
	if ownerErr != nil {
		return nil, nil, observedOwner, observedRequest, ownerErr
	}
	if usesDeepSeekHarnessModels(credentialAccount) {
		identity, _ := outboundidentity.FromContext(req.Context())
		filtered, _, filterErr := extractDeepSeekHarnessCatalog(body, identity.Version)
		if filterErr != nil {
			return nil, nil, observedOwner, observedRequest, filterErr
		}
		body = filtered
	}
	models, err := extractModels(body)
	if err != nil {
		if errors.Is(err, errGrokCatalogEmpty) {
			return nil, nil, observedOwner, observedRequest, newUpstreamModelSyncUpstreamError("Upstream returned no supported models", err)
		}
		return nil, nil, observedOwner, observedRequest, newUpstreamModelSyncUpstreamError("Upstream model list response was not valid JSON", err)
	}
	if account.IsCline() && len(models) == 0 {
		// A 200 error envelope is not a successful empty catalog.
		catalog := gjson.ParseBytes(body)
		if !catalog.IsArray() && !catalog.Get("data").IsArray() && !catalog.Get("models").IsArray() {
			return nil, nil, observedOwner, observedRequest, newUpstreamModelSyncUpstreamError("Upstream returned no supported models", nil)
		}
	}
	models = s.appendClineRecommendedModels(req, account, models)
	if len(models) == 0 {
		return nil, nil, observedOwner, observedRequest, newUpstreamModelSyncUpstreamError("Upstream returned no supported models", nil)
	}

	return models, body, observedOwner, observedRequest, nil
}

// readUpstreamModelsResponse 发送模型列表请求并读取受限大小的响应体；非 2xx 返回带状态码的同步错误。
func (s *AccountTestService) readUpstreamModelsResponse(req *http.Request, account *Account) ([]byte, error) {
	resp, err := s.doUpstreamModelsRequest(req, account)
	if err != nil {
		return nil, newUpstreamModelSyncUpstreamError("Failed to request upstream model list", err)
	}
	defer func() { _ = resp.Body.Close() }()

	bodyLimit := resolveModelsListReadLimit(s.cfg)
	body, err := io.ReadAll(io.LimitReader(resp.Body, bodyLimit+1))
	if err != nil {
		return nil, newUpstreamModelSyncUpstreamError("Failed to read upstream model list", err)
	}
	if int64(len(body)) > bodyLimit {
		return nil, newUpstreamModelSyncUpstreamError("Upstream model list response is too large", fmt.Errorf("response exceeds %d bytes", bodyLimit))
	}

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return nil, &UpstreamModelSyncError{
			Kind:       UpstreamModelSyncErrorUpstream,
			Message:    fmt.Sprintf("Upstream model list request failed with HTTP %d", resp.StatusCode),
			StatusCode: resp.StatusCode,
			Err:        fmt.Errorf("upstream model list returned HTTP %d", resp.StatusCode),
		}
	}
	return body, nil
}

// fetchVertexGeminiUpstreamModels 按账号默认区域读取 Vertex 上可用的 Gemini 模型。列表接口不接受 API Key。
func (s *AccountTestService) fetchVertexGeminiUpstreamModels(ctx context.Context, account *Account) ([]string, error) {
	ctx = WithAccountOutboundIdentity(ctx, account)
	if account.IsVertexAPIKey() {
		return nil, newUpstreamModelSyncUnsupportedError("Vertex API key accounts do not support upstream model listing", nil)
	}
	if _, err := parseVertexServiceAccountKey(account); err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid Vertex service account credentials", err)
	}
	location := account.VertexLocation("")
	if _, err := buildVertexPublisherModelsURL(location, ""); err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid Vertex location", err)
	}
	if s.geminiTokenProvider == nil {
		return nil, newUpstreamModelSyncConfigError("Gemini token provider is not configured", nil)
	}
	accessToken, err := s.geminiTokenProvider.GetAccessToken(ctx, account)
	if err != nil {
		return nil, newUpstreamModelSyncUpstreamError("Failed to get Vertex access token", err)
	}
	accessToken = strings.TrimSpace(accessToken)
	if accessToken == "" {
		return nil, newUpstreamModelSyncConfigError("No Vertex access token is available", nil)
	}

	return listVertexGeminiPublisherModels(location, func(page int, listURL string) ([]byte, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, listURL, nil)
		if err != nil {
			return nil, newUpstreamModelSyncConfigError("Invalid Vertex model list URL", err)
		}
		req.Header.Set("Accept", "application/json")
		req.Header.Set("Authorization", "Bearer "+accessToken)
		req = prepareIsolatedOutboundRequest(req, account)

		body, err := s.readUpstreamModelsResponse(req, account)
		if err != nil {
			// 只有首页的 404/405 表示列表端点不可用；翻页途中的失败不触发配置模型回退。
			var syncErr *UpstreamModelSyncError
			if page > 0 && errors.As(err, &syncErr) {
				syncErr.StatusCode = 0
			}
			return nil, err
		}
		return body, nil
	})
}

// listVertexGeminiPublisherModels 按区域分页读取 Google 发布方模型列表，只保留 gemini- 前缀的模型（去重排序）。
// 区域端点还会列出 Gemma、Veo、AutoML 等非 Gemini 的模型花园条目；global 端点只含 Gemini。
// fetchPage 负责发送请求并处理非 2xx 响应，返回该页的响应体；它返回的错误原样透出。
func listVertexGeminiPublisherModels(location string, fetchPage func(page int, listURL string) ([]byte, error)) ([]string, error) {
	models := make([]string, 0)
	pageToken := ""
	for page := 0; page < vertexPublisherModelsMaxPages; page++ {
		listURL, err := buildVertexPublisherModelsURL(location, pageToken)
		if err != nil {
			return nil, newUpstreamModelSyncConfigError("Invalid Vertex location", err)
		}
		body, err := fetchPage(page, listURL)
		if err != nil {
			return nil, err
		}
		var response struct {
			PublisherModels []struct {
				Name string `json:"name"`
			} `json:"publisherModels"`
			NextPageToken string `json:"nextPageToken"`
		}
		if err := json.Unmarshal(body, &response); err != nil {
			return nil, newUpstreamModelSyncUpstreamError("Upstream model list response was not valid JSON", err)
		}
		for _, entry := range response.PublisherModels {
			name := strings.TrimSpace(entry.Name)
			if !strings.HasPrefix(name, vertexGooglePublisherModelPrefix) {
				continue
			}
			modelID := strings.TrimPrefix(name, vertexGooglePublisherModelPrefix)
			if strings.HasPrefix(modelID, "gemini-") && len(modelID) > len("gemini-") {
				models = append(models, modelID)
			}
		}

		pageToken = strings.TrimSpace(response.NextPageToken)
		if pageToken == "" {
			if len(models) == 0 {
				return nil, newUpstreamModelSyncUpstreamError("Upstream returned no supported models", nil)
			}
			return dedupeAndSortModelIDs(models), nil
		}
	}
	return nil, newUpstreamModelSyncUpstreamError(
		"Upstream model list pagination did not finish",
		fmt.Errorf("more than %d pages", vertexPublisherModelsMaxPages),
	)
}

func (s *AccountTestService) buildUpstreamModelsRequest(ctx context.Context, account *Account) (request *http.Request, err error) {
	selected := account
	owner, ownerErr := requestCredentialAccount(ctx, account)
	if ownerErr != nil {
		return nil, ownerErr
	}
	if owner == nil {
		return nil, newUpstreamModelSyncConfigError("Account is required", nil)
	}
	if owner.IsShadow() {
		owner, ownerErr = resolveCredentialAccount(ctx, s.accountRepo, owner)
		if ownerErr != nil {
			return nil, ownerErr
		}
	}
	account = snapshotRequestCredentialAccount(owner)
	if _, err := requestCredentialOwnerProxyURL(context.Background(), account); err != nil {
		return nil, err
	}
	// Freeze the builder's source before deriving destination, authentication
	// and identity. Native refresh senders publish a later acquired snapshot.
	switch account.Platform {
	case PlatformOpenAI, PlatformGrok, PlatformDeepseek, PlatformKimi, PlatformMiniMax, PlatformStepFun, PlatformZhipu:
		ctx = WithOutboundIdentityScope(ctx, nil)
		token := account.GetOpenAIProtocolAPIKey()
		if account.Platform == PlatformGrok && account.Type == AccountTypeAPIKey {
			token = account.GetCredential("api_key")
		}
		if account.Type == AccountTypeOAuth && account.Platform != PlatformZhipu && account.Platform != PlatformStepFun {
			token = account.GetCredential("access_token")
		}
		if account.IsOpenAIAgentIdentity() {
			token = ""
		}
		// Let the provider report missing credentials before binding evidence.
		// An empty bearer is never proof of an acquired grant; native refresh
		// may still acquire one inside its provider-specific builder.
		if strings.TrimSpace(token) != "" || account.IsOpenAIAgentIdentity() {
			recordRequestCredentialOwner(ctx, account, token)
			ctx = withRequestCredentialOwner(ctx, selected, token)
		}
	}
	if usesZhipuProjectToken(account) {
		ctx, err = withCNControlRequestOwner(ctx, account)
		if err != nil {
			return nil, newUpstreamModelSyncConfigError("Invalid project model discovery owner", err)
		}
		account = cnControlRequestOwner(ctx, account)
	}
	ctx = WithAccountOutboundIdentity(ctx, account)
	defer func() {
		if err == nil {
			prepareIsolatedOutboundRequest(request, account)
		}
	}()
	switch {
	case account.Platform == PlatformAntigravity:
		return s.buildAntigravityAPIKeyModelsRequest(ctx, account)
	case account.IsDomesticOAuth() && (account.Platform == PlatformDeepseek || account.Platform == PlatformKimi):
		return s.buildDomesticOAuthModelsRequest(ctx, account)
	case account.Platform == PlatformDeepseek && account.Type == AccountTypeAPIKey:
		return s.buildDeepSeekAPIKeyModelsRequest(ctx, account)
	case usesZhipuProjectToken(account) && account.GetCredential("plan_kind") != ZhipuPlanOffPeak:
		return s.buildZhipuLinkedModelsRequest(ctx, account)
	case account.IsGrok():
		return s.buildGrokUpstreamModelsRequest(ctx, account)
	case account.IsOpenAI() || account.IsMultiProtocolAPIKey():
		// 多协议 API Key 供应商（国产厂商与聚合平台）复用 OpenAI /v1/models 探测。
		return s.buildOpenAIUpstreamModelsRequest(ctx, account)
	case account.IsGemini():
		return s.buildGeminiUpstreamModelsRequest(ctx, account)
	case account.IsAnthropic():
		return s.buildAnthropicUpstreamModelsRequest(ctx, account)
	default:
		return nil, newUpstreamModelSyncUnsupportedError(
			fmt.Sprintf("Unsupported platform for upstream model sync: %s", account.Platform), nil,
		)
	}
}

func (s *AccountTestService) buildGrokUpstreamModelsRequest(ctx context.Context, account *Account) (*http.Request, error) {
	if account == nil {
		return nil, newUpstreamModelSyncConfigError("Account is required", nil)
	}

	var (
		authToken         string
		normalizedBaseURL string
		isOAuth           = account.IsGrokOAuth()
	)
	switch account.Type {
	case AccountTypeAPIKey:
		authToken = strings.TrimSpace(account.GetCredential("api_key"))
		if authToken == "" {
			return nil, newUpstreamModelSyncConfigError("No Grok API key is available", nil)
		}

		baseURL := strings.TrimSpace(account.GetCredential("base_url"))
		if baseURL == "" {
			baseURL = "https://api.x.ai"
		}
		validatedBaseURL, err := s.validateUpstreamBaseURL(baseURL)
		if err != nil {
			return nil, newUpstreamModelSyncConfigError("Invalid Grok base URL", err)
		}
		normalizedBaseURL = validatedBaseURL
	case AccountTypeOAuth:
		if s.grokTokenProvider == nil {
			return nil, newUpstreamModelSyncConfigError("Grok token provider is not configured", nil)
		}
		accessToken, err := s.grokTokenProvider.GetAccessTokenForManualTest(ctx, account)
		if err != nil {
			return nil, newUpstreamModelSyncUpstreamError("Failed to get Grok access token", err)
		}
		authToken = strings.TrimSpace(accessToken)
		if authToken == "" {
			return nil, newUpstreamModelSyncConfigError("No Grok access token is available", nil)
		}
		ctx = withRequestCredentialOwner(ctx, account, authToken)
		account, err = requestCredentialAccount(ctx, account)
		if err != nil || account == nil {
			return nil, newUpstreamModelSyncConfigError("Grok credential owner is unavailable", err)
		}

		validator, err := grokBaseURLValidator(account, s.cfg)
		if err != nil {
			return nil, newUpstreamModelSyncConfigError("Invalid Grok base URL", err)
		}
		baseURL := account.GetGrokBaseURL()
		if s.settingService != nil {
			baseURL = s.settingService.ResolveGrokBaseURL(ctx, account)
		}
		validatedBaseURL, err := validator(baseURL)
		if err != nil {
			return nil, newUpstreamModelSyncConfigError("Invalid Grok base URL", err)
		}
		normalizedBaseURL = validatedBaseURL
	default:
		return nil, newUpstreamModelSyncUnsupportedError(
			fmt.Sprintf("Unsupported Grok account type for upstream model sync: %s", account.Type), nil,
		)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, buildOpenAIModelsURL(normalizedBaseURL), nil)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid Grok model list URL", err)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", "Bearer "+authToken)
	if isOAuth {
		// The shared HTTP transport adds the official CLI marker/version for the
		// exact proxy host. Keep the request builder aligned with the other Grok
		// probes and only forward account identity headers to that trusted host.
		applyGrokCLIHeaders(req.Header)
		if isGrokCLIProxyTarget(req.URL.String()) {
			if userID := strings.TrimSpace(account.GetCredential("sub")); userID != "" {
				req.Header.Set("X-UserID", userID)
			}
			if email := strings.TrimSpace(account.GetCredential("email")); email != "" {
				req.Header.Set("X-Email", email)
			}
		}
	}
	account.ApplyHeaderOverrides(withoutHeaderOverrideRequestScope(req.Context()), req.Header)
	return req, nil
}

func (s *AccountTestService) buildAnthropicUpstreamModelsRequest(ctx context.Context, account *Account) (*http.Request, error) {
	if account.IsBedrock() || account.Type == AccountTypeServiceAccount {
		return nil, newUpstreamModelSyncUnsupportedError(
			fmt.Sprintf("Unsupported Anthropic account type for upstream model sync: %s", account.Type), nil,
		)
	}

	baseURL := "https://api.anthropic.com"
	authHeaderName := ""
	authHeaderValue := ""
	apiKeyAuthToken := ""
	betaHeader := ""

	if account.IsOAuth() {
		accessToken := strings.TrimSpace(account.GetCredential("access_token"))
		if accessToken == "" && s.claudeTokenProvider != nil {
			token, tokenErr := s.claudeTokenProvider.GetAccessToken(ctx, account)
			if tokenErr != nil {
				return nil, newUpstreamModelSyncUpstreamError("Failed to get Anthropic access token", tokenErr)
			}
			accessToken = strings.TrimSpace(token)
		}
		if accessToken == "" {
			return nil, newUpstreamModelSyncConfigError("No Anthropic access token is available", nil)
		}
		authHeaderName = "Authorization"
		authHeaderValue = "Bearer " + accessToken
		betaHeader = claude.DefaultBetaHeader
	} else if account.Type == AccountTypeAPIKey {
		apiKey := strings.TrimSpace(account.GetCredential("api_key"))
		if apiKey == "" {
			return nil, newUpstreamModelSyncConfigError("No Anthropic API key is available", nil)
		}
		baseURL = account.GetBaseURL()
		if strings.TrimSpace(baseURL) == "" {
			baseURL = "https://api.anthropic.com"
		}
		apiKeyAuthToken = apiKey
		betaHeader = claude.APIKeyBetaHeader
	} else {
		return nil, newUpstreamModelSyncUnsupportedError(
			fmt.Sprintf("Unsupported Anthropic account type for upstream model sync: %s", account.Type), nil,
		)
	}

	normalizedBaseURL, err := s.validateUpstreamBaseURL(baseURL)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid Anthropic base URL", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, buildV1ModelsURL(normalizedBaseURL), nil)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid Anthropic model list URL", err)
	}
	for key, value := range claude.DefaultHeaders() {
		req.Header.Set(key, value)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("anthropic-version", "2023-06-01")
	req.Header.Set("anthropic-beta", betaHeader)
	if authHeaderName != "" {
		req.Header.Set(authHeaderName, authHeaderValue)
	} else {
		// Ollama Cloud Anthropic 兼容端点按实际 base_url 强制 Bearer，其余保持
		// extra/default 行为。
		setAnthropicAPIKeyAuthHeader(req.Header, account, apiKeyAuthToken, normalizedBaseURL)
	}
	// 账号级请求头覆写：模型列表探测与真实转发保持一致的最终头
	account.ApplyHeaderOverrides(withoutHeaderOverrideRequestScope(req.Context()), req.Header)
	return req, nil
}

func (s *AccountTestService) buildAntigravityAPIKeyModelsRequest(ctx context.Context, account *Account) (*http.Request, error) {
	if account.Type != AccountTypeAPIKey {
		return nil, newUpstreamModelSyncUnsupportedError(
			fmt.Sprintf("Unsupported Antigravity account type for upstream model sync: %s", account.Type), nil,
		)
	}
	apiKey := strings.TrimSpace(account.GetCredential("api_key"))
	if apiKey == "" {
		return nil, newUpstreamModelSyncConfigError("No Antigravity API key is available", nil)
	}

	baseURL := strings.TrimRight(strings.TrimSpace(account.GetCredential("base_url")), "/")
	if baseURL == "" {
		return nil, newUpstreamModelSyncConfigError("Antigravity API-key base URL is required for upstream model sync", nil)
	}
	if !strings.HasSuffix(strings.ToLower(baseURL), "/antigravity") {
		return nil, newUpstreamModelSyncUnsupportedError(
			"Antigravity API-key upstream model sync requires a compatible gateway base URL ending in /antigravity; use Antigravity OAuth for official Cloud Code upstreams",
			nil,
		)
	}
	normalizedBaseURL, err := s.validateUpstreamBaseURL(baseURL)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid Antigravity base URL", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, buildV1ModelsURL(normalizedBaseURL), nil)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid Antigravity model list URL", err)
	}
	for key, value := range claude.DefaultHeaders() {
		req.Header.Set(key, value)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("anthropic-version", "2023-06-01")
	req.Header.Set("anthropic-beta", claude.APIKeyBetaHeader)
	req.Header.Set("x-api-key", apiKey)
	return req, nil
}

func (s *AccountTestService) buildOpenAIUpstreamModelsRequest(ctx context.Context, account *Account) (*http.Request, error) {
	if account.IsOpenAIOAuth() {
		return s.buildOpenAIOAuthUpstreamModelsRequest(ctx, account)
	}
	credentialAccount, err := resolveCredentialAccount(ctx, s.accountRepo, account)
	if err != nil {
		return nil, err
	}
	req, err := buildOpenAIAPIKeyModelsRequest(ctx, credentialAccount, s.validateUpstreamBaseURL)
	if err != nil {
		return nil, err
	}
	s.applyOpenAIOutboundIdentity(ctx, credentialAccount, req.Header, true)
	ApplyAccountOutboundIdentity(ctx, credentialAccount, req)
	return req, nil
}

// buildOpenAIAPIKeyModelsRequest is shared by admin discovery and public model
// listing. Codex content negotiation is intentionally absent from this request.
func buildOpenAIAPIKeyModelsRequest(ctx context.Context, account *Account, validateBaseURL func(string) (string, error)) (*http.Request, error) {
	if account.Platform == PlatformZhipu && account.Type == AccountTypeOAuth {
		if account.GetCredential("plan_kind") != ZhipuPlanIndividualCodingPlan && account.GetCredential("plan_kind") != ZhipuPlanTeamCodingPlan {
			return nil, newUpstreamModelSyncUnsupportedError("Live project model discovery requires a personal or team coding plan", nil)
		}
		provider := zcode.NormalizeProvider(account.GetCredential("oauth_provider"))
		if provider == "" {
			return nil, newUpstreamModelSyncConfigError("Invalid project model discovery provider", nil)
		}
		target := strings.TrimRight(zhipuCodingBaseURL(provider), "/") + "/models"
		if _, err := validateBaseURL(target); err != nil {
			return nil, newUpstreamModelSyncConfigError("Invalid project model list URL", err)
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
		if err != nil {
			return nil, newUpstreamModelSyncConfigError("Invalid project model list URL", err)
		}
		req.Header.Set("Accept", "application/json")
		return req, nil
	}
	if account.IsDomesticOAuth() && (account.Platform == PlatformKimi || account.Platform == PlatformDeepseek) {
		target := cnoauth.ModelBase(account.Platform, account.GetCredential("oauth_region")) + "/v1/models"
		if account.Platform == PlatformDeepseek {
			target = "https://api.deepseek.com/models"
		}
		if _, err := validateBaseURL(target); err != nil {
			return nil, newUpstreamModelSyncConfigError("Invalid native model list URL", err)
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Accept", "application/json")
		return req, nil
	}
	if account.Type != AccountTypeAPIKey && (!account.IsDomesticOAuth() || account.Platform != PlatformStepFun) {
		return nil, newUpstreamModelSyncUnsupportedError(
			fmt.Sprintf("Unsupported OpenAI account type for upstream model sync: %s", account.Type), nil,
		)
	}
	apiKey := strings.TrimSpace(account.GetOpenAIProtocolAPIKey())
	if apiKey == "" {
		return nil, newUpstreamModelSyncConfigError("No OpenAI API key is available", nil)
	}

	// 协议感知：Anthropic 协议账号的凭证 base_url 指向 /anthropic 端点，模型
	// 列表同步需使用 OpenAI 格式 base（供应商 × 模式默认）。
	baseURL := account.GetOpenAIFormatBaseURL()
	if strings.TrimSpace(baseURL) == "" {
		if account.IsMultiProtocolAPIKey() {
			return nil, newUpstreamModelSyncConfigError("No OpenAI base URL is configured for this account", nil)
		}
		baseURL = "https://api.openai.com"
	}
	normalizedBaseURL, err := validateBaseURL(baseURL)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid OpenAI base URL", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, buildOpenAIModelsURL(normalizedBaseURL), nil)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid OpenAI model list URL", err)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", "Bearer "+apiKey)
	// 模型同步使用与实际 OpenAI API Key 转发相同的最终身份。
	account.applyOpenAIHeaderOverrides(req.Header)
	return req, nil
}

// buildOpenAIOAuthUpstreamModelsRequest uses ChatGPT's Codex model manifest.
// OAuth subscriptions do not expose the public Platform API /v1/models endpoint,
// so treating them like API-key accounts makes the admin sync button fail locally.
func (s *AccountTestService) buildOpenAIOAuthUpstreamModelsRequest(ctx context.Context, account *Account) (*http.Request, error) {
	ctx = WithOutboundIdentityScope(ctx, nil)
	credentialAccount, err := resolveCredentialAccount(ctx, s.accountRepo, account)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Failed to resolve OpenAI account credentials", err)
	}
	if !credentialAccount.IsOpenAIOAuth() {
		return nil, newUpstreamModelSyncUnsupportedError(
			fmt.Sprintf("Unsupported OpenAI account type for upstream model sync: %s", credentialAccount.Type), nil,
		)
	}

	identity := s.resolveOpenAIOutboundIdentity(ctx, credentialAccount)
	modelsURL, err := buildCodexModelsManifestURL(
		chatgptCodexModelsURL,
		false,
		identity.Version,
	)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid OpenAI Codex model list URL", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, modelsURL.String(), nil)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid OpenAI Codex model list request", err)
	}

	if credentialAccount.IsOpenAIAgentIdentity() {
		authHeaders, authErr := buildAgentIdentityAuthenticationHeadersWithIdentity(
			ctx,
			s.accountRepo,
			s.agentIdentityWS,
			&s.agentIdentityTaskMu,
			credentialAccount,
			identity,
		)
		if authErr != nil {
			return nil, newUpstreamModelSyncUpstreamError("Failed to build OpenAI Agent Identity authentication", authErr)
		}
		for key, values := range authHeaders {
			for _, value := range values {
				req.Header.Add(key, value)
			}
		}
		// Task bootstrap may update only the assertion's task on the same grant.
		// Bind that actual signer snapshot before the manifest transport starts.
		recordRequestCredentialOwner(ctx, credentialAccount, "")
		req = req.WithContext(withRequestCredentialOwner(ctx, credentialAccount, ""))
	} else {
		accessToken := strings.TrimSpace(credentialAccount.GetOpenAIAccessToken())
		if accessToken == "" {
			return nil, newUpstreamModelSyncConfigError("No OpenAI access token is available", nil)
		}
		req.Header.Set("Authorization", "Bearer "+accessToken)
	}

	req.Header.Set("Accept", "application/json")
	setOpenAIChatGPTAccountHeaders(req.Header, credentialAccount)
	credentialAccount.ApplyHeaderOverrides(withoutHeaderOverrideRequestScope(req.Context()), req.Header)
	applyResolvedOpenAIOutboundIdentity(req.Header, identity, true)
	return req, nil
}

func (s *AccountTestService) buildGeminiUpstreamModelsRequest(ctx context.Context, account *Account) (*http.Request, error) {
	baseURL := account.GetGeminiBaseURL(geminicli.AIStudioBaseURL)
	if strings.TrimSpace(baseURL) == "" {
		baseURL = geminicli.AIStudioBaseURL
	}
	normalizedBaseURL, err := s.validateUpstreamBaseURL(baseURL)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid Gemini base URL", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, buildGeminiModelsURL(normalizedBaseURL), nil)
	if err != nil {
		return nil, newUpstreamModelSyncConfigError("Invalid Gemini model list URL", err)
	}
	req.Header.Set("Accept", "application/json")

	switch account.Type {
	case AccountTypeAPIKey:
		apiKey := strings.TrimSpace(account.GetCredential("api_key"))
		if apiKey == "" {
			return nil, newUpstreamModelSyncConfigError("No Gemini API key is available", nil)
		}
		req.Header.Set("x-goog-api-key", apiKey)
	case AccountTypeOAuth:
		if strings.TrimSpace(account.GetCredential("project_id")) != "" {
			return nil, newUpstreamModelSyncUnsupportedError("Gemini Code Assist model listing is not supported by this sync button", nil)
		}
		if s.geminiTokenProvider == nil {
			return nil, newUpstreamModelSyncConfigError("Gemini token provider is not configured", nil)
		}
		accessToken, tokenErr := s.geminiTokenProvider.GetAccessToken(ctx, account)
		if tokenErr != nil {
			return nil, newUpstreamModelSyncUpstreamError("Failed to get Gemini access token", tokenErr)
		}
		accessToken = strings.TrimSpace(accessToken)
		if accessToken == "" {
			return nil, newUpstreamModelSyncConfigError("No Gemini access token is available", nil)
		}
		req.Header.Set("Authorization", "Bearer "+accessToken)
	default:
		return nil, newUpstreamModelSyncUnsupportedError(
			fmt.Sprintf("Unsupported Gemini account type for upstream model sync: %s", account.Type), nil,
		)
	}

	return req, nil
}

func (s *AccountTestService) fetchAntigravityOAuthUpstreamModels(ctx context.Context, account *Account) ([]string, []byte, error) {
	if s.antigravityGatewayService == nil || s.antigravityGatewayService.GetTokenProvider() == nil {
		return nil, nil, newUpstreamModelSyncConfigError("Antigravity token provider is not configured", nil)
	}

	accessToken, err := s.antigravityGatewayService.GetTokenProvider().GetAccessToken(ctx, account)
	if err != nil {
		return nil, nil, newUpstreamModelSyncUpstreamError("Failed to get Antigravity access token", err)
	}
	accessToken = strings.TrimSpace(accessToken)
	if accessToken == "" {
		return nil, nil, newUpstreamModelSyncConfigError("No Antigravity access token is available", nil)
	}

	client, err := antigravity.NewClient(upstreamModelsProxyURL(account))
	if err != nil {
		return nil, nil, newUpstreamModelSyncConfigError("Failed to configure Antigravity client", err)
	}
	modelsResp, raw, err := client.FetchAvailableModelsFromURL(
		ctx,
		resolveAntigravityForwardBaseURL(account),
		accessToken,
		strings.TrimSpace(account.GetCredential("project_id")),
		resolveModelsListReadLimit(s.cfg),
	)
	if err != nil {
		return nil, nil, newUpstreamModelSyncUpstreamError("Failed to fetch Antigravity available models", err)
	}
	if modelsResp == nil || len(modelsResp.Models) == 0 {
		return nil, nil, newUpstreamModelSyncUpstreamError("Upstream returned no supported models", nil)
	}

	models := make([]string, 0, len(modelsResp.Models))
	for modelID := range modelsResp.Models {
		models = append(models, strings.TrimSpace(modelID))
	}
	body, err := json.Marshal(raw)
	if err != nil {
		return nil, nil, newUpstreamModelSyncUpstreamError("Failed to read Antigravity model metadata", err)
	}
	return dedupeAndSortModelIDs(models), body, nil
}

func (s *AccountTestService) doUpstreamModelsRequest(req *http.Request, account *Account) (*http.Response, error) {
	if req.URL.String() == modelsDevRegistryURL {
		return s.doUpstreamModelsRequestPrepared(req, account)
	}
	if expected := cnControlRequestOwner(req.Context(), nil); usesZhipuProjectToken(expected) {
		expectedOwner, expectedErr := cnControlOwnerFingerprint(expected)
		currentOwner, currentErr := cnControlOwnerFingerprint(account)
		if expectedErr != nil || currentErr != nil || expectedOwner != currentOwner {
			return nil, errors.New("project model discovery owner changed; retry request")
		}
		account = expected
	} else if usesZhipuProjectToken(account) {
		return nil, errors.New("project model discovery owner snapshot is missing")
	}
	attemptCtx := req.Context()
	credentialAccount, err := requestCredentialAccount(attemptCtx, account)
	if err != nil {
		return nil, err
	}
	if _, err := requestCredentialOwnerProxyURL(attemptCtx, credentialAccount); err != nil {
		return nil, err
	}
	send := func(next *http.Request) (*http.Response, error) {
		response, err := s.doUpstreamModelsRequestPrepared(next, account)
		if response != nil {
			response.Request = next
		}
		return response, err
	}
	var response *http.Response
	switch {
	case credentialAccount.IsDomesticOAuth() && credentialAccount.Platform == PlatformKimi:
		if s.cnOAuthService == nil {
			return nil, NewProviderCredentialFailure("native_oauth_service_unavailable", nil)
		}
		response, err = s.cnOAuthService.roundTripNativeOAuthWithPrepare(req, account, s.cnOAuthService.prepareKimiModelsRequest, send)
	case usesZhipuProjectToken(credentialAccount):
		response, err = s.projectTokens.RoundTrip(req, account, send)
	default:
		if credentialAccount.IsDomesticOAuth() {
			oauth := s.cnOAuthService
			if oauth == nil {
				oauth = NewCNOAuthService(nil, nil, nil)
			}
			if err := oauth.prepareRequest(req, credentialAccount); err != nil {
				return nil, err
			}
		}
		response, err = send(req)
	}
	if response != nil {
		finalizeTransmittedRequestCredentialOwner(attemptCtx, response.Request)
	}
	return response, err
}

func (s *AccountTestService) doUpstreamModelsRequestPrepared(req *http.Request, account *Account) (*http.Response, error) {
	credentialAccount, err := requestCredentialAccount(req.Context(), account)
	if err != nil {
		return nil, err
	}
	credentialAccount = snapshotRequestCredentialAccount(credentialAccount)
	proxyURL := ""
	if req.URL.String() != modelsDevRegistryURL {
		proxyURL, err = requestCredentialOwnerProxyURL(req.Context(), credentialAccount)
		if err != nil {
			return nil, err
		}
	}
	if credentialAccount.IsDomesticOAuth() && credentialAccount.Platform == PlatformStepFun {
		if err := prepareStepFunOAuthRequest(req, credentialAccount); err != nil {
			return nil, err
		}
	}
	req = prepareIsolatedOutboundRequest(req, credentialAccount)
	if err := OutboundPreparationError(req.Context()); err != nil {
		return nil, err
	}
	if s.tlsFPProfileService == nil {
		return s.httpUpstream.DoWithTLS(req, proxyURL, account.ID, account.Concurrency, nil)
	}
	return s.httpUpstream.DoWithTLS(req, proxyURL, account.ID, account.Concurrency, s.tlsFPProfileService.ResolveTLSProfile(credentialAccount))
}

func upstreamModelsProxyURL(account *Account) string {
	if account != nil && account.ProxyID != nil && account.Proxy != nil {
		return account.Proxy.URL()
	}
	return ""
}

func buildV1ModelsURL(base string) string {
	normalized := strings.TrimRight(strings.TrimSpace(base), "/")
	if strings.HasSuffix(normalized, "/v1/models") {
		return normalized
	}
	if strings.HasSuffix(normalized, "/v1") {
		return normalized + "/models"
	}
	return normalized + "/v1/models"
}

func buildOpenAIModelsURL(base string) string {
	return buildOpenAIEndpointURL(base, "/v1/models")
}

// buildVertexPublisherModelsURL 构造 Google 发布方模型列表地址。该接口只有 v1beta1 版本，pageSize 上限 300。
func buildVertexPublisherModelsURL(location, pageToken string) (string, error) {
	location = strings.TrimSpace(location)
	if location == "" {
		location = vertexDefaultLocation
	}
	if !vertexLocationPattern.MatchString(location) {
		return "", fmt.Errorf("invalid vertex location: %s", location)
	}
	host := vertexAPIHost(location)
	query := url.Values{"pageSize": []string{strconv.Itoa(vertexPublisherModelsPageSize)}}
	if pageToken != "" {
		query.Set("pageToken", pageToken)
	}
	return fmt.Sprintf("https://%s/v1beta1/publishers/google/models?%s", host, query.Encode()), nil
}

func buildGeminiModelsURL(base string) string {
	normalized := strings.TrimRight(strings.TrimSpace(base), "/")
	if strings.HasSuffix(normalized, "/v1beta/models") {
		return normalized
	}
	if strings.HasSuffix(normalized, "/v1beta") {
		return normalized + "/models"
	}
	return normalized + "/v1beta/models"
}

type upstreamModelEntry struct {
	ID           string          `json:"id"`
	Slug         string          `json:"slug"`
	Model        string          `json:"model"`
	ModelID      string          `json:"modelId"`
	ModelIDSnake string          `json:"model_id"`
	Name         string          `json:"name"`
	Meta         json.RawMessage `json:"_meta"`
}

type upstreamModelEntryMetadata struct {
	ID           string `json:"id"`
	Slug         string `json:"slug"`
	Model        string `json:"model"`
	ModelID      string `json:"modelId"`
	ModelIDSnake string `json:"model_id"`
	Name         string `json:"name"`
}

type upstreamModelCapabilityEntry struct {
	upstreamModelEntry
	DisplayName              string                     `json:"display_name"`
	Description              string                     `json:"description"`
	Reasoning                json.RawMessage            `json:"reasoning"`
	DefaultReasoningLevel    string                     `json:"default_reasoning_level"`
	SupportedReasoningLevels []json.RawMessage          `json:"supported_reasoning_levels"`
	ReasoningOptions         []modelsDevReasoningOption `json:"reasoning_options"`
	InputModalities          []string                   `json:"input_modalities"`
	Modalities               modelsDevModalities        `json:"modalities"`
	ContextWindow            int64                      `json:"context_window"`
	MaxContextWindow         int64                      `json:"max_context_window"`
	MaxOutputTokens          int64                      `json:"max_output_tokens"`
	Limit                    modelsDevLimit             `json:"limit"`
	DisplayNameCamel         string                     `json:"displayName"`
	SupportsImages           *bool                      `json:"supportsImages"`
	SupportsThinking         *bool                      `json:"supportsThinking"`
	ThinkingBudget           *int64                     `json:"thinkingBudget"`
	MaxTokens                int64                      `json:"maxTokens"`
	MaxOutputTokensCamel     int64                      `json:"maxOutputTokens"`
}

func extractUpstreamModelIDs(body []byte) ([]string, error) {
	return extractUpstreamModelIDsWithSelector(body, upstreamModelEntryID)
}

func extractGrokUpstreamModelIDs(body []byte) ([]string, error) {
	return parseGrokCatalogModelIDs(body)
}

func extractUpstreamModelCatalog(body []byte, grok bool) ([]string, map[string]UpstreamModelMetadata, error) {
	entries, err := extractUpstreamModelRawEntries(body)
	if err != nil {
		return nil, nil, err
	}
	selectID := upstreamModelEntryID
	if grok {
		selectID = grokUpstreamModelEntryID
	}

	models := make([]string, 0, len(entries))
	metadata := make(map[string]UpstreamModelMetadata)
	for _, raw := range entries {
		var capability upstreamModelCapabilityEntry
		if err := json.Unmarshal(raw, &capability); err != nil {
			continue
		}
		modelID := strings.TrimSpace(selectID(capability.upstreamModelEntry))
		if modelID == "" {
			continue
		}
		models = append(models, modelID)
		entry := upstreamMetadataFromCapabilityEntry(modelID, capability)
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(raw, &fields); err == nil {
			entry.CodexToolCapabilities = make(map[string]json.RawMessage)
			applyCodexToolCapabilities(entry.CodexToolCapabilities, fields, true)
		}
		if upstreamModelMetadataIsUseful(entry) {
			metadata[modelID] = entry
		}
	}
	return dedupeAndSortModelIDs(models), metadata, nil
}

func extractUpstreamModelRawEntries(body []byte) ([]json.RawMessage, error) {
	var response struct {
		Data   []json.RawMessage `json:"data"`
		Models json.RawMessage   `json:"models"`
	}
	if err := json.Unmarshal(body, &response); err == nil && (response.Data != nil || response.Models != nil) {
		entries := append([]json.RawMessage{}, response.Data...)
		if len(response.Models) > 0 && string(response.Models) != "null" {
			var list []json.RawMessage
			if err := json.Unmarshal(response.Models, &list); err == nil {
				entries = append(entries, list...)
			} else {
				// Antigravity keys its model catalog by the exact generation model ID.
				var models map[string]map[string]json.RawMessage
				if err := json.Unmarshal(response.Models, &models); err != nil {
					return nil, fmt.Errorf("parse upstream model catalog: %w", err)
				}
				for modelID, fields := range models {
					if fields == nil {
						fields = make(map[string]json.RawMessage)
					}
					fields["id"], _ = json.Marshal(modelID)
					raw, err := json.Marshal(fields)
					if err != nil {
						return nil, fmt.Errorf("parse upstream model metadata: %w", err)
					}
					entries = append(entries, raw)
				}
			}
		}
		return entries, nil
	}
	var entries []json.RawMessage
	if err := json.Unmarshal(body, &entries); err != nil {
		return nil, fmt.Errorf("parse upstream model catalog: %w", err)
	}
	return entries, nil
}

func upstreamMetadataFromCapabilityEntry(modelID string, entry upstreamModelCapabilityEntry) UpstreamModelMetadata {
	levels := reasoningLevelsFromRawEntries(entry.SupportedReasoningLevels)
	if len(levels) == 0 {
		levels = reasoningLevelsFromModelsDevOptions(entry.ReasoningOptions)
	}
	reasoning, structuredLevels, structuredDefault := parseUpstreamReasoning(entry.Reasoning)
	if reasoning != nil && strings.HasPrefix(strings.TrimSpace(string(entry.Reasoning)), "{") {
		levels = structuredLevels
		entry.DefaultReasoningLevel = structuredDefault
	}
	if reasoning == nil {
		reasoning = entry.SupportsThinking
	}
	if len(levels) == 0 && (reasoning == nil || *reasoning) && entry.SupportsThinking != nil && *entry.SupportsThinking {
		level := "high"
		fixedLevel := normalizeReasoningLevel(modelID[strings.LastIndex(modelID, "-")+1:])
		if fixedLevel == "ultra" || fixedLevel == "persistent" {
			fixedLevel = ""
		}
		if fixedLevel != "" && fixedLevel != "none" {
			level = fixedLevel
		} else if entry.ThinkingBudget != nil {
			switch budget := *entry.ThinkingBudget; {
			case budget < 0:
			case budget <= geminiThinkingBudgetLowMax:
				level = "low"
			case budget <= geminiThinkingBudgetMediumMax:
				level = "medium"
			}
		}
		if fixedLevel == "" || fixedLevel == "none" {
			// Bare and tiered AGY models accept configurable budgets. The fetched
			// thinkingBudget is their default, not the only supported budget.
			levels = []string{"low", "medium", "high"}
			if entry.DefaultReasoningLevel == "" {
				entry.DefaultReasoningLevel = level
			}
		} else {
			levels = []string{level}
		}
	}
	if reasoning != nil && !*reasoning {
		levels = nil
		entry.DefaultReasoningLevel = ""
	}
	if reasoning == nil && len(levels) > 0 {
		inferred := len(levels) != 1 || levels[0] != "none"
		reasoning = &inferred
	}
	modalities := entry.InputModalities
	if len(modalities) == 0 {
		modalities = entry.Modalities.Input
	}
	if len(modalities) == 0 && (entry.SupportsImages != nil || entry.SupportsThinking != nil || entry.MaxTokens > 0) {
		// AGY models accept text; image input requires an explicit capability.
		modalities = []string{"text"}
		if entry.SupportsImages != nil && *entry.SupportsImages {
			modalities = append(modalities, "image")
		}
	}
	contextWindow := entry.ContextWindow
	if contextWindow <= 0 {
		contextWindow = entry.MaxContextWindow
	}
	if contextWindow <= 0 {
		contextWindow = entry.Limit.Context
	}
	if contextWindow <= 0 {
		contextWindow = entry.MaxTokens
	}
	maxOutputTokens := entry.MaxOutputTokens
	if maxOutputTokens <= 0 {
		maxOutputTokens = entry.Limit.Output
	}
	if maxOutputTokens <= 0 {
		maxOutputTokens = entry.MaxOutputTokensCamel
	}
	defaultReasoningLevel := normalizeReasoningLevel(entry.DefaultReasoningLevel)
	if defaultReasoningLevel == "" && len(levels) > 0 && !strings.HasPrefix(strings.TrimSpace(string(entry.Reasoning)), "{") {
		defaultReasoningLevel = levels[0]
	}
	displayName := strings.TrimSpace(entry.DisplayName)
	if displayName == "" {
		displayName = strings.TrimSpace(entry.DisplayNameCamel)
	}
	if displayName == "" && strings.TrimSpace(entry.Name) != "" && strings.TrimSpace(entry.Name) != modelID {
		displayName = strings.TrimSpace(entry.Name)
	}
	return UpstreamModelMetadata{
		ID:                       modelID,
		DisplayName:              displayName,
		Description:              strings.TrimSpace(entry.Description),
		Reasoning:                reasoning,
		DefaultReasoningLevel:    defaultReasoningLevel,
		SupportedReasoningLevels: levels,
		InputModalities:          normalizeCodexInputModalities(modalities),
		ContextWindow:            contextWindow,
		MaxContextWindow:         entry.MaxContextWindow,
		MaxOutputTokens:          maxOutputTokens,
	}
}

func reasoningLevelsFromRawEntries(entries []json.RawMessage) []string {
	levels := make([]string, 0, len(entries))
	for _, raw := range entries {
		var effort string
		if err := json.Unmarshal(raw, &effort); err == nil {
			levels = append(levels, effort)
			continue
		}
		var level struct {
			Effort string `json:"effort"`
		}
		if err := json.Unmarshal(raw, &level); err == nil {
			levels = append(levels, level.Effort)
		}
	}
	return normalizeReasoningLevels(levels)
}

func normalizeReasoningLevels(levels []string) []string {
	seen := make(map[string]struct{}, len(levels))
	normalized := make([]string, 0, len(levels))
	for _, level := range levels {
		level = normalizeReasoningLevel(level)
		if level == "" {
			continue
		}
		if _, exists := seen[level]; exists {
			continue
		}
		seen[level] = struct{}{}
		normalized = append(normalized, level)
	}
	return normalized
}

func normalizeReasoningLevel(level string) string {
	level = strings.ToLower(strings.TrimSpace(level))
	switch level {
	case "off", "disabled":
		return "none"
	case "extra-high", "extra_high":
		return "xhigh"
	case "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "persistent":
		return level
	default:
		return ""
	}
}

func normalizeCodexInputModalities(modalities []string) []string {
	seen := make(map[string]struct{}, len(modalities))
	normalized := make([]string, 0, len(modalities))
	for _, modality := range modalities {
		modality = strings.ToLower(strings.TrimSpace(modality))
		switch {
		case modality == "text" || strings.HasPrefix(modality, "text/"):
			modality = "text"
		case modality == "image" || strings.HasPrefix(modality, "image/"):
			modality = "image"
		case modality == "audio" || strings.HasPrefix(modality, "audio/"):
			modality = "audio"
		default:
			continue
		}
		if _, exists := seen[modality]; exists {
			continue
		}
		seen[modality] = struct{}{}
		normalized = append(normalized, modality)
	}
	return normalized
}

func extractUpstreamModelIDsWithSelector(body []byte, selectID func(upstreamModelEntry) string) ([]string, error) {
	var response struct {
		Data   []upstreamModelEntry `json:"data"`
		Models []upstreamModelEntry `json:"models"`
	}
	if err := json.Unmarshal(body, &response); err != nil {
		var arrayResponse []upstreamModelEntry
		if arrayErr := json.Unmarshal(body, &arrayResponse); arrayErr != nil {
			return nil, fmt.Errorf("parse upstream model list: %w", err)
		}

		models := make([]string, 0, len(arrayResponse))
		for _, entry := range arrayResponse {
			models = append(models, selectID(entry))
		}
		return dedupeAndSortModelIDs(models), nil
	}

	models := make([]string, 0, len(response.Data)+len(response.Models))
	for _, entry := range response.Data {
		models = append(models, selectID(entry))
	}
	for _, entry := range response.Models {
		models = append(models, selectID(entry))
	}

	if len(models) == 0 {
		var arrayResponse []upstreamModelEntry
		if err := json.Unmarshal(body, &arrayResponse); err == nil {
			for _, entry := range arrayResponse {
				models = append(models, selectID(entry))
			}
		}
	}

	return dedupeAndSortModelIDs(models), nil
}

func upstreamModelEntryID(entry upstreamModelEntry) string {
	modelID := strings.TrimSpace(entry.ID)
	if modelID == "" {
		modelID = strings.TrimSpace(entry.Slug)
	}
	if modelID == "" {
		modelID = strings.TrimSpace(entry.Name)
	}
	return strings.TrimPrefix(modelID, "models/")
}

func grokUpstreamModelEntryID(entry upstreamModelEntry) string {
	candidates := []string{
		entry.Model,
		entry.ModelID,
		entry.ModelIDSnake,
		entry.ID,
		entry.Slug,
	}
	if len(entry.Meta) > 0 {
		var meta upstreamModelEntryMetadata
		if err := json.Unmarshal(entry.Meta, &meta); err == nil {
			candidates = append(candidates,
				meta.Model,
				meta.ModelID,
				meta.ModelIDSnake,
				meta.ID,
				meta.Slug,
				meta.Name,
			)
		}
	}
	// `name` is a display label in the Grok catalog, so keep it as the final
	// compatibility fallback rather than preferring it over protocol model IDs.
	candidates = append(candidates, entry.Name)
	for _, candidate := range candidates {
		modelID := strings.TrimSpace(candidate)
		if modelID != "" {
			return strings.TrimPrefix(modelID, "models/")
		}
	}
	return ""
}

func dedupeAndSortModelIDs(models []string) []string {
	seen := make(map[string]struct{}, len(models))
	result := make([]string, 0, len(models))
	for _, model := range models {
		model = strings.TrimSpace(model)
		if model == "" {
			continue
		}
		if _, exists := seen[model]; exists {
			continue
		}
		seen[model] = struct{}{}
		result = append(result, model)
	}
	sort.Strings(result)
	return result
}

func (s *AccountTestService) saveGrokCatalogObservation(ctx context.Context, account *Account, observation *GrokCatalogObservation) error {
	if s == nil || account == nil || !account.IsGrok() || account.ID <= 0 || observation == nil {
		return nil
	}
	snap, err := PersistGrokCatalogObservation(ctx, s.accountRepo, observation.owner, *observation)
	if err != nil {
		return err
	}
	rememberGrokObservedSnapshot(account, snap)
	return nil
}

func (s *AccountTestService) keepGrokCatalogFailure(ctx context.Context, account *Account, observation *GrokCatalogObservation) {
	if err := s.saveGrokCatalogObservation(ctx, account, observation); err != nil {
		slog.Warn("grok model catalog observation was not saved",
			"account_id", upstreamModelSyncAccountID(account),
			"platform", upstreamModelSyncPlatform(account),
			"error", err,
		)
	}
}
