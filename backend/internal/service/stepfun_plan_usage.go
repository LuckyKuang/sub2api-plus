package service

import (
	"math"
	"regexp"
	"strconv"
	"time"
	"unicode/utf16"

	"github.com/tidwall/gjson"
)

const stepFunPlanUsageExtraKey = "stepfun_plan_usage"
const stepFunUsageGenerationExtraKey = "stepfun_quota_generation"

var stepFunUsageExtraKeys = [...]string{
	stepFunPlanUsageExtraKey,
	stepFunUsageGenerationExtraKey,
	"stepfun_usage_updated_at",
	"stepfun_5h_used_percent", "stepfun_5h_reset_at", "stepfun_5h_unlimited",
	"stepfun_weekly_used_percent", "stepfun_weekly_reset_at", "stepfun_weekly_unlimited",
	"stepfun_monthly_used_percent", "stepfun_monthly_reset_at", "stepfun_monthly_unlimited",
	"stepfun_monthly_code_used_percent", "stepfun_monthly_code_reset_at", "stepfun_monthly_code_unlimited",
}

// StepFunPlanUsage is the display projection of the personal Plan snapshot.
// Token Plan Credits have their own unit and never enter the rolling tiers.
type StepFunPlanUsage struct {
	Family             string                `json:"family"`
	QuotaState         string                `json:"quota_state"`
	Credits            []StepFunCreditBucket `json:"credits,omitempty"`
	UnsupportedCredits bool                  `json:"unsupported_credits,omitempty"`
}

type StepFunCreditBucket struct {
	Type             string   `json:"type"`
	RemainingPercent *float64 `json:"remaining_percent,omitempty"`
	ResetsAtMS       int64    `json:"resets_at_ms,omitempty"`
	ExpiresAtMS      int64    `json:"expires_at_ms,omitempty"`
}

// stepFunPlanUsageSupported is the single eligibility rule for personal Plan
// usage. Manual API keys may be gateway/model credentials and must not be sent
// to the account usage endpoint merely because account_mode is "coding".
func stepFunPlanUsageSupported(account *Account) bool {
	return account != nil && account.Platform == PlatformStepFun && account.IsDomesticOAuth()
}

func stepFunUsageSnapshotMatches(account *Account) bool {
	if !stepFunPlanUsageSupported(account) {
		return false
	}
	generation, _ := account.Extra[stepFunUsageGenerationExtraKey].(string)
	return generation != "" && generation == cnQuotaGeneration(account)
}

// RedactStepFunUsageExtra filters a copied Extra map for the admin account DTO.
func RedactStepFunUsageExtra(account *Account, extra map[string]any) {
	delete(extra, stepFunUsageGenerationExtraKey)
	if !stepFunUsageSnapshotMatches(account) {
		for _, key := range stepFunUsageExtraKeys {
			delete(extra, key)
		}
	}
}

// parseStepPlanUsage validates the complete schema-1 personal snapshot before
// producing any observations. The caller has already validated JSON syntax.
func parseStepPlanUsage(body []byte, now time.Time) ([]CNQuotaTier, string, *StepFunPlanUsage) {
	root := gjson.ParseBytes(body)
	version := root.Get("schema_version")
	if version.Type != gjson.Number || version.Float() != 1 || root.Get("scope").String() != "personal_account" ||
		!stepPositiveInteger(root.Get("observed_at_ms"), float64(now.UnixMilli()+120000)) || !stepPositiveID(root.Get("account.id")) {
		return nil, "", nil
	}
	plan, quota := root.Get("plan"), root.Get("quota")
	family, planState, quotaState := plan.Get("family").String(), plan.Get("state").String(), quota.Get("state").String()
	name, subscription, allowed := plan.Get("name"), plan.Get("subscription"), quota.Get("allowed")
	if (planState != "known" && planState != "unavailable") || !stepNullableText(name) || !stepNullableText(quota.Get("reason")) ||
		(allowed.Type != gjson.True && allowed.Type != gjson.False) {
		return nil, "", nil
	}
	if subscription.Raw != "null" && (!subscription.IsObject() || !stepPositiveID(subscription.Get("id")) || !stepNullableTime(subscription.Get("expires_at_ms"))) {
		return nil, "", nil
	}
	if planState == "unavailable" && (name.Raw != "null" || subscription.Raw != "null") {
		return nil, "", nil
	}

	windows, buckets := quota.Get("windows"), quota.Get("credit_buckets")
	if !windows.IsArray() {
		return nil, "", nil
	}
	usage := &StepFunPlanUsage{Family: family, QuotaState: quotaState}
	switch family {
	case "coding":
		if quotaState != "known" || !buckets.IsArray() || len(buckets.Array()) != 0 {
			return nil, "", nil
		}
		tiers := parseStepCodingWindows(windows.Array())
		if tiers == nil {
			return nil, "", nil
		}
		return tiers, name.String(), usage
	case "token":
		if len(windows.Array()) != 0 || !parseStepCreditBuckets(buckets, usage) {
			return nil, "", nil
		}
	case "none":
		if quotaState != "known" || subscription.Raw != "null" || allowed.Bool() ||
			len(windows.Array()) != 0 || !buckets.IsArray() || len(buckets.Array()) != 0 {
			return nil, "", nil
		}
	default:
		return nil, "", nil
	}
	return nil, "", usage
}

