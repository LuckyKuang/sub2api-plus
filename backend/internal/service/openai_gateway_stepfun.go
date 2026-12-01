package service

import (
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
)

// StepFun's Chat Completions contract uses max_tokens. The Responses and
// Messages bridges carry the same budget as max_completion_tokens, so normalize
// it only at the shared StepFun Chat outbound boundary.
func normalizeStepFunChatCompletionsBody(account *Account, body []byte) []byte {
	if account == nil || account.Platform != PlatformStepFun || len(body) == 0 {
		return body
	}
	maxCompletionTokens := gjson.GetBytes(body, "max_completion_tokens")
	if !maxCompletionTokens.Exists() {
		return body
	}
	normalized, err := sjson.SetBytes(body, "max_tokens", maxCompletionTokens.Value())
	if err != nil {
		return body
	}
	normalized, err = sjson.DeleteBytes(normalized, "max_completion_tokens")
	if err != nil {
		return body
	}
	return normalized
}
