package service

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"math/bits"
	"net/http"
	"net/url"

	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
	"golang.org/x/net/http/httpguts"
)

const codexAccountIdentitySourceContextKey = "openai_codex_account_identity_source"

// prepareCodexAccountIdentitySource resolves credential shadows once per selected
// attempt. The handler reuses gin.Context across failover attempts, so every entry
// point overwrites the staged source before projecting outbound identity.
func (s *OpenAIGatewayService) prepareCodexAccountIdentitySource(ctx context.Context, c *gin.Context, account *Account) (*Account, error) {
	source := account
	if account != nil && account.IsShadow() {
		resolved, err := resolveCredentialAccount(ctx, s.accountRepo, account)
		if err != nil {
			return nil, err
		}
		source = resolved
	}
	if c != nil {
		c.Set(codexAccountIdentitySourceContextKey, source)
		c.Set(codexMappedInstallationKey, nil)
	}
	return source, nil
}

func codexAccountIdentitySource(c *gin.Context, fallback *Account) *Account {
	if c != nil && requestCredentialOwnerBound(openAICodexTurnStateContext(c), fallback) {
		if owner, known := requestCredentialOwner(openAICodexTurnStateContext(c), fallback); known {
			return owner
		}
		return fallback // the context-aware mapper rejects ambiguous evidence
	}
	if c != nil {
		if staged, ok := c.Get(codexAccountIdentitySourceContextKey); ok {
			if source, ok := staged.(*Account); ok && source != nil {
				return source
			}
		}
	}
	return fallback
}

// codexAccountIdentityNamespace returns a stable, credential-scoped namespace.
// Multiple local rows that use the same ChatGPT account intentionally share the
// same namespace. Setup tokens use an irreversible bearer fingerprint because
// they have no refresh lifecycle or imported account metadata. Plus does not
// persist a fingerprint seed; remaining OAuth rows fall back to the
// credential-owning account ID.
func codexAccountIdentityNamespace(account *Account) string {
	if account == nil {
		return ""
	}
	// Native API keys are explicit credential owners. Organization/project values
	// are not verified identities and bearer rotation must not create a device.
	if account.Platform == PlatformOpenAI && account.Type == AccountTypeAPIKey {
		if ownerID := openAICodexCredentialOwnerID(account); ownerID > 0 {
			return fmt.Sprintf("apikey-account:%d", ownerID)
		}
		return ""
	}
	if !account.IsOpenAIOAuthLike() {
		return ""
	}
	if account.IsOpenAIAgentIdentity() {
		if key, err := agentIdentityKeyFromAccount(account); err == nil {
			digest := sha256.Sum256(key.privateKey[32:])
			return fmt.Sprintf("agent-runtime:%s:public-key:%x", key.runtimeID, digest[:])
		}
	}
	if upstreamAccountID := strings.TrimSpace(account.GetChatGPTAccountID()); upstreamAccountID != "" {
		if upstreamUserID := strings.TrimSpace(account.GetCredential("chatgpt_user_id")); upstreamUserID != "" {
			return "chatgpt:" + upstreamAccountID + ":user:" + upstreamUserID
		}
		return "chatgpt:" + upstreamAccountID
	}
	if account.Type == AccountTypeSetupToken {
		if token := strings.TrimSpace(account.GetOpenAIAccessToken()); token != "" {
			sum := sha256.Sum256([]byte("openai-setup-token:" + token))
			return fmt.Sprintf("setup-token:%x", sum[:16])
		}
	}
	if account.ID > 0 {
		return fmt.Sprintf("account:%d", account.ID)
	}
	return ""
}

// isolateOpenAIUpstreamSessionID preserves API-key isolation while adding the
// selected credential namespace. A failover cannot send the same session
// identity through two different credential owners.
func isolateOpenAIUpstreamSessionID(apiKeyID int64, account *Account, raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	namespace := codexAccountIdentityNamespace(account)
	if namespace == "" {
		return isolateOpenAISessionID(apiKeyID, raw)
	}
	sum := sha256.Sum256([]byte(fmt.Sprintf("u%d:a%s:%s", apiKeyID, namespace, raw)))
	return fmt.Sprintf("%x", sum[:8])
}

