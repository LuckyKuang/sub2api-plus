package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/brandidentity"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/LuckyKuang/sub2api-plus/internal/auditcontent"
	infraerrors "github.com/LuckyKuang/sub2api-plus/internal/pkg/errors"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/httpclient"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/outboundidentity"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/pagination"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/servertiming"
)

const (
	ContentModerationModeOff      = "off"
	ContentModerationModeObserve  = "observe"
	ContentModerationModePreBlock = "pre_block"

	contentModerationAPIKeysModeAppend  = "append"
	contentModerationAPIKeysModeReplace = "replace"

	ContentModerationActionAllow           = "allow"
	ContentModerationActionBlock           = "block"
	ContentModerationActionHashBlock       = "hash_block"
	ContentModerationActionKeywordBlock    = "keyword_block"
	ContentModerationActionShadow          = "shadow"
	ContentModerationActionError           = "error"
	ContentModerationActionCyberPolicy     = "cyber_policy"     // cyber_policy 硬阻断的风控日志 action（与其余上游拒绝统一参与封号计数及排除策略）
	ContentModerationActionClaudeSafeguard = "claude_safeguard" // Claude Safeguard / refusal 风控日志 action（与 cyber_policy 同口径处置）
	ContentModerationActionOpenAISafety    = "openai_safety"    // 普通 OpenAI 模型非 cyber 上游安全拒绝留证 action
	ContentModerationActionSessionBlock    = "session_block"
	ContentModerationErrorCodePolicy       = "content_policy_violation"
	ContentModerationErrorCodeUnavailable  = "content_moderation_unavailable"

	contentModerationKeywordCategory = "keyword"

	ContentModerationKeywordModeKeywordOnly   = "keyword_only"
	ContentModerationKeywordModeKeywordAndAPI = "keyword_and_api"
	ContentModerationKeywordModeAPIOnly       = "api_only"

	ContentModerationTextAPIModeAuto     = "auto"
	ContentModerationTextAPIModeBlocking = "blocking"
	ContentModerationTextAPIModeObserve  = "observe"
	ContentModerationTextAPIModeOff      = "off"

	ContentModerationModelFilterAll     = "all"
	ContentModerationModelFilterInclude = "include"
	ContentModerationModelFilterExclude = "exclude"

	ContentModerationProtocolAnthropicMessages = "anthropic_messages"
	ContentModerationProtocolOpenAIResponses   = "openai_responses"
	ContentModerationProtocolOpenAILive        = "openai_live"
	ContentModerationProtocolOpenAIChat        = "openai_chat_completions"
	ContentModerationProtocolGemini            = "gemini"
	ContentModerationProtocolOpenAIImages      = "openai_images"
	ContentModerationProtocolTypeSafeSystemOne = "typesafe_systemone"
	ContentModerationProtocolProviderFiles     = "provider_files"

	defaultContentModerationBaseURL          = "https://api.openai.com"
	defaultContentModerationModel            = "omni-moderation-latest"
	defaultContentModerationTimeoutMS        = 3000
	defaultContentModerationCooldownSeconds  = 60
	defaultContentModerationFailureThreshold = 1
	maxContentModerationTimeoutMS            = 30000
	maxModerationInputRunes                  = 12000
	maxModerationExcerptRunes                = 240
	maxFlaggedModerationExcerptRunes         = 4000

	defaultContentModerationWorkerCount          = 4
	maxContentModerationWorkerCount              = 32
	defaultContentModerationQueueSize            = 32768
	maxContentModerationQueueSize                = 100000
	defaultContentModerationBanThreshold         = 10
	defaultContentModerationViolationWindowHours = 720
	defaultContentModerationBlockHTTPStatus      = http.StatusForbidden
	defaultContentModerationBlockMessage         = "内容审计命中风险规则，请调整输入后重试"
	defaultContentModerationRetryCount           = 2
	maxContentModerationRetryCount               = 5
	defaultContentModerationHitRetentionDays     = 180
	defaultContentModerationNonHitRetentionDays  = 3
	maxContentModerationRetentionDays            = 3650
	maxContentModerationNonHitRetentionDays      = 3
	contentModerationKeyRateLimitFreezeDuration  = time.Minute
	contentModerationKeyAuthFreezeDuration       = 10 * time.Minute
	contentModerationKeyHTTPErrorFreezeDuration  = 10 * time.Second
	maxContentModerationInputImages              = 16
	maxContentModerationTestImages               = maxContentModerationInputImages
	maxContentModerationTestImageBytes           = 8 * 1024 * 1024
	maxContentModerationTestImageDataURLBytes    = 12 * 1024 * 1024
	maxContentModerationBlockedKeywords          = 10000
	maxContentModerationBlockedKeywordRunes      = 200
	maxContentModerationModelFilterModels        = 1000
	maxContentModerationModelFilterRunes         = 200

	contentModerationCleanupInterval = 24 * time.Hour
	contentModerationCleanupTimeout  = 30 * time.Minute
	contentModerationCleanupDelay    = 5 * time.Minute

	contentModerationRuntimeCacheTTL       = time.Second
	contentModerationRuntimeRefreshTimeout = 5 * time.Second
)

var contentModerationCategoryOrder = []string{
	"harassment",
	"harassment/threatening",
	"hate",
	"hate/threatening",
	"illicit",
	"illicit/violent",
	"self-harm",
	"self-harm/intent",
	"self-harm/instructions",
	"sexual",
	"sexual/minors",
	"violence",
	"violence/graphic",
}

func ContentModerationDefaultThresholds() map[string]float64 {
	return map[string]float64{
		"harassment":             0.98,
		"harassment/threatening": 0.90,
		"hate":                   0.65,
		"hate/threatening":       0.65,
		"illicit":                0.95,
		"illicit/violent":        0.95,
		"self-harm":              0.65,
		"self-harm/intent":       0.85,
		"self-harm/instructions": 0.65,
		"sexual":                 0.65,
		"sexual/minors":          0.65,
		"violence":               0.95,
		"violence/graphic":       0.95,
	}
}

func ContentModerationCategories() []string {
	out := make([]string, len(contentModerationCategoryOrder))
	copy(out, contentModerationCategoryOrder)
	return out
}

type ContentModerationConfig struct {
	Enabled bool   `json:"enabled"`
	Mode    string `json:"mode"`
	BaseURL string `json:"base_url"`
	Model   string `json:"model"`
	// ProxyID 指定审计请求使用的代理服务器（IP管理-代理服务器），nil 表示直连。
	ProxyID              *int64                       `json:"proxy_id,omitempty"`
	APIKey               string                       `json:"api_key,omitempty"`
	APIKeys              []string                     `json:"api_keys,omitempty"`
	Endpoints            []ContentModerationEndpoint  `json:"endpoints,omitempty"`
	TimeoutMS            int                          `json:"timeout_ms"`
	SampleRate           int                          `json:"sample_rate"`
	AllGroups            bool                         `json:"all_groups"`
	GroupIDs             []int64                      `json:"group_ids"`
	RecordNonHits        bool                         `json:"record_non_hits"`
	Thresholds           map[string]float64           `json:"thresholds"`
	WorkerCount          int                          `json:"worker_count"`
	QueueSize            int                          `json:"queue_size"`
	BlockStatus          int                          `json:"block_status"`
	BlockMessage         string                       `json:"block_message"`
	EmailOnHit           bool                         `json:"email_on_hit"`
	AutoBanEnabled       bool                         `json:"auto_ban_enabled"`
	BanThreshold         int                          `json:"ban_threshold"`
	ViolationWindowHours int                          `json:"violation_window_hours"`
	RetryCount           int                          `json:"retry_count"`
	HitRetentionDays     int                          `json:"hit_retention_days"`
	NonHitRetentionDays  int                          `json:"non_hit_retention_days"`
	PreHashCheckEnabled  bool                         `json:"pre_hash_check_enabled"`
	BlockedKeywords      []string                     `json:"blocked_keywords"`
	KeywordBlockingMode  string                       `json:"keyword_blocking_mode"`
	TextAPIMode          string                       `json:"text_api_mode"`
	ModelFilter          ContentModerationModelFilter `json:"model_filter"`
	// CyberPolicyExcludeFromBanCount 为 true 时，上游安全/护栏拒绝（cyber_policy、claude_safeguard、
	// openai_safety）不参与自动封号计数：当次不判定封号，且历史上游拒绝行在
	// CountFlaggedByUserSince 中被排除（生图 image_safety 始终仅留证不计入封号）。
	// 默认 false（计入，与默认封号策略一致；旧配置 JSON 无此字段时反序列化为 false）。
	CyberPolicyExcludeFromBanCount bool `json:"cyber_policy_exclude_from_ban_count"`
	// CyberPolicyAutoBanEnabled 为 true 时，上游 cyber_policy 命中立即停用：
	// 普通用户封账号；管理员只禁用触发该请求的 API Key。默认 false。
	CyberPolicyAutoBanEnabled bool `json:"cyber_policy_auto_ban_enabled"`
	// SessionBlockEnabled 为 true 时，外部 Moderation API 阈值拦截会写入会话黑名单。
	// 默认 false。关键词拦截、hash_block、shadow、Prompt Guard 不写入。
	SessionBlockEnabled bool `json:"session_block_enabled"`
	// SessionBlockTTLSeconds 会话黑名单 TTL，默认 30 天。命中不续期；Redis 只缓存剩余 TTL，PostgreSQL 是权威来源。
	SessionBlockTTLSeconds int `json:"session_block_ttl_seconds"`
}

type ContentModerationEndpoint struct {
	ID               string   `json:"id"`
	Name             string   `json:"name"`
	Enabled          bool     `json:"enabled"`
	Priority         int      `json:"priority"`
	BaseURL          string   `json:"base_url"`
	Model            string   `json:"model"`
	ProxyID          *int64   `json:"proxy_id,omitempty"`
	APIKeys          []string `json:"api_keys,omitempty"`
	TimeoutMS        int      `json:"timeout_ms"`
	CooldownSeconds  int      `json:"cooldown_seconds"`
	FailureThreshold int      `json:"failure_threshold"`
	ManualPaused     bool     `json:"manual_paused"`
}

type ContentModerationEndpointView struct {
	ID               string                           `json:"id"`
	Name             string                           `json:"name"`
	Enabled          bool                             `json:"enabled"`
	Priority         int                              `json:"priority"`
	BaseURL          string                           `json:"base_url"`
	Model            string                           `json:"model"`
	ProxyID          *int64                           `json:"proxy_id"`
	APIKeyConfigured bool                             `json:"api_key_configured"`
	APIKeyCount      int                              `json:"api_key_count"`
	APIKeyMasks      []string                         `json:"api_key_masks"`
	APIKeyStatuses   []ContentModerationAPIKeyStatus  `json:"api_key_statuses"`
	TimeoutMS        int                              `json:"timeout_ms"`
	CooldownSeconds  int                              `json:"cooldown_seconds"`
	FailureThreshold int                              `json:"failure_threshold"`
	ManualPaused     bool                             `json:"manual_paused"`
	Runtime          ContentModerationEndpointRuntime `json:"runtime"`
}

type ContentModerationEndpointRuntime struct {
	Status        string     `json:"status"`
	FailureCount  int        `json:"failure_count"`
	LastError     string     `json:"last_error"`
	LastSuccessAt *time.Time `json:"last_success_at,omitempty"`
	LastFailureAt *time.Time `json:"last_failure_at,omitempty"`
	CooldownUntil *time.Time `json:"cooldown_until,omitempty"`
	HalfOpen      bool       `json:"half_open"`
}

type ContentModerationConfigView struct {
	Enabled                        bool                            `json:"enabled"`
	Mode                           string                          `json:"mode"`
	BaseURL                        string                          `json:"base_url"`
	Model                          string                          `json:"model"`
	ProxyID                        *int64                          `json:"proxy_id"`
	APIKeyConfigured               bool                            `json:"api_key_configured"`
	APIKeyMasked                   string                          `json:"api_key_masked"`
	APIKeyCount                    int                             `json:"api_key_count"`
	APIKeyMasks                    []string                        `json:"api_key_masks"`
	APIKeyStatuses                 []ContentModerationAPIKeyStatus `json:"api_key_statuses"`
	Endpoints                      []ContentModerationEndpointView `json:"endpoints"`
	TimeoutMS                      int                             `json:"timeout_ms"`
	SampleRate                     int                             `json:"sample_rate"`
	AllGroups                      bool                            `json:"all_groups"`
	GroupIDs                       []int64                         `json:"group_ids"`
	RecordNonHits                  bool                            `json:"record_non_hits"`
	Thresholds                     map[string]float64              `json:"thresholds"`
	WorkerCount                    int                             `json:"worker_count"`
	QueueSize                      int                             `json:"queue_size"`
	BlockStatus                    int                             `json:"block_status"`
	BlockMessage                   string                          `json:"block_message"`
	EmailOnHit                     bool                            `json:"email_on_hit"`
	AutoBanEnabled                 bool                            `json:"auto_ban_enabled"`
	BanThreshold                   int                             `json:"ban_threshold"`
	ViolationWindowHours           int                             `json:"violation_window_hours"`
	RetryCount                     int                             `json:"retry_count"`
	HitRetentionDays               int                             `json:"hit_retention_days"`
	NonHitRetentionDays            int                             `json:"non_hit_retention_days"`
	PreHashCheckEnabled            bool                            `json:"pre_hash_check_enabled"`
	BlockedKeywords                []string                        `json:"blocked_keywords"`
	KeywordBlockingMode            string                          `json:"keyword_blocking_mode"`
	TextAPIMode                    string                          `json:"text_api_mode"`
	ModelFilter                    ContentModerationModelFilter    `json:"model_filter"`
	CyberPolicyExcludeFromBanCount bool                            `json:"cyber_policy_exclude_from_ban_count"`
	CyberPolicyAutoBanEnabled      bool                            `json:"cyber_policy_auto_ban_enabled"`
	SessionBlockEnabled            bool                            `json:"session_block_enabled"`
	SessionBlockTTLSeconds         int                             `json:"session_block_ttl_seconds"`
}

type ContentModerationAPIKeyStatus struct {
	Index          int        `json:"index"`
	KeyHash        string     `json:"key_hash"`
	Masked         string     `json:"masked"`
	Status         string     `json:"status"`
	FailureCount   int        `json:"failure_count"`
	SuccessCount   int64      `json:"success_count"`
	LastError      string     `json:"last_error"`
	LastCheckedAt  *time.Time `json:"last_checked_at,omitempty"`
	FrozenUntil    *time.Time `json:"frozen_until,omitempty"`
	LastLatencyMS  int        `json:"last_latency_ms"`
	LastHTTPStatus int        `json:"last_http_status"`
	LastTested     bool       `json:"last_tested"`
	Configured     bool       `json:"configured"`
}

type ContentModerationAPIKeyLoad struct {
	Index          int    `json:"index"`
	KeyHash        string `json:"key_hash"`
	Masked         string `json:"masked"`
	Status         string `json:"status"`
	Active         int64  `json:"active"`
	Total          int64  `json:"total"`
	Success        int64  `json:"success"`
	Errors         int64  `json:"errors"`
	AvgLatencyMS   int64  `json:"avg_latency_ms"`
	LastLatencyMS  int    `json:"last_latency_ms"`
	LastHTTPStatus int    `json:"last_http_status"`
}

type TestContentModerationAPIKeysInput struct {
	EndpointID string   `json:"endpoint_id"`
	APIKeys    []string `json:"api_keys"`
	BaseURL    string   `json:"base_url"`
	Model      string   `json:"model"`
	TimeoutMS  int      `json:"timeout_ms"`
	// ProxyID nil 表示沿用已保存配置的代理；<=0 表示强制直连测试；>0 表示指定代理测试。
	ProxyID *int64   `json:"proxy_id"`
	Prompt  string   `json:"prompt"`
	Images  []string `json:"images"`
}

type TestContentModerationAPIKeysResult struct {
	Items       []ContentModerationAPIKeyStatus   `json:"items"`
	AuditResult *ContentModerationTestAuditResult `json:"audit_result,omitempty"`
	ImageCount  int                               `json:"image_count"`
}

type ContentModerationTestAuditResult struct {
	Flagged         bool               `json:"flagged"`
	HighestCategory string             `json:"highest_category"`
	HighestScore    float64            `json:"highest_score"`
	CompositeScore  float64            `json:"composite_score"`
	CategoryScores  map[string]float64 `json:"category_scores"`
	Thresholds      map[string]float64 `json:"thresholds"`
}

type UpdateContentModerationConfigInput struct {
	Enabled *bool   `json:"enabled"`
	Mode    *string `json:"mode"`
	BaseURL *string `json:"base_url"`
	Model   *string `json:"model"`
	// ProxyID nil 表示不修改；<=0 表示清除代理（恢复直连）；>0 表示指定代理。
	ProxyID                        *int64                        `json:"proxy_id"`
	APIKey                         *string                       `json:"api_key"`
	APIKeys                        *[]string                     `json:"api_keys"`
	APIKeysMode                    string                        `json:"api_keys_mode"`
	DeleteAPIKeyHashes             *[]string                     `json:"delete_api_key_hashes"`
	ClearAPIKey                    bool                          `json:"clear_api_key"`
	Endpoints                      *[]ContentModerationEndpoint  `json:"endpoints"`
	TimeoutMS                      *int                          `json:"timeout_ms"`
	SampleRate                     *int                          `json:"sample_rate"`
	AllGroups                      *bool                         `json:"all_groups"`
	GroupIDs                       *[]int64                      `json:"group_ids"`
	RecordNonHits                  *bool                         `json:"record_non_hits"`
	Thresholds                     *map[string]float64           `json:"thresholds"`
	WorkerCount                    *int                          `json:"worker_count"`
	QueueSize                      *int                          `json:"queue_size"`
	BlockStatus                    *int                          `json:"block_status"`
	BlockMessage                   *string                       `json:"block_message"`
	EmailOnHit                     *bool                         `json:"email_on_hit"`
	AutoBanEnabled                 *bool                         `json:"auto_ban_enabled"`
	BanThreshold                   *int                          `json:"ban_threshold"`
	ViolationWindowHours           *int                          `json:"violation_window_hours"`
	RetryCount                     *int                          `json:"retry_count"`
	HitRetentionDays               *int                          `json:"hit_retention_days"`
	NonHitRetentionDays            *int                          `json:"non_hit_retention_days"`
	PreHashCheckEnabled            *bool                         `json:"pre_hash_check_enabled"`
	BlockedKeywords                *[]string                     `json:"blocked_keywords"`
	KeywordBlockingMode            *string                       `json:"keyword_blocking_mode"`
	TextAPIMode                    *string                       `json:"text_api_mode"`
	ModelFilter                    *ContentModerationModelFilter `json:"model_filter"`
	CyberPolicyExcludeFromBanCount *bool                         `json:"cyber_policy_exclude_from_ban_count"`
	CyberPolicyAutoBanEnabled      *bool                         `json:"cyber_policy_auto_ban_enabled"`
	SessionBlockEnabled            *bool                         `json:"session_block_enabled"`
	SessionBlockTTLSeconds         *int                          `json:"session_block_ttl_seconds"`
}

type ContentModerationModelFilter struct {
	Type   string   `json:"type"`
	Models []string `json:"models"`
}

type ContentModerationCheckInput struct {
	// riskControlLogOnly 来自 cyber policy 用户白名单，在准入时捕获并由异步任务保留。
	// 它只把命中降级为可观测，不影响 Plus 既有的 session_block/shadow 动作语义。
	riskControlLogOnly bool
	RequestID          string
	UserID             int64
	UserEmail          string
	APIKeyID           int64
	APIKeyName         string
	GroupID            *int64
	GroupName          string
	Endpoint           string
	Provider           string
	Model              string
	Protocol           string
	Body               []byte
	Stage              string
	// PromptTextAuthority is true only when blocking Prompt Guard covers this
	// exact request. Auto mode may then observe external text moderation while
	// leaving local checks and image moderation authoritative.
	PromptTextAuthority bool
	SessionID           string
	AdminUser           bool
}

type ContentModerationInput struct {
	Text   string
	Images []string
}

func (in *ContentModerationInput) Normalize() {
	if in == nil {
		return
	}
	in.Text = trimRunes(normalizeContentModerationText(in.Text), maxModerationInputRunes)
	in.Images = normalizeModerationImages(in.Images)
}

func (in ContentModerationInput) IsEmpty() bool {
	return strings.TrimSpace(in.Text) == "" && len(in.Images) == 0
}

func (in ContentModerationInput) ModerationInput() any {
	images := limitContentModerationImages(in.Images)
	if len(images) == 0 {
		return in.Text
	}
	parts := make([]moderationAPIInputPart, 0, len(images)+1)
	if strings.TrimSpace(in.Text) != "" {
		parts = append(parts, moderationAPIInputPart{Type: "text", Text: in.Text})
	}
	for _, image := range images {
		parts = append(parts, moderationAPIInputPart{
			Type:     "image_url",
			ImageURL: &moderationAPIImageURLRef{URL: image},
		})
	}
	return parts
}

func (in ContentModerationInput) ExcerptText() string {
	return in.Text
}

func (in ContentModerationInput) Hash() string {
	h := sha256.New()
	_, _ = h.Write([]byte("text:"))
	_, _ = h.Write([]byte(in.Text))
	for _, image := range in.Images {
		imageHash := sha256.Sum256([]byte(image))
		_, _ = h.Write([]byte("\nimage:"))
		_, _ = h.Write([]byte(hex.EncodeToString(imageHash[:])))
	}
	return hex.EncodeToString(h.Sum(nil))
}

