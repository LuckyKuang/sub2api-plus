package service

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/cnoauth"
	"github.com/tidwall/gjson"
)

// prepareControlRequest keeps native grants on their credential issuer's fixed
// endpoints. It uses the same refresh coordinator and owner snapshot as inference.
func (s *CNOAuthService) prepareControlRequest(req *http.Request, a *Account) error {
	if _, err := a.StrictProxyURL(); err != nil {
		return err
	}
	a, err := snapshotCNControlAccount(a)
	if err != nil {
		return err
	}
	region, err := cnoauth.NormalizeRegion(a.Platform, a.GetCredential("oauth_region"))
	if err != nil {
		return err
	}
	if req.Method != http.MethodGet || req.URL.User != nil || req.URL.Fragment != "" || req.URL.RawQuery != "" {
		return errors.New("native OAuth control operation is not supported")
	}
	allowed := false
	switch a.Platform {
	case PlatformKimi:
		base := cnoauth.ModelBase(a.Platform, region)
		allowed = req.URL.String() == base+"/v1/models" || req.URL.String() == base+"/v1/usages"
	case PlatformDeepseek:
		allowed = req.URL.String() == "https://api.deepseek.com/models" || req.URL.String() == "https://platform.deepseek.com/api/v0/users/get_user_summary"
	}
	if !allowed {
		return errors.New("native OAuth control destination is not supported")
	}
	ctx := WithAccountOutboundIdentity(WithHTTPUpstreamRedirectsDisabled(withOAuthRefreshRequestPath(req.Context())), a)
	if a.Platform == PlatformKimi {
		refresher := NewCNTokenRefresher(PlatformKimi)
		if !refresher.CanRefresh(a) {
			return errors.New("native OAuth refresh token is missing")
		}
		if refresher.NeedsRefresh(a, 2*time.Minute) {
			fresh, err := s.RefreshAccount(ctx, a, false)
			if err != nil {
				return err
			}
			if !fresh.IsDomesticOAuth() || fresh.Platform != a.Platform || fresh.GetCredential("oauth_region") != a.GetCredential("oauth_region") || fresh.proxyURLOrEmpty() != a.proxyURLOrEmpty() {
				return errors.New("OAuth account changed; retry request")
			}
			a = fresh
		}
	}
	ctx = WithAccountOutboundIdentity(ctx, a)
	ctx, err = withCNControlRequestOwner(ctx, a)
	if err != nil {
		return err
	}
	token := strings.TrimSpace(a.GetCredential("access_token"))
	if token == "" {
		return errors.New("native OAuth access token is missing")
	}
	*req = *req.WithContext(ctx)
	deleteHeaderAllForms(req.Header, "Authorization")
	deleteHeaderAllForms(req.Header, "X-Api-Key")
	deleteHeaderAllForms(req.Header, "X-Dsh-Auth-Token")
	if a.Platform == PlatformDeepseek {
		req.Header.Set("X-Dsh-Auth-Token", token)
	} else {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	return nil
}

func (s *CNProviderQuotaService) queryNativePlanUsage(ctx context.Context, a *Account) (*CNProviderQuotaProbeResult, error) {
	target := cnoauth.ModelBase(a.Platform, a.GetCredential("oauth_region")) + "/v1/usages"
	apiKeyUsage := stepFunAPIKeyUsageMode(a) != ""
	if a.Platform == PlatformStepFun {
		target = cnoauth.ModelBase(a.Platform, a.GetCredential("oauth_region")) + "/usage"
	}
	if apiKeyUsage {
		target = stepFunPlanCNBase + "/usage"
		ctx = WithHTTPUpstreamRedirectsDisabled(ctx)
	}
	target, err := cnValidateProbeURL(s.cfg, target)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	oauth := s.cnOAuthService
	if oauth == nil {
		oauth = NewCNOAuthService(nil, nil, nil)
	}
	queryOwner := a
	send := func(attempt *http.Request) (*http.Response, error) {
		queryOwner = cnQuotaRequestOwner(attempt, cnControlRequestOwner(attempt.Context(), a))
		proxyURL, err := queryOwner.StrictProxyURL()
		if err != nil {
			return nil, err
		}
		attempt = prepareIsolatedOutboundRequest(attempt, queryOwner)
		if err := OutboundPreparationError(attempt.Context()); err != nil {
			return nil, err
		}
		return s.httpUpstream.Do(attempt, proxyURL, queryOwner.ID, maxInt(queryOwner.Concurrency, 1))
	}
	var resp *http.Response
	source := "native_oauth"
	if apiKeyUsage {
		key := strings.TrimSpace(a.GetCNAPIKey())
		if key == "" {
			return nil, errors.New("step plan API key is missing")
		}
		source = "api_key"
		req.Header.Set("Authorization", "Bearer "+key)
		resp, err = send(req)
	} else if a.Platform == PlatformKimi {
		resp, err = oauth.roundTripNativeOAuthWithPrepare(req, a, oauth.prepareKimiQuotaRequest, send)
	} else {
		if err = oauth.prepareRequest(req, a); err != nil {
			return nil, err
		}
		resp, err = send(req)
	}
	if err != nil || resp == nil || resp.Body == nil {
		if err != nil {
			return nil, err
		}
		return nil, errors.New("native OAuth usage request failed")
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(io.LimitReader(resp.Body, cnQuotaMaxBodyBytes+1))
	now := time.Now().UTC()
	result := &CNProviderQuotaProbeResult{Provider: a.Platform, Source: source, FetchedAt: now.Unix(), StatusCode: resp.StatusCode}
	if err != nil || len(body) > cnQuotaMaxBodyBytes {
		result.Error = "Native usage response unavailable"
		return result, nil
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		if a.Platform == PlatformStepFun {
			result.Error = stepFunUsageStatusError(resp.StatusCode)
		} else {
			result.Error = "Native usage response unavailable"
		}
		return result, nil
	}
	if !gjson.ValidBytes(body) {
		result.Error = "Native usage response unavailable"
		return result, nil
	}
	result.CredentialValid = true
	validSnapshot := false
	if a.Platform == PlatformKimi {
		if gjson.GetBytes(body, "usages").IsObject() {
			result.Tiers = parseKimiUsageTiers(body)
			validSnapshot = len(result.Tiers) > 0
		}
	} else {
		result.Tiers, result.PlanLevel, result.StepFunPlan = parseStepPlanUsage(body, now, apiKeyUsage)
		validSnapshot = result.StepFunPlan != nil
	}
	if !validSnapshot {
		result.Error = "Native usage contains no recognized quota observation"
		return result, nil
	}
	updates := cnQuotaSnapshotExtraUpdates(a.Platform, result.Tiers, now)
	if result.StepFunPlan != nil {
		updates[stepFunPlanUsageExtraKey] = result.StepFunPlan
	}
	if apiKeyUsage {
		updates[stepFunUsageErrorExtraKey] = nil
		updates[stepFunUsageErrorGenerationExtraKey] = nil
	}
	if cnQuotaRequiresGeneration(queryOwner) || result.StepFunPlan != nil {
		cnQuotaBoundExtraUpdates(queryOwner, updates)
	}
	result.Persisted, err = persistCNControlExtra(ctx, s.accountRepo, queryOwner, updates)
	if err != nil || !result.Persisted {
		if result.StepFunPlan != nil {
			result.StepFunPlan, result.Tiers, result.PlanLevel = nil, nil, ""
		}
		result.Error = "Native usage owner changed or snapshot persistence unavailable"
		return result, nil
	}
	result.Success = true
	return result, nil
}

func stepFunUsageStatusError(status int) string {
	switch status {
	case http.StatusUnauthorized:
		return "Step Plan usage authentication failed (HTTP 401)"
	case http.StatusForbidden:
		return "Step Plan usage credential scope not allowed (HTTP 403)"
	case http.StatusNotFound:
		return "Step Plan usage endpoint is unavailable (HTTP 404)"
	case http.StatusTooManyRequests:
		return "Step Plan usage rate limited (HTTP 429)"
	default:
		return fmt.Sprintf("Step Plan usage request failed (HTTP %d)", status)
	}
}

var deepSeekWalletDecimal = regexp.MustCompile(`(?i)^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$`)

// The account API exposes recharge wallets and bonus wallets independently.
// Currency conversion and the interpretation of bonus expiry belong upstream.
func (s *CNProviderBalanceService) queryDeepSeekOAuthWallet(ctx context.Context, a *Account) (*CNProviderBalanceResult, error) {
	target, err := cnValidateProbeURL(s.cfg, "https://platform.deepseek.com/api/v0/users/get_user_summary")
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	oauth := NewCNOAuthService(nil, nil, nil)
	if err = oauth.prepareControlRequest(req, a); err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	proxyURL, err := a.StrictProxyURL()
	if err != nil {
		return nil, err
	}
	resp, err := s.httpUpstream.Do(prepareIsolatedOutboundRequest(req, a), proxyURL, a.ID, maxInt(a.Concurrency, 1))
	if err != nil {
		return nil, errors.New("DeepSeek account wallet request failed")
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(io.LimitReader(resp.Body, cnBalanceMaxBodyBytes+1))
	now := time.Now().UTC()
	result := &CNProviderBalanceResult{Provider: PlatformDeepseek, FetchedAt: now.Unix(), StatusCode: resp.StatusCode}
	if err != nil || len(body) > cnBalanceMaxBodyBytes || resp.StatusCode != 200 || !gjson.ValidBytes(body) {
		result.Error = "Account wallet unavailable"
		return result, nil
	}
	root := gjson.ParseBytes(body)
	if root.Get("code").Type != gjson.Number || root.Get("code").Int() != 0 || root.Get("data.biz_code").Type != gjson.Number || root.Get("data.biz_code").Int() != 0 {
		result.Error = "Account wallet request rejected"
		return result, nil
	}
	payload := root.Get("data.biz_data")
	parse := func(value gjson.Result) ([]CNProviderBalanceEntry, bool) {
		if !value.IsArray() {
			return nil, false
		}
		var entries []CNProviderBalanceEntry
		for _, w := range value.Array() {
			currency := w.Get("currency").String()
			balance := w.Get("balance")
			amount, ok := cnParseF64(balance.Value())
			if (currency != "CNY" && currency != "USD") || balance.Type != gjson.String || !deepSeekWalletDecimal.MatchString(balance.String()) || !ok {
				return nil, false
			}
			entries = append(entries, CNProviderBalanceEntry{Currency: currency, Balance: amount})
		}
		return entries, true
	}
	normal, ok := parse(payload.Get("normal_wallets"))
	bonus, bonusOK := parse(payload.Get("bonus_wallets"))
	if !ok || !bonusOK || len(normal) == 0 {
		result.Error = "Account wallet contains no valid balance observation"
		return result, nil
	}
	result.Balances = normal
	result.BonusBalances = bonus
	result.Balance = normal[0].Balance
	result.Currency = normal[0].Currency
	spendable := make(map[string]float64, len(normal)+len(bonus))
	for _, w := range append(append([]CNProviderBalanceEntry{}, normal...), bonus...) {
		spendable[w.Currency] += w.Balance
	}
	for _, balance := range spendable {
		if balance > 0 {
			result.Available = true
		}
	}
	updates := cnBalanceExtraUpdates(PlatformDeepseek, result, now)
	updates["deepseek_bonus_balances"] = bonus
	result.Persisted, err = persistCNControlExtra(ctx, s.accountRepo, cnControlRequestOwner(req.Context(), a), updates)
	if err != nil || !result.Persisted {
		result.Error = "Account wallet owner changed or snapshot persistence unavailable"
		return result, nil
	}
	result.owner = cnControlRequestOwner(req.Context(), a)
	result.Success = true
	return result, nil
}