// resolveCodexAccountIdentityValue preserves the timestamp of a valid v7
// identifier while namespacing its random bits. Legacy and synthetic inputs use
// the shared durable mapping; no request-local clock becomes a session ID.
func resolveCodexAccountIdentityValue(ctx context.Context, account *Account, apiKeyID int64, kind, raw string) (string, error) {
	owner, err := codexRequestIdentityOwner(ctx, account)
	if err != nil {
		return "", err
	}
	return resolveCodexAccountIdentityValueForOwner(ctx, owner, apiKeyID, kind, raw)
}

// A staged shadow parent and a selected row must both use the grant acquired
// for this attempt. An ambiguous acquisition cannot fall back to mutable data.
func codexRequestIdentityOwner(ctx context.Context, account *Account) (*Account, error) {
	if ctx != nil && account != nil {
		if evidence, ok := ctx.Value(requestCredentialOwnerContextKey{}).(requestCredentialOwnerEvidence); ok &&
			(evidence.selected == outboundIdentityOwnerKey(account) || credentialOwnerKeyFromEvidence(evidence) == outboundIdentityOwnerKey(account)) {
			selected := evidence.selected.unsaved
			if selected == nil {
				selected = &Account{ID: evidence.selected.id}
			}
			owner, known := requestCredentialOwner(ctx, selected)
			if !known {
				return nil, fmt.Errorf("codex credential owner is unavailable")
			}
			return owner, nil
		}
	}
	return account, nil
}

func resolveCodexAccountIdentityValueForOwner(ctx context.Context, account *Account, apiKeyID int64, kind, raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	namespace := codexAccountIdentityNamespace(account)
	if raw == "" || namespace == "" {
		return raw, nil
	}
	// A key replacement may represent another upstream principal. Device scope
	// remains pinned to the configured account, but execution IDs must not retain
	// the old grant's namespace merely because its local row was reused.
	if kind != "installation" && account.Type == AccountTypeAPIKey {
		if key := strings.TrimSpace(account.GetCredential("api_key")); key != "" {
			digest := sha256.Sum256([]byte(key))
			namespace += fmt.Sprintf(":grant:%x", digest[:])
		}
	}
	mode := account.GetCodexFingerprintMode()
	if kind == "installation" && mode != codexFingerprintOff {
		if pin := account.GetOpenAIDeviceID(); pin != "" {
			return pin, nil
		}
		return resolveOutboundMappedID(ctx, "codex-installation-v2", namespace, 4)
	}
	if mode == codexFingerprintSession || mode == codexFingerprintFull {
		if kind == "session" || mode == codexFingerprintFull && kind == "thread" {
			return resolveOutboundMappedID(ctx, "codex-converged-"+kind+"-v2", namespace, 7)
		}
	}
	if kind == "window" {
		if split := strings.LastIndexByte(raw, ':'); split > 0 {
			if _, err := strconv.ParseUint(raw[split+1:], 10, 64); err == nil {
				thread, err := resolveCodexAccountIdentityValueForOwner(ctx, account, apiKeyID, "thread", raw[:split])
				return thread + raw[split:], err
			}
		}
		// Legacy window carriers have no recoverable counter; preserve their opaque
		// shape rather than invent a compaction transition.
		return resolveOutboundMappedID(ctx, "codex-legacy-window-v2", fmt.Sprintf("%d:%s:%s", apiKeyID, namespace, raw), 7)
	}
	scope := fmt.Sprintf("tenant:%d:owner:%s:kind:%s", apiKeyID, namespace, kind)
	version := 7
	if kind == "installation" {
		version = 4
	}
	if kind == "context-window" {
		// Codex 0.170 sends context_window_id in its model-facing display form
		// (`window003`) whenever the window was allocated instead of restored
		// from a UUIDv7 rollout. Turn metadata carries a string, so the tenant
		// mapping keeps the salt and digit width and only permutes the number.
		if mapped, ok := resolveCodexModelFacingIdentityValue(scope, raw); ok {
			return mapped, nil
		}
	}
	scope += ":value:" + raw
	if id, err := uuid.Parse(raw); err == nil && id.Version() == 7 && version == 7 {
		digest := sha256.Sum256([]byte("codex-id-v2:" + scope))
		copy(id[6:], digest[:10])
		id[6] = id[6]&0x0f | 0x70
		id[8] = id[8]&0x3f | 0x80
		return id.String(), nil
	}
	return resolveOutboundMappedID(ctx, "codex-identity-v2", scope, version)
}