type ContentModerationDecision struct {
	Allowed         bool               `json:"allowed"`
	Blocked         bool               `json:"blocked"`
	Flagged         bool               `json:"flagged"`
	Message         string             `json:"message"`
	StatusCode      int                `json:"status_code"`
	InputHash       string             `json:"input_hash,omitempty"`
	HighestCategory string             `json:"highest_category"`
	HighestScore    float64            `json:"highest_score"`
	CategoryScores  map[string]float64 `json:"category_scores"`
	Action          string             `json:"action"`
	ErrorCode       string             `json:"error_code,omitempty"`
}

type ContentModerationLog struct {
	ID                     int64              `json:"id"`
	RequestID              string             `json:"request_id"`
	UserID                 *int64             `json:"user_id,omitempty"`
	UserEmail              string             `json:"user_email"`
	APIKeyID               *int64             `json:"api_key_id,omitempty"`
	APIKeyName             string             `json:"api_key_name"`
	GroupID                *int64             `json:"group_id,omitempty"`
	GroupName              string             `json:"group_name"`
	ModerationEndpointID   string             `json:"moderation_endpoint_id"`
	ModerationEndpointName string             `json:"moderation_endpoint_name"`
	Endpoint               string             `json:"endpoint"`
	Provider               string             `json:"provider"`
	Model                  string             `json:"model"`
	Mode                   string             `json:"mode"`
	Action                 string             `json:"action"`
	Flagged                bool               `json:"flagged"`
	HighestCategory        string             `json:"highest_category"`
	HighestScore           float64            `json:"highest_score"`
	MatchedKeyword         string             `json:"matched_keyword"`
	CategoryScores         map[string]float64 `json:"category_scores"`
	ThresholdSnapshot      map[string]float64 `json:"threshold_snapshot"`
	InputExcerpt           string             `json:"input_excerpt"`
	InputContent           string             `json:"input_content"`
	InputContentTruncated  bool               `json:"input_content_truncated"`
	UpstreamLatencyMS      *int               `json:"upstream_latency_ms,omitempty"`
	Error                  string             `json:"error"`
	ViolationCount         int                `json:"violation_count"`
	AutoBanned             bool               `json:"auto_banned"`
	EmailSent              bool               `json:"email_sent"`
	UserStatus             string             `json:"user_status"`
	QueueDelayMS           *int               `json:"queue_delay_ms,omitempty"`
	CreatedAt              time.Time          `json:"created_at"`
	Protocol               string             `json:"-"`
	Stage                  string             `json:"-"`
	BodyBytes              int                `json:"-"`
}

type ContentModerationLogFilter struct {
	Pagination pagination.PaginationParams
	Result     string
	GroupID    *int64
	Endpoint   string
	Search     string
	From       *time.Time
	To         *time.Time
}

type ContentModerationCleanupResult struct {
	DeletedHit    int64     `json:"deleted_hit"`
	DeletedNonHit int64     `json:"deleted_non_hit"`
	FinishedAt    time.Time `json:"finished_at"`
}

type ContentModerationRuntimeStatus struct {
	Enabled                      bool                            `json:"enabled"`
	RiskControlEnabled           bool                            `json:"risk_control_enabled"`
	Mode                         string                          `json:"mode"`
	TextAPIMode                  string                          `json:"text_api_mode"`
	WorkerCount                  int                             `json:"worker_count"`
	MaxWorkers                   int                             `json:"max_workers"`
	ActiveWorkers                int                             `json:"active_workers"`
	IdleWorkers                  int                             `json:"idle_workers"`
	QueueSize                    int                             `json:"queue_size"`
	QueueLength                  int                             `json:"queue_length"`
	QueueUsagePercent            float64                         `json:"queue_usage_percent"`
	Enqueued                     int64                           `json:"enqueued"`
	Dropped                      int64                           `json:"dropped"`
	Processed                    int64                           `json:"processed"`
	Errors                       int64                           `json:"errors"`
	ExtractionAttempted          int64                           `json:"extraction_attempted"`
	ExtractionSucceeded          int64                           `json:"extraction_succeeded"`
	ExtractionEmpty              int64                           `json:"extraction_empty"`
	ExtractionFailed             int64                           `json:"extraction_failed"`
	PreBlockActive               int                             `json:"pre_block_active"`
	PreBlockChecked              int64                           `json:"pre_block_checked"`
	PreBlockAllowed              int64                           `json:"pre_block_allowed"`
	PreBlockBlocked              int64                           `json:"pre_block_blocked"`
	PreBlockErrors               int64                           `json:"pre_block_errors"`
	PreBlockAvgLatencyMS         int64                           `json:"pre_block_avg_latency_ms"`
	PreBlockAPIKeyActive         int64                           `json:"pre_block_api_key_active"`
	PreBlockAPIKeyAvailableCount int64                           `json:"pre_block_api_key_available_count"`
	PreBlockAPIKeyTotalCalls     int64                           `json:"pre_block_api_key_total_calls"`
	PreBlockAPIKeyLoads          []ContentModerationAPIKeyLoad   `json:"pre_block_api_key_loads"`
	APIKeyStatuses               []ContentModerationAPIKeyStatus `json:"api_key_statuses"`
	Endpoints                    []ContentModerationEndpointView `json:"endpoints"`
	FlaggedHashCount             int64                           `json:"flagged_hash_count"`
	LastCleanupAt                *time.Time                      `json:"last_cleanup_at,omitempty"`
	LastCleanupDeletedHit        int64                           `json:"last_cleanup_deleted_hit"`
	LastCleanupDeletedNonHit     int64                           `json:"last_cleanup_deleted_non_hit"`
	BlockedSessionCount          int64                           `json:"blocked_session_count"`
}

type ContentModerationUnbanUserResult struct {
	UserID int64  `json:"user_id"`
	Status string `json:"status"`
}

type ContentModerationDeleteHashResult struct {
	InputHash string `json:"input_hash"`
	Deleted   bool   `json:"deleted"`
}

type ContentModerationClearHashesResult struct {
	Deleted int64 `json:"deleted"`
}

type ContentModerationRepository interface {
	CreateLog(ctx context.Context, log *ContentModerationLog) error
	ListLogs(ctx context.Context, filter ContentModerationLogFilter) ([]ContentModerationLog, *pagination.PaginationResult, error)
	// CountFlaggedByUserSince 统计窗口内计入封号的违规次数（排除 hash_block、session_block、shadow 与生图 image_safety；
	// excludeCyberPolicy 为 true 时额外排除上游拒绝行：cyber_policy / claude_safeguard / openai_safety）。
	CountFlaggedByUserSince(ctx context.Context, userID int64, since time.Time, excludeCyberPolicy bool) (int, error)
	CleanupExpiredLogs(ctx context.Context, hitBefore time.Time, nonHitBefore time.Time) (*ContentModerationCleanupResult, error)
	// UpdateLogEmailSent 回写邮件发送结果（F7：CreateLog 先行后补 EmailSent）。
	UpdateLogEmailSent(ctx context.Context, id int64, sent bool) error
	UpsertSessionBlock(ctx context.Context, block *ContentModerationSessionBlock) error
	ListSessionBlocks(ctx context.Context, filter ContentModerationSessionBlockFilter) ([]ContentModerationSessionBlock, *pagination.PaginationResult, error)
	GetSessionBlockByKey(ctx context.Context, blockKey string) (*ContentModerationSessionBlock, error)
	DeleteSessionBlockByKey(ctx context.Context, blockKey string) (int64, error)
	ClearSessionBlocks(ctx context.Context) (int64, error)
	CountActiveSessionBlocks(ctx context.Context, now time.Time) (int64, error)
	DeleteExpiredSessionBlocks(ctx context.Context, now time.Time) (int64, error)
}

type ContentModerationHashCache interface {
	RecordFlaggedInputHash(ctx context.Context, inputHash string) error
	HasFlaggedInputHash(ctx context.Context, inputHash string) (bool, error)
	DeleteFlaggedInputHash(ctx context.Context, inputHash string) (bool, error)
	ClearFlaggedInputHashes(ctx context.Context) (int64, error)
	CountFlaggedInputHashes(ctx context.Context) (int64, error)
	RecordBlockedSession(ctx context.Context, blockKey string, ttl time.Duration) error
	HasBlockedSession(ctx context.Context, blockKey string) (bool, error)
	DeleteBlockedSession(ctx context.Context, blockKey string) (bool, error)
	ClearBlockedSessions(ctx context.Context) (int64, error)
}

// ContentModerationEndpointStateStore is an optional distributed circuit
// store implemented by the Redis-backed hash cache. Keeping it separate
// preserves lightweight test implementations of ContentModerationHashCache.
type ContentModerationEndpointStateStore interface {
	ClaimEndpoint(ctx context.Context, endpointID string, probeTTL time.Duration) (claimed bool, halfOpen bool, err error)
	OpenEndpoint(ctx context.Context, endpointID string, cooldown time.Duration) error
	CloseEndpoint(ctx context.Context, endpointID string) error
	ReleaseEndpointProbe(ctx context.Context, endpointID string) error
}

type ContentModerationService struct {
	settingRepo              SettingRepository
	repo                     ContentModerationRepository
	hashCache                ContentModerationHashCache
	groupRepo                GroupRepository
	userRepo                 UserRepository
	proxyRepo                ProxyRepository
	authCacheInvalidator     APIKeyAuthCacheInvalidator
	apiKeyRepo               contentModerationAPIKeyMutator
	emailService             *EmailService
	httpClient               *http.Client
	moderationProxyCache     atomic.Pointer[moderationProxyURLCacheEntry]
	asyncQueue               chan contentModerationTask
	workerCount              int
	apiKeyCursor             atomic.Uint64
	asyncActive              atomic.Int64
	asyncEnqueued            atomic.Int64
	asyncDropped             atomic.Int64
	asyncProcessed           atomic.Int64
	asyncErrors              atomic.Int64
	extractionAttempted      atomic.Int64
	extractionSucceeded      atomic.Int64
	extractionEmpty          atomic.Int64
	extractionFailed         atomic.Int64
	preBlockActive           atomic.Int64
	preBlockChecked          atomic.Int64
	preBlockAllowed          atomic.Int64
	preBlockBlocked          atomic.Int64
	preBlockErrors           atomic.Int64
	preBlockLatencyTotalMS   atomic.Int64
	lastCleanupUnix          atomic.Int64
	lastCleanupDeletedHit    atomic.Int64
	lastCleanupDeletedNonHit atomic.Int64
	runtimeSnapshot          atomic.Pointer[contentModerationRuntimeSnapshot]
	runtimeRefreshMu         sync.Mutex
	runtimeCacheTTL          time.Duration
	runtimeRefreshRetryAt    atomic.Int64
	keyHealthMu              sync.Mutex
	keyHealth                map[string]*contentModerationKeyHealth
	endpointHealthMu         sync.Mutex
	endpointHealth           map[string]*contentModerationEndpointHealth
	// stopCh is closed by Stop; workers tracks the goroutines started by
	// NewContentModerationService so Stop can wait for them to exit.
	stopCh   chan struct{}
	stopOnce sync.Once
	workers  sync.WaitGroup
}

type contentModerationRuntimeSnapshot struct {
	allowlistedUsers   map[int64]struct{}
	riskControlEnabled bool
	config             *ContentModerationConfig
	keywordMatcher     *contentModerationKeywordMatcher
	configDigest       [sha256.Size]byte
	loadedAt           time.Time
}

type contentModerationTask struct {
	input            ContentModerationCheckInput
	content          ContentModerationInput
	inputHash        string
	log              *ContentModerationLog
	config           *ContentModerationConfig
	recordHash       bool
	applySideEffects bool
	shadowOnly       bool
	enqueuedAt       time.Time
}

type contentModerationKeyHealth struct {
	Hash           string
	Masked         string
	FailureCount   int
	SuccessCount   int64
	LastError      string
	LastCheckedAt  time.Time
	FrozenUntil    time.Time
	LastLatencyMS  int
	LastHTTPStatus int
	LastTested     bool
	SyncActive     int64
	SyncTotal      int64
	SyncSuccess    int64
	SyncErrors     int64
	SyncLatencyMS  int64
}

type contentModerationEndpointHealth struct {
	FailureCount  int
	LastError     string
	LastSuccessAt time.Time
	LastFailureAt time.Time
	CooldownUntil time.Time
	HalfOpen      bool
}

func ProvideContentModerationService(
	settingRepo SettingRepository,
	repo ContentModerationRepository,
	hashCache ContentModerationHashCache,
	groupRepo GroupRepository,
	userRepo UserRepository,
	proxyRepo ProxyRepository,
	authCacheInvalidator APIKeyAuthCacheInvalidator,
	emailService *EmailService,
	apiKeyRepo APIKeyRepository,
) *ContentModerationService {
	svc := NewContentModerationService(settingRepo, repo, hashCache, groupRepo, userRepo, proxyRepo, authCacheInvalidator, emailService)
	svc.SetAPIKeyRepository(apiKeyRepo)
	return svc
}

func NewContentModerationService(
	settingRepo SettingRepository,
	repo ContentModerationRepository,
	hashCache ContentModerationHashCache,
	groupRepo GroupRepository,
	userRepo UserRepository,
	proxyRepo ProxyRepository,
	authCacheInvalidator APIKeyAuthCacheInvalidator,
	emailService *EmailService,
) *ContentModerationService {
	svc := &ContentModerationService{
		settingRepo:          settingRepo,
		repo:                 repo,
		hashCache:            hashCache,
		groupRepo:            groupRepo,
		userRepo:             userRepo,
		proxyRepo:            proxyRepo,
		authCacheInvalidator: authCacheInvalidator,
		emailService:         emailService,
		httpClient:           servertiming.InstrumentClient(brandidentity.WrapClient(nil)),
		workerCount:          maxContentModerationWorkerCount,
		asyncQueue:           make(chan contentModerationTask, maxContentModerationQueueSize),
		keyHealth:            make(map[string]*contentModerationKeyHealth),
		endpointHealth:       make(map[string]*contentModerationEndpointHealth),
		stopCh:               make(chan struct{}),
	}
	if settingRepo != nil && repo != nil {
		svc.workers.Add(svc.workerCount + 1)
		for i := 0; i < svc.workerCount; i++ {
			go func(id int) {
				defer svc.workers.Done()
				svc.worker(id)
			}(i)
		}
		go func() {
			defer svc.workers.Done()
			svc.cleanupWorker()
		}()
	}
	return svc
}

// Stop stops the background goroutines started by NewContentModerationService
// and waits for them to exit, then waits for an in-flight runtime snapshot
// refresh. A worker finishes the task it is processing before it exits.
// Stop is safe to call more than once and on a service that started no workers.
func (s *ContentModerationService) Stop() {
	if s == nil {
		return
	}
	if s.stopCh != nil {
		s.stopOnce.Do(func() { close(s.stopCh) })
		s.workers.Wait()
	}
	s.runtimeRefreshMu.Lock()
	defer s.runtimeRefreshMu.Unlock()
}

// stopped reports whether Stop has been called.
func (s *ContentModerationService) stopped() bool {
	if s == nil {
		return false
	}
	select {
	case <-s.stopCh:
		return true
	default:
		return false
	}
}

// sleepUnlessStopped waits for d, returning early when Stop is called.
func (s *ContentModerationService) sleepUnlessStopped(d time.Duration) {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-s.stopCh:
	case <-timer.C:
	}
}

type contentModerationAPIKeyMutator interface {
	GetByID(ctx context.Context, id int64) (*APIKey, error)
	Update(ctx context.Context, key *APIKey, fields APIKeyUpdateFields) error
}

func (s *ContentModerationService) SetAPIKeyRepository(repo contentModerationAPIKeyMutator) {
	if s == nil {
		return
	}
	s.apiKeyRepo = repo
}

func (s *ContentModerationService) GetConfig(ctx context.Context) (*ContentModerationConfigView, error) {
	cfg, err := s.loadConfig(ctx)
	if err != nil {
		return nil, err
	}
	return s.configView(cfg), nil
}

func (s *ContentModerationService) SetEndpointPaused(ctx context.Context, endpointID string, paused bool) (*ContentModerationConfigView, error) {
	cfg, err := s.loadConfig(ctx)
	if err != nil {
		return nil, err
	}
	found := false
	for i := range cfg.Endpoints {
		if cfg.Endpoints[i].ID == strings.TrimSpace(endpointID) {
			cfg.Endpoints[i].ManualPaused = paused
			found = true
			break
		}
	}
	if !found {
		return nil, infraerrors.NotFound("CONTENT_MODERATION_ENDPOINT_NOT_FOUND", "内容审计平台不存在")
	}
	if !paused {
		if store, ok := s.hashCache.(ContentModerationEndpointStateStore); ok {
			if err := store.CloseEndpoint(ctx, strings.TrimSpace(endpointID)); err != nil {
				slog.Warn("content_moderation.endpoint_state_close_failed", "endpoint_id", strings.TrimSpace(endpointID), "reason", "redis_error")
			}
		}
		s.endpointHealthMu.Lock()
		delete(s.endpointHealth, strings.TrimSpace(endpointID))
		s.endpointHealthMu.Unlock()
	}
	return s.UpdateConfig(ctx, UpdateContentModerationConfigInput{Endpoints: &cfg.Endpoints})
}

func (s *ContentModerationService) UpdateConfig(ctx context.Context, input UpdateContentModerationConfigInput) (*ContentModerationConfigView, error) {
	cfg, err := s.loadConfig(ctx)
	if err != nil {
		return nil, err
	}
	if input.Enabled != nil {
		cfg.Enabled = *input.Enabled
	}
	if input.Endpoints != nil {
		cfg.Endpoints = mergeContentModerationEndpoints(cfg.Endpoints, *input.Endpoints)
	}
	if input.Mode != nil {
		cfg.Mode = strings.TrimSpace(*input.Mode)
	}
	if input.BaseURL != nil {
		cfg.BaseURL = strings.TrimSpace(*input.BaseURL)
	}
	if input.Model != nil {
		cfg.Model = strings.TrimSpace(*input.Model)
	}
	if input.ProxyID != nil {
		if *input.ProxyID > 0 {
			id := *input.ProxyID
			cfg.ProxyID = &id
		} else {
			cfg.ProxyID = nil
		}
	}
	if input.TimeoutMS != nil {
		cfg.TimeoutMS = *input.TimeoutMS
	}
	if input.SampleRate != nil {
		cfg.SampleRate = *input.SampleRate
	}
	if input.WorkerCount != nil {
		cfg.WorkerCount = *input.WorkerCount
	}
	if input.QueueSize != nil {
		cfg.QueueSize = *input.QueueSize
	}
	if input.BlockStatus != nil {
		cfg.BlockStatus = *input.BlockStatus
	}
	if input.BlockMessage != nil {
		cfg.BlockMessage = strings.TrimSpace(*input.BlockMessage)
	}
	if input.EmailOnHit != nil {
		cfg.EmailOnHit = *input.EmailOnHit
	}
	if input.AutoBanEnabled != nil {
		cfg.AutoBanEnabled = *input.AutoBanEnabled
	}
	if input.BanThreshold != nil {
		cfg.BanThreshold = *input.BanThreshold
	}
	if input.ViolationWindowHours != nil {
		cfg.ViolationWindowHours = *input.ViolationWindowHours
	}
	if input.RetryCount != nil {
		cfg.RetryCount = *input.RetryCount
	}
	if input.HitRetentionDays != nil {
		cfg.HitRetentionDays = *input.HitRetentionDays
	}
	if input.NonHitRetentionDays != nil {
		cfg.NonHitRetentionDays = *input.NonHitRetentionDays
	}
	if input.PreHashCheckEnabled != nil {
		cfg.PreHashCheckEnabled = *input.PreHashCheckEnabled
	}
	if input.BlockedKeywords != nil {
		cfg.BlockedKeywords = normalizeBlockedKeywords(*input.BlockedKeywords)
	}
	if input.KeywordBlockingMode != nil {
		cfg.KeywordBlockingMode = strings.TrimSpace(*input.KeywordBlockingMode)
	}
	if input.TextAPIMode != nil {
		cfg.TextAPIMode = strings.TrimSpace(*input.TextAPIMode)
	}
	if input.ModelFilter != nil {
		cfg.ModelFilter = *input.ModelFilter
	}
	if input.AllGroups != nil {
		cfg.AllGroups = *input.AllGroups
	}
	if input.GroupIDs != nil {
		cfg.GroupIDs = normalizeInt64IDs(*input.GroupIDs)
	}
	if input.RecordNonHits != nil {
		cfg.RecordNonHits = *input.RecordNonHits
	}
	if input.CyberPolicyExcludeFromBanCount != nil {
		cfg.CyberPolicyExcludeFromBanCount = *input.CyberPolicyExcludeFromBanCount
	}
	if input.CyberPolicyAutoBanEnabled != nil {
		cfg.CyberPolicyAutoBanEnabled = *input.CyberPolicyAutoBanEnabled
	}
	if input.SessionBlockEnabled != nil {
		cfg.SessionBlockEnabled = *input.SessionBlockEnabled
	}
	if input.SessionBlockTTLSeconds != nil {
		cfg.SessionBlockTTLSeconds = *input.SessionBlockTTLSeconds
	}
	if input.Thresholds != nil {
		cfg.Thresholds = mergeContentModerationThresholds(ContentModerationDefaultThresholds(), *input.Thresholds)
	}
	if input.ClearAPIKey {
		cfg.APIKey = ""
		cfg.APIKeys = []string{}
	} else {
		apiKeysMode := normalizeContentModerationAPIKeysMode(input.APIKeysMode)
		if input.DeleteAPIKeyHashes != nil && apiKeysMode != contentModerationAPIKeysModeReplace {
			cfg.APIKeys = deleteModerationAPIKeysByHash(cfg.apiKeys(), *input.DeleteAPIKeyHashes)
			cfg.APIKey = ""
		}
		if input.APIKeys != nil {
			if apiKeysMode == contentModerationAPIKeysModeReplace {
				cfg.APIKeys = normalizeModerationAPIKeys(*input.APIKeys)
			} else {
				cfg.APIKeys = normalizeModerationAPIKeys(append(cfg.apiKeys(), *input.APIKeys...))
			}
			cfg.APIKey = ""
		}
		if input.APIKey != nil && strings.TrimSpace(*input.APIKey) != "" {
			cfg.APIKeys = normalizeModerationAPIKeys(append(cfg.APIKeys, *input.APIKey))
			cfg.APIKey = ""
		}
	}
	if input.Endpoints == nil && len(cfg.Endpoints) > 0 {
		cfg.Endpoints[0].BaseURL = cfg.BaseURL
		cfg.Endpoints[0].Model = cfg.Model
		cfg.Endpoints[0].ProxyID = cloneInt64Ptr(cfg.ProxyID)
		cfg.Endpoints[0].APIKeys = append([]string(nil), cfg.APIKeys...)
		cfg.Endpoints[0].TimeoutMS = cfg.TimeoutMS
	}
	if err := s.validateConfig(ctx, cfg); err != nil {
		return nil, err
	}
	cfg.normalize()
	raw, err := json.Marshal(cfg)
	if err != nil {
		return nil, fmt.Errorf("marshal content moderation config: %w", err)
	}
	var saveErr error
	if writer, ok := s.settingRepo.(interface {
		SetContentModerationConfig(context.Context, string, []int64) error
	}); ok {
		saveErr = writer.SetContentModerationConfig(ctx, string(raw), cfg.GroupIDs)
		if errors.Is(saveErr, ErrGroupNotFound) {
			return nil, infraerrors.BadRequest("INVALID_CONTENT_MODERATION_GROUP", "审计分组不存在")
		}
	} else {
		saveErr = s.settingRepo.Set(ctx, SettingKeyContentModerationConfig, string(raw))
	}
	if err := saveErr; err != nil {
		return nil, fmt.Errorf("save content moderation config: %w", err)
	}
	s.replaceRuntimeConfig(cfg, raw)
	// 代理选择可能已变化，丢弃已解析的代理 URL 缓存，下次调用即时生效。
	s.moderationProxyCache.Store(nil)
	return s.configView(cfg), nil
}

