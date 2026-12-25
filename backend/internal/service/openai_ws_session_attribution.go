package service

import (
	"net/http"
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
)

const (
	openAIWSSessionAttributionKey      = "ws_request_header_oai_client_session"
	maxOpenAIWSSessionAttributionBytes = 128
)

// openAIWSSessionAttributionAllowed reports whether this frame may carry the
// per-turn WS client session attribution: a real turn to a trusted official
// OpenAI TLS target on 443, without userinfo or an explicit Host override.
func openAIWSSessionAttributionAllowed(isTurn bool, destination string, headers http.Header) bool {
	if !isTurn || headersOverrideHost(headers) {
		return false
	}
	u, err := url.Parse(destination)
	if err != nil || u.User != nil || (u.Scheme != "https" && u.Scheme != "wss") ||
		(u.Port() != "" && u.Port() != "443") || !officialCodexResponsesHost(u.Hostname()) {
		return false
	}
	return true
}

func headersOverrideHost(headers http.Header) bool {
	for key := range headers {
		if strings.EqualFold(key, "Host") {
			return true
		}
	}
	return false
}

// sanitizeOpenAIWSSessionAttributionBytes removes the WS-only virtual key
// unless it is a valid bounded string on an allowed turn. Embedded same-named
// fields are untouched.
func sanitizeOpenAIWSSessionAttributionBytes(body []byte, allowed bool) []byte {
	path := "client_metadata." + openAIWSSessionAttributionKey
	value := gjson.GetBytes(body, path)
	if !value.Exists() {
		return body
	}
	if allowed && value.Type == gjson.String && len(value.Str) <= maxOpenAIWSSessionAttributionBytes && utf8.ValidString(value.Str) {
		return body
	}
	next, err := sjson.DeleteBytes(body, path)
	if err != nil {
		return body
	}
	return next
}

func sanitizeOpenAIWSSessionAttributionMap(payload map[string]any, allowed bool) {
	if payload == nil {
		return
	}
	switch metadata := payload["client_metadata"].(type) {
	case map[string]any:
		value, exists := metadata[openAIWSSessionAttributionKey]
		if !exists {
			return
		}
		if text, ok := value.(string); allowed && ok && len(text) <= maxOpenAIWSSessionAttributionBytes && utf8.ValidString(text) {
			return
		}
		delete(metadata, openAIWSSessionAttributionKey)
	case map[string]string:
		value, exists := metadata[openAIWSSessionAttributionKey]
		if !exists {
			return
		}
		if allowed && len(value) <= maxOpenAIWSSessionAttributionBytes && utf8.ValidString(value) {
			return
		}
		delete(metadata, openAIWSSessionAttributionKey)
	}
}

// openAIWSFrameIsTurn reports whether a client WS frame is a real generation
// turn rather than a prewarm or control frame.
func openAIWSFrameIsTurn(payload []byte) bool {
	eventType := gjson.GetBytes(payload, "type").String()
	return (eventType == "" || eventType == "response.create") && gjson.GetBytes(payload, "generate").Raw != "false"
}

// openAIWSInheritableTurnMetadata keeps window and installation fields for
// follow-up frames without inheriting the previous request's sampling UUID or
// predecessor response references.
func openAIWSInheritableTurnMetadata(raw string) string {
	metadata := decodeCodexTurnMetadata(raw)
	if metadata == nil {
		return raw
	}
	changed := false
	for _, key := range []string{"sampling_request_id", "predecessor_response_ids"} {
		if _, exists := metadata[key]; exists {
			delete(metadata, key)
			changed = true
		}
	}
	if !changed {
		return raw
	}
	rebuilt, err := marshalCodexTurnMetadata(metadata)
	if err != nil {
		return raw
	}
	return string(rebuilt)
}