// resolveCodexModelFacingIdentityValue maps a model-facing ID (`window003`) to a
// tenant-specific value of the same shape. Codex allocates these IDs from a salt
// plus zero-padded decimal digits, and turn metadata must carry the display form
// as a string, so an opaque UUID would both change the wire shape and lose the
// token economy the format exists for.
func resolveCodexModelFacingIdentityValue(scope, raw string) (string, bool) {
	digits := 0
	for digits < len(raw) && raw[len(raw)-1-digits] >= '0' && raw[len(raw)-1-digits] <= '9' {
		digits++
	}
	// ModelFacingId pads its decimal value to whole groups of three digits, so a
	// width outside that ladder is not an allocated ID and keeps the generic map.
	if digits < 3 || digits > 21 || digits%3 != 0 || digits == len(raw) {
		return "", false
	}
	salt := raw[:len(raw)-digits]
	for i := 0; i < len(salt); i++ {
		if salt[i] < 'a' || salt[i] > 'z' {
			return "", false
		}
	}
	value, err := strconv.ParseUint(raw[len(salt):], 10, 64)
	if err != nil {
		return "", false
	}
	start := uint64(0)
	end := uint64(999)
	for width := 3; width < digits; width += 3 {
		start = end + 1
		if start > ^uint64(0)/1000 {
			end = ^uint64(0)
		} else {
			end = start*1000 - 1
		}
	}
	if value < start || value > end {
		return "", false
	}

	// Like Codex's allocator, use a Feistel permutation and walk the cycle
	// until the result is back in the decimal pool. Each tenant and owner get
	// their own permutation, and distinct windows in that scope stay distinct.
	size := end - start + 1
	halfBits := (bits.Len64(size-1) + 1) / 2
	halfMask := uint64(1)<<halfBits - 1
	seed := sha256.Sum256(fmt.Appendf(nil, "codex-context-window-v3:%s:salt:%s:width:%d", scope, salt, digits))
	var input [sha256.Size + 1 + 8]byte
	copy(input[:], seed[:])
	slot := value - start
	for {
		left, right := slot>>halfBits, slot&halfMask
		for round := byte(0); round < 4; round++ {
			input[sha256.Size] = round
			binary.LittleEndian.PutUint64(input[sha256.Size+1:], right)
			hash := sha256.Sum256(input[:])
			left, right = right, left^(binary.LittleEndian.Uint64(hash[:])&halfMask)
		}
		slot = left<<halfBits | right
		if slot < size {
			return fmt.Sprintf("%s%0*d", salt, digits, start+slot), true
		}
	}
}

var codexAccountIdentityFields = []struct{ name, kind string }{
	{"installation_id", "installation"}, {"x-codex-installation-id", "installation"},
	{"session_id", "session"}, {"session-id", "session"},
	{"thread_id", "thread"}, {"thread-id", "thread"},
	{"parent_thread_id", "thread"}, {"x-codex-parent-thread-id", "thread"}, {"forked_from_thread_id", "thread"},
	{"turn_id", "turn"}, {"turn-id", "turn"}, {"parent_turn_id", "turn"}, {"root_turn_id", "turn"},
	{"window_id", "window"}, {"x-codex-window-id", "window"}, {"context_window_id", "context-window"},
	{"x-client-request-id", "thread"},
}

func applyCodexAccountIdentityFields(ctx context.Context, values map[string]any, account *Account, apiKeyID int64) (bool, error) {
	if values == nil || codexAccountIdentityNamespace(account) == "" {
		return false, nil
	}
	changed := false
	for _, field := range codexAccountIdentityFields {
		raw, ok := values[field.name].(string)
		if !ok || strings.TrimSpace(raw) == "" {
			continue
		}
		next, err := resolveCodexAccountIdentityValue(ctx, account, apiKeyID, field.kind, raw)
		if err != nil {
			return false, err
		}
		if next != raw {
			values[field.name] = next
			changed = true
		}
	}
	return changed, nil
}

func applyCodexAccountIdentityEmbeddedMetadata(ctx context.Context, values map[string]any, account *Account, apiKeyID int64) (bool, error) {
	raw := values[openAIWSTurnMetadataHeader]
	metadata := decodeCodexTurnMetadata(raw)
	if metadata == nil {
		return false, nil
	}
	changed, err := applyCodexAccountIdentityFields(ctx, metadata, account, apiKeyID)
	if _, isString := raw.(string); err != nil || (isString && !changed) {
		return changed, err
	}
	rebuilt, err := marshalCodexTurnMetadata(metadata)
	if err != nil {
		return false, err
	}
	values[openAIWSTurnMetadataHeader] = string(rebuilt)
	return true, nil
}