func (s *ContentModerationService) TestAPIKeys(ctx context.Context, input TestContentModerationAPIKeysInput) (*TestContentModerationAPIKeysResult, error) {
	cfg, err := s.loadConfig(ctx)
	if err != nil {
		return nil, err
	}
	keys := normalizeModerationAPIKeys(input.APIKeys)
	configured := false
	if strings.TrimSpace(input.EndpointID) != "" {
		found := false
		for _, endpoint := range cfg.Endpoints {
			if endpoint.ID != strings.TrimSpace(input.EndpointID) {
				continue
			}
			cfg.BaseURL, cfg.Model = endpoint.BaseURL, endpoint.Model
			cfg.ProxyID, cfg.TimeoutMS = cloneInt64Ptr(endpoint.ProxyID), endpoint.TimeoutMS
			cfg.APIKeys = append([]string(nil), endpoint.APIKeys...)
			if len(keys) == 0 {
				keys = append([]string(nil), endpoint.APIKeys...)
				configured = true
			}
			found = true
			break
		}
		if !found {
			return nil, infraerrors.NotFound("CONTENT_MODERATION_ENDPOINT_NOT_FOUND", "内容审计平台不存在")
		}
	}
	if len(keys) == 0 {
		keys = cfg.apiKeys()
		configured = true
	}
	if strings.TrimSpace(input.BaseURL) != "" {
		cfg.BaseURL = input.BaseURL
	}
	if strings.TrimSpace(input.Model) != "" {
		cfg.Model = input.Model
	}
	if input.TimeoutMS > 0 {
		cfg.TimeoutMS = input.TimeoutMS
	}
	if input.ProxyID != nil {
		if *input.ProxyID > 0 {
			id := *input.ProxyID
			cfg.ProxyID = &id
		} else {
			cfg.ProxyID = nil
		}
	}
	// Test overrides are request-scoped. Rebuild a single ephemeral endpoint so
	// normalize cannot restore the persisted pool's primary endpoint values.
	cfg.Endpoints = nil
	cfg.normalize()
	testInput, imageCount, err := buildModerationTestInput(input.Prompt, input.Images)
	if err != nil {
		return nil, err
	}
	auditOnly := contentModerationTestHasAuditInput(input.Prompt, input.Images)
	if configured && auditOnly {
		key, ok := s.nextUsableAPIKey(cfg)
		if !ok {
			return &TestContentModerationAPIKeysResult{
				Items:      s.apiKeyStatuses(keys),
				ImageCount: imageCount,
			}, nil
		}
		keys = []string{key}
	}
	if len(keys) == 0 {
		return &TestContentModerationAPIKeysResult{Items: []ContentModerationAPIKeyStatus{}, ImageCount: imageCount}, nil
	}
	items := make([]ContentModerationAPIKeyStatus, 0, len(keys))
	var auditResult *ContentModerationTestAuditResult
	for idx, key := range keys {
		start := time.Now()
		httpStatus := 0
		result, err := s.callModerationOnceWithInput(ctx, cfg, key, testInput, &httpStatus)
		latency := int(time.Since(start).Milliseconds())
		keyHash := moderationAPIKeyHash(key)
		if err != nil {
			s.markAPIKeyError(key, err.Error(), latency, httpStatus)
		} else {
			s.markAPIKeySuccess(key, latency, httpStatus)
			if auditResult == nil {
				auditResult = buildContentModerationTestAuditResult(result, cfg.Thresholds)
			}
		}
		status := s.apiKeyStatusForHash(idx, keyHash, maskSecretTail(key), configured)
		status.LastTested = true
		items = append(items, status)
	}
	return &TestContentModerationAPIKeysResult{Items: items, AuditResult: auditResult, ImageCount: imageCount}, nil
}

func (s *ContentModerationService) Check(ctx context.Context, input ContentModerationCheckInput) (decision *ContentModerationDecision, err error) {
	allow := &ContentModerationDecision{Allowed: true, Action: ContentModerationActionAllow}
	if s == nil || s.settingRepo == nil || s.repo == nil {
		slog.Info("content_moderation.skip_unavailable",
			"request_id", input.RequestID,
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"endpoint", input.Endpoint,
			"protocol", input.Protocol,
			"stage", contentModerationAuditStage(input.Stage),
			"body_bytes", len(input.Body),
			"error_code", "service_unavailable",
			"error_kind", "audit_dependency")
		return allow, nil
	}
	runtimeSnapshot, err := s.loadRuntimeSnapshot(ctx)
	if err != nil {
		slog.Warn("content_moderation.skip_config_load_failed",
			"request_id", input.RequestID,
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"endpoint", input.Endpoint,
			"protocol", input.Protocol,
			"stage", contentModerationAuditStage(input.Stage),
			"body_bytes", len(input.Body),
			"error_code", "config_load_failed",
			"error_kind", contentModerationErrorKind(err))
		return allow, nil
	}
	if !runtimeSnapshot.riskControlEnabled {
		slog.Info("content_moderation.skip_feature_disabled",
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"endpoint", input.Endpoint,
			"protocol", input.Protocol)
		return allow, nil
	}
	_, input.riskControlLogOnly = runtimeSnapshot.allowlistedUsers[input.UserID]
	// Keep audit evidence while ensuring all local rejection paths allow trusted users.
	defer func() {
		if input.riskControlLogOnly && decision != nil {
			decision.Allowed, decision.Blocked = true, false
			decision.Action = ContentModerationActionAllow
			decision.Message, decision.StatusCode = "", 0
		}
	}()
	cfg := runtimeSnapshot.config
	inGroupScope := cfg.includesGroup(input.GroupID)
	inModelScope := cfg.includesModel(input.Model)
	slog.Info("content_moderation.config_loaded",
		"user_id", input.UserID,
		"api_key_id", input.APIKeyID,
		"group_id", contentModerationLogGroupID(input.GroupID),
		"group_name", input.GroupName,
		"endpoint", input.Endpoint,
		"provider", input.Provider,
		"protocol", input.Protocol,
		"model", input.Model,
		"enabled", cfg.Enabled,
		"mode", cfg.Mode,
		"text_api_mode", cfg.TextAPIMode,
		"effective_text_api_mode", cfg.effectiveTextAPIMode(input.PromptTextAuthority),
		"prompt_text_authority", input.PromptTextAuthority,
		"all_groups", cfg.AllGroups,
		"configured_group_ids", cfg.GroupIDs,
		"in_group_scope", inGroupScope,
		"model_filter_type", cfg.ModelFilter.Type,
		"configured_models", cfg.ModelFilter.Models,
		"in_model_scope", inModelScope,
		"sample_rate", cfg.SampleRate,
		"api_key_count", len(cfg.apiKeys()),
		"pre_hash_check_enabled", cfg.PreHashCheckEnabled,
		"record_non_hits", cfg.RecordNonHits,
		"session_block_enabled", cfg.SessionBlockEnabled)
	if !cfg.Enabled {
		slog.Info("content_moderation.skip_config_disabled",
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"endpoint", input.Endpoint,
			"protocol", input.Protocol)
		return allow, nil
	}
	if cfg.Mode == ContentModerationModeOff {
		slog.Info("content_moderation.skip_mode_off",
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"endpoint", input.Endpoint,
			"protocol", input.Protocol)
		return allow, nil
	}
	if blocked := s.lookupBlockedSession(ctx, cfg, input); blocked != nil {
		return blocked, nil
	}
	if !inGroupScope {
		slog.Info("content_moderation.skip_group_out_of_scope",
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"group_name", input.GroupName,
			"endpoint", input.Endpoint,
			"protocol", input.Protocol,
			"all_groups", cfg.AllGroups,
			"configured_group_ids", cfg.GroupIDs)
		return allow, nil
	}
	if !inModelScope {
		slog.Info("content_moderation.skip_model_out_of_scope",
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"group_name", input.GroupName,
			"endpoint", input.Endpoint,
			"protocol", input.Protocol,
			"model", input.Model,
			"model_filter_type", cfg.ModelFilter.Type,
			"configured_models", cfg.ModelFilter.Models)
		return allow, nil
	}
	s.extractionAttempted.Add(1)
	content, _, incompleteReasons, extractionErr := extractContentModerationInput(input.Protocol, input.Body)
	extractionFailed := extractionErr != nil || len(incompleteReasons) > 0
	if extractionFailed {
		s.extractionFailed.Add(1)
		extractionErrorCode := "invalid_json"
		if extractionErr == nil {
			extractionErrorCode = "incomplete_content"
		}
		slog.Warn("content_moderation.extraction_failed",
			"request_id", input.RequestID,
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"endpoint", input.Endpoint,
			"protocol", input.Protocol,
			"stage", contentModerationAuditStage(input.Stage),
			"body_bytes", len(input.Body),
			"error_code", extractionErrorCode,
			"file_bytes", auditcontent.FileBytes(input.Protocol, input.Body),
			"error_kind", "content_extraction",
			"incomplete_reasons", auditcontent.SanitizeIncompleteReasons(incompleteReasons))
	}
	if content.IsEmpty() {
		if !extractionFailed {
			s.extractionEmpty.Add(1)
		}
		slog.Info("content_moderation.skip_empty_input",
			"request_id", input.RequestID,
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"endpoint", input.Endpoint,
			"protocol", input.Protocol,
			"stage", contentModerationAuditStage(input.Stage),
			"body_bytes", len(input.Body))
		return allow, nil
	}
	if !extractionFailed {
		s.extractionSucceeded.Add(1)
	}
	content.Normalize()
	slog.Info("content_moderation.input_extracted",
		"user_id", input.UserID,
		"api_key_id", input.APIKeyID,
		"group_id", contentModerationLogGroupID(input.GroupID),
		"endpoint", input.Endpoint,
		"protocol", input.Protocol,
		"text_runes", len([]rune(content.Text)),
		"image_count", len(content.Images))
	hashText := content.Hash()
	if cfg.Mode == ContentModerationModePreBlock {
		if cfg.KeywordBlockingMode != ContentModerationKeywordModeAPIOnly && len(cfg.BlockedKeywords) > 0 {
			keywordText := extractContentModerationKeywordText(input.Protocol, input.Body)
			if keyword, hit := runtimeSnapshot.matchBlockedKeyword(keywordText); hit {
				metricAction := ContentModerationActionKeywordBlock
				if input.riskControlLogOnly {
					metricAction = ContentModerationActionAllow
				}
				s.recordPreBlockSyncMetric(0, metricAction)
				slog.Info("content_moderation.keyword_block",
					"user_id", input.UserID,
					"api_key_id", input.APIKeyID,
					"group_id", contentModerationLogGroupID(input.GroupID),
					"endpoint", input.Endpoint,
					"protocol", input.Protocol,
					"keyword_blocking_mode", cfg.KeywordBlockingMode,
					"keyword", keyword)
				scores := map[string]float64{contentModerationKeywordCategory: 1.0}
				log := s.buildLog(input, cfg, ContentModerationActionKeywordBlock, true, contentModerationKeywordCategory, 1.0, scores, content.ExcerptText(), nil, nil, "")
				log.MatchedKeyword = keyword
				s.enqueueRecord(input, cfg, log, hashText, false, true)
				return &ContentModerationDecision{
					Allowed:         false,
					Blocked:         true,
					Flagged:         true,
					Message:         cfg.BlockMessage,
					StatusCode:      cfg.BlockStatus,
					HighestCategory: contentModerationKeywordCategory,
					HighestScore:    1.0,
					CategoryScores:  scores,
					Action:          ContentModerationActionKeywordBlock,
				}, nil
			}
		}
		if cfg.KeywordBlockingMode == ContentModerationKeywordModeKeywordOnly && len(content.Images) == 0 {
			s.recordPreBlockSyncMetric(0, ContentModerationActionAllow)
			slog.Info("content_moderation.skip_api_keyword_only",
				"user_id", input.UserID,
				"api_key_id", input.APIKeyID,
				"group_id", contentModerationLogGroupID(input.GroupID),
				"endpoint", input.Endpoint,
				"protocol", input.Protocol)
			return allow, nil
		}
	}
	if cfg.PreHashCheckEnabled && s.hashCache != nil {
		matched, err := s.hashCache.HasFlaggedInputHash(ctx, hashText)
		if err != nil {
			slog.Warn("content_moderation.hash_check_failed",
				"request_id", input.RequestID,
				"user_id", input.UserID,
				"endpoint", input.Endpoint,
				"protocol", input.Protocol,
				"stage", contentModerationAuditStage(input.Stage),
				"body_bytes", len(input.Body),
				"error_code", "hash_check_failed",
				"error_kind", contentModerationErrorKind(err))
		}
		if matched {
			if cfg.Mode == ContentModerationModePreBlock {
				metricAction := ContentModerationActionHashBlock
				if input.riskControlLogOnly {
					metricAction = ContentModerationActionAllow
				}
				s.recordPreBlockSyncMetric(0, metricAction)
			}
			slog.Info("content_moderation.hash_block",
				"user_id", input.UserID,
				"api_key_id", input.APIKeyID,
				"group_id", contentModerationLogGroupID(input.GroupID),
				"endpoint", input.Endpoint,
				"protocol", input.Protocol,
				"input_hash", hashText)
			message := cfg.BlockMessage
			if message != "" {
				message = fmt.Sprintf("%s（hash: %s）", message, hashText)
			}
			scores := map[string]float64{"hash": 1.0}
			log := s.buildLog(input, cfg, ContentModerationActionHashBlock, true, "hash", 1.0, scores, content.ExcerptText(), nil, nil, "")
			s.enqueueRecord(input, cfg, log, hashText, false, false)
			return &ContentModerationDecision{
				Allowed:    false,
				Blocked:    true,
				Flagged:    true,
				Message:    message,
				StatusCode: cfg.BlockStatus,
				InputHash:  hashText,
				Action:     ContentModerationActionHashBlock,
			}, nil
		}
	}
	textAPIMode := cfg.effectiveTextAPIMode(input.PromptTextAuthority)
	if cfg.KeywordBlockingMode == ContentModerationKeywordModeKeywordOnly {
		textAPIMode = ContentModerationTextAPIModeOff
	}
	externalContent := ContentModerationInput{Images: append([]string(nil), content.Images...)}
	if textAPIMode != ContentModerationTextAPIModeOff {
		externalContent.Text = content.Text
	}
	externalContent.Normalize()
	if externalContent.IsEmpty() {
		return allow, nil
	}
	hasBlockingImages := cfg.Mode == ContentModerationModePreBlock && len(content.Images) > 0
	if !hasBlockingImages && !cfg.shouldSample(hashText) {
		if cfg.Mode == ContentModerationModePreBlock {
			s.recordPreBlockSyncMetric(0, ContentModerationActionAllow)
		}
		slog.Info("content_moderation.skip_sample_rate",
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"endpoint", input.Endpoint,
			"protocol", input.Protocol,
			"sample_rate", cfg.SampleRate)
		return allow, nil
	}
	if len(cfg.apiKeys()) == 0 {
		if cfg.Mode == ContentModerationModePreBlock {
			s.recordPreBlockSyncMetric(0, ContentModerationActionError)
		}
		slog.Warn("content_moderation.skip_no_audit_api_keys",
			"request_id", input.RequestID,
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"endpoint", input.Endpoint,
			"protocol", input.Protocol,
			"stage", contentModerationAuditStage(input.Stage),
			"body_bytes", len(input.Body),
			"error_code", "no_audit_api_keys",
			"error_kind", "audit_dependency")
		return allow, nil
	}
	if cfg.Mode == ContentModerationModeObserve {
		slog.Info("content_moderation.enqueue_observe",
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"endpoint", input.Endpoint,
			"protocol", input.Protocol,
			"queue_len", len(s.asyncQueue))
		if textAPIMode == ContentModerationTextAPIModeObserve {
			if strings.TrimSpace(content.Text) != "" {
				shadow := ContentModerationInput{Text: content.Text}
				shadow.Normalize()
				s.enqueueAsync(input, cfg, shadow, shadow.Hash(), true)
			}
			if len(content.Images) > 0 {
				images := ContentModerationInput{Images: append([]string(nil), content.Images...)}
				images.Normalize()
				s.enqueueAsync(input, cfg, images, images.Hash(), false)
			}
		} else {
			s.enqueueAsync(input, cfg, externalContent, externalContent.Hash(), false)
		}
		return allow, nil
	}

	if textAPIMode == ContentModerationTextAPIModeBlocking {
		return s.checkSync(ctx, input, cfg, externalContent, externalContent.Hash(), nil, true, true), nil
	}
	if textAPIMode == ContentModerationTextAPIModeObserve && strings.TrimSpace(content.Text) != "" {
		shadow := ContentModerationInput{Text: content.Text}
		shadow.Normalize()
		s.enqueueAsync(input, cfg, shadow, shadow.Hash(), true)
	}
	if len(content.Images) == 0 {
		return allow, nil
	}
	images := ContentModerationInput{Images: append([]string(nil), content.Images...)}
	images.Normalize()
	return s.checkSync(ctx, input, cfg, images, images.Hash(), nil, true, true), nil
}

func contentModerationAuditStage(stage string) string {
	stage = strings.TrimSpace(stage)
	if stage == "" {
		return "http"
	}
	return stage
}

func contentModerationErrorKind(err error) string {
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.Is(err, context.Canceled):
		return "canceled"
	default:
		return "dependency_error"
	}
}

func contentModerationExceptionAttrs(log *ContentModerationLog, errorCode, errorKind string) []any {
	requestID, endpoint, protocol, stage := "", "", "unknown", "async"
	bodyBytes, userID := 0, int64(0)
	if log != nil {
		requestID = log.RequestID
		endpoint = log.Endpoint
		if strings.TrimSpace(log.Protocol) != "" {
			protocol = log.Protocol
		}
		if strings.TrimSpace(log.Stage) != "" {
			stage = log.Stage
		}
		bodyBytes = log.BodyBytes
		userID = contentModerationEmailUserID(log)
	}
	return []any{
		"request_id", requestID,
		"user_id", userID,
		"endpoint", endpoint,
		"protocol", protocol,
		"stage", contentModerationAuditStage(stage),
		"body_bytes", bodyBytes,
		"error_code", errorCode,
		"error_kind", errorKind,
	}
}

func contentModerationRuntimeExceptionAttrs(errorCode string, err error) []any {
	return []any{
		"request_id", "",
		"endpoint", "runtime",
		"protocol", "internal",
		"stage", "runtime",
		"body_bytes", 0,
		"error_code", errorCode,
		"error_kind", contentModerationErrorKind(err),
	}
}

