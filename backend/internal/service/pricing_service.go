package service

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/config"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/claude"
	"github.com/LuckyKuang/sub2api-plus/internal/domain"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/logger"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/openai"
	"github.com/LuckyKuang/sub2api-plus/internal/pricingmanifest"
	"github.com/LuckyKuang/sub2api-plus/internal/util/urlvalidator"
	"go.uber.org/zap"
)

const (
	maxPricingManifestBytes int64 = 64 << 10
	maxPricingDataBytes     int64 = 32 << 20
	pricingCacheSchemaV1          = 1
	pricingCacheSchemaV2          = 2
)

var (
	openAIModelDatePattern          = regexp.MustCompile(`-\d{8}$`)
	openAIModelBasePattern          = regexp.MustCompile(`^(gpt-\d+(?:\.\d+)?)(?:-|$)`)
	pricingModelCalendarDatePattern = regexp.MustCompile(`-\d{4}-\d{2}-\d{2}$`)
	// aboveTierPricePattern 匹配 LiteLLM 长上下文绝对价字段名
	// （input_cost_per_token_above_272k_tokens / output_cost_per_token_above_200k_tokens 等）。
	// 带 _flex/_priority 服务档后缀的变体与 cache 侧字段不参与阈值/倍率折算。
	aboveTierPricePattern = regexp.MustCompile(`^(input|output)_cost_per_token_above_(\d+)k_tokens$`)
	// cacheTierPricePattern 匹配 cache 侧的长上下文绝对价字段名
	// （cache_creation_input_token_cost_above_200k_tokens、cache_read_input_token_cost_above_272k_tokens_priority、
	// cache_creation_input_token_cost_above_1hr_above_200k_tokens 等）。
	// 组 1 为基础价字段名主干，组 2 为 1h 缓存时长段（可为空），组 3 为服务档后缀（可为空）。
	cacheTierPricePattern = regexp.MustCompile(`^(cache_(?:creation|read)_input_token_cost)(_above_1hr)?_above_\d+k_tokens((?:_[a-z]+)?)$`)
	// Official GPT Image 2.5 / 2.6 token rates (verified 2026-11-06):
	// https://developers.openai.com/api/docs/pricing#image-generation-models
	openAIGPTImage25FallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:       5e-06,
		CacheReadInputTokenCost: 1.25e-06,
		InputCostPerImageToken:  8e-06, CacheReadInputImageTokenCost: 2e-06,
		OutputCostPerImageToken: 3e-05,
		LiteLLMProvider:         "openai",
		Mode:                    "image_generation",
		SupportsPromptCaching:   true,
	}
	openAIGPT54FallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:       2.5e-06, // $2.5 per MTok
		OutputCostPerToken:      1.5e-05, // $15 per MTok
		CacheReadInputTokenCost: 2.5e-07, // $0.25 per MTok
		LiteLLMProvider:         "openai",
		Mode:                    "chat",
		SupportsPromptCaching:   true,
	}
	openAIGPT6AstraFallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:                   1e-05,
		InputCostPerTokenPriority:           2e-05,
		OutputCostPerToken:                  5e-05,
		OutputCostPerTokenPriority:          1e-04,
		CacheCreationInputTokenCost:         1.25e-05,
		CacheCreationInputTokenCostPriority: 2.5e-05,
		CacheReadInputTokenCost:             1e-06,
		CacheReadInputTokenCostPriority:     2e-06,
		LongContextInputTokenThreshold:      272_000,
		LongContextInputCostMultiplier:      2,
		LongContextOutputCostMultiplier:     1.5,
		SupportsServiceTier:                 true,
		LiteLLMProvider:                     "openai",
		Mode:                                "chat",
		SupportsPromptCaching:               true,
	}
	// OpenAI API pricing, reviewed 2026-11-17:
	// https://developers.openai.com/api/docs/models/gpt-6.2-astra
	openAIGPT62AstraFallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:                   8e-6,
		InputCostPerTokenPriority:           16e-6,
		OutputCostPerToken:                  40e-6,
		OutputCostPerTokenPriority:          80e-6,
		CacheCreationInputTokenCost:         10e-6,
		CacheCreationInputTokenCostPriority: 20e-6,
		CacheReadInputTokenCost:             0.4e-6,
		CacheReadInputTokenCostPriority:     0.8e-6,
		LongContextInputTokenThreshold:      272_000,
		LongContextInputCostMultiplier:      2,
		LongContextOutputCostMultiplier:     1.5,
		SupportsServiceTier:                 true,
		LiteLLMProvider:                     "openai",
		Mode:                                "chat",
		SupportsPromptCaching:               true,
	}
	openAIGPT61SolFallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:                   2e-6,
		InputCostPerTokenPriority:           4e-6,
		OutputCostPerToken:                  10e-6,
		OutputCostPerTokenPriority:          20e-6,
		CacheCreationInputTokenCost:         2.5e-6,
		CacheCreationInputTokenCostPriority: 5e-6,
		CacheReadInputTokenCost:             0.1e-6,
		CacheReadInputTokenCostPriority:     0.2e-6,
		LongContextInputTokenThreshold:      272_000,
		LongContextInputCostMultiplier:      2,
		LongContextOutputCostMultiplier:     1.5,
		SupportsServiceTier:                 true,
		LiteLLMProvider:                     "openai",
		Mode:                                "chat",
		SupportsPromptCaching:               true,
	}
	// OpenAI API pricing, reviewed 2026-10-28:
	// https://developers.openai.com/api/docs/models/gpt-6.1-terra
	openAIGPT61TerraFallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:                   1e-6,
		InputCostPerTokenPriority:           2e-6,
		OutputCostPerToken:                  5e-6,
		OutputCostPerTokenPriority:          10e-6,
		CacheCreationInputTokenCost:         1.25e-6,
		CacheCreationInputTokenCostPriority: 2.5e-6,
		CacheReadInputTokenCost:             0.05e-6,
		CacheReadInputTokenCostPriority:     0.1e-6,
		LongContextInputTokenThreshold:      272_000,
		LongContextInputCostMultiplier:      2,
		LongContextOutputCostMultiplier:     1.5,
		SupportsServiceTier:                 true,
		LiteLLMProvider:                     "openai",
		Mode:                                "chat",
		SupportsPromptCaching:               true,
	}
	// 官方 v0.2.10 新增：Claude Opus/Sonnet 5.5 的内置兜底卡。
	// GPT-6 Sol/Luna 兜底由 Plus 在下方独立维护（UPSTREAM.md
	// "Restored Upstream Pricing Branches"），此处不重复声明。
	// Fable/Mythos 5.2 share the official price card, including both cache TTLs:
	// https://platform.claude.com/docs/en/about-claude/pricing
	claude52FallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken: 8e-6, OutputCostPerToken: 40e-6,
		CacheCreationInputTokenCost: 10e-6, CacheCreationInputTokenCostAbove1hr: 16e-6,
		CacheReadInputTokenCost: 0.2e-6,
		LiteLLMProvider:         "anthropic", Mode: "chat", SupportsPromptCaching: true,
	}
	claudeOpus55FallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken: 4e-6, OutputCostPerToken: 20e-6,
		CacheCreationInputTokenCost: 5e-6, CacheCreationInputTokenCostAbove1hr: 8e-6,
		CacheReadInputTokenCost:   0.2e-6,
		InputCostPerTokenPriority: 8e-6, OutputCostPerTokenPriority: 40e-6,
		CacheCreationInputTokenCostPriority: 10e-6, CacheReadInputTokenCostPriority: 0.4e-6,
		SupportsServiceTier: true, LiteLLMProvider: "anthropic", Mode: "chat", SupportsPromptCaching: true,
	}
	claudeSonnet5FallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken: 2e-6, OutputCostPerToken: 10e-6,
		CacheCreationInputTokenCost: 2.5e-6, CacheCreationInputTokenCostAbove1hr: 4e-6,
		CacheReadInputTokenCost: 0.2e-6,
		LiteLLMProvider:         "anthropic", Mode: "chat", SupportsPromptCaching: true,
	}
	claudeSonnet55FallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken: 2e-6, OutputCostPerToken: 10e-6,
		CacheCreationInputTokenCost: 2.5e-6, CacheCreationInputTokenCostAbove1hr: 4e-6,
		CacheReadInputTokenCost: 0.1e-6,
		LiteLLMProvider:         "anthropic", Mode: "chat", SupportsPromptCaching: true,
	}
	claudeHaiku55FallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken: 1e-7, OutputCostPerToken: 5e-7,
		CacheCreationInputTokenCost: 1.25e-7, CacheCreationInputTokenCostAbove1hr: 2e-7,
		CacheReadInputTokenCost:        1e-8,
		LongContextInputTokenThreshold: 100000,
		LongContextInputCostMultiplier: 5, LongContextOutputCostMultiplier: 5,
		LiteLLMProvider: "anthropic", Mode: "chat", SupportsPromptCaching: true,
	}
	openAIGPT56SolFallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:                   5e-06,
		InputCostPerTokenPriority:           1e-05,
		OutputCostPerToken:                  3e-05,
		OutputCostPerTokenPriority:          6e-05,
		CacheCreationInputTokenCost:         6.25e-06,
		CacheCreationInputTokenCostPriority: 1.25e-05,
		CacheReadInputTokenCost:             5e-07,
		CacheReadInputTokenCostPriority:     1e-06,
		SupportsServiceTier:                 true,
		LiteLLMProvider:                     "openai",
		Mode:                                "chat",
		SupportsPromptCaching:               true,
	}
	openAIGPT56TerraFallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:                   2e-06,
		InputCostPerTokenPriority:           4e-06,
		OutputCostPerToken:                  1.2e-05,
		OutputCostPerTokenPriority:          2.4e-05,
		CacheCreationInputTokenCost:         2.5e-06,
		CacheCreationInputTokenCostPriority: 5e-06,
		CacheReadInputTokenCost:             2e-07,
		CacheReadInputTokenCostPriority:     4e-07,
		SupportsServiceTier:                 true,
		LiteLLMProvider:                     "openai",
		Mode:                                "chat",
		SupportsPromptCaching:               true,
	}
	openAIGPT56LunaFallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:                   2e-07,
		InputCostPerTokenPriority:           4e-07,
		OutputCostPerToken:                  1.2e-06,
		OutputCostPerTokenPriority:          2.4e-06,
		CacheCreationInputTokenCost:         2.5e-07,
		CacheCreationInputTokenCostPriority: 5e-07,
		CacheReadInputTokenCost:             2e-08,
		CacheReadInputTokenCostPriority:     4e-08,
		SupportsServiceTier:                 true,
		LiteLLMProvider:                     "openai",
		Mode:                                "chat",
		SupportsPromptCaching:               true,
	}
	openAIGPT54MiniFallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:       7.5e-07,
		OutputCostPerToken:      4.5e-06,
		CacheReadInputTokenCost: 7.5e-08,
		LiteLLMProvider:         "openai",
		Mode:                    "chat",
		SupportsPromptCaching:   true,
	}
	openAIGPT54NanoFallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:       2e-07,
		OutputCostPerToken:      1.25e-06,
		CacheReadInputTokenCost: 2e-08,
		LiteLLMProvider:         "openai",
		Mode:                    "chat",
		SupportsPromptCaching:   true,
	}
	// GPT-6 Sol 官方价（USD/token）。远端镜像可能还没有这两个型号；缺条目时
	// matchOpenAIModel 原本会一路回退到 DefaultTestModel，把 Sol 按 gpt-5.1-codex
	// 计费（10 倍少收）。这里补同型号静态价，长上下文口径与 GPT-5.6/Astra 一致：
	// 总输入严格大于 272000 token 时输入与缓存 ×2、输出 ×1.5。
	openAIGPT6SolFallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:                   2e-06, // $2 per MTok
		InputCostPerTokenPriority:           4e-06, // Fast：标准价 2 倍
		OutputCostPerToken:                  1e-05, // $10 per MTok
		OutputCostPerTokenPriority:          2e-05,
		CacheCreationInputTokenCost:         2.5e-06, // $2.5 per MTok
		CacheCreationInputTokenCostPriority: 5e-06,
		CacheReadInputTokenCost:             2e-07, // $0.20 per MTok
		CacheReadInputTokenCostPriority:     4e-07,
		LongContextInputTokenThreshold:      272_000,
		LongContextInputCostMultiplier:      2,
		LongContextOutputCostMultiplier:     1.5,
		SupportsServiceTier:                 true,
		LiteLLMProvider:                     "openai",
		Mode:                                "chat",
		SupportsPromptCaching:               true,
	}
	// GPT-6 Luna 官方价（USD/token），同型号静态兜底，语义与 Luna 5.6 无关。
	openAIGPT6LunaFallbackPricing = &LiteLLMModelPricing{
		InputCostPerToken:                   1e-07, // $0.10 per MTok
		InputCostPerTokenPriority:           2e-07,
		OutputCostPerToken:                  5e-07, // $0.50 per MTok
		OutputCostPerTokenPriority:          1e-06,
		CacheCreationInputTokenCost:         1.25e-07, // $0.125 per MTok
		CacheCreationInputTokenCostPriority: 2.5e-07,
		CacheReadInputTokenCost:             1e-08, // $0.01 per MTok
		CacheReadInputTokenCostPriority:     2e-08,
		LongContextInputTokenThreshold:      272_000,
		LongContextInputCostMultiplier:      2,
		LongContextOutputCostMultiplier:     1.5,
		SupportsServiceTier:                 true,
		LiteLLMProvider:                     "openai",
		Mode:                                "chat",
		SupportsPromptCaching:               true,
	}
)

