package openaiwire

import (
	"bytes"
	"encoding/json"
	"encoding/xml"
	"io"
	"strconv"
	"strings"
	"time"
)

// NormalizeCodexDelegationBootstrap converts a validated call-less Codex
// delegation output into the user message shape sent upstream.
func NormalizeCodexDelegationBootstrap(body []byte) ([]byte, bool) {
	if !MayContainCodexCallOutputCandidate(body, "create_thread", "send_message_to_thread") {
		return body, false
	}
	return normalizeCodexCallOutputBootstrap(body, isCodexDelegationCandidate, true)
}

// NormalizeCodexAutomationBootstrap converts a validated call-less Codex
// automation output into the user message shape sent upstream.
func NormalizeCodexAutomationBootstrap(body []byte) ([]byte, bool) {
	if !MayContainCodexCallOutputCandidate(body, "automation_update") {
		return body, false
	}
	return normalizeCodexCallOutputBootstrap(body, isCodexAutomationCandidate, true)
}

func normalizeCodexCallOutputBootstrap(body []byte, isCandidate func(map[string]any) bool, allowHistoricalContext bool) ([]byte, bool) {
	if !hasUniqueJSONMembers(body) {
		return body, false
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.UseNumber()
	var request map[string]any
	if err := decoder.Decode(&request); err != nil {
		return body, false
	}
	if previousResponseID, exists := request["previous_response_id"]; exists {
		value, ok := previousResponseID.(string)
		if !ok || (!allowHistoricalContext && strings.TrimSpace(value) != "") {
			return body, false
		}
	}
	input, ok := request["input"].([]any)
	if !ok {
		return body, false
	}

	// Responses built-ins follow the *_call / *_call_output naming convention,
	// so classify by the wire type shape instead of maintaining an incomplete
	// allowlist. Delegation and automation may coexist with historical anchors
	// only when their IDs make them unambiguous.
	for _, raw := range input {
		item, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		typ := stringField(item, "type")
		if isCandidate(item) {
			if !hasMissingOrBlankCallID(item) {
				return body, false
			}
			continue
		}
		if allowHistoricalContext && isCodexCoexistingStandaloneOutput(item) {
			continue
		}
		if typ == "item_reference" {
			if allowHistoricalContext && strings.TrimSpace(stringField(item, "id")) != "" {
				continue
			}
			return body, false
		}
		if isResponsesServerSideCallType(typ) {
			if allowHistoricalContext {
				continue
			}
			return body, false
		}
		if typ == "tool_search_call" {
			if allowHistoricalContext && (strings.TrimSpace(stringField(item, "call_id")) != "" || strings.TrimSpace(stringField(item, "id")) != "") {
				continue
			}
			return body, false
		}
		if strings.HasSuffix(typ, "_call") || isResponsesCallOutputType(typ) {
			if allowHistoricalContext && strings.TrimSpace(stringField(item, "call_id")) != "" {
				continue
			}
			return body, false
		}
	}

	changed := false
	for i, raw := range input {
		item, ok := raw.(map[string]any)
		if !ok || !isCandidate(item) {
			continue
		}
		output, ok := item["output"].(string)
		if !ok {
			continue
		}
		input[i] = map[string]any{
			"type": "message",
			"role": "user",
			"content": []any{map[string]any{
				"type": "input_text",
				"text": output,
			}},
		}
		changed = true
	}
	if !changed {
		return body, false
	}
	normalized, err := json.Marshal(request)
	if err != nil {
		return body, false
	}
	return normalized, true
}

func hasUniqueJSONMembers(body []byte) bool {
	decoder := json.NewDecoder(bytes.NewReader(body))
	if !consumeUniqueJSONValue(decoder) {
		return false
	}
	_, err := decoder.Token()
	return err == io.EOF
}

func consumeUniqueJSONValue(decoder *json.Decoder) bool {
	token, err := decoder.Token()
	if err != nil {
		return false
	}
	delim, ok := token.(json.Delim)
	if !ok {
		return true
	}

	switch delim {
	case '{':
		members := make(map[string]struct{})
		for decoder.More() {
			keyToken, err := decoder.Token()
			if err != nil {
				return false
			}
			key, ok := keyToken.(string)
			if !ok {
				return false
			}
			if _, duplicate := members[key]; duplicate {
				return false
			}
			members[key] = struct{}{}
			if !consumeUniqueJSONValue(decoder) {
				return false
			}
		}
		end, err := decoder.Token()
		return err == nil && end == json.Delim('}')
	case '[':
		for decoder.More() {
			if !consumeUniqueJSONValue(decoder) {
				return false
			}
		}
		end, err := decoder.Token()
		return err == nil && end == json.Delim(']')
	default:
		return false
	}
}

func isResponsesCallOutputType(typ string) bool {
	return strings.HasSuffix(typ, "_call_output") || typ == "tool_search_output"
}

func isCodexDelegationCandidate(item map[string]any) bool {
	if stringField(item, "type") != "function_call_output" ||
		!isCodexDelegationTool(stringField(item, "namespace"), stringField(item, "name")) {
		return false
	}
	output, ok := item["output"].(string)
	return ok && validCodexDelegationEnvelope(output)
}

func isCodexAutomationCandidate(item map[string]any) bool {
	if stringField(item, "type") != "function_call_output" ||
		stringField(item, "namespace") != "codex_app" ||
		stringField(item, "name") != "automation_update" {
		return false
	}
	output, ok := item["output"].(string)
	return ok && (validCodexAutomationBootstrap(output) || validCodexAutomationHeartbeat(output))
}

func stringField(item map[string]any, key string) string {
	value, _ := item[key].(string)
	return value
}

func isCodexDelegationTool(namespace, name string) bool {
	return (namespace == "codex_app" || namespace == "codex_tui") &&
		(name == "create_thread" || name == "send_message_to_thread")
}

func validCodexAutomationBootstrap(value string) bool {
	normalized := strings.ReplaceAll(value, "\r\n", "\n")
	if strings.ContainsRune(normalized, '\r') {
		return false
	}
	lines := strings.Split(normalized, "\n")
	if len(lines) < 6 {
		return false
	}
	if _, ok := codexAutomationHeaderValue(lines[0], "Automation: "); !ok {
		return false
	}
	automationID, ok := codexAutomationHeaderValue(lines[1], "Automation ID: ")
	if !ok || !validCodexAutomationID(automationID) {
		return false
	}
	expectedMemory := "Automation memory: $CODEX_HOME/automations/" + automationID + "/memory.md"
	if lines[2] != expectedMemory {
		return false
	}
	lastRun, ok := codexAutomationHeaderValue(lines[3], "Last run: ")
	if !ok || !validCodexAutomationLastRun(lastRun) || lines[4] != "" {
		return false
	}
	return strings.TrimSpace(strings.Join(lines[5:], "\n")) != ""
}

func codexAutomationHeaderValue(line, prefix string) (string, bool) {
	if !strings.HasPrefix(line, prefix) {
		return "", false
	}
	value := strings.TrimPrefix(line, prefix)
	return value, value != "" && strings.TrimSpace(value) == value
}

func validCodexAutomationID(value string) bool {
	if len(value) == 0 || len(value) > 128 || value == "." || value == ".." {
		return false
	}
	for i := 0; i < len(value); i++ {
		c := value[i]
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.' {
			continue
		}
		return false
	}
	return true
}