func (s *ContentModerationService) checkSync(ctx context.Context, input ContentModerationCheckInput, cfg *ContentModerationConfig, content ContentModerationInput, hashText string, queueDelay *int, allowBlock, applySideEffects bool) *ContentModerationDecision {
	allow := &ContentModerationDecision{Allowed: true, Action: ContentModerationActionAllow}
	trackPreBlock := queueDelay == nil && allowBlock && cfg != nil && cfg.Mode == ContentModerationModePreBlock
	if trackPreBlock {
		s.preBlockActive.Add(1)
		defer s.preBlockActive.Add(-1)
	}
	start := time.Now()
	result, err := s.callModeration(ctx, cfg, content.ModerationInput(), trackPreBlock)
	latency := int(time.Since(start).Milliseconds())
	if err != nil {
		if trackPreBlock {
			s.recordPreBlockSyncMetric(latency, ContentModerationActionError)
		}
		slog.Warn("content_moderation.audit_api_failed",
			"request_id", input.RequestID,
			"user_id", input.UserID,
			"api_key_id", input.APIKeyID,
			"group_id", contentModerationLogGroupID(input.GroupID),
			"endpoint", input.Endpoint,
			"protocol", input.Protocol,
			"stage", contentModerationAuditStage(input.Stage),
			"body_bytes", len(input.Body),
			"mode", cfg.Mode,
			"allow_block", allowBlock,
			"queue_delay_ms", queueDelay,
			"latency_ms", latency,
			"error_code", "audit_dependency_failed",
			"error_kind", contentModerationErrorKind(err))
		if queueDelay != nil {
			s.asyncErrors.Add(1)
		}
		if cfg.RecordNonHits {
			log := s.buildLog(input, cfg, ContentModerationActionError, false, "", 0, nil, content.ExcerptText(), &latency, queueDelay, "audit_dependency_failed")
			_ = s.repo.CreateLog(ctx, log)
		}
		return allow
	}

	flagged, highestCategory, highestScore := evaluateModerationScores(result.CategoryScores, cfg.Thresholds)
	action := ContentModerationActionAllow
	blocked := false
	if allowBlock && !input.riskControlLogOnly && flagged && cfg.Mode == ContentModerationModePreBlock {
		action = ContentModerationActionBlock
		blocked = true
	} else if flagged && !applySideEffects {
		action = ContentModerationActionShadow
	}
	if trackPreBlock {
		s.recordPreBlockSyncMetric(latency, action)
	}
	slog.Info("content_moderation.audit_result",
		"user_id", input.UserID,
		"api_key_id", input.APIKeyID,
		"group_id", contentModerationLogGroupID(input.GroupID),
		"group_name", input.GroupName,
		"endpoint", input.Endpoint,
		"protocol", input.Protocol,
		"mode", cfg.Mode,
		"allow_block", allowBlock,
		"flagged", flagged,
		"blocked", blocked,
		"action", action,
		"highest_category", highestCategory,
		"highest_score", highestScore,
		"latency_ms", latency,
		"queue_delay_ms", queueDelay)
	if flagged || cfg.RecordNonHits {
		log := s.buildLog(input, cfg, action, flagged, highestCategory, highestScore, result.CategoryScores, content.ExcerptText(), &latency, queueDelay, "")
		log.ModerationEndpointID = result.EndpointID
		log.ModerationEndpointName = result.EndpointName
		if queueDelay == nil && cfg.Mode == ContentModerationModePreBlock {
			s.enqueueRecord(input, cfg, log, hashText, flagged && applySideEffects, flagged && applySideEffects)
		} else {
			s.persistContentModerationLog(ctx, cfg, log, hashText, flagged && applySideEffects, flagged && applySideEffects)
		}
	}
	if blocked {
		decision := &ContentModerationDecision{
			Allowed:         false,
			Blocked:         true,
			Flagged:         true,
			Message:         cfg.BlockMessage,
			StatusCode:      cfg.BlockStatus,
			HighestCategory: highestCategory,
			HighestScore:    highestScore,
			CategoryScores:  result.CategoryScores,
			Action:          action,
		}
		s.recordAPISessionBlock(ctx, cfg, input, decision)
		return decision
	}
	return &ContentModerationDecision{
		Allowed:         true,
		Flagged:         flagged,
		Message:         "",
		HighestCategory: highestCategory,
		HighestScore:    highestScore,
		CategoryScores:  result.CategoryScores,
		Action:          action,
	}
}

func (s *ContentModerationService) recordPreBlockSyncMetric(latencyMS int, action string) {
	if s == nil {
		return
	}
	s.preBlockChecked.Add(1)
	if latencyMS < 0 {
		latencyMS = 0
	}
	s.preBlockLatencyTotalMS.Add(int64(latencyMS))
	switch action {
	case ContentModerationActionBlock, ContentModerationActionHashBlock, ContentModerationActionKeywordBlock, ContentModerationActionSessionBlock:
		s.preBlockBlocked.Add(1)
	case ContentModerationActionError:
		s.preBlockErrors.Add(1)
	default:
		s.preBlockAllowed.Add(1)
	}
}

func (s *ContentModerationService) enqueueAsync(input ContentModerationCheckInput, cfg *ContentModerationConfig, content ContentModerationInput, hashText string, shadowOnly bool) {
	if s == nil || s.asyncQueue == nil {
		return
	}
	queueSize := defaultContentModerationQueueSize
	if cfg != nil && cfg.QueueSize > 0 {
		queueSize = cfg.QueueSize
	}
	if len(s.asyncQueue) >= queueSize {
		slog.Warn("content_moderation.async_queue_full",
			"request_id", input.RequestID, "user_id", input.UserID,
			"endpoint", input.Endpoint, "protocol", input.Protocol,
			"stage", contentModerationAuditStage(input.Stage), "body_bytes", len(input.Body),
			"queue_size", queueSize, "error_code", "async_queue_full", "error_kind", "audit_dependency")
		s.asyncDropped.Add(1)
		return
	}
	task := contentModerationTask{
		input:      input,
		content:    content,
		inputHash:  hashText,
		shadowOnly: shadowOnly,
		enqueuedAt: time.Now(),
	}
	select {
	case s.asyncQueue <- task:
		s.asyncEnqueued.Add(1)
	default:
		slog.Warn("content_moderation.async_queue_full",
			"request_id", input.RequestID, "user_id", input.UserID,
			"endpoint", input.Endpoint, "protocol", input.Protocol,
			"stage", contentModerationAuditStage(input.Stage), "body_bytes", len(input.Body),
			"queue_size", queueSize, "error_code", "async_queue_full", "error_kind", "audit_dependency")
		s.asyncDropped.Add(1)
	}
}

func (s *ContentModerationService) enqueueRecord(input ContentModerationCheckInput, cfg *ContentModerationConfig, log *ContentModerationLog, inputHash string, recordHash bool, applySideEffects bool) {
	if s == nil || s.asyncQueue == nil || log == nil {
		return
	}
	queueSize := defaultContentModerationQueueSize
	if cfg != nil && cfg.QueueSize > 0 {
		queueSize = cfg.QueueSize
	}
	if len(s.asyncQueue) >= queueSize {
		slog.Warn("content_moderation.record_queue_full",
			"request_id", input.RequestID,
			"user_id", input.UserID,
			"endpoint", input.Endpoint,
			"protocol", input.Protocol,
			"stage", contentModerationAuditStage(input.Stage),
			"body_bytes", len(input.Body),
			"action", log.Action,
			"queue_size", queueSize,
			"error_code", "record_queue_full",
			"error_kind", "audit_dependency")
		s.asyncDropped.Add(1)
		return
	}
	task := contentModerationTask{
		input:            input,
		inputHash:        inputHash,
		log:              log,
		config:           cloneContentModerationConfig(cfg),
		recordHash:       recordHash,
		applySideEffects: applySideEffects,
		enqueuedAt:       time.Now(),
	}
	select {
	case s.asyncQueue <- task:
		s.asyncEnqueued.Add(1)
	default:
		slog.Warn("content_moderation.record_queue_full",
			"request_id", input.RequestID,
			"user_id", input.UserID,
			"endpoint", input.Endpoint,
			"protocol", input.Protocol,
			"stage", contentModerationAuditStage(input.Stage),
			"body_bytes", len(input.Body),
			"action", log.Action,
			"queue_size", queueSize,
			"error_code", "record_queue_full",
			"error_kind", "audit_dependency")
		s.asyncDropped.Add(1)
	}
}

func (s *ContentModerationService) worker(id int) {
	for !s.stopped() {
		ctx, cancel := context.WithTimeout(context.Background(), maxContentModerationTimeoutMS*time.Millisecond+10*time.Second)
		runtimeSnapshot, err := s.loadRuntimeSnapshot(ctx)
		if err != nil || runtimeSnapshot == nil || runtimeSnapshot.config == nil || id >= runtimeSnapshot.config.WorkerCount {
			cancel()
			s.sleepUnlessStopped(time.Second)
			continue
		}
		cfg := runtimeSnapshot.config
		task, ok := s.dequeueAsyncTask(ctx, time.Second)
		if !ok {
			cancel()
			continue
		}
		func() {
			defer cancel()
			defer func() {
				if recover() != nil {
					logContext := task.log
					if logContext == nil {
						logContext = &ContentModerationLog{
							RequestID: task.input.RequestID, Endpoint: task.input.Endpoint,
							Protocol: task.input.Protocol, Stage: task.input.Stage, BodyBytes: len(task.input.Body),
						}
					}
					attrs := append(contentModerationExceptionAttrs(logContext, "worker_panic", "panic"), "worker_id", id)
					slog.Error("content_moderation.worker_panic", attrs...)
				}
			}()
			if task.log != nil {
				s.asyncActive.Add(1)
				defer s.asyncActive.Add(-1)
				queueDelay := int(time.Since(task.enqueuedAt).Milliseconds())
				task.log.QueueDelayMS = &queueDelay
				taskCfg := task.config
				if taskCfg == nil {
					taskCfg = cfg
				}
				s.persistContentModerationLog(ctx, taskCfg, task.log, task.inputHash, task.recordHash, task.applySideEffects)
				s.asyncProcessed.Add(1)
				return
			}
			if !cfg.Enabled || cfg.Mode == ContentModerationModeOff || len(cfg.apiKeys()) == 0 {
				return
			}
			if !cfg.includesGroup(task.input.GroupID) {
				return
			}
			if !cfg.includesModel(task.input.Model) {
				return
			}
			if task.shadowOnly && cfg.effectiveTextAPIMode(task.input.PromptTextAuthority) == ContentModerationTextAPIModeOff {
				return
			}
			s.asyncActive.Add(1)
			defer s.asyncActive.Add(-1)
			queueDelay := int(time.Since(task.enqueuedAt).Milliseconds())
			_ = s.checkSync(ctx, task.input, cfg, task.content, task.inputHash, &queueDelay, false, !task.shadowOnly)
			s.asyncProcessed.Add(1)
		}()
	}
}

func (s *ContentModerationService) dequeueAsyncTask(ctx context.Context, idleWait time.Duration) (contentModerationTask, bool) {
	var zero contentModerationTask
	if s == nil || s.asyncQueue == nil {
		return zero, false
	}
	if idleWait <= 0 {
		idleWait = time.Second
	}
	timer := time.NewTimer(idleWait)
	defer timer.Stop()
	select {
	case task, ok := <-s.asyncQueue:
		return task, ok
	case <-ctx.Done():
		return zero, false
	case <-s.stopCh:
		return zero, false
	case <-timer.C:
		return zero, false
	}
}

func (s *ContentModerationService) ListLogs(ctx context.Context, filter ContentModerationLogFilter) ([]ContentModerationLog, *pagination.PaginationResult, error) {
	if filter.Pagination.Page <= 0 {
		filter.Pagination.Page = 1
	}
	if filter.Pagination.PageSize <= 0 {
		filter.Pagination.PageSize = 20
	}
	if filter.Pagination.PageSize > 100 {
		filter.Pagination.PageSize = 100
	}
	if filter.Pagination.SortOrder == "" {
		filter.Pagination.SortOrder = pagination.SortOrderDesc
	}
	return s.repo.ListLogs(ctx, filter)
}

func (s *ContentModerationService) UnbanUser(ctx context.Context, userID int64) (*ContentModerationUnbanUserResult, error) {
	if s == nil || s.userRepo == nil {
		return nil, infraerrors.InternalServer("CONTENT_MODERATION_USER_REPOSITORY_UNAVAILABLE", "用户仓储不可用")
	}
	if userID <= 0 {
		return nil, infraerrors.BadRequest("INVALID_USER_ID", "用户 ID 无效")
	}
	user, err := s.userRepo.GetByID(ctx, userID)
	if err != nil {
		if errors.Is(err, ErrUserNotFound) {
			return nil, infraerrors.NotFound("USER_NOT_FOUND", "用户不存在")
		}
		return nil, fmt.Errorf("get content moderation unban user: %w", err)
	}
	if user.Status != StatusActive {
		user.Status = StatusActive
		if err := s.userRepo.Update(ctx, user, UserUpdateFields{Status: true}); err != nil {
			return nil, fmt.Errorf("update content moderation unban user: %w", err)
		}
	}
	if s.authCacheInvalidator != nil {
		s.authCacheInvalidator.InvalidateAuthCacheByUserID(ctx, userID)
	}
	return &ContentModerationUnbanUserResult{
		UserID: userID,
		Status: StatusActive,
	}, nil
}

func (s *ContentModerationService) DeleteFlaggedInputHash(ctx context.Context, inputHash string) (*ContentModerationDeleteHashResult, error) {
	inputHash = normalizeContentModerationHash(inputHash)
	if inputHash == "" {
		return nil, infraerrors.BadRequest("INVALID_CONTENT_MODERATION_HASH", "风险输入哈希无效")
	}
	if s == nil || s.hashCache == nil {
		return nil, infraerrors.InternalServer("CONTENT_MODERATION_HASH_CACHE_UNAVAILABLE", "内容审计哈希缓存不可用")
	}
	deleted, err := s.hashCache.DeleteFlaggedInputHash(ctx, inputHash)
	if err != nil {
		return nil, fmt.Errorf("delete content moderation flagged hash: %w", err)
	}
	return &ContentModerationDeleteHashResult{
		InputHash: inputHash,
		Deleted:   deleted,
	}, nil
}

func (s *ContentModerationService) ClearFlaggedInputHashes(ctx context.Context) (*ContentModerationClearHashesResult, error) {
	if s == nil || s.hashCache == nil {
		return nil, infraerrors.InternalServer("CONTENT_MODERATION_HASH_CACHE_UNAVAILABLE", "内容审计哈希缓存不可用")
	}
	deleted, err := s.hashCache.ClearFlaggedInputHashes(ctx)
	if err != nil {
		return nil, fmt.Errorf("clear content moderation flagged hashes: %w", err)
	}
	return &ContentModerationClearHashesResult{Deleted: deleted}, nil
}

func (s *ContentModerationService) GetStatus(ctx context.Context) (*ContentModerationRuntimeStatus, error) {
	if s == nil {
		return &ContentModerationRuntimeStatus{}, nil
	}
	cfg, err := s.loadConfig(ctx)
	if err != nil {
		return nil, err
	}
	riskEnabled := s.isRiskControlEnabled(ctx)
	active := int(s.asyncActive.Load())
	if active < 0 {
		active = 0
	}
	if active > cfg.WorkerCount {
		active = cfg.WorkerCount
	}
	preBlockActive := int(s.preBlockActive.Load())
	if preBlockActive < 0 {
		preBlockActive = 0
	}
	preBlockChecked := s.preBlockChecked.Load()
	preBlockAvgLatency := int64(0)
	if preBlockChecked > 0 {
		preBlockAvgLatency = s.preBlockLatencyTotalMS.Load() / preBlockChecked
	}
	queueLength := 0
	if s.asyncQueue != nil {
		queueLength = len(s.asyncQueue)
	}
	queueUsage := 0.0
	if cfg.QueueSize > 0 {
		queueUsage = float64(queueLength) * 100 / float64(cfg.QueueSize)
	}
	var flaggedHashCount int64
	if s.hashCache != nil {
		if n, err := s.hashCache.CountFlaggedInputHashes(ctx); err == nil {
			flaggedHashCount = n
		} else {
			slog.Warn("content_moderation.hash_count_failed", contentModerationRuntimeExceptionAttrs("hash_count_failed", err)...)
		}
	}
	var blockedSessionCount int64
	if s.repo != nil {
		if n, err := s.repo.CountActiveSessionBlocks(ctx, time.Now()); err == nil {
			blockedSessionCount = n
		} else {
			slog.Warn("content_moderation.session_block_count_failed", contentModerationRuntimeExceptionAttrs("session_block_count_failed", err)...)
		}
	}
	var lastCleanupAt *time.Time
	if unix := s.lastCleanupUnix.Load(); unix > 0 {
		t := time.Unix(unix, 0)
		lastCleanupAt = &t
	}
	return &ContentModerationRuntimeStatus{
		Enabled:                      cfg.Enabled,
		RiskControlEnabled:           riskEnabled,
		Mode:                         cfg.Mode,
		TextAPIMode:                  cfg.TextAPIMode,
		WorkerCount:                  cfg.WorkerCount,
		MaxWorkers:                   maxContentModerationWorkerCount,
		ActiveWorkers:                active,
		IdleWorkers:                  cfg.WorkerCount - active,
		QueueSize:                    cfg.QueueSize,
		QueueLength:                  queueLength,
		QueueUsagePercent:            queueUsage,
		Enqueued:                     s.asyncEnqueued.Load(),
		Dropped:                      s.asyncDropped.Load(),
		Processed:                    s.asyncProcessed.Load(),
		Errors:                       s.asyncErrors.Load(),
		ExtractionAttempted:          s.extractionAttempted.Load(),
		ExtractionSucceeded:          s.extractionSucceeded.Load(),
		ExtractionEmpty:              s.extractionEmpty.Load(),
		ExtractionFailed:             s.extractionFailed.Load(),
		PreBlockActive:               preBlockActive,
		PreBlockChecked:              preBlockChecked,
		PreBlockAllowed:              s.preBlockAllowed.Load(),
		PreBlockBlocked:              s.preBlockBlocked.Load(),
		PreBlockErrors:               s.preBlockErrors.Load(),
		PreBlockAvgLatencyMS:         preBlockAvgLatency,
		PreBlockAPIKeyActive:         s.preBlockAPIKeyActive(cfg.apiKeys()),
		PreBlockAPIKeyAvailableCount: s.preBlockAPIKeyAvailableCount(cfg.apiKeys()),
		PreBlockAPIKeyTotalCalls:     s.preBlockAPIKeyTotalCalls(cfg.apiKeys()),
		PreBlockAPIKeyLoads:          s.preBlockAPIKeyLoads(cfg.apiKeys()),
		APIKeyStatuses:               s.apiKeyStatuses(cfg.apiKeys()),
		Endpoints:                    s.endpointViews(cfg.Endpoints),
		FlaggedHashCount:             flaggedHashCount,
		BlockedSessionCount:          blockedSessionCount,
		LastCleanupAt:                lastCleanupAt,
		LastCleanupDeletedHit:        s.lastCleanupDeletedHit.Load(),
		LastCleanupDeletedNonHit:     s.lastCleanupDeletedNonHit.Load(),
	}, nil
}

func (s *ContentModerationService) cleanupWorker() {
	timer := time.NewTimer(contentModerationCleanupDelay)
	defer timer.Stop()
	for {
		select {
		case <-s.stopCh:
			return
		case <-timer.C:
		}
		s.runCleanupOnce()
		timer.Reset(contentModerationCleanupInterval)
	}
}

func (s *ContentModerationService) runCleanupOnce() {
	if s == nil || s.repo == nil || s.settingRepo == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), contentModerationCleanupTimeout)
	defer cancel()
	cfg, err := s.loadConfig(ctx)
	if err != nil {
		slog.Warn("content_moderation.cleanup_load_config_failed", contentModerationRuntimeExceptionAttrs("cleanup_config_load_failed", err)...)
		return
	}
	now := time.Now()
	hitBefore := now.AddDate(0, 0, -cfg.HitRetentionDays)
	nonHitBefore := now.AddDate(0, 0, -cfg.NonHitRetentionDays)
	result, err := s.repo.CleanupExpiredLogs(ctx, hitBefore, nonHitBefore)
	if err != nil {
		slog.Warn("content_moderation.cleanup_failed", contentModerationRuntimeExceptionAttrs("cleanup_failed", err)...)
		return
	}
	if result == nil {
		return
	}
	s.lastCleanupUnix.Store(result.FinishedAt.Unix())
	s.lastCleanupDeletedHit.Store(result.DeletedHit)
	s.lastCleanupDeletedNonHit.Store(result.DeletedNonHit)
	s.cleanupExpiredSessionBlocks(ctx)
}

func (s *ContentModerationService) loadConfig(ctx context.Context) (*ContentModerationConfig, error) {
	raw, err := s.settingRepo.GetValue(ctx, SettingKeyContentModerationConfig)
	if err != nil {
		if errors.Is(err, ErrSettingNotFound) {
			return parseContentModerationConfig("")
		}
		return nil, fmt.Errorf("get content moderation config: %w", err)
	}
	return parseContentModerationConfig(raw)
}