// tokenPriceOverrides tracks explicit nonnegative rates from pricing.override_file.
// Keep this provenance with the parsed card so billing never rereads the file.
type tokenPriceOverrides struct {
	input, output, cacheRead bool
}

// LiteLLMModelPricing LiteLLM价格数据结构
// 只保留我们需要的字段，使用指针来处理可能缺失的值
type LiteLLMModelPricing struct {
	aliasTarget                         string // Final catalog key for model-specific billing policies.
	CacheCreationInputTokenCostExplicit bool   `json:"-"`
	priceOverrides                      tokenPriceOverrides
	InputCostPerToken                   float64 `json:"input_cost_per_token"`
	InputCostPerTokenPriority           float64 `json:"input_cost_per_token_priority"`
	OutputCostPerToken                  float64 `json:"output_cost_per_token"`
	OutputCostPerTokenPriority          float64 `json:"output_cost_per_token_priority"`
	CacheCreationInputTokenCost         float64 `json:"cache_creation_input_token_cost"`
	CacheCreationInputTokenCostPriority float64 `json:"cache_creation_input_token_cost_priority"`
	CacheCreationInputTokenCostAbove1hr float64 `json:"cache_creation_input_token_cost_above_1hr"`
	CacheReadInputTokenCost             float64 `json:"cache_read_input_token_cost"`
	CacheReadInputTokenCostPriority     float64 `json:"cache_read_input_token_cost_priority"`
	LongContextInputTokenThreshold      int     `json:"long_context_input_token_threshold,omitempty"`
	LongContextInputCostMultiplier      float64 `json:"long_context_input_cost_multiplier,omitempty"`
	LongContextOutputCostMultiplier     float64 `json:"long_context_output_cost_multiplier,omitempty"`
	SupportsServiceTier                 bool    `json:"supports_service_tier"`
	LiteLLMProvider                     string  `json:"litellm_provider"`
	Mode                                string  `json:"mode"`
	SupportsPromptCaching               bool    `json:"supports_prompt_caching"`
	OutputCostPerImage                  float64 `json:"output_cost_per_image"`       // 图片生成模型每张图片价格
	OutputCostPerImageToken             float64 `json:"output_cost_per_image_token"` // 图片输出 token 价格
	InputCostPerImageToken              float64 `json:"input_cost_per_image_token"`  // 图片输入 token 价格（如 gpt-image-2 图片编辑）
	CacheReadInputImageTokenCost        float64 `json:"cache_read_input_image_token_cost"`
	// CacheStorageCostPerTokenPerHour 显式上下文缓存存储单价（每 token 每小时，USD），一般由定价覆盖文件提供，
	// 配置后优先于内置价（见 BillingService.CacheStoragePricePerTokenHour）。
	CacheStorageCostPerTokenPerHour float64 `json:"cache_storage_cost_per_token_per_hour"`

	// TokenPricingAbsent 表示源数据中 input/output token 价格均缺失（仅有图片价）。
	// 此类条目只可用于图片计费，token 计费必须回退到 fallback 或 fail-closed，
	// 否则 token 流量会被按 $0 计费。零值（false）表示条目具备 token 价格。
	TokenPricingAbsent bool `json:"-"`
	// Preserve individual field presence for platform fallback eligibility.
	// An omitted text-token dimension is not an explicit free price; handwritten
	// fixtures and compiled cards retain their existing zero-value semantics.
	InputTokenPriceAbsent  bool `json:"-"`
	OutputTokenPriceAbsent bool `json:"-"`

}

// PricingRemoteClient 远程价格数据获取接口
type PricingRemoteClient interface {
	FetchPricingJSON(ctx context.Context, url string, maxBytes int64) ([]byte, error)
}

// LiteLLMRawEntry 用于解析原始JSON数据
type LiteLLMRawEntry struct {
	AliasOf                             string   `json:"alias_of,omitempty"`
	InputCostPerToken                   *float64 `json:"input_cost_per_token"`
	InputCostPerTokenPriority           *float64 `json:"input_cost_per_token_priority"`
	OutputCostPerToken                  *float64 `json:"output_cost_per_token"`
	OutputCostPerTokenPriority          *float64 `json:"output_cost_per_token_priority"`
	CacheCreationInputTokenCost         *float64 `json:"cache_creation_input_token_cost"`
	CacheCreationInputTokenCostPriority *float64 `json:"cache_creation_input_token_cost_priority"`
	CacheCreationInputTokenCostAbove1hr *float64 `json:"cache_creation_input_token_cost_above_1hr"`
	CacheReadInputTokenCost             *float64 `json:"cache_read_input_token_cost"`
	CacheReadInputTokenCostPriority     *float64 `json:"cache_read_input_token_cost_priority"`
	LongContextInputTokenThreshold      *int     `json:"long_context_input_token_threshold"`
	LongContextInputCostMultiplier      *float64 `json:"long_context_input_cost_multiplier"`
	LongContextOutputCostMultiplier     *float64 `json:"long_context_output_cost_multiplier"`
	SupportsServiceTier                 bool     `json:"supports_service_tier"`
	LiteLLMProvider                     string   `json:"litellm_provider"`
	Mode                                string   `json:"mode"`
	SupportsPromptCaching               bool     `json:"supports_prompt_caching"`
	OutputCostPerImage                  *float64 `json:"output_cost_per_image"`
	OutputCostPerImageToken             *float64 `json:"output_cost_per_image_token"`
	InputCostPerImageToken              *float64 `json:"input_cost_per_image_token"`
	CacheReadInputImageTokenCost        *float64 `json:"cache_read_input_image_token_cost"`
	CacheStorageCostPerTokenPerHour     *float64 `json:"cache_storage_cost_per_token_per_hour"`
}

// PricingService 动态价格服务
type PricingService struct {
	cfg          *config.Config
	remoteClient PricingRemoteClient
	mu           sync.RWMutex
	updateMu     sync.Mutex
	pricingData  map[string]*LiteLLMModelPricing
	lastUpdated  time.Time
	localHash    string
	localVersion string
	// fallback/override 文件在最近一次成功重建时的内容指纹，定时器据此判断是否
	// 需要从本地目录缓存重建叠加层。
	customFilesHash string

	// 停止信号。lifecycleMu 让后台刷新的 wg.Add 与 Stop 的 close/Wait 互斥，
	// stopOnce 保证 Stop 重复调用不会重复 close。
	stopCh      chan struct{}
	stopOnce    sync.Once
	lifecycleMu sync.Mutex
	wg          sync.WaitGroup
}

// NewPricingService 创建价格服务
func NewPricingService(cfg *config.Config, remoteClient PricingRemoteClient) *PricingService {
	s := &PricingService{
		cfg:          cfg,
		remoteClient: remoteClient,
		pricingData:  make(map[string]*LiteLLMModelPricing),
		stopCh:       make(chan struct{}),
	}
	return s
}

// Initialize 初始化价格服务
func (s *PricingService) Initialize() error {
	// 确保数据目录存在
	if err := os.MkdirAll(s.cfg.Pricing.DataDir, 0755); err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Failed to create data directory: %v", err)
	}

	// 首次加载价格数据
	if err := s.checkAndUpdatePricing(); err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Initial load failed, using fallback: %v", err)
		if err := s.useFallbackPricing(); err != nil {
			return fmt.Errorf("failed to load pricing data: %w", err)
		}
	}

	// 启动定时更新
	s.startUpdateScheduler()

	s.mu.RLock()
	modelCount := len(s.pricingData)
	s.mu.RUnlock()
	logger.LegacyPrintf("service.pricing", "[Pricing] Service initialized with %d models", modelCount)
	return nil
}

// Stop 停止价格服务
func (s *PricingService) Stop() {
	s.lifecycleMu.Lock()
	s.stopOnce.Do(func() { close(s.stopCh) })
	s.lifecycleMu.Unlock()
	s.wg.Wait()
	logger.LegacyPrintf("service.pricing", "%s", "[Pricing] Service stopped")
}

// startUpdateScheduler 启动定时调度器：每个周期先做远程目录哈希同步（配置了 remote_url 时），
// 再比对 fallback/override 文件指纹做本地热重载（配置了任一文件时）。两者都未配置则不启动。
func (s *PricingService) startUpdateScheduler() {
	if s == nil || s.cfg == nil {
		return
	}
	remoteEnabled := s.remoteSyncEnabled()
	watchCustom := s.hasCustomPricingFiles()
	if !remoteEnabled && !watchCustom {
		logger.LegacyPrintf("service.pricing", "%s", "[Pricing] Release sync disabled: manifest URL is empty")
		return
	}

	hashInterval := time.Duration(s.cfg.Pricing.HashCheckIntervalMinutes) * time.Minute
	if hashInterval < time.Minute {
		hashInterval = 10 * time.Minute
	}

	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		ticker := time.NewTicker(hashInterval)
		defer ticker.Stop()

		for {
			select {
			case <-ticker.C:
				if remoteEnabled {
					if err := s.syncWithRemote(); err != nil {
						logger.LegacyPrintf("service.pricing", "[Pricing] Sync failed: %v", err)
					}
				}
				if watchCustom {
					s.reloadIfCustomFilesChanged()
				}
			case <-s.stopCh:
				return
			}
		}
	}()

	logger.LegacyPrintf("service.pricing", "[Pricing] Update scheduler started (check every %v, remote sync=%t, custom file watch=%t)", hashInterval, remoteEnabled, watchCustom)
}

type releasePricingManifest struct {
	manifest pricingmanifest.Manifest
	raw      []byte
}

type validatedPricingCache struct {
	SchemaVersion   int    `json:"schema_version"`
	PricingDataB64  string `json:"pricing_data_base64"`
	ManifestB64     string `json:"manifest_base64"`
	LegacySignature string `json:"signature,omitempty"`
}

// checkAndUpdatePricing loads the local cache first. A cache is always usable
// before a remote release is checked so a transient network or validation
// failure cannot interrupt billing with last-known-good data.
func (s *PricingService) checkAndUpdatePricing() error {
	validatedLocalCache := false
	if s.remoteSyncEnabled() {
		validatedLocalCache = s.loadValidatedPricingCache()
	}

	if validatedLocalCache {
		// 验证过的缓存已可计费：刷新移出启动关键路径，远端慢或不可达
		// 都不能拖慢监听（fetch 会一直等到客户端超时）。
		s.refreshReleaseInBackground()
		return nil
	}

	pricingFile := s.getPricingFilePath()
	if _, err := os.Stat(pricingFile); os.IsNotExist(err) {
		if err := s.useFallbackPricing(); err != nil {
			return err
		}
		if !s.remoteSyncEnabled() {
			return nil
		}
		if err := s.syncWithRemote(); err != nil {
			logger.LegacyPrintf("service.pricing", "[Pricing] Initial Release refresh failed; keeping bundled fallback: %v", err)
		}
		return nil
	}
	if err := s.loadPricingData(pricingFile); err != nil {
		if !s.remoteSyncEnabled() {
			return fmt.Errorf("load local pricing cache: %w", err)
		}
		return s.syncWithRemote()
	}

	validatedLocalCache = s.loadValidatedManifestCache()
	if !s.remoteSyncEnabled() {
		return nil
	}
	if validatedLocalCache {
		s.refreshReleaseInBackground()
		return nil
	}
	// 未验证的本地价格文件可能来自任意写入：必须先由受信任的 Release
	// 替换（或明确失败），不能像验证缓存那样降级到后台。
	if err := s.syncWithRemote(); err != nil {
		return fmt.Errorf("refresh release pricing for unvalidated local cache: %w", err)
	}
	return nil
}

