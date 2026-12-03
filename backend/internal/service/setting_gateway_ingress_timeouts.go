package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"strings"
	"time"

	infraerrors "github.com/LuckyKuang/sub2api-plus/internal/pkg/errors"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/ingress"
)

const SettingKeyGatewayIngressTimeouts = "gateway_ingress_timeouts"

type GatewayIngressTimeoutRule struct {
	Domain         string `json:"domain"`
	TimeoutSeconds int64  `json:"timeout_seconds"`
}

func normalizeGatewayIngressTimeouts(rules []GatewayIngressTimeoutRule) ([]GatewayIngressTimeoutRule, error) {
	normalized := make([]GatewayIngressTimeoutRule, 0, len(rules))
	seen := make(map[string]bool, len(rules))
	for i, rule := range rules {
		domain := ingress.NormalizeDomain(strings.TrimSpace(rule.Domain))
		if domain == "" {
			return nil, infraerrors.BadRequest("INVALID_GATEWAY_INGRESS_TIMEOUT", fmt.Sprintf("Rule %d must specify an exact domain name", i+1))
		}
		if rule.TimeoutSeconds <= 0 || rule.TimeoutSeconds > math.MaxInt64/int64(time.Second) {
			return nil, infraerrors.BadRequest("INVALID_GATEWAY_INGRESS_TIMEOUT", fmt.Sprintf("Rule %d must specify a positive timeout in seconds", i+1))
		}
		if seen[domain] {
			return nil, infraerrors.BadRequest("INVALID_GATEWAY_INGRESS_TIMEOUT", fmt.Sprintf("Rule %d repeats a domain", i+1))
		}
		seen[domain] = true
		normalized = append(normalized, GatewayIngressTimeoutRule{Domain: domain, TimeoutSeconds: rule.TimeoutSeconds})
	}
	return normalized, nil
}

func parseGatewayIngressTimeouts(raw string) ([]GatewayIngressTimeoutRule, error) {
	var rules []GatewayIngressTimeoutRule
	if raw != "" {
		if err := json.Unmarshal([]byte(raw), &rules); err != nil {
			return nil, err
		}
	}
	return normalizeGatewayIngressTimeouts(rules)
}

type cachedGatewayIngressTimeouts struct {
	timeouts  map[string]time.Duration
	expiresAt time.Time
}

// GatewayIngressTimeout returns the current override for the exact domain.
func (s *SettingService) GatewayIngressTimeout(ctx context.Context, domain string) time.Duration {
	if s == nil || s.settingRepo == nil || domain == "" {
		return 0
	}
	cached := s.gatewayIngressTimeoutCache.Load()
	if cached != nil && time.Now().Before(cached.expiresAt) {
		return cached.timeouts[domain]
	}
	s.gatewayIngressTimeoutMu.Lock()
	defer s.gatewayIngressTimeoutMu.Unlock()
	cached = s.gatewayIngressTimeoutCache.Load()
	if cached != nil && time.Now().Before(cached.expiresAt) {
		return cached.timeouts[domain]
	}
	readCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	raw, err := s.settingRepo.GetValue(readCtx, SettingKeyGatewayIngressTimeouts)
	if errors.Is(err, ErrSettingNotFound) {
		err = nil
	}
	var rules []GatewayIngressTimeoutRule
	if err == nil {
		rules, err = parseGatewayIngressTimeouts(raw)
	}
	if err != nil {
		slog.Warn("gateway ingress timeout settings refresh failed", "code", "gateway_ingress_timeout_settings_unavailable")
		next := &cachedGatewayIngressTimeouts{expiresAt: time.Now().Add(5 * time.Second)}
		if cached != nil {
			next.timeouts = cached.timeouts
		}
		s.gatewayIngressTimeoutCache.Store(next)
		return next.timeouts[domain]
	}
	next := &cachedGatewayIngressTimeouts{
		timeouts: make(map[string]time.Duration, len(rules)), expiresAt: time.Now().Add(30 * time.Second),
	}
	for _, rule := range rules {
		next.timeouts[rule.Domain] = time.Duration(rule.TimeoutSeconds) * time.Second
	}
	s.gatewayIngressTimeoutCache.Store(next)
	return next.timeouts[domain]
}

func (s *SettingService) invalidateGatewayIngressTimeouts() {
	s.gatewayIngressTimeoutMu.Lock()
	defer s.gatewayIngressTimeoutMu.Unlock()
	s.gatewayIngressTimeoutCache.Store(nil)
}