func parseContentModerationConfig(raw string) (*ContentModerationConfig, error) {
	cfg := defaultContentModerationConfig()
	if strings.TrimSpace(raw) == "" {
		cfg.normalize()
		return cfg, nil
	}
	if err := json.Unmarshal([]byte(raw), cfg); err != nil {
		return nil, infraerrors.BadRequest("INVALID_CONTENT_MODERATION_CONFIG", "内容审计配置不是有效 JSON")
	}
	cfg.normalize()
	return cfg, nil
}

func (s *ContentModerationService) loadRuntimeSnapshot(ctx context.Context) (*contentModerationRuntimeSnapshot, error) {
	if s == nil || s.settingRepo == nil {
		return nil, errors.New("content moderation setting repository unavailable")
	}
	now := time.Now()
	if snapshot := s.runtimeSnapshot.Load(); snapshot != nil {
		if now.Sub(snapshot.loadedAt) < s.runtimeSnapshotTTL() {
			return snapshot, nil
		}
		s.triggerRuntimeSnapshotRefresh()
		return snapshot, nil
	}

	s.runtimeRefreshMu.Lock()
	defer s.runtimeRefreshMu.Unlock()
	if snapshot := s.runtimeSnapshot.Load(); snapshot != nil {
		return snapshot, nil
	}
	return s.refreshRuntimeSnapshot(ctx)
}

func (s *ContentModerationService) runtimeSnapshotTTL() time.Duration {
	if s != nil && s.runtimeCacheTTL > 0 {
		return s.runtimeCacheTTL
	}
	return contentModerationRuntimeCacheTTL
}

func (s *ContentModerationService) triggerRuntimeSnapshotRefresh() {
	if s == nil || s.runtimeRefreshDeferred() || !s.runtimeRefreshMu.TryLock() {
		return
	}
	if s.runtimeRefreshDeferred() {
		s.runtimeRefreshMu.Unlock()
		return
	}
	go func() {
		defer s.runtimeRefreshMu.Unlock()
		ctx, cancel := context.WithTimeout(context.Background(), contentModerationRuntimeRefreshTimeout)
		defer cancel()
		if _, err := s.refreshRuntimeSnapshot(ctx); err != nil {
			s.runtimeRefreshRetryAt.Store(time.Now().Add(s.runtimeSnapshotTTL()).UnixNano())
			slog.Warn("content_moderation.runtime_snapshot_refresh_failed", contentModerationRuntimeExceptionAttrs("runtime_snapshot_refresh_failed", err)...)
		}
	}()
}

func (s *ContentModerationService) runtimeRefreshDeferred() bool {
	if s == nil {
		return false
	}
	return time.Now().UnixNano() < s.runtimeRefreshRetryAt.Load()
}

func (s *ContentModerationService) refreshRuntimeSnapshot(ctx context.Context) (*contentModerationRuntimeSnapshot, error) {
	values, err := s.settingRepo.GetMultiple(ctx, []string{
		SettingKeyRiskControlEnabled,
		SettingKeyContentModerationConfig,
		SettingKeyCyberPolicyUserAllowlist,
	})
	if err != nil {
		return nil, fmt.Errorf("get content moderation runtime settings: %w", err)
	}
	allowlistedUsers, err := ParseCyberPolicyUserAllowlist(values[SettingKeyCyberPolicyUserAllowlist])
	if err != nil {
		return nil, err
	}
	rawConfig := values[SettingKeyContentModerationConfig]
	configDigest := sha256.Sum256([]byte(rawConfig))
	if current := s.runtimeSnapshot.Load(); current != nil && current.configDigest == configDigest {
		snapshot := &contentModerationRuntimeSnapshot{
			allowlistedUsers:   allowlistedUsers,
			riskControlEnabled: values[SettingKeyRiskControlEnabled] == "true",
			config:             current.config,
			keywordMatcher:     current.keywordMatcher,
			configDigest:       configDigest,
			loadedAt:           time.Now(),
		}
		s.runtimeSnapshot.Store(snapshot)
		s.runtimeRefreshRetryAt.Store(0)
		return snapshot, nil
	}
	cfg, err := parseContentModerationConfig(rawConfig)
	if err != nil {
		return nil, err
	}
	snapshot := &contentModerationRuntimeSnapshot{
		allowlistedUsers:   allowlistedUsers,
		riskControlEnabled: values[SettingKeyRiskControlEnabled] == "true",
		config:             cfg,
		keywordMatcher:     newContentModerationKeywordMatcher(cfg.BlockedKeywords),
		configDigest:       configDigest,
		loadedAt:           time.Now(),
	}
	s.runtimeSnapshot.Store(snapshot)
	s.runtimeRefreshRetryAt.Store(0)
	return snapshot, nil
}

func (s *ContentModerationService) replaceRuntimeConfig(cfg *ContentModerationConfig, raw []byte) {
	if s == nil || cfg == nil {
		return
	}
	s.runtimeRefreshMu.Lock()
	hasSnapshot := s.runtimeSnapshot.Load() != nil
	s.runtimeRefreshMu.Unlock()
	if !hasSnapshot {
		return
	}
	config := cloneContentModerationConfig(cfg)
	keywordMatcher := newContentModerationKeywordMatcher(cfg.BlockedKeywords)
	configDigest := sha256.Sum256(raw)

	s.runtimeRefreshMu.Lock()
	defer s.runtimeRefreshMu.Unlock()
	current := s.runtimeSnapshot.Load()
	if current == nil {
		return
	}
	s.runtimeSnapshot.Store(&contentModerationRuntimeSnapshot{
		allowlistedUsers:   current.allowlistedUsers,
		riskControlEnabled: current.riskControlEnabled,
		config:             config,
		keywordMatcher:     keywordMatcher,
		configDigest:       configDigest,
		loadedAt:           time.Now(),
	})
}

func (s *contentModerationRuntimeSnapshot) matchBlockedKeyword(text string) (string, bool) {
	if s == nil || s.config == nil {
		return "", false
	}
	if s.keywordMatcher != nil {
		return s.keywordMatcher.Match(text)
	}
	return matchBlockedKeyword(text, s.config.BlockedKeywords)
}

func (s *ContentModerationService) isRiskControlEnabled(ctx context.Context) bool {
	raw, err := s.settingRepo.GetValue(ctx, SettingKeyRiskControlEnabled)
	if err != nil {
		return false
	}
	return raw == "true"
}

func (s *ContentModerationService) validateConfig(ctx context.Context, cfg *ContentModerationConfig) error {
	if cfg == nil {
		return infraerrors.BadRequest("INVALID_CONTENT_MODERATION_CONFIG", "内容审计配置不能为空")
	}
	cfg.normalize()
	switch cfg.Mode {
	case ContentModerationModeOff, ContentModerationModeObserve, ContentModerationModePreBlock:
	default:
		return infraerrors.BadRequest("INVALID_CONTENT_MODERATION_MODE", "内容审计模式无效")
	}
	if len(cfg.Endpoints) == 0 {
		return infraerrors.BadRequest("CONTENT_MODERATION_ENDPOINT_REQUIRED", "至少需要配置一个内容审计平台")
	}
	for _, endpoint := range cfg.Endpoints {
		if _, err := url.ParseRequestURI(endpoint.BaseURL); err != nil {
			return infraerrors.BadRequest("INVALID_CONTENT_MODERATION_BASE_URL", fmt.Sprintf("内容审计平台 %s 的 Base URL 无效", endpoint.Name))
		}
		if endpoint.ProxyID != nil && s.proxyRepo != nil {
			if _, err := s.proxyRepo.GetByID(ctx, *endpoint.ProxyID); err != nil {
				return infraerrors.BadRequest("INVALID_CONTENT_MODERATION_PROXY", fmt.Sprintf("内容审计平台 %s 的代理服务器不存在: %d", endpoint.Name, *endpoint.ProxyID))
			}
		}
	}
	if cfg.BlockStatus < 400 || cfg.BlockStatus > 599 {
		return infraerrors.BadRequest("INVALID_CONTENT_MODERATION_BLOCK_STATUS", "拦截 HTTP 状态码必须在 400-599 之间")
	}
	if cfg.ModelFilter.Type != ContentModerationModelFilterAll && len(cfg.ModelFilter.Models) == 0 {
		return infraerrors.BadRequest("INVALID_CONTENT_MODERATION_MODEL_FILTER", "指定或排除模型时至少需要配置 1 个模型")
	}
	if !cfg.AllGroups && len(cfg.GroupIDs) > 0 && s.groupRepo != nil {
		for _, groupID := range cfg.GroupIDs {
			if _, err := s.groupRepo.GetByIDLite(ctx, groupID); err != nil {
				return infraerrors.BadRequest("INVALID_CONTENT_MODERATION_GROUP", fmt.Sprintf("审计分组不存在: %d", groupID))
			}
		}
	}
	return nil
}

func (s *ContentModerationService) callModeration(ctx context.Context, cfg *ContentModerationConfig, input any, trackKeyLoad ...bool) (*moderationAPIResult, error) {
	if cfg == nil {
		return nil, errors.New("content moderation config unavailable")
	}
	if len(cfg.Endpoints) == 0 {
		cfg = cloneContentModerationConfig(cfg)
		cfg.normalize()
	}
	trackLoad := len(trackKeyLoad) > 0 && trackKeyLoad[0]
	var lastErr error
	for _, endpoint := range cfg.Endpoints {
		if !endpoint.Enabled || endpoint.ManualPaused || len(endpoint.APIKeys) == 0 {
			continue
		}
		claimed, halfOpen := s.claimModerationEndpoint(ctx, endpoint)
		if !claimed {
			continue
		}
		result, httpStatus, err := s.callModerationEndpoint(ctx, cfg, endpoint, input, trackLoad)
		if err == nil {
			s.markModerationEndpointSuccess(ctx, endpoint.ID)
			result.EndpointID = endpoint.ID
			result.EndpointName = endpoint.Name
			return result, nil
		}
		if halfOpen {
			s.releaseModerationEndpointHalfOpen(ctx, endpoint.ID)
		}
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) && ctx.Err() != nil {
			return nil, err
		}
		lastErr = err
		if contentModerationEndpointRetryable(httpStatus, err) {
			s.markModerationEndpointFailure(ctx, endpoint, httpStatus, err)
		}
		slog.Warn("content_moderation.endpoint_failover",
			"endpoint_id", endpoint.ID,
			"endpoint_name", endpoint.Name,
			"http_status", httpStatus,
			"reason", contentModerationEndpointErrorReason(httpStatus, err))
	}
	if lastErr == nil {
		lastErr = errors.New("no content moderation endpoint available")
	}
	return nil, lastErr
}

func (s *ContentModerationService) callModerationEndpoint(ctx context.Context, baseCfg *ContentModerationConfig, endpoint ContentModerationEndpoint, input any, trackLoad bool) (*moderationAPIResult, int, error) {
	cfg := cloneContentModerationConfig(baseCfg)
	cfg.BaseURL = endpoint.BaseURL
	cfg.Model = endpoint.Model
	cfg.ProxyID = cloneInt64Ptr(endpoint.ProxyID)
	cfg.APIKeys = append([]string(nil), endpoint.APIKeys...)
	cfg.TimeoutMS = endpoint.TimeoutMS
	attempts := cfg.RetryCount + 1
	if attempts <= 0 {
		attempts = 1
	}
	if attempts > maxContentModerationRetryCount+1 {
		attempts = maxContentModerationRetryCount + 1
	}
	var lastErr error
	lastHTTPStatus := 0
	identities := make(map[string]context.Context)
	for attempt := 0; attempt < attempts; attempt++ {
		key, ok := s.nextUsableAPIKey(cfg)
		if !ok {
			lastErr = errors.New("no moderation api key available")
			break
		}
		identityCtx, exists := identities[key]
		if !exists {
			identityCtx = WithStandaloneOutboundIdentity(ctx, PlatformOpenAI)
			identities[key] = identityCtx
		}
		if trackLoad {
			s.beginModerationAPIKeyCall(key)
		}
		start := time.Now()
		httpStatus := 0
		result, err := s.callModerationOnceWithIdentity(identityCtx, cfg, key, input, &httpStatus)
		lastHTTPStatus = httpStatus
		latency := int(time.Since(start).Milliseconds())
		if err == nil {
			if trackLoad {
				s.finishModerationAPIKeyCall(key, latency, true)
			}
			s.markAPIKeySuccess(key, latency, httpStatus)
			return result, httpStatus, nil
		}
		if trackLoad {
			s.finishModerationAPIKeyCall(key, latency, false)
		}
		s.markAPIKeyError(key, err.Error(), latency, httpStatus)
		lastErr = err
		if httpStatus == http.StatusBadRequest {
			break
		}
		if attempt == attempts-1 {
			break
		}
		wait := time.Duration(100*(attempt+1)) * time.Millisecond
		select {
		case <-ctx.Done():
			return nil, lastHTTPStatus, ctx.Err()
		case <-time.After(wait):
		}
	}
	return nil, lastHTTPStatus, lastErr
}

func contentModerationEndpointRetryable(httpStatus int, err error) bool {
	if err == nil || errors.Is(err, context.Canceled) {
		return false
	}
	return httpStatus == 0 || httpStatus == http.StatusTooManyRequests || httpStatus == 529 || httpStatus >= 500 || (httpStatus >= 200 && httpStatus < 300)
}

func contentModerationEndpointErrorReason(httpStatus int, err error) string {
	if errors.Is(err, context.Canceled) {
		return "context_canceled"
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "timeout"
	}
	if httpStatus >= 200 && httpStatus < 300 {
		return "invalid_response"
	}
	if httpStatus > 0 {
		return fmt.Sprintf("http_%d", httpStatus)
	}
	if err != nil && strings.Contains(err.Error(), "no moderation api key available") {
		return "no_usable_key"
	}
	return "transport_error"
}

func (s *ContentModerationService) claimModerationEndpoint(ctx context.Context, endpoint ContentModerationEndpoint) (bool, bool) {
	if store, ok := s.hashCache.(ContentModerationEndpointStateStore); ok {
		probeTTL := time.Duration(endpoint.TimeoutMS+1000) * time.Millisecond
		claimed, halfOpen, err := store.ClaimEndpoint(ctx, endpoint.ID, probeTTL)
		if err == nil {
			return claimed, halfOpen
		}
		slog.Warn("content_moderation.endpoint_state_claim_failed", "endpoint_id", endpoint.ID, "reason", "redis_error")
	}
	now := time.Now()
	s.endpointHealthMu.Lock()
	defer s.endpointHealthMu.Unlock()
	// 直接按值构造 ContentModerationService 的调用方（测试、内部装配路径）不会经过
	// NewContentModerationService，map 仍为 nil。读 nil map 安全，写入会 panic，
	// 因此这里惰性补齐。
	if s.endpointHealth == nil {
		s.endpointHealth = make(map[string]*contentModerationEndpointHealth)
	}
	state := s.endpointHealth[endpoint.ID]
	if state == nil {
		state = &contentModerationEndpointHealth{}
		s.endpointHealth[endpoint.ID] = state
	}
	if state.CooldownUntil.After(now) {
		return false, false
	}
	if !state.CooldownUntil.IsZero() {
		if state.HalfOpen {
			return false, false
		}
		state.HalfOpen = true
		return true, true
	}
	return true, false
}

func (s *ContentModerationService) releaseModerationEndpointHalfOpen(ctx context.Context, id string) {
	if store, ok := s.hashCache.(ContentModerationEndpointStateStore); ok {
		if err := store.ReleaseEndpointProbe(ctx, id); err != nil {
			slog.Warn("content_moderation.endpoint_state_release_failed", "endpoint_id", id, "reason", "redis_error")
		}
	}
	s.endpointHealthMu.Lock()
	defer s.endpointHealthMu.Unlock()
	if state := s.endpointHealth[id]; state != nil {
		state.HalfOpen = false
	}
}

func (s *ContentModerationService) markModerationEndpointSuccess(ctx context.Context, id string) {
	if store, ok := s.hashCache.(ContentModerationEndpointStateStore); ok {
		if err := store.CloseEndpoint(ctx, id); err != nil {
			slog.Warn("content_moderation.endpoint_state_close_failed", "endpoint_id", id, "reason", "redis_error")
		}
	}
	now := time.Now()
	s.endpointHealthMu.Lock()
	defer s.endpointHealthMu.Unlock()
	state := s.endpointHealth[id]
	if state == nil {
		state = &contentModerationEndpointHealth{}
		s.endpointHealth[id] = state
	}
	state.FailureCount = 0
	state.LastError = ""
	state.LastSuccessAt = now
	state.CooldownUntil = time.Time{}
	state.HalfOpen = false
}

func (s *ContentModerationService) markModerationEndpointFailure(ctx context.Context, endpoint ContentModerationEndpoint, httpStatus int, err error) {
	now := time.Now()
	s.endpointHealthMu.Lock()
	state := s.endpointHealth[endpoint.ID]
	if state == nil {
		state = &contentModerationEndpointHealth{}
		s.endpointHealth[endpoint.ID] = state
	}
	state.FailureCount++
	state.LastError = contentModerationEndpointErrorReason(httpStatus, err)
	state.LastFailureAt = now
	state.HalfOpen = false
	shouldOpen := state.FailureCount >= endpoint.FailureThreshold
	if state.FailureCount >= endpoint.FailureThreshold {
		state.CooldownUntil = now.Add(time.Duration(endpoint.CooldownSeconds) * time.Second)
	}
	s.endpointHealthMu.Unlock()
	if shouldOpen {
		if store, ok := s.hashCache.(ContentModerationEndpointStateStore); ok {
			if storeErr := store.OpenEndpoint(ctx, endpoint.ID, time.Duration(endpoint.CooldownSeconds)*time.Second); storeErr != nil {
				slog.Warn("content_moderation.endpoint_state_open_failed", "endpoint_id", endpoint.ID, "reason", "redis_error")
			}
		}
	}
}

func (s *ContentModerationService) callModerationOnceWithInput(ctx context.Context, cfg *ContentModerationConfig, apiKey string, input any, httpStatus *int) (*moderationAPIResult, error) {
	return s.callModerationOnceWithIdentity(WithStandaloneOutboundIdentity(ctx, PlatformOpenAI), cfg, apiKey, input, httpStatus)
}