// refreshReleaseInBackground runs one Release refresh off the startup path. It
// shares the service lifecycle so Stop still waits for the attempt to finish.
func (s *PricingService) refreshReleaseInBackground() {
	if s == nil {
		return
	}
	// 与 Stop 互斥：已停止就不再 Add，避免 Wait 之后的 WaitGroup 误用。
	s.lifecycleMu.Lock()
	select {
	case <-s.stopCh:
		s.lifecycleMu.Unlock()
		return
	default:
	}
	s.wg.Add(1)
	s.lifecycleMu.Unlock()
	go func() {
		defer s.wg.Done()
		if err := s.syncWithRemote(); err != nil {
			logger.LegacyPrintf("service.pricing", "[Pricing] Release refresh failed; keeping validated local cache: %v", err)
		}
	}()
}

// syncWithRemote accepts only a strictly newer Release manifest whose pricing
// asset passes URL, digest, size, and JSON validation.
func (s *PricingService) syncWithRemote() error {
	s.updateMu.Lock()
	defer s.updateMu.Unlock()

	if !s.remoteSyncEnabled() {
		return fmt.Errorf("remote pricing release sync is disabled")
	}
	release, err := s.fetchReleaseManifest()
	if err != nil {
		return err
	}

	s.mu.RLock()
	localVersion := s.localVersion
	s.mu.RUnlock()
	if localVersion != "" {
		comparison, err := pricingmanifest.CompareVersion(release.manifest.Version, localVersion)
		if err != nil {
			return fmt.Errorf("compare pricing release versions: %w", err)
		}
		if comparison < 0 {
			return fmt.Errorf("pricing release version rollback refused: local=%s remote=%s", localVersion, release.manifest.Version)
		}
		if comparison == 0 {
			return nil
		}
	}
	return s.downloadReleasePricingData(release)
}

// hasCustomPricingFiles 报告是否配置了 fallback/override 任一文件路径（不要求文件存在）。
func (s *PricingService) hasCustomPricingFiles() bool {
	if s == nil || s.cfg == nil {
		return false
	}
	return strings.TrimSpace(s.cfg.Pricing.FallbackFile) != "" || strings.TrimSpace(s.cfg.Pricing.OverrideFile) != ""
}

// customPricingFilesFingerprint 返回 fallback、override 两个文件当前内容的联合 sha256。
// 每个文件以"长度前缀 + 正文"参与计算，不可读的文件按空正文处理；未配置任何文件返回空串。
func (s *PricingService) customPricingFilesFingerprint() string {
	if !s.hasCustomPricingFiles() {
		return ""
	}
	h := sha256.New()
	for _, path := range []string{s.cfg.Pricing.FallbackFile, s.cfg.Pricing.OverrideFile} {
		var body []byte
		if p := strings.TrimSpace(path); p != "" {
			body, _ = os.ReadFile(p)
		}
		var size [8]byte
		binary.BigEndian.PutUint64(size[:], uint64(len(body)))
		_, _ = h.Write(size[:])
		_, _ = h.Write(body)
	}
	return hex.EncodeToString(h.Sum(nil))
}

// validateCustomPricingFiles 要求每个已配置且存在的 fallback/override 文件可读且为 JSON
// 对象，任一不满足即返回带路径的错误；文件不存在视为该层为空，属合法状态。
func (s *PricingService) validateCustomPricingFiles() error {
	for _, path := range []string{s.cfg.Pricing.FallbackFile, s.cfg.Pricing.OverrideFile} {
		p := strings.TrimSpace(path)
		if p == "" {
			continue
		}
		body, err := os.ReadFile(p)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return err
		}
		var entries map[string]json.RawMessage
		if err := json.Unmarshal(body, &entries); err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
	}
	return nil
}

// reloadIfCustomFilesChanged 比对 fallback/override 文件指纹，与最近一次重建时不同则从
// 本地目录缓存重建内存数据。文件被删除视为该层清空，照常重建；文件存在但不可读或不是
// JSON 对象时保留当前数据且不更新指纹，下一轮会再次尝试并重复告警。目录正文与远程同步
// 锚点(localHash)不受本路径影响。
func (s *PricingService) reloadIfCustomFilesChanged() {
	fingerprint := s.customPricingFilesFingerprint()
	s.mu.RLock()
	unchanged := fingerprint == s.customFilesHash
	s.mu.RUnlock()
	if unchanged {
		return
	}
	if err := s.reloadCustomPricingLayers(); err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Custom pricing file changed but reload failed: %v", err)
	}
}

// reloadCustomPricingLayers 读取本地目录缓存并重新叠加 fallback/override，只替换内存数据
// 与叠加层指纹。
func (s *PricingService) reloadCustomPricingLayers() error {
	pricingFile := s.getPricingFilePath()
	// 定价层文件可能在读取期间被替换。只有构建前后指纹一致时才提交，
	// 否则丢弃这次混合快照并重试，避免短暂应用不匹配的 fallback/override。
	var data map[string]*LiteLLMModelPricing
	var fingerprint string
	var err error
	for attempt := 0; attempt < 3; attempt++ {
		if validateErr := s.validateCustomPricingFiles(); validateErr != nil {
			return fmt.Errorf("validate custom pricing files: %w", validateErr)
		}
		before := s.customPricingFilesFingerprint()
		body, readErr := os.ReadFile(pricingFile)
		if readErr != nil {
			return fmt.Errorf("read file failed: %w", readErr)
		}
		data, fingerprint, err = s.buildPricingData(body)
		if err != nil {
			return fmt.Errorf("parse pricing data: %w", err)
		}
		after := s.customPricingFilesFingerprint()
		if validateErr := s.validateCustomPricingFiles(); validateErr != nil {
			return fmt.Errorf("validate custom pricing files: %w", validateErr)
		}
		if before == after && after == fingerprint {
			break
		}
		if attempt == 2 {
			return fmt.Errorf("custom pricing files changed during reload")
		}
	}

	s.mu.Lock()
	warnDroppedLongContextLadders(s.pricingData, data)
	s.pricingData = data
	s.customFilesHash = fingerprint
	s.mu.Unlock()

	logger.LegacyPrintf("service.pricing", "[Pricing] Custom pricing files changed, reloaded %d models from %s", len(data), pricingFile)
	return nil
}