func applyCodexAccountIdentityClientMetadataMap(ctx context.Context, requestBody map[string]any, account *Account, apiKeyID int64, originator string) (bool, error) {
	var err error
	account, err = codexRequestIdentityOwner(ctx, account)
	if err != nil {
		return false, err
	}
	if requestBody == nil {
		return false, nil
	}
	changed := false
	clientMetadata, _ := requestBody["client_metadata"].(map[string]any)
	if clientMetadata != nil {
		// The official 0.180 client mirrors the thread originator into the body.
		// Only an existing declaration is synchronized; absent ones stay absent.
		if value, exists := clientMetadata["originator"]; exists && originator != "" && value != originator {
			clientMetadata["originator"] = originator
			changed = true
		}
	}
	if codexAccountIdentityNamespace(account) == "" {
		return changed, nil
	}
	if clientMetadata != nil {
		flatChanged, err := applyCodexAccountIdentityFields(ctx, clientMetadata, account, apiKeyID)
		if err != nil {
			return false, err
		}
		embeddedChanged, err := applyCodexAccountIdentityEmbeddedMetadata(ctx, clientMetadata, account, apiKeyID)
		if err != nil {
			return false, err
		}
		changed = changed || flatChanged || embeddedChanged
	}
	// Cache identity has its own tenant-only resolver and is independent of IDs.
	// In particular the client's prompt_cache_key is never rewritten: it is the
	// caller's logical cache key and must survive a credential-owner migration.
	return changed, nil
}

// applyCodexAccountIdentityClientMetadataRaw scopes only the small identity
// subobjects with gjson/sjson. The passthrough hot path never unmarshals the
// potentially multi-megabyte request body.
func applyCodexAccountIdentityClientMetadataRaw(body []byte, account *Account, apiKeyID int64, originator string, contexts ...context.Context) ([]byte, bool, error) {
	if len(body) == 0 || (codexAccountIdentityNamespace(account) == "" && strings.TrimSpace(originator) == "") || !gjson.ParseBytes(body).IsObject() {
		return body, false, nil
	}
	ctx := context.Background()
	if len(contexts) > 0 && contexts[0] != nil {
		ctx = contexts[0]
	}
	cm := gjson.GetBytes(body, "client_metadata")
	if !cm.IsObject() {
		return body, false, nil
	}
	values := map[string]any{}
	if err := decodeOpenAIJSONUseNumber([]byte(cm.Raw), &values); err != nil {
		return body, false, fmt.Errorf("decode client metadata: %w", err)
	}
	wrapper := map[string]any{"client_metadata": values}
	changed, err := applyCodexAccountIdentityClientMetadataMap(ctx, wrapper, account, apiKeyID, originator)
	if err != nil || !changed {
		return body, false, err
	}
	raw, err := json.Marshal(values)
	if err != nil {
		return body, false, err
	}
	next, err := sjson.SetRawBytes(body, "client_metadata", raw)
	return next, err == nil, err
}

func applyCodexAccountIdentityHeaders(ctx context.Context, headers http.Header, account *Account, apiKeyID int64) error {
	if headers == nil {
		return nil
	}
	var err error
	account, err = codexRequestIdentityOwner(ctx, account)
	if err != nil {
		return err
	}
	stripCodexDirectInstallationHeader(headers, account)
	if codexAccountIdentityNamespace(account) == "" {
		return nil
	}
	for _, field := range codexAccountIdentityFields {
		if field.name == "session_id" {
			continue
		}
		raw := strings.TrimSpace(headers.Get(field.name))
		if raw == "" {
			continue
		}
		mapped, err := resolveCodexAccountIdentityValue(ctx, account, apiKeyID, field.kind, raw)
		if err != nil {
			return err
		}
		headers.Set(field.name, mapped)
	}
	if raw := strings.TrimSpace(headers.Get(openAIWSTurnMetadataHeader)); raw != "" {
		if metadata := decodeCodexTurnMetadata(raw); metadata != nil {
			changed, err := applyCodexAccountIdentityFields(ctx, metadata, account, apiKeyID)
			if err != nil {
				return err
			}
			if changed {
				rebuilt, err := marshalCodexTurnMetadata(metadata)
				if err != nil {
					return err
				}
				headers.Set(openAIWSTurnMetadataHeader, string(rebuilt))
			}
		}
	}
	return nil
}