func (s *ContentModerationService) callModerationOnceWithIdentity(ctx context.Context, cfg *ContentModerationConfig, apiKey string, input any, httpStatus *int) (*moderationAPIResult, error) {
	base := strings.TrimRight(cfg.BaseURL, "/")
	endpoint, err := url.JoinPath(base, "/v1/moderations")
	if err != nil {
		return nil, err
	}
	payload := moderationAPIRequest{
		Model: cfg.Model,
		Input: input,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	timeout := time.Duration(cfg.TimeoutMS) * time.Millisecond
	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, endpoint, bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", "application/json")
	outboundidentity.ApplyContext(req)

	client, err := s.moderationHTTPClient(ctx, cfg)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if httpStatus != nil {
		*httpStatus = resp.StatusCode
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("moderation api status %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	var out moderationAPIResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	if len(out.Results) == 0 {
		return nil, errors.New("moderation api returned empty results")
	}
	return &out.Results[0], nil
}

// moderationProxyURLCacheEntry 缓存 proxy_id 到代理 URL 的解析结果，
// 避免审计热路径上每次调用都查询数据库。
type moderationProxyURLCacheEntry struct {
	proxyID   int64
	url       string
	expiresAt time.Time
}

const contentModerationProxyURLCacheTTL = time.Minute

// moderationHTTPClient 返回本次审计调用应使用的 HTTP 客户端。
// 未配置代理时沿用默认客户端；配置了代理时通过共享客户端池构建，
// 代理解析/构建失败直接返回错误，绝不回退直连（避免 IP 关联风险）。
func (s *ContentModerationService) moderationHTTPClient(ctx context.Context, cfg *ContentModerationConfig) (*http.Client, error) {
	if cfg == nil || cfg.ProxyID == nil {
		if s.httpClient == nil {
			return brandidentity.WrapClient(nil), nil
		}
		return s.httpClient, nil
	}
	proxyURL, err := s.resolveModerationProxyURL(ctx, *cfg.ProxyID)
	if err != nil {
		return nil, err
	}
	client, err := httpclient.GetClient(httpclient.Options{ProxyURL: proxyURL})
	if err != nil {
		return nil, fmt.Errorf("build moderation proxy client: %w", err)
	}
	return client, nil
}

func (s *ContentModerationService) resolveModerationProxyURL(ctx context.Context, proxyID int64) (string, error) {
	now := time.Now()
	prev := s.moderationProxyCache.Load()
	if prev != nil && prev.proxyID == proxyID && now.Before(prev.expiresAt) {
		return prev.url, nil
	}
	if s.proxyRepo == nil {
		return "", errors.New("moderation proxy repository unavailable")
	}
	px, err := s.proxyRepo.GetByID(ctx, proxyID)
	if err != nil {
		return "", fmt.Errorf("resolve moderation proxy %d: %w", proxyID, err)
	}
	if !px.IsActive() || px.IsExpired(now) {
		slog.Warn("content_moderation.proxy_not_active",
			"proxy_id", proxyID,
			"proxy_name", px.Name,
			"status", px.Status,
			"expired", px.IsExpired(now))
	}
	proxyURL := px.URL()
	if prev == nil || prev.proxyID != proxyID || prev.url != proxyURL {
		// 不打印完整 URL（可能含认证信息），仅记录可定位的地址。
		slog.Info("content_moderation.proxy_enabled",
			"proxy_id", proxyID,
			"proxy_name", px.Name,
			"proxy_addr", fmt.Sprintf("%s://%s:%d", px.Protocol, px.Host, px.Port))
	}
	s.moderationProxyCache.Store(&moderationProxyURLCacheEntry{
		proxyID:   proxyID,
		url:       proxyURL,
		expiresAt: now.Add(contentModerationProxyURLCacheTTL),
	})
	return proxyURL, nil
}

func (s *ContentModerationService) buildLog(input ContentModerationCheckInput, cfg *ContentModerationConfig, action string, flagged bool, highestCategory string, highestScore float64, scores map[string]float64, text string, latency *int, queueDelay *int, errText string) *ContentModerationLog {
	var userID *int64
	if input.UserID > 0 {
		userID = &input.UserID
	}
	var apiKeyID *int64
	if input.APIKeyID > 0 {
		apiKeyID = &input.APIKeyID
	}
	mode := cfg.Mode
	if input.riskControlLogOnly {
		mode = ContentModerationModeRiskControlLogOnly
		action = ContentModerationActionAllow
	}
	redacted := strings.ReplaceAll(redactContentModerationSecrets(text), string(rune(0)), "")
	content := trimRunes(redacted, maxModerationInputRunes)
	return &ContentModerationLog{
		RequestID:             input.RequestID,
		UserID:                userID,
		UserEmail:             input.UserEmail,
		APIKeyID:              apiKeyID,
		APIKeyName:            input.APIKeyName,
		GroupID:               cloneInt64Ptr(input.GroupID),
		GroupName:             input.GroupName,
		Endpoint:              input.Endpoint,
		Provider:              input.Provider,
		Model:                 input.Model,
		Mode:                  mode,
		Action:                action,
		Flagged:               flagged,
		HighestCategory:       highestCategory,
		HighestScore:          highestScore,
		CategoryScores:        cloneFloatMap(scores),
		ThresholdSnapshot:     cloneFloatMap(cfg.Thresholds),
		InputExcerpt:          trimRunes(redacted, maxModerationExcerptRunes),
		InputContent:          content,
		InputContentTruncated: utf8.RuneCountInString(redacted) > maxModerationInputRunes,
		UpstreamLatencyMS:     latency,
		QueueDelayMS:          queueDelay,
		Error:                 errText,
		Protocol:              input.Protocol,
		Stage:                 contentModerationAuditStage(input.Stage),
		BodyBytes:             len(input.Body),
	}
}

func (s *ContentModerationService) persistContentModerationLog(ctx context.Context, cfg *ContentModerationConfig, log *ContentModerationLog, hashText string, recordHash bool, applySideEffects bool) {
	if s == nil || log == nil {
		return
	}
	if log.Mode == ContentModerationModeRiskControlLogOnly {
		recordHash, applySideEffects = false, false
	}
	if recordHash && s.hashCache != nil {
		if err := s.hashCache.RecordFlaggedInputHash(ctx, hashText); err != nil {
			slog.Warn("content_moderation.record_hash_failed", contentModerationExceptionAttrs(log, "record_hash_failed", contentModerationErrorKind(err))...)
		}
	}
	autoBanJustApplied := false
	if applySideEffects {
		autoBanJustApplied = s.applyFlaggedAccountSideEffects(ctx, cfg, log)
		s.sendFlaggedNotificationSideEffects(ctx, cfg, log, autoBanJustApplied)
	}
	if s.repo != nil {
		if err := s.repo.CreateLog(ctx, log); err != nil {
			attrs := append(contentModerationExceptionAttrs(log, "create_log_failed", contentModerationErrorKind(err)), "action", log.Action)
			slog.Warn("content_moderation.create_log_failed", attrs...)
			return
		}
	}
}

func (s *ContentModerationService) applyFlaggedAccountSideEffects(ctx context.Context, cfg *ContentModerationConfig, log *ContentModerationLog) bool {
	if s == nil || cfg == nil || log == nil || !log.Flagged || log.UserID == nil || *log.UserID <= 0 {
		return false
	}
	count := 1
	if s.repo != nil && cfg.ViolationWindowHours > 0 {
		since := time.Now().Add(-time.Duration(cfg.ViolationWindowHours) * time.Hour)
		if n, err := s.repo.CountFlaggedByUserSince(ctx, *log.UserID, since, cfg.CyberPolicyExcludeFromBanCount); err == nil {
			count = n + 1
		} else {
			slog.Warn("content_moderation.ban_count_failed", contentModerationExceptionAttrs(log, "ban_count_failed", contentModerationErrorKind(err))...)
		}
	}
	log.ViolationCount = count
	autoBanJustApplied := false
	if cfg.AutoBanEnabled && cfg.BanThreshold > 0 && count >= cfg.BanThreshold && s.userRepo != nil {
		user, err := s.userRepo.GetByID(ctx, *log.UserID)
		if err != nil {
			slog.Warn("content_moderation.ban_get_user_failed", contentModerationExceptionAttrs(log, "ban_get_user_failed", contentModerationErrorKind(err))...)
			return false
		}
		if user.IsAdmin() {
			slog.Warn("content_moderation.autoban_skipped_admin", "user_id", *log.UserID, "role", user.Role, "count", count, "threshold", cfg.BanThreshold)
			// TODO: Disable the triggering API key instead when API key mutation is available here.
			return false
		}
		if user.Status != StatusDisabled {
			user.Status = StatusDisabled
			if err := s.userRepo.Update(ctx, user, UserUpdateFields{Status: true}); err != nil {
				slog.Warn("content_moderation.ban_update_user_failed", contentModerationExceptionAttrs(log, "ban_update_user_failed", contentModerationErrorKind(err))...)
				return false
			}
			if s.authCacheInvalidator != nil {
				s.authCacheInvalidator.InvalidateAuthCacheByUserID(ctx, *log.UserID)
			}
			autoBanJustApplied = true
		}
		log.AutoBanned = true
	}
	return autoBanJustApplied
}

func (s *ContentModerationService) sendFlaggedNotificationSideEffects(ctx context.Context, cfg *ContentModerationConfig, log *ContentModerationLog, autoBanJustApplied bool) {
	if s == nil || cfg == nil || log == nil || !log.Flagged {
		return
	}
	if s.emailService == nil || strings.TrimSpace(log.UserEmail) == "" {
		return
	}
	emailSent := false
	if cfg.EmailOnHit {
		if err := s.sendViolationEmail(ctx, cfg, log); err != nil {
			slog.Warn("content_moderation.email_failed", contentModerationExceptionAttrs(log, "violation_email_failed", contentModerationErrorKind(err))...)
		} else {
			emailSent = true
		}
	}
	if autoBanJustApplied {
		if err := s.sendAccountDisabledEmail(ctx, cfg, log); err != nil {
			slog.Warn("content_moderation.ban_email_failed", contentModerationExceptionAttrs(log, "account_disabled_email_failed", contentModerationErrorKind(err))...)
		} else {
			emailSent = true
		}
	}
	log.EmailSent = emailSent
}

func (s *ContentModerationService) sendViolationEmail(ctx context.Context, cfg *ContentModerationConfig, log *ContentModerationLog) error {
	siteName := s.siteName(ctx)
	if s.emailService.notificationEmailService != nil {
		if err := s.emailService.notificationEmailService.Send(ctx, NotificationEmailSendInput{
			Event:          NotificationEmailEventContentModerationViolation,
			RecipientEmail: log.UserEmail,
			RecipientName:  emailRecipientName(log.UserEmail),
			UserID:         contentModerationEmailUserID(log),
			SourceType:     "content_moderation",
			SourceID:       contentModerationEmailSourceID(log),
			Variables:      contentModerationEmailVariables(log, cfg),
		}); err == nil {
			return nil
		} else {
			if !shouldFallbackNotificationEmail(err) {
				return err
			}
			attrs := append(contentModerationExceptionAttrs(log, "violation_email_template_failed", contentModerationErrorKind(err)), "log_id", log.ID, "recipient_hash", notificationEmailHash(log.UserEmail))
			slog.Warn("content_moderation.violation_email_template_failed", attrs...)
		}
	}
	subject := fmt.Sprintf("[%s] 账户风控提醒 / Risk Control Notice", sanitizeEmailHeader(siteName))
	body := buildContentModerationViolationEmailBody(siteName, log, cfg)
	return s.emailService.SendEmail(ctx, log.UserEmail, subject, body)
}

func (s *ContentModerationService) sendAccountDisabledEmail(ctx context.Context, cfg *ContentModerationConfig, log *ContentModerationLog) error {
	siteName := s.siteName(ctx)
	if s.emailService.notificationEmailService != nil {
		if err := s.emailService.notificationEmailService.Send(ctx, NotificationEmailSendInput{
			Event:          NotificationEmailEventContentModerationDisabled,
			RecipientEmail: log.UserEmail,
			RecipientName:  emailRecipientName(log.UserEmail),
			UserID:         contentModerationEmailUserID(log),
			SourceType:     "content_moderation",
			SourceID:       contentModerationEmailSourceID(log),
			Variables:      contentModerationEmailVariables(log, cfg),
		}); err == nil {
			return nil
		} else {
			if !shouldFallbackNotificationEmail(err) {
				return err
			}
			attrs := append(contentModerationExceptionAttrs(log, "disabled_email_template_failed", contentModerationErrorKind(err)), "log_id", log.ID, "recipient_hash", notificationEmailHash(log.UserEmail))
			slog.Warn("content_moderation.disabled_email_template_failed", attrs...)
		}
	}
	subject := fmt.Sprintf("[%s] 账户已被禁用 / Account Disabled", sanitizeEmailHeader(siteName))
	body := buildContentModerationAccountDisabledEmailBody(siteName, log, cfg)
	return s.emailService.SendEmail(ctx, log.UserEmail, subject, body)
}

func contentModerationEmailUserID(log *ContentModerationLog) int64 {
	if log == nil || log.UserID == nil {
		return 0
	}
	return *log.UserID
}

func contentModerationEmailSourceID(log *ContentModerationLog) string {
	if log == nil || log.ID <= 0 {
		return ""
	}
	return fmt.Sprintf("%d", log.ID)
}

func contentModerationEmailVariables(log *ContentModerationLog, cfg *ContentModerationConfig) map[string]string {
	variables := map[string]string{
		"triggered_at":        time.Now().UTC().Format(time.RFC3339),
		"group_name":          "-",
		"moderation_category": "-",
		"moderation_score":    "0.000",
		"violation_count":     "0",
		"ban_threshold":       "0",
	}
	if log != nil {
		if !log.CreatedAt.IsZero() {
			variables["triggered_at"] = log.CreatedAt.UTC().Format(time.RFC3339)
		}
		if strings.TrimSpace(log.GroupName) != "" {
			variables["group_name"] = strings.TrimSpace(log.GroupName)
		}
		if strings.TrimSpace(log.HighestCategory) != "" {
			variables["moderation_category"] = strings.TrimSpace(log.HighestCategory)
		}
		variables["moderation_score"] = fmt.Sprintf("%.3f", log.HighestScore)
		variables["violation_count"] = fmt.Sprintf("%d", log.ViolationCount)
	}
	if cfg != nil {
		variables["ban_threshold"] = fmt.Sprintf("%d", cfg.BanThreshold)
	}
	return variables
}

func (s *ContentModerationService) siteName(ctx context.Context) string {
	if s == nil || s.settingRepo == nil {
		return "Sub2API Plus"
	}
	name, err := s.settingRepo.GetValue(ctx, SettingKeySiteName)
	if err != nil || strings.TrimSpace(name) == "" {
		return "Sub2API Plus"
	}
	return strings.TrimSpace(name)
}

func defaultContentModerationConfig() *ContentModerationConfig {
	return &ContentModerationConfig{
		Enabled:              false,
		Mode:                 ContentModerationModePreBlock,
		BaseURL:              defaultContentModerationBaseURL,
		Model:                defaultContentModerationModel,
		TimeoutMS:            defaultContentModerationTimeoutMS,
		SampleRate:           100,
		AllGroups:            true,
		GroupIDs:             []int64{},
		RecordNonHits:        false,
		Thresholds:           ContentModerationDefaultThresholds(),
		WorkerCount:          defaultContentModerationWorkerCount,
		QueueSize:            defaultContentModerationQueueSize,
		BlockStatus:          defaultContentModerationBlockHTTPStatus,
		BlockMessage:         defaultContentModerationBlockMessage,
		EmailOnHit:           true,
		AutoBanEnabled:       true,
		BanThreshold:         defaultContentModerationBanThreshold,
		ViolationWindowHours: defaultContentModerationViolationWindowHours,
		RetryCount:           defaultContentModerationRetryCount,
		HitRetentionDays:     defaultContentModerationHitRetentionDays,
		NonHitRetentionDays:  defaultContentModerationNonHitRetentionDays,
		PreHashCheckEnabled:  false,
		BlockedKeywords:      []string{},
		KeywordBlockingMode:  ContentModerationKeywordModeKeywordAndAPI,
		TextAPIMode:          ContentModerationTextAPIModeBlocking,
		ModelFilter: ContentModerationModelFilter{
			Type:   ContentModerationModelFilterAll,
			Models: []string{},
		},
		CyberPolicyExcludeFromBanCount: false,
		CyberPolicyAutoBanEnabled:      false,
		SessionBlockEnabled:            false,
		SessionBlockTTLSeconds:         defaultContentModerationSessionBlockTTLSeconds,
	}
}

func cloneContentModerationConfig(cfg *ContentModerationConfig) *ContentModerationConfig {
	if cfg == nil {
		return nil
	}
	clone := *cfg
	clone.ProxyID = cloneInt64Ptr(cfg.ProxyID)
	clone.APIKeys = append([]string(nil), cfg.APIKeys...)
	clone.Endpoints = cloneContentModerationEndpoints(cfg.Endpoints)
	clone.GroupIDs = append([]int64(nil), cfg.GroupIDs...)
	clone.BlockedKeywords = append([]string(nil), cfg.BlockedKeywords...)
	clone.Thresholds = cloneFloatMap(cfg.Thresholds)
	clone.ModelFilter = ContentModerationModelFilter{
		Type:   cfg.ModelFilter.Type,
		Models: append([]string(nil), cfg.ModelFilter.Models...),
	}
	return &clone
}

func (cfg *ContentModerationConfig) normalize() {
	if cfg.APIKey != "" {
		cfg.APIKeys = normalizeModerationAPIKeys(append(cfg.APIKeys, cfg.APIKey))
		cfg.APIKey = ""
	} else {
		cfg.APIKeys = normalizeModerationAPIKeys(cfg.APIKeys)
	}
	if cfg.Mode == "" {
		cfg.Mode = ContentModerationModePreBlock
	}
	if cfg.BaseURL == "" {
		cfg.BaseURL = defaultContentModerationBaseURL
	}
	cfg.BaseURL = strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	if cfg.Model == "" {
		cfg.Model = defaultContentModerationModel
	}
	cfg.Model = strings.TrimSpace(cfg.Model)
	if cfg.ProxyID != nil && *cfg.ProxyID <= 0 {
		cfg.ProxyID = nil
	}
	if cfg.TimeoutMS <= 0 {
		cfg.TimeoutMS = defaultContentModerationTimeoutMS
	}
	if cfg.TimeoutMS > maxContentModerationTimeoutMS {
		cfg.TimeoutMS = maxContentModerationTimeoutMS
	}
	if len(cfg.Endpoints) == 0 {
		cfg.Endpoints = []ContentModerationEndpoint{{
			ID: "default", Name: "OpenAI", Enabled: true, Priority: 1,
			BaseURL: cfg.BaseURL, Model: cfg.Model, ProxyID: cloneInt64Ptr(cfg.ProxyID),
			APIKeys: append([]string(nil), cfg.APIKeys...), TimeoutMS: cfg.TimeoutMS,
			CooldownSeconds:  defaultContentModerationCooldownSeconds,
			FailureThreshold: defaultContentModerationFailureThreshold,
		}}
	}
	cfg.Endpoints = normalizeContentModerationEndpoints(cfg.Endpoints)
	// Legacy fields mirror the first endpoint for old clients during the
	// transition. Runtime routing is exclusively endpoint-pool based.
	if len(cfg.Endpoints) > 0 {
		primary := cfg.Endpoints[0]
		cfg.BaseURL, cfg.Model, cfg.ProxyID = primary.BaseURL, primary.Model, cloneInt64Ptr(primary.ProxyID)
		cfg.APIKeys, cfg.TimeoutMS = append([]string(nil), primary.APIKeys...), primary.TimeoutMS
	}
	if cfg.SampleRate < 0 {
		cfg.SampleRate = 0
	}
	if cfg.SampleRate > 100 {
		cfg.SampleRate = 100
	}
	if cfg.WorkerCount <= 0 {
		cfg.WorkerCount = defaultContentModerationWorkerCount
	}
	if cfg.WorkerCount > maxContentModerationWorkerCount {
		cfg.WorkerCount = maxContentModerationWorkerCount
	}
	if cfg.QueueSize <= 0 {
		cfg.QueueSize = defaultContentModerationQueueSize
	}
	if cfg.QueueSize > maxContentModerationQueueSize {
		cfg.QueueSize = maxContentModerationQueueSize
	}
	if strings.TrimSpace(cfg.BlockMessage) == "" {
		cfg.BlockMessage = defaultContentModerationBlockMessage
	}
	cfg.BlockMessage = strings.TrimSpace(cfg.BlockMessage)
	if cfg.BlockStatus <= 0 {
		cfg.BlockStatus = defaultContentModerationBlockHTTPStatus
	}
	if cfg.BanThreshold <= 0 {
		cfg.BanThreshold = defaultContentModerationBanThreshold
	}
	if cfg.ViolationWindowHours <= 0 {
		cfg.ViolationWindowHours = defaultContentModerationViolationWindowHours
	}
	if cfg.RetryCount < 0 {
		cfg.RetryCount = 0
	}
	if cfg.RetryCount > maxContentModerationRetryCount {
		cfg.RetryCount = maxContentModerationRetryCount
	}
	if cfg.HitRetentionDays <= 0 {
		cfg.HitRetentionDays = defaultContentModerationHitRetentionDays
	}
	if cfg.HitRetentionDays > maxContentModerationRetentionDays {
		cfg.HitRetentionDays = maxContentModerationRetentionDays
	}
	if cfg.NonHitRetentionDays <= 0 {
		cfg.NonHitRetentionDays = defaultContentModerationNonHitRetentionDays
	}
	if cfg.NonHitRetentionDays > maxContentModerationNonHitRetentionDays {
		cfg.NonHitRetentionDays = maxContentModerationNonHitRetentionDays
	}
	cfg.GroupIDs = normalizeInt64IDs(cfg.GroupIDs)
	cfg.Thresholds = mergeContentModerationThresholds(ContentModerationDefaultThresholds(), cfg.Thresholds)
	cfg.BlockedKeywords = normalizeBlockedKeywords(cfg.BlockedKeywords)
	cfg.KeywordBlockingMode = normalizeKeywordBlockingMode(cfg.KeywordBlockingMode)
	cfg.TextAPIMode = normalizeContentModerationTextAPIMode(cfg.TextAPIMode)
	cfg.ModelFilter = normalizeContentModerationModelFilter(cfg.ModelFilter)
	if cfg.SessionBlockTTLSeconds <= 0 {
		cfg.SessionBlockTTLSeconds = defaultContentModerationSessionBlockTTLSeconds
	}
	if cfg.SessionBlockTTLSeconds < minContentModerationSessionBlockTTLSeconds {
		cfg.SessionBlockTTLSeconds = minContentModerationSessionBlockTTLSeconds
	}
	if cfg.SessionBlockTTLSeconds > maxContentModerationSessionBlockTTLSeconds {
		cfg.SessionBlockTTLSeconds = maxContentModerationSessionBlockTTLSeconds
	}
}

func cloneContentModerationEndpoints(endpoints []ContentModerationEndpoint) []ContentModerationEndpoint {
	out := make([]ContentModerationEndpoint, len(endpoints))
	for i := range endpoints {
		out[i] = endpoints[i]
		out[i].ProxyID = cloneInt64Ptr(endpoints[i].ProxyID)
		out[i].APIKeys = append([]string(nil), endpoints[i].APIKeys...)
	}
	return out
}

func mergeContentModerationEndpoints(current, updates []ContentModerationEndpoint) []ContentModerationEndpoint {
	keysByID := make(map[string][]string, len(current))
	for _, endpoint := range current {
		keysByID[endpoint.ID] = append([]string(nil), endpoint.APIKeys...)
	}
	out := cloneContentModerationEndpoints(updates)
	for i := range out {
		if len(out[i].APIKeys) == 0 {
			out[i].APIKeys = append([]string(nil), keysByID[out[i].ID]...)
		}
	}
	return out
}

func normalizeContentModerationEndpoints(endpoints []ContentModerationEndpoint) []ContentModerationEndpoint {
	out := cloneContentModerationEndpoints(endpoints)
	seen := make(map[string]struct{}, len(out))
	for i := range out {
		ep := &out[i]
		ep.ID = strings.TrimSpace(ep.ID)
		if ep.ID == "" {
			ep.ID = fmt.Sprintf("endpoint-%d", i+1)
		}
		if _, exists := seen[ep.ID]; exists {
			ep.ID = fmt.Sprintf("%s-%d", ep.ID, i+1)
		}
		seen[ep.ID] = struct{}{}
		ep.Name = strings.TrimSpace(ep.Name)
		if ep.Name == "" {
			ep.Name = fmt.Sprintf("Moderation %d", i+1)
		}
		ep.BaseURL = strings.TrimRight(strings.TrimSpace(ep.BaseURL), "/")
		if ep.BaseURL == "" {
			ep.BaseURL = defaultContentModerationBaseURL
		}
		ep.Model = strings.TrimSpace(ep.Model)
		if ep.Model == "" {
			ep.Model = defaultContentModerationModel
		}
		if ep.ProxyID != nil && *ep.ProxyID <= 0 {
			ep.ProxyID = nil
		}
		ep.APIKeys = normalizeModerationAPIKeys(ep.APIKeys)
		if ep.TimeoutMS <= 0 {
			ep.TimeoutMS = defaultContentModerationTimeoutMS
		}
		if ep.TimeoutMS > maxContentModerationTimeoutMS {
			ep.TimeoutMS = maxContentModerationTimeoutMS
		}
		if ep.CooldownSeconds <= 0 {
			ep.CooldownSeconds = defaultContentModerationCooldownSeconds
		}
		if ep.CooldownSeconds > 86400 {
			ep.CooldownSeconds = 86400
		}
		if ep.FailureThreshold <= 0 {
			ep.FailureThreshold = defaultContentModerationFailureThreshold
		}
		if ep.Priority <= 0 {
			ep.Priority = i + 1
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Priority < out[j].Priority })
	for i := range out {
		out[i].Priority = i + 1
	}
	return out
}

func (cfg *ContentModerationConfig) includesGroup(groupID *int64) bool {
	if cfg.AllGroups {
		return true
	}
	if groupID == nil {
		return false
	}
	for _, id := range cfg.GroupIDs {
		if id == *groupID {
			return true
		}
	}
	return false
}

func (cfg *ContentModerationConfig) includesModel(model string) bool {
	if cfg == nil {
		return true
	}
	filter := normalizeContentModerationModelFilter(cfg.ModelFilter)
	switch filter.Type {
	case ContentModerationModelFilterInclude:
		return contentModerationModelListContains(filter.Models, model)
	case ContentModerationModelFilterExclude:
		return !contentModerationModelListContains(filter.Models, model)
	default:
		return true
	}
}

func contentModerationLogGroupID(groupID *int64) int64 {
	if groupID == nil {
		return 0
	}
	return *groupID
}

func (cfg *ContentModerationConfig) shouldSample(hashText string) bool {
	if cfg.SampleRate >= 100 {
		return true
	}
	if cfg.SampleRate <= 0 {
		return false
	}
	raw, err := hex.DecodeString(hashText)
	if err != nil || len(raw) < 2 {
		return true
	}
	return int(binary.BigEndian.Uint16(raw[:2])%100) < cfg.SampleRate
}

func (cfg *ContentModerationConfig) apiKeys() []string {
	if cfg == nil {
		return nil
	}
	return normalizeModerationAPIKeys(cfg.APIKeys)
}

func (s *ContentModerationService) nextUsableAPIKey(cfg *ContentModerationConfig) (string, bool) {
	keys := cfg.apiKeys()
	if len(keys) == 0 {
		return "", false
	}
	now := time.Now()
	for i := 0; i < len(keys); i++ {
		idx := int(s.apiKeyCursor.Add(1)-1) % len(keys)
		key := keys[idx]
		if !s.isAPIKeyFrozen(key, now) {
			return key, true
		}
	}
	return "", false
}

func (s *ContentModerationService) isAPIKeyFrozen(key string, now time.Time) bool {
	hash := moderationAPIKeyHash(key)
	if hash == "" || s == nil {
		return false
	}
	s.keyHealthMu.Lock()
	defer s.keyHealthMu.Unlock()
	state := s.keyHealth[hash]
	return state != nil && state.FrozenUntil.After(now)
}

func (s *ContentModerationService) beginModerationAPIKeyCall(key string) {
	hash := moderationAPIKeyHash(key)
	if hash == "" || s == nil {
		return
	}
	s.keyHealthMu.Lock()
	defer s.keyHealthMu.Unlock()
	state := s.ensureAPIKeyHealthLocked(hash, maskSecretTail(key))
	state.SyncActive++
}

func (s *ContentModerationService) finishModerationAPIKeyCall(key string, latencyMS int, success bool) {
	hash := moderationAPIKeyHash(key)
	if hash == "" || s == nil {
		return
	}
	if latencyMS < 0 {
		latencyMS = 0
	}
	s.keyHealthMu.Lock()
	defer s.keyHealthMu.Unlock()
	state := s.ensureAPIKeyHealthLocked(hash, maskSecretTail(key))
	if state.SyncActive > 0 {
		state.SyncActive--
	}
	state.SyncTotal++
	state.SyncLatencyMS += int64(latencyMS)
	if success {
		state.SyncSuccess++
		return
	}
	state.SyncErrors++
}

func (s *ContentModerationService) markAPIKeySuccess(key string, latencyMS int, httpStatus int) {
	hash := moderationAPIKeyHash(key)
	if hash == "" || s == nil {
		return
	}
	s.keyHealthMu.Lock()
	defer s.keyHealthMu.Unlock()
	state := s.ensureAPIKeyHealthLocked(hash, maskSecretTail(key))
	state.FailureCount = 0
	state.SuccessCount++
	state.LastError = ""
	state.LastCheckedAt = time.Now()
	state.FrozenUntil = time.Time{}
	state.LastLatencyMS = latencyMS
	state.LastHTTPStatus = httpStatus
	state.LastTested = true
}

func (s *ContentModerationService) markAPIKeyError(key string, errText string, latencyMS int, httpStatus int) {
	hash := moderationAPIKeyHash(key)
	if hash == "" || s == nil {
		return
	}
	s.keyHealthMu.Lock()
	defer s.keyHealthMu.Unlock()
	state := s.ensureAPIKeyHealthLocked(hash, maskSecretTail(key))
	if contentModerationFreezeDurationForHTTPStatus(httpStatus) > 0 {
		state.FailureCount++
	}
	state.LastError = trimRunes(errText, 180)
	state.LastCheckedAt = time.Now()
	state.LastLatencyMS = latencyMS
	state.LastHTTPStatus = httpStatus
	state.LastTested = true
	if freezeDuration := contentModerationFreezeDurationForHTTPStatus(httpStatus); freezeDuration > 0 {
		state.FrozenUntil = time.Now().Add(freezeDuration)
	}
}

func contentModerationFreezeDurationForHTTPStatus(httpStatus int) time.Duration {
	if httpStatus >= 200 && httpStatus < 300 {
		return 0
	}
	switch httpStatus {
	case 0, http.StatusBadRequest:
		return 0
	case http.StatusUnauthorized, http.StatusForbidden:
		return contentModerationKeyAuthFreezeDuration
	case http.StatusTooManyRequests, 529:
		return contentModerationKeyRateLimitFreezeDuration
	default:
		return contentModerationKeyHTTPErrorFreezeDuration
	}
}

func (s *ContentModerationService) ensureAPIKeyHealthLocked(hash string, masked string) *contentModerationKeyHealth {
	if s.keyHealth == nil {
		s.keyHealth = make(map[string]*contentModerationKeyHealth)
	}
	state := s.keyHealth[hash]
	if state == nil {
		state = &contentModerationKeyHealth{Hash: hash}
		s.keyHealth[hash] = state
	}
	if strings.TrimSpace(masked) != "" {
		state.Masked = masked
	}
	return state
}

func (s *ContentModerationService) configView(cfg *ContentModerationConfig) *ContentModerationConfigView {
	keys := cfg.apiKeys()
	masks := make([]string, 0, len(keys))
	for _, key := range keys {
		masks = append(masks, maskSecretTail(key))
	}
	apiKeyMasked := ""
	if len(masks) > 0 {
		apiKeyMasked = masks[0]
	}
	return &ContentModerationConfigView{
		Enabled:                        cfg.Enabled,
		Mode:                           cfg.Mode,
		BaseURL:                        cfg.BaseURL,
		Model:                          cfg.Model,
		ProxyID:                        cloneInt64Ptr(cfg.ProxyID),
		APIKeyConfigured:               len(keys) > 0,
		APIKeyMasked:                   apiKeyMasked,
		APIKeyCount:                    len(keys),
		APIKeyMasks:                    masks,
		APIKeyStatuses:                 s.apiKeyStatuses(keys),
		Endpoints:                      s.endpointViews(cfg.Endpoints),
		TimeoutMS:                      cfg.TimeoutMS,
		SampleRate:                     cfg.SampleRate,
		AllGroups:                      cfg.AllGroups,
		GroupIDs:                       append([]int64(nil), cfg.GroupIDs...),
		RecordNonHits:                  cfg.RecordNonHits,
		Thresholds:                     cloneFloatMap(cfg.Thresholds),
		WorkerCount:                    cfg.WorkerCount,
		QueueSize:                      cfg.QueueSize,
		BlockStatus:                    cfg.BlockStatus,
		BlockMessage:                   cfg.BlockMessage,
		EmailOnHit:                     cfg.EmailOnHit,
		AutoBanEnabled:                 cfg.AutoBanEnabled,
		BanThreshold:                   cfg.BanThreshold,
		ViolationWindowHours:           cfg.ViolationWindowHours,
		RetryCount:                     cfg.RetryCount,
		HitRetentionDays:               cfg.HitRetentionDays,
		NonHitRetentionDays:            cfg.NonHitRetentionDays,
		PreHashCheckEnabled:            cfg.PreHashCheckEnabled,
		BlockedKeywords:                append([]string(nil), cfg.BlockedKeywords...),
		KeywordBlockingMode:            cfg.KeywordBlockingMode,
		TextAPIMode:                    cfg.TextAPIMode,
		ModelFilter:                    cloneContentModerationModelFilter(cfg.ModelFilter),
		CyberPolicyExcludeFromBanCount: cfg.CyberPolicyExcludeFromBanCount,
		CyberPolicyAutoBanEnabled:      cfg.CyberPolicyAutoBanEnabled,
		SessionBlockEnabled:            cfg.SessionBlockEnabled,
		SessionBlockTTLSeconds:         cfg.SessionBlockTTLSeconds,
	}
}

func (s *ContentModerationService) endpointViews(endpoints []ContentModerationEndpoint) []ContentModerationEndpointView {
	out := make([]ContentModerationEndpointView, 0, len(endpoints))
	for _, endpoint := range endpoints {
		masks := make([]string, 0, len(endpoint.APIKeys))
		for _, key := range endpoint.APIKeys {
			masks = append(masks, maskSecretTail(key))
		}
		out = append(out, ContentModerationEndpointView{
			ID: endpoint.ID, Name: endpoint.Name, Enabled: endpoint.Enabled,
			Priority: endpoint.Priority, BaseURL: endpoint.BaseURL, Model: endpoint.Model,
			ProxyID: cloneInt64Ptr(endpoint.ProxyID), APIKeyConfigured: len(endpoint.APIKeys) > 0,
			APIKeyCount: len(endpoint.APIKeys), APIKeyMasks: masks,
			APIKeyStatuses: s.apiKeyStatuses(endpoint.APIKeys), TimeoutMS: endpoint.TimeoutMS,
			CooldownSeconds: endpoint.CooldownSeconds, FailureThreshold: endpoint.FailureThreshold,
			ManualPaused: endpoint.ManualPaused, Runtime: s.endpointRuntime(endpoint),
		})
	}
	return out
}

func (s *ContentModerationService) endpointRuntime(endpoint ContentModerationEndpoint) ContentModerationEndpointRuntime {
	runtime := ContentModerationEndpointRuntime{Status: "healthy"}
	if !endpoint.Enabled {
		runtime.Status = "disabled"
		return runtime
	}
	if endpoint.ManualPaused {
		runtime.Status = "manual_pause"
		return runtime
	}
	s.endpointHealthMu.Lock()
	state := s.endpointHealth[endpoint.ID]
	if state == nil {
		s.endpointHealthMu.Unlock()
		if s.endpointAllAPIKeysErrored(endpoint) {
			runtime.Status = "error"
		}
		return runtime
	}
	runtime.FailureCount = state.FailureCount
	runtime.LastError = state.LastError
	runtime.HalfOpen = state.HalfOpen
	if !state.LastSuccessAt.IsZero() {
		t := state.LastSuccessAt
		runtime.LastSuccessAt = &t
	}
	if !state.LastFailureAt.IsZero() {
		t := state.LastFailureAt
		runtime.LastFailureAt = &t
	}
	if !state.CooldownUntil.IsZero() {
		t := state.CooldownUntil
		runtime.CooldownUntil = &t
		if state.CooldownUntil.After(time.Now()) {
			runtime.Status = "cooldown"
		} else {
			runtime.Status = "half_open"
		}
	}
	if state.HalfOpen {
		runtime.Status = "half_open"
	}
	if runtime.Status == "healthy" && runtime.FailureCount > 0 {
		runtime.Status = "degraded"
	}
	s.endpointHealthMu.Unlock()
	if (runtime.Status == "healthy" || runtime.Status == "degraded") && s.endpointAllAPIKeysErrored(endpoint) {
		runtime.Status = "error"
	}
	return runtime
}

func (s *ContentModerationService) endpointAllAPIKeysErrored(endpoint ContentModerationEndpoint) bool {
	keys := normalizeModerationAPIKeys(endpoint.APIKeys)
	if len(keys) == 0 || s == nil {
		return len(keys) == 0
	}
	s.keyHealthMu.Lock()
	defer s.keyHealthMu.Unlock()
	for _, key := range keys {
		state := s.keyHealth[moderationAPIKeyHash(key)]
		if state == nil || strings.TrimSpace(state.LastError) == "" {
			return false
		}
	}
	return true
}

func (s *ContentModerationService) apiKeyStatuses(keys []string) []ContentModerationAPIKeyStatus {
	out := make([]ContentModerationAPIKeyStatus, 0, len(keys))
	for idx, key := range keys {
		out = append(out, s.apiKeyStatusForHash(idx, moderationAPIKeyHash(key), maskSecretTail(key), true))
	}
	return out
}

func (s *ContentModerationService) preBlockAPIKeyLoads(keys []string) []ContentModerationAPIKeyLoad {
	out := make([]ContentModerationAPIKeyLoad, 0, len(keys))
	for idx, key := range keys {
		out = append(out, s.preBlockAPIKeyLoadForHash(idx, moderationAPIKeyHash(key), maskSecretTail(key)))
	}
	return out
}

func (s *ContentModerationService) preBlockAPIKeyActive(keys []string) int64 {
	var total int64
	for _, item := range s.preBlockAPIKeyLoads(keys) {
		total += item.Active
	}
	return total
}

func (s *ContentModerationService) preBlockAPIKeyAvailableCount(keys []string) int64 {
	now := time.Now()
	var count int64
	for _, key := range keys {
		if !s.isAPIKeyFrozen(key, now) {
			count++
		}
	}
	return count
}

func (s *ContentModerationService) preBlockAPIKeyTotalCalls(keys []string) int64 {
	var total int64
	for _, item := range s.preBlockAPIKeyLoads(keys) {
		total += item.Total
	}
	return total
}

func (s *ContentModerationService) preBlockAPIKeyLoadForHash(index int, hash string, masked string) ContentModerationAPIKeyLoad {
	load := ContentModerationAPIKeyLoad{
		Index:   index,
		KeyHash: hash,
		Masked:  masked,
		Status:  "unknown",
	}
	status := s.apiKeyStatusForHash(index, hash, masked, true)
	load.Status = status.Status
	load.LastLatencyMS = status.LastLatencyMS
	load.LastHTTPStatus = status.LastHTTPStatus
	if hash == "" || s == nil {
		return load
	}
	s.keyHealthMu.Lock()
	defer s.keyHealthMu.Unlock()
	state := s.keyHealth[hash]
	if state == nil {
		return load
	}
	load.Active = state.SyncActive
	load.Total = state.SyncTotal
	load.Success = state.SyncSuccess
	load.Errors = state.SyncErrors
	if state.SyncTotal > 0 {
		load.AvgLatencyMS = state.SyncLatencyMS / state.SyncTotal
	}
	return load
}

func (s *ContentModerationService) apiKeyStatusForHash(index int, hash string, masked string, configured bool) ContentModerationAPIKeyStatus {
	status := ContentModerationAPIKeyStatus{
		Index:      index,
		KeyHash:    hash,
		Masked:     masked,
		Status:     "unknown",
		Configured: configured,
	}
	if hash == "" || s == nil {
		return status
	}
	now := time.Now()
	s.keyHealthMu.Lock()
	defer s.keyHealthMu.Unlock()
	state := s.keyHealth[hash]
	if state == nil {
		return status
	}
	status.FailureCount = state.FailureCount
	status.SuccessCount = state.SuccessCount
	status.LastError = state.LastError
	status.LastLatencyMS = state.LastLatencyMS
	status.LastHTTPStatus = state.LastHTTPStatus
	status.LastTested = state.LastTested
	if !state.LastCheckedAt.IsZero() {
		t := state.LastCheckedAt
		status.LastCheckedAt = &t
	}
	if state.FrozenUntil.After(now) {
		t := state.FrozenUntil
		status.FrozenUntil = &t
		status.Status = "frozen"
		return status
	}
	if state.LastError != "" {
		status.Status = "error"
		return status
	}
	if state.SuccessCount > 0 || state.LastTested {
		status.Status = "ok"
	}
	return status
}

func moderationAPIKeyHash(key string) string {
	key = strings.TrimSpace(key)
	if key == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:])
}