func (s *PricingService) fetchReleaseManifest() (releasePricingManifest, error) {
	manifestURL, err := s.validatePricingURL(s.cfg.Pricing.ManifestURL)
	if err != nil {
		return releasePricingManifest{}, fmt.Errorf("validate pricing manifest URL: %w", err)
	}
	if s.remoteClient == nil {
		return releasePricingManifest{}, fmt.Errorf("pricing remote client is unavailable")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	raw, err := s.remoteClient.FetchPricingJSON(ctx, manifestURL, maxPricingManifestBytes)
	if err != nil {
		return releasePricingManifest{}, fmt.Errorf("download pricing manifest: %w", err)
	}
	manifest, err := pricingmanifest.Parse(raw)
	if err != nil {
		return releasePricingManifest{}, err
	}
	if _, err := s.validatePricingURL(manifest.PricingURL); err != nil {
		return releasePricingManifest{}, fmt.Errorf("validate pricing data URL: %w", err)
	}
	return releasePricingManifest{manifest: manifest, raw: raw}, nil
}

func (s *PricingService) downloadReleasePricingData(release releasePricingManifest) error {
	pricingURL, err := s.validatePricingURL(release.manifest.PricingURL)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	body, err := s.remoteClient.FetchPricingJSON(ctx, pricingURL, maxPricingDataBytes)
	if err != nil {
		return fmt.Errorf("download pricing data: %w", err)
	}
	dataHash := sha256.Sum256(body)
	dataHashString := hex.EncodeToString(dataHash[:])
	if !strings.EqualFold(release.manifest.SHA256, dataHashString) {
		return fmt.Errorf("pricing data SHA-256 mismatch")
	}

	data, customFilesHash, err := s.buildPricingData(body)
	if err != nil {
		return fmt.Errorf("parse pricing data: %w", err)
	}
	if err := s.persistValidatedPricing(body, release); err != nil {
		return err
	}

	// 更新内存数据
	s.mu.Lock()
	warnDroppedLongContextLadders(s.pricingData, data)
	s.pricingData = data
	s.lastUpdated = time.Now()
	s.localHash = dataHashString
	s.localVersion = release.manifest.Version
	s.customFilesHash = customFilesHash
	s.mu.Unlock()
	logger.LegacyPrintf("service.pricing", "[Pricing] Loaded %d models from validated release %s", len(data), release.manifest.Version)
	return nil
}

// parsePricingData 解析价格数据（处理各种格式）
func (s *PricingService) parsePricingData(body []byte) (map[string]*LiteLLMModelPricing, error) {
	// 首先解析为 map[string]json.RawMessage
	var rawData map[string]json.RawMessage
	if err := json.Unmarshal(body, &rawData); err != nil {
		return nil, fmt.Errorf("parse raw JSON: %w", err)
	}
	priceOverrides, targets := s.resolvePricingEntries(rawData)

	result := make(map[string]*LiteLLMModelPricing)
	skipped := 0
	var orphanCacheTiers, lopsidedLadders []string

	for modelName, rawEntry := range rawData {
		// 跳过 sample_spec 等文档条目
		if modelName == "sample_spec" {
			continue
		}

		// 尝试解析每个条目
		var entry LiteLLMRawEntry
		if err := json.Unmarshal(rawEntry, &entry); err != nil {
			skipped++
			continue
		}

		// 只保留有有效价格的条目
		if !entry.hasPrice() {
			continue
		}

		pricing := &LiteLLMModelPricing{
			priceOverrides:         priceOverrides[modelName],
			aliasTarget:            targets[modelName],
			LiteLLMProvider:        entry.LiteLLMProvider,
			Mode:                   entry.Mode,
			SupportsPromptCaching:  entry.SupportsPromptCaching,
			SupportsServiceTier:    entry.SupportsServiceTier,
			TokenPricingAbsent:     entry.InputCostPerToken == nil && entry.OutputCostPerToken == nil,
			InputTokenPriceAbsent:  entry.InputCostPerToken == nil,
			OutputTokenPriceAbsent: entry.OutputCostPerToken == nil,
		}

		if entry.InputCostPerToken != nil {
			pricing.InputCostPerToken = *entry.InputCostPerToken
		}
		if entry.InputCostPerTokenPriority != nil {
			pricing.InputCostPerTokenPriority = *entry.InputCostPerTokenPriority
		}
		if entry.OutputCostPerToken != nil {
			pricing.OutputCostPerToken = *entry.OutputCostPerToken
		}
		if entry.OutputCostPerTokenPriority != nil {
			pricing.OutputCostPerTokenPriority = *entry.OutputCostPerTokenPriority
		}
		if entry.CacheCreationInputTokenCost != nil {
			pricing.CacheCreationInputTokenCost = *entry.CacheCreationInputTokenCost
			pricing.CacheCreationInputTokenCostExplicit = true
		}
		if entry.CacheCreationInputTokenCostPriority != nil {
			pricing.CacheCreationInputTokenCostPriority = *entry.CacheCreationInputTokenCostPriority
		}
		if entry.CacheCreationInputTokenCostAbove1hr != nil {
			pricing.CacheCreationInputTokenCostAbove1hr = *entry.CacheCreationInputTokenCostAbove1hr
		}
		if entry.CacheReadInputTokenCost != nil {
			pricing.CacheReadInputTokenCost = *entry.CacheReadInputTokenCost
		}
		if entry.CacheReadInputTokenCostPriority != nil {
			pricing.CacheReadInputTokenCostPriority = *entry.CacheReadInputTokenCostPriority
		}
		if entry.LongContextInputTokenThreshold != nil {
			pricing.LongContextInputTokenThreshold = *entry.LongContextInputTokenThreshold
		}
		if entry.LongContextInputCostMultiplier != nil {
			pricing.LongContextInputCostMultiplier = *entry.LongContextInputCostMultiplier
		}
		if entry.LongContextOutputCostMultiplier != nil {
			pricing.LongContextOutputCostMultiplier = *entry.LongContextOutputCostMultiplier
		}
		if entry.OutputCostPerImage != nil {
			pricing.OutputCostPerImage = *entry.OutputCostPerImage
		}
		if entry.OutputCostPerImageToken != nil {
			pricing.OutputCostPerImageToken = *entry.OutputCostPerImageToken
		}
		if entry.InputCostPerImageToken != nil {
			pricing.InputCostPerImageToken = *entry.InputCostPerImageToken
		}
		if entry.CacheReadInputImageTokenCost != nil {
			pricing.CacheReadInputImageTokenCost = *entry.CacheReadInputImageTokenCost
		}
		if entry.CacheStorageCostPerTokenPerHour != nil {
			pricing.CacheStorageCostPerTokenPerHour = *entry.CacheStorageCostPerTokenPerHour
		}

		hasExplicitLongContext := entry.LongContextInputTokenThreshold != nil ||
			entry.LongContextInputCostMultiplier != nil ||
			entry.LongContextOutputCostMultiplier != nil
		if !hasExplicitLongContext {
			deriveLongContextFromAboveTierFields(rawEntry, pricing)
			if isLopsidedLongContextLadder(pricing) {
				lopsidedLadders = append(lopsidedLadders, fmt.Sprintf("%s(input x%.2f, output x%.2f)", modelName,
					pricing.LongContextInputCostMultiplier, pricing.LongContextOutputCostMultiplier))
			}
		}
		if orphans := orphanCacheTierFields(rawEntry); len(orphans) > 0 {
			orphanCacheTiers = append(orphanCacheTiers, modelName+"("+strings.Join(orphans, ",")+")")
		}

		result[modelName] = pricing
	}

	if skipped > 0 {
		logger.LegacyPrintf("service.pricing", "[Pricing] Skipped %d invalid entries", skipped)
	}
	warnOrphanCacheTierFields(orphanCacheTiers)
	warnLopsidedLongContextLadders(lopsidedLadders)

	if len(result) == 0 {
		return nil, fmt.Errorf("no valid pricing entries found")
	}

	return result, nil
}

// deriveLongContextFromAboveTierFields 把 LiteLLM 目录的 *_above_XXXk_tokens 绝对价字段
// 折算成 long_context_* 阈值+倍率（sub2api 计费机制的内部表达）：阈值取自字段名，
// 倍率 = above 价 ÷ 基础价。条目显式携带任一 long_context_* 字段（含显式 0）时由
// 调用方跳过折算，以显式配置为准——显式写 threshold=0 或 multiplier=1 均可关闭该
// 模型的阶梯。多个阈值并存时取最小阈值。
// cache_read/cache_creation 的 above 档在计费中统一跟随输入倍率，不单独折算：
// 目录条目的 cache above 档须恰为基础价 × 输入倍率；缺基础价的 cache above 字段
// 无法参与计费，由 orphanCacheTierFields 哨兵告警。
func deriveLongContextFromAboveTierFields(rawEntry json.RawMessage, pricing *LiteLLMModelPricing) {
	if pricing == nil ||
		pricing.LongContextInputTokenThreshold > 0 ||
		pricing.LongContextInputCostMultiplier > 0 ||
		pricing.LongContextOutputCostMultiplier > 0 {
		return
	}
	if !bytes.Contains(rawEntry, []byte("_above_")) {
		return
	}
	var fields map[string]any
	if err := json.Unmarshal(rawEntry, &fields); err != nil {
		return
	}
	type tierPrices struct{ input, output float64 }
	tiers := make(map[int]*tierPrices)
	for key, value := range fields {
		m := aboveTierPricePattern.FindStringSubmatch(key)
		if m == nil {
			continue
		}
		price, ok := value.(float64)
		if !ok || price <= 0 {
			continue
		}
		thousands, err := strconv.Atoi(m[2])
		if err != nil || thousands <= 0 {
			continue
		}
		threshold := thousands * 1000
		tp := tiers[threshold]
		if tp == nil {
			tp = &tierPrices{}
			tiers[threshold] = tp
		}
		if m[1] == "input" {
			tp.input = price
		} else {
			tp.output = price
		}
	}
	if len(tiers) == 0 {
		return
	}
	threshold := 0
	for t := range tiers {
		if threshold == 0 || t < threshold {
			threshold = t
		}
	}
	tp := tiers[threshold]
	inputMultiplier, outputMultiplier := 1.0, 1.0
	if tp.input > 0 && pricing.InputCostPerToken > 0 {
		inputMultiplier = tp.input / pricing.InputCostPerToken
	}
	if tp.output > 0 && pricing.OutputCostPerToken > 0 {
		outputMultiplier = tp.output / pricing.OutputCostPerToken
	}
	// above 价不高于基础价时视为无附加费，不生成阶梯。
	if inputMultiplier <= 1 && outputMultiplier <= 1 {
		return
	}
	pricing.LongContextInputTokenThreshold = threshold
	pricing.LongContextInputCostMultiplier = inputMultiplier
	pricing.LongContextOutputCostMultiplier = outputMultiplier
}

// isLopsidedLongContextLadder 判断折算出的阶梯是否只有一侧带附加费。官方阶梯（OpenAI、
// Google、Anthropic、xAI）都同时抬高 input 与 output；单侧附加费意味着条目的基础价与
// above 档来自不同价格版本（如基础价被手工 pin、above 档随上游更新），折算出的倍率失真。
func isLopsidedLongContextLadder(pricing *LiteLLMModelPricing) bool {
	if pricing == nil || pricing.LongContextInputTokenThreshold <= 0 {
		return false
	}
	return (pricing.LongContextInputCostMultiplier > 1) != (pricing.LongContextOutputCostMultiplier > 1)
}

// warnLopsidedLongContextLadders 对单侧附加费的折算阶梯打 WARN：应成组修正该条目的
// 基础价与 above 档（目录或 pricing.override_file）。
func warnLopsidedLongContextLadders(entries []string) {
	if len(entries) == 0 {
		return
	}
	sort.Strings(entries)
	total := len(entries)
	if total > 20 {
		entries = append(entries[:20], "...")
	}
	logger.LegacyPrintf("service.pricing", "[Pricing] Warning: %d model(s) derive a one-sided long-context ladder (surcharge on only input or only output); base prices and above-tier prices likely come from different price versions: %s", total, strings.Join(entries, ", "))
}

// orphanCacheTierFields 返回条目中没有对应基础价的 cache 侧 above 档字段名。
// cache 侧 above 档不参与计费取值，计费按"基础价 × 输入倍率"；基础价缺失或为 0 时，
// 该缓存分项在整个阶梯上都按 0 计。计费对变体有回落：服务档变体（_priority/_flex）
// 缺自身基础价时用标准基础价，1h 缓存写入缺 above_1hr 价时全部按 5m 价——因此沿
// 回落链任一基础价存在即不算孤儿。
func orphanCacheTierFields(rawEntry json.RawMessage) []string {
	if !bytes.Contains(rawEntry, []byte("_above_")) {
		return nil
	}
	var fields map[string]any
	if err := json.Unmarshal(rawEntry, &fields); err != nil {
		return nil
	}
	positive := func(key string) bool {
		price, ok := fields[key].(float64)
		return ok && price > 0
	}
	var orphans []string
	for key := range fields {
		m := cacheTierPricePattern.FindStringSubmatch(key)
		if m == nil || !positive(key) {
			continue
		}
		stem, hourly, tier := m[1], m[2], m[3]
		if positive(stem+hourly+tier) || positive(stem+hourly) || positive(stem+tier) || positive(stem) {
			continue
		}
		orphans = append(orphans, key)
	}
	sort.Strings(orphans)
	return orphans
}

// warnOrphanCacheTierFields 对带 cache 侧 above 档却没有基础价的条目打 WARN：
// 该缓存分项按 0 计费，目录或 pricing.override_file 补上基础价即可消除。
func warnOrphanCacheTierFields(entries []string) {
	if len(entries) == 0 {
		return
	}
	sort.Strings(entries)
	total := len(entries)
	if total > 20 {
		entries = append(entries[:20], "...")
	}
	logger.LegacyPrintf("service.pricing", "[Pricing] Warning: %d model(s) carry cache above-tier prices without a base cache price; that cache item bills at $0 until the catalog/override supplies the base: %s", total, strings.Join(entries, ", "))
}

// resolvePricingEntries 解析目录内的 alias_of 引用并逐字段应用 override。目录与回退
// 文件的解析都经过 parsePricingData，因此 override 是最高优先级的数据源。这里只修补
// 已存在的条目：目录/回退里都没有的模型由 mergeOverrideOnlyModels 在两层数据合并后
// 统一并入——若在此处抢先建条目，纯 override 条目会挡住回退文件中同名完整条目的合并。
func (s *PricingService) resolvePricingEntries(rawData map[string]json.RawMessage) (map[string]tokenPriceOverrides, map[string]string) {
	overrides := s.loadPricingOverrideEntries()
	flags := make(map[string]tokenPriceOverrides, len(overrides))
	targets := make(map[string]string)

	// Resolve only reference entries. A catalog card with its own prices wins.
	// Apply patches from the target outwards so a partial alias override keeps
	// the rest of the card, including long-context tiers and explicit zeros.
	pending := make(map[string]string)
	for name, raw := range rawData {
		if !bytes.Contains(raw, []byte(`"alias_of"`)) {
			continue
		}
		var entry LiteLLMRawEntry
		if json.Unmarshal(raw, &entry) == nil && entry.AliasOf != "" && !entry.hasPrice() {
			pending[name] = entry.AliasOf
		}
	}
	apply := func(name string) {
		patch, ok := overrides[name]
		if !ok {
			return
		}
		merged, valid := mergePricingOverrideEntry(rawData[name], patch)
		if !valid {
			logger.LegacyPrintf("service.pricing", "[Pricing] Warning: override entry %q skipped: not a JSON object", name)
			return
		}
		rawData[name] = merged
		inherited, explicit := flags[name], tokenPriceOverridesFromPatch(patch)
		flags[name] = tokenPriceOverrides{
			input:     inherited.input || explicit.input,
			output:    inherited.output || explicit.output,
			cacheRead: inherited.cacheRead || explicit.cacheRead,
		}
	}
	for name := range overrides {
		if _, ok := rawData[name]; ok && pending[name] == "" {
			apply(name)
		}
	}
	// Removing each edge before following it bounds work even for cycles.
	// An unresolved reference has no price and is skipped by the normal filter.
	for start := range pending {
		var path []string
		target := start
		for pending[target] != "" {
			path = append(path, target)
			next := pending[target]
			delete(pending, target)
			target = next
		}
		for i := len(path) - 1; i >= 0; i-- {
			name := path[i]
			if base, ok := rawData[target]; ok && target != "sample_spec" {
				rawData[name] = base
				flags[name] = flags[target]
				targets[name] = target
				if canonical := targets[target]; canonical != "" {
					targets[name] = canonical
				}
			}
			apply(name)
			target = name
		}
	}
	return flags, targets
}

func (e *LiteLLMRawEntry) hasPrice() bool {
	return e.InputCostPerToken != nil || e.OutputCostPerToken != nil ||
		e.OutputCostPerImage != nil || e.OutputCostPerImageToken != nil || e.InputCostPerImageToken != nil
}

func tokenPriceOverridesFromPatch(patch json.RawMessage) tokenPriceOverrides {
	var fields map[string]json.RawMessage
	if json.Unmarshal(patch, &fields) != nil {
		return tokenPriceOverrides{}
	}
	explicitRate := func(field string) bool {
		var rate *float64
		return json.Unmarshal(fields[field], &rate) == nil && rate != nil && *rate >= 0
	}
	return tokenPriceOverrides{
		input:     explicitRate("input_cost_per_token"),
		output:    explicitRate("output_cost_per_token"),
		cacheRead: explicitRate("cache_read_input_token_cost"),
	}
}

// loadPricingOverrideEntries 读取 override 文件的原始条目。未配置返回 nil；
// 读取或解析失败打日志并跳过，不影响目录加载。
func (s *PricingService) loadPricingOverrideEntries() map[string]json.RawMessage {
	if s == nil || s.cfg == nil {
		return nil
	}
	path := strings.TrimSpace(s.cfg.Pricing.OverrideFile)
	if path == "" {
		return nil
	}
	body, err := os.ReadFile(path)
	if err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Warning: override merge skipped: %v", err)
		return nil
	}
	var entries map[string]json.RawMessage
	if err := json.Unmarshal(body, &entries); err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Warning: override merge skipped: %v", err)
		return nil
	}
	return entries
}

