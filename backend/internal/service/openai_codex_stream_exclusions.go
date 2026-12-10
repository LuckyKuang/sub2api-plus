package service

import (
	"net/http"
	"strings"
)

// 官方 Codex CLI 对 Responses 请求与 Responses WebSocket 握手固定声明两个流式
// 字段排除头（rust-v0.174.0：codex-rs/core/src/client.rs 的
// build_responses_headers 与 with_default_stream_exclusions）。
//
// x-codex-exclude-stream-fields 只让上游省略 added 事件上的密文与文本 delta 的
// sequence_number。官方注释写明「Reasoning replay only needs the ciphertext on
// the finished item」，因此续话所需的 encrypted_content 仍由 finished item 下发，
// 排除这些字段不改变续话语义。
const (
	openAICodexExcludeHeader             = "x-codex-exclude"
	openAICodexExcludeStreamFieldsHeader = "x-codex-exclude-stream-fields"
	// openAICodexExcludeTools 对应官方 UsageAttributionPolicy::Retain 分支：
	// 只排除 tools，保留 usage.attribution 供网关计费。
	openAICodexExcludeTools = "tools"
	// openAICodexExcludeStreamFields 与官方默认值逐字节相同。
	openAICodexExcludeStreamFields = "delta.sequence_number,reasoning.added.encrypted_content"
)

// ensureOpenAICodexStreamExclusions 补齐官方客户端固定声明的两个排除头。
// 已存在的值（下游官方 CLI 自带或账号级显式覆写）优先保留，网关只填空缺，
// 因此不会把客户端或管理员的显式声明改写成另一套取值。
func ensureOpenAICodexStreamExclusions(headers http.Header) {
	if headers == nil {
		return
	}
	if strings.TrimSpace(headers.Get(openAICodexExcludeHeader)) == "" {
		headers.Set(openAICodexExcludeHeader, openAICodexExcludeTools)
	}
	if strings.TrimSpace(headers.Get(openAICodexExcludeStreamFieldsHeader)) == "" {
		headers.Set(openAICodexExcludeStreamFieldsHeader, openAICodexExcludeStreamFields)
	}
}

// codexStreamExclusionsApplyTo 限定排除头只用于 OpenAI Responses 出站。兼容类
// 上游（DeepSeek / Kimi 等）保持自己的协议声明，不代发 Codex 专有头。
func codexStreamExclusionsApplyTo(account *Account) bool {
	return account != nil && account.Platform == PlatformOpenAI
}