func buildModerationTestInput(prompt string, images []string) (any, int, error) {
	prompt = trimRunes(normalizeContentModerationText(prompt), maxModerationInputRunes)
	normalizedImages := make([]string, 0, len(images))
	for _, image := range images {
		image = strings.TrimSpace(image)
		if image == "" {
			continue
		}
		if len(normalizedImages) >= maxContentModerationTestImages {
			return nil, 0, infraerrors.BadRequest("TOO_MANY_MODERATION_TEST_IMAGES", fmt.Sprintf("最多上传 %d 张测试图片", maxContentModerationTestImages))
		}
		if err := validateModerationTestImageDataURL(image); err != nil {
			return nil, 0, err
		}
		normalizedImages = append(normalizedImages, image)
	}
	if prompt == "" && len(normalizedImages) == 0 {
		return "hello", 0, nil
	}
	if len(normalizedImages) == 0 {
		return prompt, 0, nil
	}
	parts := make([]moderationAPIInputPart, 0, len(normalizedImages)+1)
	if prompt != "" {
		parts = append(parts, moderationAPIInputPart{Type: "text", Text: prompt})
	}
	for _, image := range normalizedImages {
		parts = append(parts, moderationAPIInputPart{
			Type:     "image_url",
			ImageURL: &moderationAPIImageURLRef{URL: image},
		})
	}
	return parts, len(normalizedImages), nil
}

func contentModerationTestHasAuditInput(prompt string, images []string) bool {
	if normalizeContentModerationText(prompt) != "" {
		return true
	}
	for _, image := range images {
		if strings.TrimSpace(image) != "" {
			return true
		}
	}
	return false
}

func validateModerationTestImageDataURL(value string) error {
	if len(value) > maxContentModerationTestImageDataURLBytes {
		return infraerrors.BadRequest("MODERATION_TEST_IMAGE_TOO_LARGE", "测试图片不能超过 8MB")
	}
	if !strings.HasPrefix(value, "data:image/") {
		return infraerrors.BadRequest("INVALID_MODERATION_TEST_IMAGE", "测试图片必须是 data:image/* base64")
	}
	parts := strings.SplitN(value, ",", 2)
	if len(parts) != 2 || !strings.Contains(parts[0], ";base64") {
		return infraerrors.BadRequest("INVALID_MODERATION_TEST_IMAGE", "测试图片必须是 base64 data URL")
	}
	raw, err := base64.StdEncoding.DecodeString(parts[1])
	if err != nil {
		return infraerrors.BadRequest("INVALID_MODERATION_TEST_IMAGE", "测试图片 base64 无效")
	}
	if len(raw) > maxContentModerationTestImageBytes {
		return infraerrors.BadRequest("MODERATION_TEST_IMAGE_TOO_LARGE", "测试图片不能超过 8MB")
	}
	return nil
}

func buildContentModerationTestAuditResult(result *moderationAPIResult, thresholds map[string]float64) *ContentModerationTestAuditResult {
	if result == nil {
		return nil
	}
	scores := make(map[string]float64, len(result.CategoryScores))
	for category, score := range result.CategoryScores {
		scores[category] = score
	}
	thresholdSnapshot := mergeContentModerationThresholds(ContentModerationDefaultThresholds(), thresholds)
	flagged, highestCategory, highestScore := evaluateModerationScores(scores, thresholdSnapshot)
	compositeScore := highestScore
	return &ContentModerationTestAuditResult{
		Flagged:         flagged,
		HighestCategory: highestCategory,
		HighestScore:    highestScore,
		CompositeScore:  compositeScore,
		CategoryScores:  scores,
		Thresholds:      thresholdSnapshot,
	}
}

type moderationAPIRequest struct {
	Model string `json:"model"`
	Input any    `json:"input"`
}

type moderationAPIInputPart struct {
	Type     string                    `json:"type"`
	Text     string                    `json:"text,omitempty"`
	ImageURL *moderationAPIImageURLRef `json:"image_url,omitempty"`
}

type moderationAPIImageURLRef struct {
	URL string `json:"url"`
}

type moderationAPIResponse struct {
	Results []moderationAPIResult `json:"results"`
}