// mergePricingOverrideEntry 在 JSON 字段层浅合并：patch 字段覆盖 base 同名字段，
// 值为 null 的 patch 字段从结果中删除，base 为空时结果即 patch 本身。
// patch 不是 JSON 对象时返回 ok=false。
func mergePricingOverrideEntry(base, patch json.RawMessage) (json.RawMessage, bool) {
	var patchFields map[string]any
	if err := json.Unmarshal(patch, &patchFields); err != nil || patchFields == nil {
		return nil, false
	}
	merged := make(map[string]any, len(patchFields))
	if len(base) > 0 {
		// base 非对象时忽略，仅以 patch 为准。
		if err := json.Unmarshal(base, &merged); err != nil {
			merged = make(map[string]any, len(patchFields))
		}
	}
	for k, v := range patchFields {
		if v == nil {
			delete(merged, k)
			continue
		}
		merged[k] = v
	}
	out, err := json.Marshal(merged)
	if err != nil {
		return nil, false
	}
	return out, true
}

// mergeOverrideOnlyModels 把 override 中目录/回退两层都不存在的模型作为独立条目并入
// （条目须自带价格字段才能通过有效性过滤），并对最终仍未生效的条目打 WARN：
// 模型名拼错、或纯补丁条目落在不存在的模型上时会被静默丢弃，让"已改价/已关阶梯"
// 的运营预期与实际计费脱节，这里是唯一的哨兵。
func (s *PricingService) mergeOverrideOnlyModels(data map[string]*LiteLLMModelPricing) map[string]*LiteLLMModelPricing {
	overrides := s.loadPricingOverrideEntries()
	if len(overrides) == 0 {
		return data
	}
	if data == nil {
		data = make(map[string]*LiteLLMModelPricing)
	}
	leftover := make(map[string]json.RawMessage)
	for name, patch := range overrides {
		if _, ok := data[name]; !ok {
			leftover[name] = patch
		}
	}
	if len(leftover) == 0 {
		return data
	}
	// 复用主解析路径（含 above_XXXk 折算与有效性过滤）；resolvePricingEntries
	// 对已存在条目做的自我修补是幂等的，不会二次改值。
	if body, err := json.Marshal(leftover); err == nil {
		if parsed, err := s.parsePricingData(body); err == nil {
			maps.Copy(data, parsed)
		}
	}
	var missing []string
	for name := range leftover {
		if _, ok := data[name]; !ok {
			missing = append(missing, name)
		}
	}
	if len(missing) == 0 {
		return data
	}
	sort.Strings(missing)
	logger.LegacyPrintf("service.pricing", "[Pricing] Warning: override had no effect for %d model(s): %s (unknown model name, or patch-only entry without price fields)", len(missing), strings.Join(missing, ", "))
	return data
}

// buildPricingData 解析目录正文并依次叠加 fallback、override 两层，返回合并结果与
// 叠加层文件指纹。指纹在合并读取之前采样：并发改文件只会让存下的指纹落后于实际
// 合并的数据、不会领先，下一轮定时比对因此会再次重建。
func (s *PricingService) buildPricingData(body []byte) (map[string]*LiteLLMModelPricing, string, error) {
	fingerprint := s.customPricingFilesFingerprint()
	data, err := s.parsePricingData(body)
	if err != nil {
		return nil, "", err
	}
	data = s.mergeFallbackPricingData(data)
	data = s.mergeOverrideOnlyModels(data)
	return data, fingerprint, nil
}

// loadPricingData 从本地文件加载价格数据
func (s *PricingService) loadPricingData(filePath string) error {
	data, err := os.ReadFile(filePath)
	if err != nil {
		return fmt.Errorf("read file failed: %w", err)
	}

	pricingData, customFilesHash, err := s.buildPricingData(data)
	if err != nil {
		return fmt.Errorf("parse pricing data: %w", err)
	}

	// 计算哈希
	hash := sha256.Sum256(data)
	hashStr := hex.EncodeToString(hash[:])

	s.mu.Lock()
	warnDroppedLongContextLadders(s.pricingData, pricingData)
	s.pricingData = pricingData
	s.localHash = hashStr
	s.customFilesHash = customFilesHash

	info, _ := os.Stat(filePath)
	if info != nil {
		s.lastUpdated = info.ModTime()
	} else {
		s.lastUpdated = time.Now()
	}
	s.mu.Unlock()

	logger.LegacyPrintf("service.pricing", "[Pricing] Loaded %d models from %s", len(pricingData), filePath)
	return nil
}

func (s *PricingService) mergeFallbackPricingData(data map[string]*LiteLLMModelPricing) map[string]*LiteLLMModelPricing {
	if data == nil {
		data = make(map[string]*LiteLLMModelPricing)
	}
	if s == nil || s.cfg == nil || strings.TrimSpace(s.cfg.Pricing.FallbackFile) == "" {
		return data
	}
	fallbackBody, err := os.ReadFile(s.cfg.Pricing.FallbackFile)
	if err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Fallback merge skipped: %v", err)
		return data
	}
	fallbackData, err := s.parsePricingData(fallbackBody)
	if err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Fallback merge parse skipped: %v", err)
		return data
	}
	merged := 0
	for modelName, pricing := range fallbackData {
		if _, ok := data[modelName]; ok {
			continue
		}
		data[modelName] = pricing
		merged++
	}
	if merged > 0 {
		logger.LegacyPrintf("service.pricing", "[Pricing] Merged %d fallback-only models", merged)
	}
	return data
}

// warnDroppedLongContextLadders 对比新旧目录数据：原本带长上下文阶梯的条目在新数据里
// 丢失阈值时打 WARN。阶梯已完全数据驱动（无代码兜底），数据源一次误提交就会把阶梯
// 静默变成基础价少收（07-14~08-21 漏收事故的形态），这里是唯一的哨兵。
// 调用方需持有 s.mu 写锁。
func warnDroppedLongContextLadders(old, next map[string]*LiteLLMModelPricing) {
	if len(old) == 0 {
		return
	}
	var dropped []string
	for name, prev := range old {
		if prev == nil || prev.LongContextInputTokenThreshold <= 0 {
			continue
		}
		if cur, ok := next[name]; ok && (cur == nil || cur.LongContextInputTokenThreshold <= 0) {
			dropped = append(dropped, name)
		}
	}
	if len(dropped) == 0 {
		return
	}
	sort.Strings(dropped)
	total := len(dropped)
	if total > 20 {
		dropped = append(dropped[:20], "...")
	}
	logger.LegacyPrintf("service.pricing", "[Pricing] Long-context ladder dropped for %d model(s) after reload: %s (verify catalog/override data if unintended)", total, strings.Join(dropped, ", "))
}

// useFallbackPricing loads bundled data when no validated cache is available.
func (s *PricingService) useFallbackPricing() error {
	fallbackFile := s.cfg.Pricing.FallbackFile
	data, err := os.ReadFile(fallbackFile)
	if err != nil {
		return fmt.Errorf("read fallback pricing file: %w", err)
	}
	if _, err := s.parsePricingData(data); err != nil {
		return fmt.Errorf("parse fallback pricing file: %w", err)
	}
	if err := writeFileAtomic(s.getPricingFilePath(), data); err != nil {
		return fmt.Errorf("persist fallback pricing file: %w", err)
	}
	logger.LegacyPrintf("service.pricing", "[Pricing] Using bundled fallback file: %s", fallbackFile)
	return s.loadPricingData(s.getPricingFilePath())
}

func (s *PricingService) remoteSyncEnabled() bool {
	if s == nil || s.cfg == nil {
		return false
	}
	pricing := s.cfg.Pricing
	return strings.TrimSpace(pricing.ManifestURL) != ""
}

func (s *PricingService) validatePricingURL(raw string) (string, error) {
	if s == nil || s.cfg == nil {
		return "", fmt.Errorf("pricing configuration is unavailable")
	}
	normalized, err := urlvalidator.ValidateHTTPSURL(raw, urlvalidator.ValidationOptions{
		AllowedHosts:     s.cfg.Security.URLAllowlist.PricingHosts,
		RequireAllowlist: true,
		// Pricing releases are public GitHub assets. This channel must never be
		// redirected to localhost or a private address, even in compatibility mode.
		AllowPrivate: false,
	})
	if err != nil {
		return "", fmt.Errorf("invalid pricing URL: %w", err)
	}
	return normalized, nil
}

func (s *PricingService) persistValidatedPricing(data []byte, release releasePricingManifest) error {
	if err := s.writeValidatedPricingCache(data, release); err != nil {
		return fmt.Errorf("persist validated pricing cache: %w", err)
	}

	// The bundle above is the authoritative atomic commit. These files remain
	// compatibility mirrors for operators and older installations; failure to
	// refresh a mirror must not invalidate the committed validated state.
	if err := writeFileAtomic(s.getPricingFilePath(), data); err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Failed to refresh pricing data mirror: %v", err)
	}
	if err := writeFileAtomic(s.getManifestFilePath(), release.raw); err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Failed to refresh pricing manifest mirror: %v", err)
	}
	return nil
}

func (s *PricingService) writeValidatedPricingCache(data []byte, release releasePricingManifest) error {
	cache := validatedPricingCache{
		SchemaVersion:  pricingCacheSchemaV2,
		PricingDataB64: base64.StdEncoding.EncodeToString(data),
		ManifestB64:    base64.StdEncoding.EncodeToString(release.raw),
	}
	raw, err := json.Marshal(cache)
	if err != nil {
		return fmt.Errorf("encode validated pricing cache: %w", err)
	}
	raw = append(raw, '\n')
	if err := writeFileAtomic(s.getValidatedPricingCacheFilePath(), raw); err != nil {
		return err
	}
	return nil
}