func parseStepCodingWindows(windows []gjson.Result) []CNQuotaTier {
	if len(windows) != 2 {
		return nil
	}
	tiers := make([]CNQuotaTier, 0, len(windows))
	for _, w := range windows {
		var window string
		switch w.Get("id").String() {
		case "five_hour":
			window = "5h"
		case "weekly":
			window = "weekly"
		default:
			return nil
		}
		if len(tiers) > 0 && tiers[0].Window == window {
			return nil
		}
		limited, reset, used := w.Get("limited"), w.Get("resets_at_ms"), w.Get("used_percent")
		if (limited.Type != gjson.True && limited.Type != gjson.False) || !stepNullableTime(reset) {
			return nil
		}
		tier := CNQuotaTier{Window: window, Unlimited: !limited.Bool()}
		if tier.Unlimited {
			if used.Raw != "null" {
				return nil
			}
		} else {
			if !stepPercent(used) {
				return nil
			}
			tier.UsedPercent = used.Float()
			if reset.Type == gjson.Number {
				tier.ResetAt = time.UnixMilli(int64(reset.Float())).UTC().Format(time.RFC3339)
			}
		}
		tiers = append(tiers, tier)
	}
	return tiers
}

func parseStepCreditBuckets(raw gjson.Result, usage *StepFunPlanUsage) bool {
	if usage.QuotaState == "partial" {
		return raw.Raw == "null"
	}
	if usage.QuotaState != "known" || !raw.IsArray() {
		return false
	}
	buckets := raw.Array()
	if len(buckets) > 256 {
		return false
	}
	for _, b := range buckets {
		kind := b.Get("type")
		if kind.Type != gjson.String || len(utf16.Encode([]rune(kind.String()))) > 128 {
			return false
		}
		if kind.String() != "subscription" && kind.String() != "topup" {
			usage.UnsupportedCredits = true
			continue
		}
		total, totalOK := stepDecimal(b.Get("total"))
		_, remainingOK := stepDecimal(b.Get("remaining"))
		used, reset, expiry := b.Get("used_percent"), b.Get("resets_at_ms"), b.Get("expires_at_ms")
		if !totalOK || !remainingOK || (used.Raw != "null" && !stepPercent(used)) ||
			!stepNullableTime(reset) || !stepNullableTime(expiry) {
			return false
		}
		bucket := StepFunCreditBucket{Type: kind.String(), ResetsAtMS: int64(reset.Float()), ExpiresAtMS: int64(expiry.Float())}
		if total > 0 && used.Type == gjson.Number {
			remaining := 100 - used.Float()
			bucket.RemainingPercent = &remaining
		}
		usage.Credits = append(usage.Credits, bucket)
	}
	return true
}

func stepPercent(value gjson.Result) bool {
	return value.Type == gjson.Number && value.Float() >= 0 && value.Float() <= 100
}

func stepPositiveInteger(value gjson.Result, maximum float64) bool {
	return value.Type == gjson.Number && value.Float() > 0 && value.Float() <= maximum && math.Trunc(value.Float()) == value.Float()
}

func stepNullableTime(value gjson.Result) bool {
	return value.Raw == "null" || stepPositiveInteger(value, 8640000000000000)
}

var stepDecimalPattern = regexp.MustCompile(`^\d{1,19}$`)

func stepDecimal(value gjson.Result) (int64, bool) {
	if value.Type != gjson.String || !stepDecimalPattern.MatchString(value.String()) {
		return 0, false
	}
	number, err := strconv.ParseInt(value.String(), 10, 64)
	return number, err == nil
}

func stepPositiveID(value gjson.Result) bool {
	id, ok := stepDecimal(value)
	return ok && id > 0
}

func stepNullableText(value gjson.Result) bool {
	return value.Raw == "null" || (value.Type == gjson.String && len(utf16.Encode([]rune(value.String()))) <= 1024)
}