type moderationAPIResult struct {
	Flagged        bool               `json:"flagged"`
	CategoryScores map[string]float64 `json:"category_scores"`
	EndpointID     string             `json:"-"`
	EndpointName   string             `json:"-"`
}

func evaluateModerationScores(scores map[string]float64, thresholds map[string]float64) (bool, string, float64) {
	flagged := false
	highestCategory := ""
	highestScore := 0.0
	for _, category := range contentModerationCategoryOrder {
		score := scores[category]
		if score > highestScore || highestCategory == "" {
			highestScore = score
			highestCategory = category
		}
		if score >= thresholds[category] {
			flagged = true
		}
	}
	for category, score := range scores {
		if score > highestScore || highestCategory == "" {
			highestScore = score
			highestCategory = category
		}
	}
	return flagged, highestCategory, highestScore
}

func mergeContentModerationThresholds(base map[string]float64, override map[string]float64) map[string]float64 {
	out := cloneFloatMap(base)
	if out == nil {
		out = map[string]float64{}
	}
	for _, category := range contentModerationCategoryOrder {
		if v, ok := override[category]; ok {
			if v < 0 {
				v = 0
			}
			if v > 1 {
				v = 1
			}
			out[category] = v
		}
	}
	return out
}

func normalizeInt64IDs(ids []int64) []int64 {
	if len(ids) == 0 {
		return []int64{}
	}
	seen := make(map[int64]struct{}, len(ids))
	out := make([]int64, 0, len(ids))
	for _, id := range ids {
		if id <= 0 {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
	return out
}

func normalizeBlockedKeywords(in []string) []string {
	if len(in) == 0 {
		return []string{}
	}
	out := make([]string, 0, len(in))
	seen := make(map[string]struct{}, len(in))
	for _, raw := range in {
		kw := strings.TrimSpace(raw)
		if kw == "" {
			continue
		}
		kw = trimRunes(kw, maxContentModerationBlockedKeywordRunes)
		key := strings.ToLower(kw)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, kw)
		if len(out) >= maxContentModerationBlockedKeywords {
			break
		}
	}
	return out
}

func normalizeKeywordBlockingMode(mode string) string {
	switch strings.TrimSpace(mode) {
	case ContentModerationKeywordModeKeywordOnly:
		return ContentModerationKeywordModeKeywordOnly
	case ContentModerationKeywordModeAPIOnly:
		return ContentModerationKeywordModeAPIOnly
	case ContentModerationKeywordModeKeywordAndAPI:
		return ContentModerationKeywordModeKeywordAndAPI
	default:
		return ContentModerationKeywordModeKeywordAndAPI
	}
}

func normalizeContentModerationTextAPIMode(mode string) string {
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case ContentModerationTextAPIModeAuto:
		return ContentModerationTextAPIModeAuto
	case ContentModerationTextAPIModeBlocking:
		return ContentModerationTextAPIModeBlocking
	case ContentModerationTextAPIModeObserve:
		return ContentModerationTextAPIModeObserve
	case ContentModerationTextAPIModeOff:
		return ContentModerationTextAPIModeOff
	default:
		return ContentModerationTextAPIModeBlocking
	}
}

func (cfg *ContentModerationConfig) effectiveTextAPIMode(promptTextAuthority bool) string {
	mode := ContentModerationTextAPIModeBlocking
	if cfg != nil {
		mode = normalizeContentModerationTextAPIMode(cfg.TextAPIMode)
	}
	if mode != ContentModerationTextAPIModeAuto {
		return mode
	}
	if promptTextAuthority {
		return ContentModerationTextAPIModeObserve
	}
	return ContentModerationTextAPIModeBlocking
}

func normalizeContentModerationModelFilter(filter ContentModerationModelFilter) ContentModerationModelFilter {
	out := ContentModerationModelFilter{
		Type:   normalizeContentModerationModelFilterType(filter.Type),
		Models: normalizeContentModerationModelNames(filter.Models),
	}
	if out.Type == ContentModerationModelFilterAll {
		out.Models = []string{}
	}
	return out
}

func cloneContentModerationModelFilter(filter ContentModerationModelFilter) ContentModerationModelFilter {
	normalized := normalizeContentModerationModelFilter(filter)
	normalized.Models = append([]string(nil), normalized.Models...)
	return normalized
}

func normalizeContentModerationModelFilterType(filterType string) string {
	switch strings.ToLower(strings.TrimSpace(filterType)) {
	case ContentModerationModelFilterInclude:
		return ContentModerationModelFilterInclude
	case ContentModerationModelFilterExclude:
		return ContentModerationModelFilterExclude
	case ContentModerationModelFilterAll:
		return ContentModerationModelFilterAll
	default:
		return ContentModerationModelFilterAll
	}
}

func normalizeContentModerationModelNames(models []string) []string {
	if len(models) == 0 {
		return []string{}
	}
	out := make([]string, 0, len(models))
	seen := make(map[string]struct{}, len(models))
	for _, raw := range models {
		model := trimRunes(strings.TrimSpace(raw), maxContentModerationModelFilterRunes)
		if model == "" {
			continue
		}
		key := strings.ToLower(model)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, model)
		if len(out) >= maxContentModerationModelFilterModels {
			break
		}
	}
	return out
}

func contentModerationModelListContains(models []string, model string) bool {
	model = strings.ToLower(strings.TrimSpace(model))
	if model == "" {
		return false
	}
	for _, candidate := range models {
		if strings.ToLower(strings.TrimSpace(candidate)) == model {
			return true
		}
	}
	return false
}

func matchBlockedKeyword(text string, keywords []string) (string, bool) {
	if text == "" || len(keywords) == 0 {
		return "", false
	}
	lower := strings.ToLower(text)
	for _, kw := range keywords {
		if kw == "" {
			continue
		}
		if strings.Contains(lower, strings.ToLower(kw)) {
			return kw, true
		}
	}
	return "", false
}

func normalizeModerationAPIKeys(keys []string) []string {
	if len(keys) == 0 {
		return []string{}
	}
	seen := make(map[string]struct{}, len(keys))
	out := make([]string, 0, len(keys))
	for _, key := range keys {
		key = strings.TrimSpace(key)
		if key == "" {
			continue
		}
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, key)
	}
	return out
}

func deleteModerationAPIKeysByHash(keys []string, hashes []string) []string {
	keys = normalizeModerationAPIKeys(keys)
	deleteHashes := make(map[string]struct{}, len(hashes))
	for _, hash := range hashes {
		hash = normalizeContentModerationHash(hash)
		if hash != "" {
			deleteHashes[hash] = struct{}{}
		}
	}
	if len(deleteHashes) == 0 {
		return keys
	}
	out := make([]string, 0, len(keys))
	for _, key := range keys {
		if _, ok := deleteHashes[moderationAPIKeyHash(key)]; ok {
			continue
		}
		out = append(out, key)
	}
	return out
}

func normalizeContentModerationAPIKeysMode(mode string) string {
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case contentModerationAPIKeysModeReplace:
		return contentModerationAPIKeysModeReplace
	default:
		return contentModerationAPIKeysModeAppend
	}
}

func normalizeContentModerationHash(inputHash string) string {
	inputHash = strings.ToLower(strings.TrimSpace(inputHash))
	if len(inputHash) != sha256.Size*2 {
		return ""
	}
	if _, err := hex.DecodeString(inputHash); err != nil {
		return ""
	}
	return inputHash
}

func cloneFloatMap(in map[string]float64) map[string]float64 {
	if in == nil {
		return map[string]float64{}
	}
	out := make(map[string]float64, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

func cloneInt64Ptr(in *int64) *int64 {
	if in == nil {
		return nil
	}
	v := *in
	return &v
}

func trimRunes(text string, max int) string {
	if max <= 0 {
		return ""
	}
	runes := []rune(text)
	if len(runes) <= max {
		return text
	}
	return string(runes[:max])
}

func maskSecretTail(secret string) string {
	secret = strings.TrimSpace(secret)
	if secret == "" {
		return ""
	}
	if len(secret) <= 4 {
		return "****"
	}
	return strings.Repeat("*", 8) + secret[len(secret)-4:]
}

// CyberPolicyRecordInput 是一次 cyber_policy / claude_safeguard 硬阻断或安全拒答的风控记录入参。
type CyberPolicyRecordInput struct {
	LogOnly         bool // Trusted platform user: retain evidence without penalties or notifications.
	RequestID       string
	UserID          int64
	UserEmail       string
	APIKeyID        int64
	APIKeyName      string
	GroupID         *int64
	GroupName       string
	Endpoint        string
	Provider        string
	Action          string
	Category        string
	Model           string
	Prompt          string
	UpstreamMessage string
	UpstreamBody    string
	UpstreamStatus  int
	UpstreamInTok   int
	UpstreamOutTok  int
}

// RecordCyberPolicyEvent 把一次 cyber_policy / claude_safeguard 事件写入风控中心日志、
// 计入违规计数、并给用户发邮件。当次请求已由 gateway 透传；停用动作由 EnforceCyberPolicyAutoBan 同步执行，
// 本方法负责记账/通知，并在已停用账号上补发封禁邮件。
// 受 risk_control_enabled 总开关和内容审核 group/model scope 约束，
// 不受内容审核 Enabled/Mode/sample 约束。
func (s *ContentModerationService) RecordCyberPolicyEvent(ctx context.Context, in CyberPolicyRecordInput) {
	if s == nil || s.repo == nil {
		return
	}
	logContext := &ContentModerationLog{
		RequestID: in.RequestID, Endpoint: in.Endpoint, Protocol: ContentModerationProtocolOpenAIResponses,
		Stage: "post_upstream", BodyBytes: len(in.UpstreamMessage) + len(in.UpstreamBody),
	}
	if in.UserID > 0 {
		logContext.UserID = &in.UserID
	}
	runtimeSnapshot, err := s.loadRuntimeSnapshot(ctx)
	if err != nil {
		slog.Warn("content_moderation.cyber_runtime_snapshot_load_failed", contentModerationExceptionAttrs(logContext, "cyber_runtime_snapshot_load_failed", contentModerationErrorKind(err))...)
		return
	}
	if !runtimeSnapshot.riskControlEnabled {
		return
	}
	cfg := runtimeSnapshot.config
	if !cfg.includesGroup(in.GroupID) || !cfg.includesModel(in.Model) {
		return
	}
	var userID *int64
	if in.UserID > 0 {
		userID = &in.UserID
	}
	var apiKeyID *int64
	if in.APIKeyID > 0 {
		apiKeyID = &in.APIKeyID
	}
	provider := strings.TrimSpace(in.Provider)
	if provider == "" {
		provider = "openai"
	}
	action := strings.TrimSpace(in.Action)
	if action == "" {
		action = ContentModerationActionCyberPolicy
	}
	category := trimRunes(strings.TrimSpace(in.Category), maxModerationCategoryRunes)
	if category == "" {
		category = action
	}
	errBody := strings.TrimSpace(in.UpstreamMessage)
	if b := strings.TrimSpace(in.UpstreamBody); b != "" {
		// 原始 body 不在此预脱敏；写入 log.Error 前由 redactContentModerationSecrets 统一脱敏。
		errBody = strings.TrimSpace(errBody + "\n" + b)
	}
	if in.UpstreamInTok > 0 || in.UpstreamOutTok > 0 {
		errBody = fmt.Sprintf("%s\nupstream_usage=in:%d,out:%d", errBody, in.UpstreamInTok, in.UpstreamOutTok)
	}
	log := &ContentModerationLog{
		RequestID:       in.RequestID,
		UserID:          userID,
		UserEmail:       in.UserEmail,
		APIKeyID:        apiKeyID,
		APIKeyName:      in.APIKeyName,
		GroupID:         cloneInt64Ptr(in.GroupID),
		GroupName:       in.GroupName,
		Endpoint:        in.Endpoint,
		Provider:        provider,
		Model:           in.Model,
		Mode:            "post_upstream",
		Action:          action,
		Flagged:         true,
		HighestCategory: category,
		HighestScore:    1.0,
		InputExcerpt:    trimRunes(redactContentModerationSecrets(strings.TrimSpace(in.Prompt)), maxFlaggedModerationExcerptRunes),
		Error:           trimRunes(redactContentModerationSecrets(errBody), maxFlaggedModerationExcerptRunes),
		CreatedAt:       time.Now(),
		Protocol:        ContentModerationProtocolOpenAIResponses,
		Stage:           "post_upstream",
		BodyBytes:       len(in.UpstreamMessage) + len(in.UpstreamBody),
	}
	// 独立开关立即停用；未开启时仍可按通用次数计入封号。
	// 立即停用打开时强制不计入通用封号次数，避免双计。
	_, allowlisted := runtimeSnapshot.allowlistedUsers[in.UserID]
	logOnly := in.LogOnly || allowlisted
	autoBanned := false
	if logOnly {
		log.Mode = ContentModerationModeCyberLogOnly
	}
	if !logOnly && cfg.CyberPolicyAutoBanEnabled {
		autoBanned = s.applyCyberPolicyAutoBan(ctx, log)
	} else if !logOnly && !cfg.CyberPolicyExcludeFromBanCount {
		autoBanned = s.applyFlaggedAccountSideEffects(ctx, cfg, log)
	}
	sendAccountDisabledNotice := autoBanned
	if !logOnly && !sendAccountDisabledNotice && cfg.CyberPolicyAutoBanEnabled && log.UserID != nil && s.userRepo != nil {
		if user, err := s.userRepo.GetByID(ctx, *log.UserID); err == nil && user != nil && !user.IsAdmin() && user.Status == StatusDisabled {
			sendAccountDisabledNotice = true
			log.AutoBanned = true
			if log.ViolationCount == 0 {
				log.ViolationCount = 1
			}
		}
	}
	log.EmailSent = false
	logPersisted := true
	if err := s.repo.CreateLog(ctx, log); err != nil {
		logPersisted = false
		slog.Warn("content_moderation.cyber_create_log_failed", contentModerationExceptionAttrs(log, "cyber_create_log_failed", contentModerationErrorKind(err))...)
	}
	emailSent := false
	if !logOnly && s.emailService != nil && strings.TrimSpace(log.UserEmail) != "" {
		if err := s.sendCyberPolicyEmail(ctx, log); err != nil {
			slog.Warn("content_moderation.cyber_email_failed", contentModerationExceptionAttrs(log, "cyber_email_failed", contentModerationErrorKind(err))...)
		} else {
			emailSent = true
		}
		if sendAccountDisabledNotice {
			if err := s.sendAccountDisabledEmail(ctx, cfg, log); err != nil {
				slog.Warn("content_moderation.cyber_ban_email_failed", contentModerationExceptionAttrs(log, "cyber_ban_email_failed", contentModerationErrorKind(err))...)
			} else {
				emailSent = true
			}
		}
	}
	if logPersisted && emailSent {
		if err := s.repo.UpdateLogEmailSent(ctx, log.ID, true); err != nil {
			attrs := append(contentModerationExceptionAttrs(log, "cyber_update_email_sent_failed", contentModerationErrorKind(err)), "log_id", log.ID)
			slog.Warn("content_moderation.cyber_update_email_sent_failed", attrs...)
		}
	}
}

func (s *ContentModerationService) EnforceCyberPolicyAutoBan(ctx context.Context, in CyberPolicyRecordInput) {
	if s == nil || !in.CyberPolicyAutoBanRequested() {
		return
	}
	runtimeSnapshot, err := s.loadRuntimeSnapshot(ctx)
	if err != nil || runtimeSnapshot == nil || !runtimeSnapshot.riskControlEnabled {
		return
	}
	cfg := runtimeSnapshot.config
	if cfg == nil || !cfg.CyberPolicyAutoBanEnabled {
		return
	}
	if !cfg.includesGroup(in.GroupID) || !cfg.includesModel(in.Model) {
		return
	}
	log := &ContentModerationLog{}
	if in.UserID > 0 {
		log.UserID = &in.UserID
	}
	if in.APIKeyID > 0 {
		log.APIKeyID = &in.APIKeyID
	}
	log.RequestID = in.RequestID
	log.Endpoint = in.Endpoint
	log.Model = in.Model
	log.Protocol = ContentModerationProtocolOpenAIResponses
	log.Stage = "post_upstream"
	_ = s.applyCyberPolicyAutoBan(ctx, log)
}

func (in CyberPolicyRecordInput) CyberPolicyAutoBanRequested() bool {
	return in.UserID > 0 && !in.LogOnly
}

func (s *ContentModerationService) applyCyberPolicyAutoBan(ctx context.Context, log *ContentModerationLog) bool {
	if s == nil || log == nil || log.Mode == ContentModerationModeCyberLogOnly || log.Mode == ContentModerationModeRiskControlLogOnly || s.userRepo == nil || log.UserID == nil || *log.UserID <= 0 {
		return false
	}
	user, err := s.userRepo.GetByID(ctx, *log.UserID)
	if err != nil {
		slog.Warn("content_moderation.cyber_ban_get_user_failed", contentModerationExceptionAttrs(log, "cyber_ban_get_user_failed", contentModerationErrorKind(err))...)
		return false
	}
	if user.IsAdmin() {
		return s.disableTriggeringAPIKey(ctx, log)
	}
	applied := false
	if user.Status != StatusDisabled {
		user.Status = StatusDisabled
		if err := s.userRepo.Update(ctx, user, UserUpdateFields{Status: true}); err != nil {
			slog.Warn("content_moderation.cyber_ban_update_user_failed", contentModerationExceptionAttrs(log, "cyber_ban_update_user_failed", contentModerationErrorKind(err))...)
			return false
		}
		if s.authCacheInvalidator != nil {
			s.authCacheInvalidator.InvalidateAuthCacheByUserID(ctx, *log.UserID)
		}
		applied = true
	}
	log.AutoBanned = true
	log.ViolationCount = 1
	return applied
}

func (s *ContentModerationService) disableTriggeringAPIKey(ctx context.Context, log *ContentModerationLog) bool {
	if s == nil || log == nil {
		return false
	}
	if log.APIKeyID == nil || *log.APIKeyID <= 0 {
		slog.Error("content_moderation.cyber_admin_key_missing", contentModerationExceptionAttrs(log, "cyber_admin_key_missing", "audit_dependency")...)
		return false
	}
	if s.apiKeyRepo == nil {
		slog.Error("content_moderation.cyber_admin_key_repo_missing", contentModerationExceptionAttrs(log, "cyber_admin_key_repo_missing", "audit_dependency")...)
		return false
	}
	apiKey, err := s.apiKeyRepo.GetByID(ctx, *log.APIKeyID)
	if err != nil {
		slog.Error("content_moderation.cyber_admin_key_get_failed", append(contentModerationExceptionAttrs(log, "cyber_admin_key_get_failed", contentModerationErrorKind(err)), "api_key_id", *log.APIKeyID)...)
		return false
	}
	if apiKey.UserID != *log.UserID {
		slog.Error("content_moderation.cyber_admin_key_owner_mismatch", append(contentModerationExceptionAttrs(log, "cyber_admin_key_owner_mismatch", "audit_dependency"), "api_key_id", *log.APIKeyID)...)
		return false
	}
	if apiKey.Status != StatusAPIKeyDisabled {
		apiKey.Status = StatusAPIKeyDisabled
		if err := s.apiKeyRepo.Update(ctx, apiKey, APIKeyUpdateFields{Status: true}); err != nil {
			slog.Error("content_moderation.cyber_admin_key_update_failed", append(contentModerationExceptionAttrs(log, "cyber_admin_key_update_failed", contentModerationErrorKind(err)), "api_key_id", *log.APIKeyID)...)
			return false
		}
	}
	if s.authCacheInvalidator != nil && strings.TrimSpace(apiKey.Key) != "" {
		s.authCacheInvalidator.InvalidateAuthCacheByKey(ctx, apiKey.Key)
	}
	log.AutoBanned = true
	log.ViolationCount = 1
	return false
}

func (s *ContentModerationService) sendCyberPolicyEmail(ctx context.Context, log *ContentModerationLog) error {
	siteName := s.siteName(ctx)
	if s.emailService.notificationEmailService != nil {
		variables := map[string]string{
			"triggered_at":     log.CreatedAt.UTC().Format(time.RFC3339),
			"model":            defaultContentModerationString(log.Model, "-"),
			"group_name":       defaultContentModerationString(log.GroupName, "-"),
			"upstream_message": defaultContentModerationString(log.Error, "-"),
		}
		err := s.emailService.notificationEmailService.Send(ctx, NotificationEmailSendInput{
			Event:          NotificationEmailEventCyberPolicyNotice,
			RecipientEmail: log.UserEmail,
			RecipientName:  emailRecipientName(log.UserEmail),
			UserID:         contentModerationEmailUserID(log),
			SourceType:     "content_moderation",
			SourceID:       contentModerationEmailSourceID(log),
			Variables:      variables,
		})
		if err == nil {
			return nil
		}
		if !shouldFallbackNotificationEmail(err) {
			return err
		}
		slog.Warn("content_moderation.cyber_email_template_failed", contentModerationExceptionAttrs(log, "cyber_email_template_failed", contentModerationErrorKind(err))...)
	}
	subject := fmt.Sprintf("[%s] 网络安全策略拦截 / Cyber Policy Notice", sanitizeEmailHeader(siteName))
	return s.emailService.SendEmail(ctx, log.UserEmail, subject, buildCyberPolicyNoticeEmailBody(siteName, log))
}