func (s *PricingService) loadValidatedPricingCache() bool {
	raw, err := os.ReadFile(s.getValidatedPricingCacheFilePath())
	if err != nil {
		if !os.IsNotExist(err) {
			logger.LegacyPrintf("service.pricing", "[Pricing] Ignoring unreadable validated cache: %v", err)
		}
		return false
	}

	var cache validatedPricingCache
	if err := json.Unmarshal(raw, &cache); err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Ignoring malformed validated cache: %v", err)
		return false
	}
	if cache.SchemaVersion != pricingCacheSchemaV1 && cache.SchemaVersion != pricingCacheSchemaV2 {
		logger.LegacyPrintf("service.pricing", "[Pricing] Ignoring unsupported validated cache schema: %d", cache.SchemaVersion)
		return false
	}
	data, err := base64.StdEncoding.DecodeString(cache.PricingDataB64)
	if err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Ignoring validated cache with invalid pricing encoding: %v", err)
		return false
	}
	manifestRaw, err := base64.StdEncoding.DecodeString(cache.ManifestB64)
	if err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Ignoring validated cache with invalid manifest encoding: %v", err)
		return false
	}
	manifest, err := pricingmanifest.Parse(manifestRaw)
	if err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Ignoring validated cache with invalid manifest: %v", err)
		return false
	}
	if _, err := s.validatePricingURL(manifest.PricingURL); err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Ignoring validated cache with invalid data URL: %v", err)
		return false
	}
	hash := sha256.Sum256(data)
	hashString := hex.EncodeToString(hash[:])
	if !strings.EqualFold(hashString, manifest.SHA256) {
		logger.LegacyPrintf("service.pricing", "%s", "[Pricing] Ignoring validated cache whose digest does not match pricing data")
		return false
	}
	pricingData, err := s.parsePricingData(data)
	if err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Ignoring validated cache with invalid pricing data: %v", err)
		return false
	}
	pricingData = s.mergeFallbackPricingData(pricingData)

	lastUpdated := time.Now()
	if info, err := os.Stat(s.getValidatedPricingCacheFilePath()); err == nil {
		lastUpdated = info.ModTime()
	}
	s.mu.Lock()
	s.pricingData = pricingData
	s.lastUpdated = lastUpdated
	s.localHash = hashString
	s.localVersion = manifest.Version
	s.mu.Unlock()
	if cache.SchemaVersion == pricingCacheSchemaV1 {
		release := releasePricingManifest{manifest: manifest, raw: manifestRaw}
		if err := s.writeValidatedPricingCache(data, release); err != nil {
			logger.LegacyPrintf("service.pricing", "[Pricing] Failed to migrate validated cache to schema v2: %v", err)
		}
	}
	logger.LegacyPrintf("service.pricing", "[Pricing] Loaded %d models from validated cache release %s", len(pricingData), manifest.Version)
	return true
}

// loadValidatedManifestCache restores the version only when the cached
// manifest is valid and its digest matches the cached pricing data.
func (s *PricingService) loadValidatedManifestCache() bool {
	if !s.remoteSyncEnabled() {
		return false
	}
	raw, err := os.ReadFile(s.getManifestFilePath())
	if err != nil {
		return false
	}
	manifest, err := pricingmanifest.Parse(raw)
	if err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Ignoring invalid cached manifest: %v", err)
		return false
	}
	if _, err := s.validatePricingURL(manifest.PricingURL); err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Ignoring cached manifest with invalid data URL: %v", err)
		return false
	}
	s.mu.RLock()
	localHash := s.localHash
	s.mu.RUnlock()
	if !strings.EqualFold(localHash, manifest.SHA256) {
		logger.LegacyPrintf("service.pricing", "%s", "[Pricing] Ignoring cached manifest whose digest does not match local pricing data")
		return false
	}
	data, err := os.ReadFile(s.getPricingFilePath())
	if err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Ignoring cached manifest whose pricing data cannot be read: %v", err)
		return false
	}
	release := releasePricingManifest{
		manifest: manifest,
		raw:      raw,
	}
	if err := s.writeValidatedPricingCache(data, release); err != nil {
		logger.LegacyPrintf("service.pricing", "[Pricing] Failed to migrate validated cache bundle: %v", err)
	}
	s.mu.Lock()
	s.localVersion = manifest.Version
	s.mu.Unlock()
	return true
}

func writeFileAtomic(path string, data []byte) (err error) {
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return err
	}
	temporary, err := os.CreateTemp(filepath.Dir(path), ".pricing-*")
	if err != nil {
		return err
	}
	temporaryPath := temporary.Name()
	defer func() {
		if err != nil {
			_ = os.Remove(temporaryPath)
		}
	}()
	if err = temporary.Chmod(0644); err != nil {
		_ = temporary.Close()
		return err
	}
	if _, err = temporary.Write(data); err != nil {
		_ = temporary.Close()
		return err
	}
	if err = temporary.Sync(); err != nil {
		_ = temporary.Close()
		return err
	}
	if err = temporary.Close(); err != nil {
		return err
	}
	return os.Rename(temporaryPath, path)
}

// GetModelPricing 获取模型价格（带模糊匹配）
func (s *PricingService) GetModelPricing(modelName string) *LiteLLMModelPricing {
	s.mu.RLock()
	defer s.mu.RUnlock()

	if modelName == "" {
		return nil
	}

	// 标准化模型名称（同时兼容 "models/xxx"、VertexAI 资源名等前缀）
	modelLower := strings.ToLower(strings.TrimSpace(modelName))
	lookupCandidates := s.buildModelLookupCandidates(modelLower)

	// 1~3. 确定性识别（精确名 / 已知拼写变体 / 去掉日期版本后缀）
	if pricing := s.lookupIdentifiedModelPricingLocked(lookupCandidates); pricing != nil {
		return pricing
	}
	// Exact caller spellings stay first in the deterministic lookup. Legacy
	// family lookup still classifies the normalized native name, so provider
	// prefixes and compact GPT spellings do not hide its established fallback.
	fallbackModel := normalizeModelNameForPricing(modelLower)
	if isUnregisteredGPT61TerraPricingModel(modelLower) {
		return nil
	}
	if strings.HasPrefix(lastSegment(modelLower), "step-") {
		return nil
	}

	// 4. 基于模型系列匹配（Claude）
	if pricing := s.matchByModelFamily(fallbackModel); pricing != nil {
		return pricing
	}

	// 5. OpenAI 模型回退策略
	// 带 ":tag" 的名字（如 gpt-oss:<tag>、gpt-j:6b 等 Ollama/OpenRouter 变体）不属于官方
	// OpenAI API 模型命名：不进本回退链 —— 否则 matchOpenAIModel 的末端 catch-all 会把未定价的
	// 带 tag 模型落到 DefaultTestModel("gpt-5.4") 的价卡（$2.5/$15 per MTok）上静默误计并绕过
	// ollama_cloud 无价门禁；合法基础模型带 ":tag"（如 gpt-5.4:latest、gpt-4o-mini:free）已在
	// BillingService 剥 tag 二级确定性查价中命中。无 tag 的连字符形态如 Antigravity 的
	// "gpt-oss-120b-medium" 不在排除内，保持进 OpenAI 链的既有行为。
	if strings.HasPrefix(fallbackModel, "gpt-") && !strings.Contains(modelLower, ":") {
		return s.matchOpenAIModel(fallbackModel)
	}

	return nil
}

// Unregistered Terra variants may have an explicit catalog price, but cannot
// borrow another SKU's price through a date, family or generic billing fallback.
func isUnregisteredGPT61TerraPricingModel(model string) bool {
	canonical := canonicalizeOpenAIModelAliasSpelling(model)
	return strings.HasPrefix(canonical, "gpt-6.1-terra") && !openai.IsGPT61TerraModelSpelling(canonical)
}

// lookupIdentifiedModelPricingLocked 只做"确定性识别"的三步查找：精确键、已知拼写
// 变体、去掉日期/版本后缀后的同名条目。它刻意不包含 matchByModelFamily /
// matchOpenAIModel 这类按子串猜系列的兜底——那些兜底会给任意名字都返回一个价格。
// 调用方必须持有 s.mu 读锁。
func (s *PricingService) lookupIdentifiedModelPricingLocked(lookupCandidates []string) *LiteLLMModelPricing {
	if len(lookupCandidates) == 0 {
		return nil
	}

	// 1. 精确匹配
	for _, candidate := range lookupCandidates {
		if candidate == "" {
			continue
		}
		if pricing, ok := s.pricingData[candidate]; ok {
			return pricing
		}
	}
	// A configured exact price is valid, but an unregistered Terra spelling
	// must never acquire another SKU's card through date/family matching.
	if isUnregisteredGPT61TerraPricingModel(lookupCandidates[0]) {
		return nil
	}

	// StepFun only publishes prices for exact IDs. Date stripping and family
	// matches must not turn an unregistered SKU into a different priced model.
	if strings.HasPrefix(lastSegment(lookupCandidates[0]), "step-") {
		return nil
	}

	// 2. Shared, deterministic spelling and registered same-SKU aliases.
	for _, candidate := range lookupCandidates {
		for _, alias := range modelLookupCandidates(candidate) {
			if pricing := s.pricingData[alias]; pricing != nil {
				return pricing
			}
		}
	}
	if strings.HasPrefix(lastSegment(lookupCandidates[0]), "deepseek-") {
		// Only the explicitly registered DeepSeek snapshots above are aliases.
		return nil
	}

	// 3. 尝试模糊匹配（去掉版本号后缀）
	// claude-opus-4-5-20251101 -> claude-opus-4.5
	// 基名为空（如 "qwen3.5:397b" 整段带 ":" 被剥光）时不做模糊匹配：空基名会与
	// 价格表里所有同样剥光的条目（"ollama/llama2:13b" 等 $0 价）相等，按 map 遍历
	// 顺序随机命中。
	bases := make(map[string]struct{})
	for _, candidate := range lookupCandidates {
		for _, base := range modelLookupCandidates(s.extractBaseName(candidate)) {
			if base == "" {
				continue
			}
			bases[base] = struct{}{}
			if pricing := s.pricingData[base]; pricing != nil {
				return pricing
			}
		}
	}
	return s.pricingSnapshotIndexFor(s.pricingData).firstMatch(bases)
}

// GetIdentifiedModelPricing 在价格表中确定性地识别模型，识别不到时返回 nil。
// 与 GetModelPricing 的区别：不会退化成按 "opus"/"haiku" 之类子串猜出的系列兜底价。
// 用于必须区分"这是价格表里已知的模型"和"这只是名字里带某个关键词"的场景。
func (s *PricingService) GetIdentifiedModelPricing(modelName string) *LiteLLMModelPricing {
	if s == nil {
		return nil
	}
	s.mu.RLock()
	defer s.mu.RUnlock()

	modelLower := strings.ToLower(strings.TrimSpace(modelName))
	if modelLower == "" {
		return nil
	}
	return s.lookupIdentifiedModelPricingLocked(s.buildModelLookupCandidates(modelLower))
}