func validCodexAutomationLastRun(value string) bool {
	if value == "never" {
		return true
	}
	separator := strings.LastIndex(value, " (")
	if separator <= 0 || !strings.HasSuffix(value, ")") {
		return false
	}
	runAt, err := time.Parse(time.RFC3339Nano, value[:separator])
	if err != nil {
		return false
	}
	epochMillis, err := strconv.ParseInt(value[separator+2:len(value)-1], 10, 64)
	return err == nil && runAt.UnixMilli() == epochMillis
}

// ValidCodexAutomationHeartbeat reports whether value is a supported Codex
// automation heartbeat envelope, including the full current_time_iso and
// instructions form.
func ValidCodexAutomationHeartbeat(value string) bool {
	return validCodexAutomationHeartbeat(value)
}

func validCodexAutomationHeartbeat(value string) bool {
	rest := strings.TrimSpace(value)
	if !strings.HasPrefix(rest, "<heartbeat>") || !strings.HasSuffix(rest, "</heartbeat>") {
		return false
	}
	inner := rest[len("<heartbeat>") : len(rest)-len("</heartbeat>")]

	fields := make(map[string]string, 3)
	for {
		inner = strings.TrimSpace(inner)
		if inner == "" {
			break
		}
		var tagName, closeTag string
		switch {
		case strings.HasPrefix(inner, "<automation_id>"):
			tagName, closeTag = "automation_id", "</automation_id>"
		case strings.HasPrefix(inner, "<current_time_iso>"):
			tagName, closeTag = "current_time_iso", "</current_time_iso>"
		case strings.HasPrefix(inner, "<instructions>"):
			tagName, closeTag = "instructions", "</instructions>"
		default:
			return false
		}
		if _, duplicate := fields[tagName]; duplicate {
			return false
		}
		inner = inner[len("<")+len(tagName)+len(">"):]
		var end int
		if tagName == "instructions" {
			end = findHeartbeatInstructionsEnd(inner, fields)
		} else {
			end = strings.Index(inner, closeTag)
		}
		if end < 0 {
			return false
		}
		fields[tagName] = inner[:end]
		inner = inner[end+len(closeTag):]
	}

	id, hasID := fields["automation_id"]
	if !hasID || strings.TrimSpace(id) != id || !validCodexAutomationID(id) {
		return false
	}
	timestamp, hasTime := fields["current_time_iso"]
	instructions, hasInstructions := fields["instructions"]
	if hasTime != hasInstructions {
		return false
	}
	if hasTime {
		if strings.TrimSpace(timestamp) != timestamp {
			return false
		}
		if _, err := time.Parse(time.RFC3339Nano, timestamp); err != nil {
			return false
		}
		if strings.TrimSpace(instructions) == "" || strings.Contains(instructions, "</heartbeat>") {
			return false
		}
	}
	return true
}