// Remove any client or override value before projecting trusted Responses metadata.
// Remote-control endpoints have their own carriers and do not call this helper.
func stripCodexDirectInstallationHeader(headers http.Header, account *Account) {
	if account == nil || account.Platform != PlatformOpenAI {
		return
	}
	for key := range headers {
		if strings.EqualFold(key, "x-codex-installation-id") {
			delete(headers, key)
		}
	}
}

const codexMappedInstallationKey = "codex_mapped_installation"

type codexMappedInstallation struct {
	namespace string
	value     string
}

// Only stage a value from the typed mapper. The same projection is used for
// HTTP and the WebSocket handshake, which has no access to the first payload.
func (s *OpenAIGatewayService) mapCodexOutboundMetadata(ctx context.Context, c *gin.Context, account *Account, body []byte) ([]byte, bool, error) {
	owner, err := codexRequestIdentityOwner(ctx, codexAccountIdentitySource(c, account))
	if err != nil {
		return body, false, err
	}
	if c != nil {
		c.Set(codexMappedInstallationKey, nil)
	}
	originator := s.resolveOpenAIOutboundIdentity(ctx, owner).Originator
	mapped, changed, err := applyCodexAccountIdentityClientMetadataRaw(body, owner, getAPIKeyIDFromContext(c), originator, ctx)
	if err == nil && changed && c != nil && owner.GetCodexFingerprintMode() == codexFingerprintOff {
		const field = "client_metadata.x-codex-installation-id"
		id := gjson.GetBytes(mapped, field)
		if id.Type == gjson.String && id.Str != gjson.GetBytes(body, field).String() {
			c.Set(codexMappedInstallationKey, codexMappedInstallation{codexAccountIdentityNamespace(owner), id.Str})
		}
	}
	return mapped, changed, err
}

// Codex 0.180.0 core/src/client.rs adds the installation header only on
// authenticated requests to supported Responses origins. This runs after all
// overrides, using the same owner projection that prepared client_metadata.
func finalizeCodexInstallationHeader(c *gin.Context, headers http.Header, owner *Account, destination string) {
	stripCodexDirectInstallationHeader(headers, owner)
	if owner == nil || owner.Platform != PlatformOpenAI ||
		codexAccountIdentityNamespace(owner) == "" || strings.TrimSpace(strings.TrimPrefix(headers.Get("Authorization"), "Bearer ")) == "" ||
		!strings.HasPrefix(headers.Get("Authorization"), "Bearer ") || !trustedCodexResponsesDestination(destination) {
		return
	}
	var installation string
	if ids := loadCodexFingerprintIDs(c, owner); ids != nil {
		installation = ids.installationID
	} else if c != nil && owner.GetCodexFingerprintMode() == codexFingerprintOff {
		value, _ := c.Get(codexMappedInstallationKey)
		if mapped, ok := value.(codexMappedInstallation); ok && mapped.namespace == codexAccountIdentityNamespace(owner) {
			installation = mapped.value
		}
	}
	if installation != "" && httpguts.ValidHeaderFieldValue(installation) {
		headers.Set("x-codex-installation-id", installation)
	}
}

func trustedCodexResponsesDestination(destination string) bool {
	u, err := url.Parse(destination)
	if err != nil || u.User != nil || u.Fragment != "" || (u.Scheme != "https" && u.Scheme != "wss") ||
		(u.Port() != "" && u.Port() != "443") || !strings.HasSuffix(u.EscapedPath(), "/responses") {
		return false
	}
	return officialCodexResponsesHost(u.Hostname())
}

func officialCodexResponsesHost(host string) bool {
	host = strings.TrimSuffix(strings.ToLower(host), ".")
	switch host {
	case "chatgpt.com", "chat.openai.com", "chatgpt-staging.com", "api.openai.com", "api.openai.org", "api.openai-staging.com",
		"gov.api.openai.com", "us.api.openai.com", "eu.api.openai.com", "au.api.openai.com", "ca.api.openai.com",
		"jp.api.openai.com", "in.api.openai.com", "sg.api.openai.com", "kr.api.openai.com", "gb.api.openai.com",
		"ae.api.openai.com", "mtls.api.openai.com", "mtls-us.api.openai.com", "mtls-eu.api.openai.com":
		return true
	}
	return strings.HasSuffix(host, ".chatgpt.com") || strings.HasSuffix(host, ".chatgpt-staging.com")
}