// LookupExactCatalogEntry 按归一化后的 key 精确取目录条目：不做别名归一、
// 不做子串/家族匹配。管理端参考价需要「命中即登记该 key」——若复用
// GetIdentifiedModelPricing，内部那层归一会让 matched_model 退化成请求名，
// 运营者看不出价格实际来自哪个 SKU（例如 gemini-3.6-flash-high 的价
// 实际来自 gemini-3.6-flash）。
func (s *PricingService) LookupExactCatalogEntry(model string) *LiteLLMModelPricing {
	if s == nil {
		return nil
	}
	key := strings.ToLower(strings.TrimSpace(model))
	if key == "" {
		return nil
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if entry, ok := s.pricingData[key]; ok {
		return entry
	}
	// 目录 key 惯例全小写；这里防御历史大小写变体，避免静默漏价。
	for name, entry := range s.pricingData {
		if strings.EqualFold(name, key) {
			return entry
		}
	}
	return nil
}

func (s *PricingService) buildModelLookupCandidates(modelLower string) []string {
	rawCandidates := []string{
		modelLower,
		strings.TrimPrefix(modelLower, "models/"),
		lastSegment(modelLower),
		lastSegment(strings.TrimPrefix(modelLower, "models/")),
	}
	normalized := normalizeModelNameForPricing(modelLower)

	// Exact provider-qualified, snapshot and tier entries take precedence over
	// the canonical base SKU whenever the catalog explicitly prices them.
	candidates := append(rawCandidates, normalized)

	// Prefer a dedicated price for the exact route or tier when available.
	if base := geminiRoutePriceModel(normalized); base != "" {
		candidates = append(candidates, base)
	}
	seen := make(map[string]struct{}, len(candidates))
	out := make([]string, 0, len(candidates))
	for _, c := range candidates {
		c = strings.TrimSpace(c)
		if c == "" {
			continue
		}
		if _, ok := seen[c]; ok {
			continue
		}
		seen[c] = struct{}{}
		out = append(out, c)
	}
	if len(out) == 0 {
		return []string{modelLower}
	}
	return out
}

func normalizeModelNameForPricing(model string) string {
	// Common Gemini/VertexAI forms:
	// - models/gemini-2.0-flash-exp
	// - publishers/google/models/gemini-2.5-pro
	// - projects/.../locations/.../publishers/google/models/gemini-2.5-pro
	model = strings.TrimSpace(model)
	model = strings.TrimLeft(model, "/")
	model = strings.TrimPrefix(model, "models/")
	model = strings.TrimPrefix(model, "publishers/google/models/")

	if idx := strings.LastIndex(model, "/publishers/google/models/"); idx != -1 {
		model = model[idx+len("/publishers/google/models/"):]
	}
	if idx := strings.LastIndex(model, "/models/"); idx != -1 {
		model = model[idx+len("/models/"):]
	}

	model = strings.TrimLeft(model, "/")
	if isClaudeSonnet5Model(model) {
		return "claude-sonnet-5"
	}
	if canonical := canonicalizeOpenAIModelAliasSpelling(model); canonical != "" {
		if base := openai.GPT62ModelID(canonical); base != "" {
			return base
		}
		if openai.IsGPT61TerraModelSpelling(canonical) {
			return "gpt-6.1-terra"
		}
		if openai.IsGPT61SolModelSpelling(canonical) {
			return "gpt-6.1-sol"
		}
		if base := openai.GPT6SolOrLunaBaseModel(canonical); base != "" {
			return base
		}
		if isOpenAIGPT6AstraModel(canonical) {
			return "gpt-6-astra"
		}
		if canonical == "gpt-5.6" {
			return "gpt-5.6-sol"
		}
		if suffix, ok := strings.CutPrefix(canonical, "gpt-5.6-"); ok && (suffix == "max" || isKnownCodexModelSuffix(suffix)) {
			return "gpt-5.6-sol"
		}
		return canonical
	}
	return normalizeAntigravityClaudeTierAlias(normalizeGeminiThinkingTierAlias(model))
}

// normalizeAntigravityClaudeTierAlias maps Antigravity's Claude thinking-tier
// model IDs (claude-opus-5-5-high, claude-sonnet-5-5-low, ...) to the public base
// model. Like the Gemini tiers, the suffix selects reasoning depth rather than a
// separate token rate; without this the IDs fall into substring family matching
// and are billed as claude-opus-5 / claude-sonnet-4-5.
func normalizeAntigravityClaudeTierAlias(model string) string {
	for _, baseModel := range []string{"claude-opus-5-5", "claude-sonnet-5-5", "claude-opus-5-6", "claude-sonnet-5-6"} {
		for _, tier := range []string{"-high", "-low", "-medium"} {
			if model == baseModel+tier {
				return baseModel
			}
		}
	}
	return model
}

// isAntigravityThinkingTierAlias reports whether model is an Antigravity
// Gemini or Claude thinking-tier alias of a priced base model.
func isAntigravityThinkingTierAlias(model string) bool {
	return normalizeGeminiThinkingTierAlias(model) != model || normalizeAntigravityClaudeTierAlias(model) != model
}

// geminiRoutePriceModel follows the existing Antigravity route mappings
// and the Helium compatibility ID in the price catalog. No prefix guesses.
func geminiRoutePriceModel(model string) string {
	switch model {
	case "gemini-4-helium", "gemini-4-helium-eap":
		return "gemini-helium"
	case "gemini-3-pro-high", "gemini-3-pro-low":
		return "gemini-3-pro-preview"
	case domain.AntigravityGemini31ProAgentModel:
		return "gemini-3.1-pro-preview"
	case "gemini-2.5-flash-thinking":
		return "gemini-2.5-flash"
	case "gemini-2.5-flash-image-preview":
		return "gemini-2.5-flash-image"
	default:
		return ""
	}
}

// normalizeGeminiThinkingTierAlias maps Antigravity's Gemini thinking-tier
// model IDs to the public base model. The tier controls reasoning behavior, not
// the published token rate, so this keeps all thinking-tier variants
// (-minimal/-low/-medium/-high/-xhigh/-max/-tiered) on the corresponding base
// model's price card.
func normalizeGeminiThinkingTierAlias(model string) string {
	for _, baseModel := range []string{
		"gemini-3.6-flash", "gemini-3.7-flash", "gemini-3.8-flash",
		"gemini-4-argon", "gemini-4-carbon", "gemini-4-hydrogen", "gemini-4-neon",
		"gemini-helium", "gemini-4-helium",
	} {
		for _, tier := range geminiThinkingTierSuffixes {
			if model == baseModel+tier {
				return baseModel
			}
		}
	}
	return model
}

func lastSegment(model string) string {
	if idx := strings.LastIndex(model, "/"); idx != -1 {
		return model[idx+1:]
	}
	return model
}

// extractBaseName 提取基础模型名称（去掉日期版本号）
func (s *PricingService) extractBaseName(model string) string {
	// Astra only registers its canonical ID. A dated SKU needs its own literal
	// catalog card and cannot acquire the canonical model's price (or vice versa).
	if strings.HasPrefix(canonicalizeOpenAIModelAliasSpelling(model), "gpt-6-astra-") {
		return model
	}
	// GPT snapshots use both -YYYYMMDD and -YYYY-MM-DD spellings. Removing
	// only eight-digit dates loses the base model's long-context tier card.
	model = pricingModelCalendarDatePattern.ReplaceAllString(model, "")
	// 移除日期后缀 (如 -20251101, -20241022)
	parts := strings.Split(model, "-")
	result := make([]string, 0, len(parts))
	for _, part := range parts {
		// 跳过看起来像日期的部分（8位数字）
		if len(part) == 8 && isNumeric(part) {
			continue
		}
		// 跳过 Bedrock 版本号（如 v1:0）；非 Bedrock 的 ":tag"（如 3:675b、oss:120b、
		// mini:free）属于具体型号标签，整段剥掉会把多段名压成无关基础模型（mistral-large、
		// gpt、gpt-4o），此处返回空串交由二级确定性剥 tag 查价处理。
		if strings.Contains(part, ":") {
			if isBedrockVersionSegment(part) {
				continue
			}
			return ""
		}
		result = append(result, part)
	}
	return strings.Join(result, "-")
}

func isBedrockVersionSegment(part string) bool {
	if len(part) < 4 || part[0] != 'v' {
		return false
	}
	colon := strings.IndexByte(part, ':')
	if colon <= 1 || colon == len(part)-1 {
		return false
	}
	return isNumeric(part[1:colon]) && isNumeric(part[colon+1:])
}

// matchByModelFamily 基于模型系列匹配
func (s *PricingService) matchByModelFamily(model string) *LiteLLMModelPricing {
	model = normalizeAntigravityClaudeTierAlias(model)
	if isClaudeSonnet5Model(model) {
		if pricing, ok := s.pricingData["claude-sonnet-5"]; ok {
			return pricing
		}
		return claudeSonnet5FallbackPricing
	}
	// 官方 v0.2.10：Opus/Sonnet 5.5 走独立目录 key + 内置兜底卡，优先于下面的
	// families 子串匹配。Plus 的 opus-5.5 exact 系列条目与 phase-2 fallbackName
	// 规则保持原样，作为非 IsOpus55/IsSonnet55 命中路径（例如点号写法、preview 后缀）
	// 的保护，两者互补而不是互相取代。
	var claude52Model string
	switch {
	case claude.IsFable52(model):
		claude52Model = "claude-fable-5-2"
	case claude.IsMythos52(model):
		claude52Model = "claude-mythos-5-2"
	}
	if claude52Model != "" {
		if pricing, ok := s.pricingData[claude52Model]; ok {
			return pricing
		}
		return claude52FallbackPricing
	}
	// 5.6 has the same published rates as 5.5. Never inherit custom 5.5
	// prices or let a stale catalog match the more expensive Opus 5 family.
	if id := claude.Claude56ModelID(model); id != "" {
		if pricing, ok := s.pricingData[id]; ok {
			return pricing
		}
		if id == "claude-opus-5-6" {
			return claudeOpus55FallbackPricing
		}
		return claudeSonnet55FallbackPricing
	}
	if claude.IsOpus55(model) {
		if pricing, ok := s.pricingData["claude-opus-5-5"]; ok {
			return pricing
		}
		return claudeOpus55FallbackPricing
	}
	if claude.IsSonnet55(model) {
		if pricing, ok := s.pricingData["claude-sonnet-5-5"]; ok {
			return pricing
		}
		return claudeSonnet55FallbackPricing
	}
	if claude.IsHaiku55(model) {
		if pricing, ok := s.pricingData["claude-haiku-5-5"]; ok {
			return pricing
		}
		return claudeHaiku55FallbackPricing
	}
	// modelFamily 定义一个模型系列的匹配和定价查找规则。
	type modelFamily struct {
		name  string   // 系列名称
		match []string // 用于将模型归类到此系列的模式（strings.Contains 匹配）
		// pricing 用于在定价数据中查找价格的模式（nil 则复用 match；可包含低版本 fallback）
		pricing []string
		// exact 为 true 时 pricing 必须与目录 key 全等，不再按子串匹配。
		// 用于「有独立价卡且不得被相似 SKU 顶替」的型号：claude-opus-5-5-preview
		// 之类的相似条目不能反过来说成 Opus 5.5 的价格。
		exact bool
	}

	// 按特异性降序排列：高版本号在前，避免 "claude-opus-4"（opus-4 系列）
	// 因子串关系误匹配 "claude-opus-4-7"（opus-4.7 系列）。
	// 注意：原 map 实现存在 Go map 迭代随机性导致的同类 bug，此处改为有序切片修复。
	families := []modelFamily{
		// Opus 5.5 必须排在 opus-5 之前：claude-opus-5-5 同时含有 "claude-opus-5"
		// 子串，顺序反了会被归到 opus-5 档（$5/$25），造成 1.25 倍超收。
		// 该型号 pricing 只允许自身 key，不向任何其它 Opus 档回退。
		{name: "opus-5.5", match: []string{"claude-opus-5-5", "claude-opus-5.5"}, exact: true},
		// Opus 5 与 Opus 4.8 同价（$5/$25 per MTok）。定价数据缺失 claude-opus-5 时
		// 必须回退到 4.8，否则会掉进 "opus-4" 系列按 $15/$75 计费（3 倍超收）。
		{name: "opus-5", match: []string{"claude-opus-5"}, pricing: []string{"claude-opus-5", "claude-opus-4-8"}},
		{name: "opus-4.8", match: []string{"claude-opus-4-8", "claude-opus-4.8"}, pricing: []string{"claude-opus-4-8", "claude-opus-4.8", "claude-opus-4-7"}},
		{name: "opus-4.7", match: []string{"claude-opus-4-7", "claude-opus-4.7"}, pricing: []string{"claude-opus-4-7", "claude-opus-4.7", "claude-opus-4-6"}},
		{name: "opus-4.6", match: []string{"claude-opus-4-6", "claude-opus-4.6"}},
		{name: "opus-4.5", match: []string{"claude-opus-4-5", "claude-opus-4.5"}},
		{name: "opus-4", match: []string{"claude-opus-4", "claude-3-opus"}},
		{name: "sonnet-4.5", match: []string{"claude-sonnet-4-5", "claude-sonnet-4.5"}},
		{name: "sonnet-4", match: []string{"claude-sonnet-4", "claude-3-5-sonnet"}},
		{name: "sonnet-3.5", match: []string{"claude-3-5-sonnet", "claude-3.5-sonnet"}},
		{name: "sonnet-3", match: []string{"claude-3-sonnet"}},
		{name: "haiku-3.5", match: []string{"claude-3-5-haiku", "claude-3.5-haiku"}},
		{name: "haiku-3", match: []string{"claude-3-haiku"}},
	}

	// Phase 1: 按有序切片归类（最具体的系列优先匹配）
	var matched *modelFamily
	for i := range families {
		for _, pattern := range families[i].match {
			if strings.Contains(model, pattern) || strings.Contains(model, strings.ReplaceAll(pattern, "-", "")) {
				matched = &families[i]
				break
			}
		}
		if matched != nil {
			break
		}
	}

	// Phase 2: 二次兜底——当模型 ID 不含已知模式串时，按关键字粗分
	if matched == nil {
		var fallbackName string
		switch {
		case strings.Contains(model, "opus"):
			switch {
			// "opus-5" 必须先判：不能用裸 "5" 匹配，否则 claude-opus-4-5 会被误判。
			// 同理 "opus-5-5" 必须先于 "opus-5" 判，否则 Opus 5.5 会被误判成 Opus 5。
			case strings.Contains(model, "opus-5-5") || strings.Contains(model, "opus-5.5"):
				fallbackName = "opus-5.5"
			case strings.Contains(model, "opus-5") || strings.Contains(model, "opus5"):
				fallbackName = "opus-5"
			case strings.Contains(model, "4.8") || strings.Contains(model, "4-8"):
				fallbackName = "opus-4.8"
			case strings.Contains(model, "4.7") || strings.Contains(model, "4-7"):
				fallbackName = "opus-4.7"
			case strings.Contains(model, "4.6") || strings.Contains(model, "4-6"):
				fallbackName = "opus-4.6"
			case strings.Contains(model, "4.5") || strings.Contains(model, "4-5"):
				fallbackName = "opus-4.5"
			default:
				fallbackName = "opus-4"
			}
		case strings.Contains(model, "sonnet"):
			switch {
			case strings.Contains(model, "4.5") || strings.Contains(model, "4-5"):
				fallbackName = "sonnet-4.5"
			case strings.Contains(model, "3-5") || strings.Contains(model, "3.5"):
				fallbackName = "sonnet-3.5"
			default:
				fallbackName = "sonnet-4"
			}
		case strings.Contains(model, "haiku"):
			switch {
			case strings.Contains(model, "3-5") || strings.Contains(model, "3.5"):
				fallbackName = "haiku-3.5"
			default:
				fallbackName = "haiku-3"
			}
		}
		if fallbackName != "" {
			for i := range families {
				if families[i].name == fallbackName {
					matched = &families[i]
					break
				}
			}
		}
	}

	if matched == nil {
		return nil
	}

	// Phase 3: 在定价数据中查找该系列的价格
	lookups := matched.pricing
	if lookups == nil {
		lookups = matched.match
	}
	for _, pattern := range lookups {
		for key, pricing := range s.pricingData {
			keyLower := strings.ToLower(key)
			if matched.name == "opus-5" && (claude.IsOpus55(keyLower) || claude.Claude56ModelID(keyLower) == "claude-opus-5-6") {
				continue
			}
			if matched.exact {
				// exact 系列只认同型号 key：相似但不相同 SKU 不能顶替。
				if keyLower != pattern {
					continue
				}
				logger.LegacyPrintf("service.pricing", "[Pricing] Exact family matched %s -> %s", model, key)
				return pricing
			}
			if strings.Contains(keyLower, pattern) {
				logger.LegacyPrintf("service.pricing", "[Pricing] Fuzzy matched %s -> %s", model, key)
				return pricing
			}
		}
	}

	return nil
}

// matchOpenAIModel OpenAI 模型回退匹配策略
// 回退顺序：
// 1. gpt-5.3-codex-spark* -> gpt-5.1-codex（按业务要求固定计费）
// 2. gpt-5.2-codex -> gpt-5.2（去掉后缀如 -codex, -mini, -max 等）
// 3. gpt-5.2-20251222 -> gpt-5.2（去掉日期版本号）
// 4. gpt-5.3-codex -> gpt-5.2-codex
// 5. gpt-5.4* -> 业务静态兜底价
// 6. 最终回退到 DefaultTestModel (gpt-5.1-codex)
func (s *PricingService) matchOpenAIModel(model string) *LiteLLMModelPricing {
	if strings.HasPrefix(model, "gpt-5.3-codex-spark") {
		if pricing, ok := s.pricingData["gpt-5.1-codex"]; ok {
			logger.LegacyPrintf("service.pricing", "[Pricing][SparkBilling] %s -> %s billing", model, "gpt-5.1-codex")
			logger.With(zap.String("component", "service.pricing")).
				Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, "gpt-5.1-codex"))
			return pricing
		}
	}

	if openai.IsGPT61TerraModelSpelling(model) {
		if pricing, ok := s.pricingData["gpt-6.1-terra"]; ok {
			return pricing
		}
		return openAIGPT61TerraFallbackPricing
	}
	if base := openai.GPT63ModelID(model); base != "" {
		if pricing, ok := s.pricingData[base]; ok {
			return pricing
		}
		return openAIGPT62AstraFallbackPricing // Same published token rates ($8/$40 per 1M).
	}
	if base := openai.GPT62ModelID(model); base != "" {
		if pricing, ok := s.pricingData[base]; ok {
			return pricing
		}
		if base == "gpt-6.2-sol" {
			return openAIGPT61SolFallbackPricing // Same published token rates.
		}
		return openAIGPT62AstraFallbackPricing
	}
	if openai.IsGPT61TerraModelSpelling(model) {
		if pricing, ok := s.pricingData["gpt-6.1-terra"]; ok {
			return pricing
		}
		return openAIGPT61TerraFallbackPricing
	}
	if strings.HasPrefix(model, "gpt-6.1-terra") {
		return nil
	}
	if openai.IsGPT61SolModelSpelling(model) {
		if pricing, ok := s.pricingData["gpt-6.1-sol"]; ok {
			return pricing
		}
		return openAIGPT61SolFallbackPricing
	}
	// GPT-6 Sol/Luna：远端镜像领先发布时这两个型号可能没有精确目录条目，但绝不能
	// 被下面 variants 的 base-name 变体跨匹配到 gpt-6（目录里若有 gpt-6 会被误用）。
	// 必须在 variants 兜底前按同型号静态价返回；exact 目录命中已在 GetModelPricing
	// 的前置识别步骤完成，能走到这里说明没有精确条目。
	switch openai.GPT6SolOrLunaBaseModel(model) {
	case "gpt-6-sol":
		logger.With(zap.String("component", "service.pricing")).
			Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, "gpt-6-sol(static)"))
		return openAIGPT6SolFallbackPricing
	case "gpt-6-luna":
		logger.With(zap.String("component", "service.pricing")).
			Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, "gpt-6-luna(static)"))
		return openAIGPT6LunaFallbackPricing
	}

	// 尝试的回退变体
	variants := s.generateOpenAIModelVariants(model, openAIModelDatePattern)

	for _, variant := range variants {
		if pricing, ok := s.pricingData[variant]; ok {
			logger.With(zap.String("component", "service.pricing")).
				Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, variant))
			return pricing
		}
	}

	if strings.HasPrefix(model, "gpt-5.3-codex") {
		if pricing, ok := s.pricingData["gpt-5.2-codex"]; ok {
			logger.With(zap.String("component", "service.pricing")).
				Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, "gpt-5.2-codex"))
			return pricing
		}
	}

	if isOpenAIGPT6AstraModel(model) {
		logger.With(zap.String("component", "service.pricing")).
			Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, "gpt-6-astra(static)"))
		return openAIGPT6AstraFallbackPricing
	}

	if strings.HasPrefix(model, "gpt-5.6-sol") {
		logger.With(zap.String("component", "service.pricing")).
			Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, "gpt-5.6-sol(static)"))
		return openAIGPT56SolFallbackPricing
	}
	if strings.HasPrefix(model, "gpt-5.6-terra") {
		logger.With(zap.String("component", "service.pricing")).
			Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, "gpt-5.6-terra(static)"))
		return openAIGPT56TerraFallbackPricing
	}
	if strings.HasPrefix(model, "gpt-5.6-luna") {
		logger.With(zap.String("component", "service.pricing")).
			Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, "gpt-5.6-luna(static)"))
		return openAIGPT56LunaFallbackPricing
	}

	// GPT-5.5 回退到 GPT-5.4 定价
	if strings.HasPrefix(model, "gpt-5.5") {
		logger.With(zap.String("component", "service.pricing")).
			Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, "gpt-5.4(static)"))
		return openAIGPT54FallbackPricing
	}

	if strings.HasPrefix(model, "gpt-5.4-mini") {
		logger.With(zap.String("component", "service.pricing")).
			Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, "gpt-5.4-mini(static)"))
		return openAIGPT54MiniFallbackPricing
	}

	if strings.HasPrefix(model, "gpt-5.4-nano") {
		logger.With(zap.String("component", "service.pricing")).
			Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, "gpt-5.4-nano(static)"))
		return openAIGPT54NanoFallbackPricing
	}

	if strings.HasPrefix(model, "gpt-5.4") {
		logger.With(zap.String("component", "service.pricing")).
			Info(fmt.Sprintf("[Pricing] OpenAI fallback matched %s -> %s", model, "gpt-5.4(static)"))
		return openAIGPT54FallbackPricing
	}

	// Remote price mirrors can lag new releases. Never bill GPT Image 2.5 / 2.6
	// using the older image model's rates when its entry is absent.
	if isGPTImage26Model(model) {
		return openAIGPTImage25FallbackPricing
	}
	for _, imageModel := range []string{"gpt-image-2.5-flare", "gpt-image-2.5-sunburst"} {
		if model == imageModel || model == imageModel+"-2026-09-08" {
			return openAIGPTImage25FallbackPricing
		}
	}
	if isOpenAIImageGenerationModel(model) {
		for _, candidate := range []string{"gpt-image-2", "gpt-image-1.5", "gpt-image-1"} {
			if pricing, ok := s.pricingData[candidate]; ok {
				logger.LegacyPrintf("service.pricing", "[Pricing] OpenAI image fallback matched %s -> %s", model, candidate)
				return pricing
			}
		}
		return nil
	}

	// 最终回退到 DefaultTestModel
	defaultModel := strings.ToLower(openai.DefaultTestModel)
	if pricing, ok := s.pricingData[defaultModel]; ok {
		logger.LegacyPrintf("service.pricing", "[Pricing] OpenAI fallback to default model %s -> %s", model, defaultModel)
		return pricing
	}

	return nil
}