func findHeartbeatInstructionsEnd(inner string, fields map[string]string) int {
	const closeTag = "</instructions>"
	offset := 0
	for {
		rel := strings.Index(inner[offset:], closeTag)
		if rel < 0 {
			return -1
		}
		end := offset + rel
		after := strings.TrimSpace(inner[end+len(closeTag):])
		if after == "" {
			return end
		}
		if strings.HasPrefix(after, "<instructions>") {
			return -1
		}
		if strings.HasPrefix(after, "<automation_id>") {
			if _, seen := fields["automation_id"]; !seen {
				return end
			}
			return -1
		}
		if strings.HasPrefix(after, "<current_time_iso>") {
			if _, seen := fields["current_time_iso"]; !seen {
				return end
			}
			return -1
		}
		offset = end + len(closeTag)
	}
}

func validCodexDelegationEnvelope(value string) bool {
	decoder := xml.NewDecoder(strings.NewReader(value))
	var rootSeen, sourceSeen, inputSeen bool
	var childName string
	var childText bytes.Buffer
	depth := 0
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			return rootSeen && depth == 0 && sourceSeen && inputSeen
		}
		if err != nil {
			return false
		}
		switch current := token.(type) {
		case xml.StartElement:
			depth++
			if current.Name.Space != "" || len(current.Attr) != 0 || (depth == 1 && current.Name.Local != "codex_delegation") || depth > 2 {
				return false
			}
			if depth == 1 {
				if rootSeen {
					return false
				}
				rootSeen = true
				continue
			}
			if current.Name.Local != "source_thread_id" && current.Name.Local != "input" {
				return false
			}
			childName = current.Name.Local
			childText.Reset()
		case xml.EndElement:
			if current.Name.Space != "" {
				return false
			}
			if depth == 2 {
				if current.Name.Local != childName || strings.TrimSpace(childText.String()) == "" {
					return false
				}
				if childName == "source_thread_id" {
					if sourceSeen {
						return false
					}
					sourceSeen = true
				} else {
					if inputSeen {
						return false
					}
					inputSeen = true
				}
				childName = ""
			}
			depth--
			if depth < 0 {
				return false
			}
		case xml.CharData:
			if depth == 2 {
				_, _ = childText.Write(current)
			} else if len(bytes.TrimSpace(current)) != 0 {
				return false
			}
		case xml.Comment:
			return false
		case xml.ProcInst, xml.Directive:
			return false
		}
	}
}

func isResponsesServerSideCallType(typ string) bool {
	switch typ {
	case "web_search_call", "x_search_call", "file_search_call", "code_interpreter_call", "image_generation_call", "mcp_call":
		return true
	default:
		return false
	}
}

func hasMissingOrBlankCallID(item map[string]any) bool {
	callIDValue, exists := item["call_id"]
	if !exists {
		return true
	}
	callID, isString := callIDValue.(string)
	return isString && strings.TrimSpace(callID) == ""
}

func isCodexCoexistingStandaloneOutput(item map[string]any) bool {
	if !hasMissingOrBlankCallID(item) {
		return false
	}
	if isCodexAutomationCandidate(item) || isCodexDelegationCandidate(item) {
		return true
	}
	if stringField(item, "type") != "function_call_output" ||
		stringField(item, "namespace") != "agent" ||
		strings.TrimSpace(stringField(item, "name")) == "" {
		return false
	}
	_, ok := item["output"].(string)
	return ok
}