// generateOpenAIModelVariants 生成 OpenAI 模型的回退变体列表
func (s *PricingService) generateOpenAIModelVariants(model string, datePattern *regexp.Regexp) []string {
	seen := make(map[string]bool)
	var variants []string

	addVariant := func(v string) {
		if v != model && !seen[v] {
			seen[v] = true
			variants = append(variants, v)
		}
	}

	// 1. 去掉日期版本号: gpt-5.2-20251222 -> gpt-5.2
	withoutDate := datePattern.ReplaceAllString(model, "")
	if withoutDate != model {
		addVariant(withoutDate)
	}

	// 2. 提取基础版本号: gpt-5.2-codex -> gpt-5.2
	// 只匹配纯数字版本号格式 gpt-X 或 gpt-X.Y，不匹配 gpt-4o 这种带字母后缀的
	if matches := openAIModelBasePattern.FindStringSubmatch(model); len(matches) > 1 {
		addVariant(matches[1])
	}

	// 3. 同时去掉日期后再提取基础版本号
	if withoutDate != model {
		if matches := openAIModelBasePattern.FindStringSubmatch(withoutDate); len(matches) > 1 {
			addVariant(matches[1])
		}
	}

	return variants
}

// GetStatus 获取服务状态
func (s *PricingService) GetStatus() map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()

	return map[string]any{
		"model_count":  len(s.pricingData),
		"last_updated": s.lastUpdated,
		"local_hash":   s.localHash[:min(8, len(s.localHash))],
	}
}

// ForceUpdate 强制更新
func (s *PricingService) ForceUpdate() error {
	return s.syncWithRemote()
}

// getPricingFilePath 获取价格文件路径
func (s *PricingService) getPricingFilePath() string {
	return filepath.Join(s.cfg.Pricing.DataDir, "model_pricing.json")
}

func (s *PricingService) getManifestFilePath() string {
	return filepath.Join(s.cfg.Pricing.DataDir, "model_pricing.manifest.json")
}

func (s *PricingService) getValidatedPricingCacheFilePath() string {
	return filepath.Join(s.cfg.Pricing.DataDir, "model_pricing.verified-cache.json")
}

// ListModelNamesByProvider returns all model names in the catalog whose
// LiteLLMProvider matches the given provider string (case-insensitive).
// The returned slice is sorted alphabetically.
func (s *PricingService) ListModelNamesByProvider(provider string) []string {
	s.mu.RLock()
	defer s.mu.RUnlock()

	provider = strings.ToLower(strings.TrimSpace(provider))
	names := make([]string, 0)
	for name, p := range s.pricingData {
		if strings.ToLower(p.LiteLLMProvider) == provider {
			names = append(names, name)
		}
	}
	sort.Strings(names)
	return names
}

// isNumeric 检查字符串是否为纯数字
func isNumeric(s string) bool {
	for _, c := range s {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}
