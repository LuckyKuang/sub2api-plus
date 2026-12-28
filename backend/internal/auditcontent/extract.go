package auditcontent

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sort"
	"strings"

	"github.com/LuckyKuang/sub2api-plus/internal/openaiwire"
)

const maxIncompleteReasons = 8

const (
	maxIncompletePathLength       = 128
	maxIncompleteIdentifierLength = 64
)

type IncompleteKind string

const (
	IncompleteUnsupportedItemType IncompleteKind = "unsupported_item_type"
	IncompleteUnextractable       IncompleteKind = "unextractable_content"
)

type IncompleteReason struct {
	Kind     IncompleteKind `json:"kind"`
	Path     string         `json:"path,omitempty"`
	Field    string         `json:"field,omitempty"`
	ItemType string         `json:"item_type,omitempty"`
}

type Source string

const (
	SourceMessage        Source = "message"
	SourceInstruction    Source = "instruction"
	SourceToolCall       Source = "tool_call"
	SourceToolDefinition Source = "tool_definition"
	SourceToolOutput     Source = "tool_output"
	SourceSearchQuery    Source = "search_query"
	SourceEmbeddingInput Source = "embedding_input"
	SourceMediaPrompt    Source = "media_prompt"
	SourcePromptVariable Source = "prompt_variable"
	SourceReasoning      Source = "reasoning"
)

type Segment struct {
	Text             string
	Role             string
	Source           Source
	Current          bool
	ClientControlled bool
}

type Image struct {
	URL              string
	Role             string
	Source           Source
	Current          bool
	ClientControlled bool
}

type Document struct {
	Segments           []Segment
	Images             []Image
	ContentBearing     bool
	Incomplete         bool
	IncompleteReasons  []IncompleteReason
	incompletePath     []string
	incompletePathUsed bool
}

func Extract(protocol string, body []byte) (Document, error) {
	if len(body) == 0 {
		return Document{}, nil
	}
	normalizedProtocol := normalizeProtocol(protocol)
	if isResponsesProtocol(normalizedProtocol) {
		body, _ = openaiwire.NormalizeCodexPageContext(body)
		body, _ = openaiwire.NormalizeCodexAutomationBootstrap(body)
		body, _ = openaiwire.NormalizeCodexDelegationBootstrap(body)
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.UseNumber()
	var decoded any
	if err := decoder.Decode(&decoded); err != nil {
		return Document{}, err
	}
	var trailing any
	if err := decoder.Decode(&trailing); !errors.Is(err, io.EOF) {
		if err == nil {
			return Document{}, errors.New("audit content request contains multiple JSON values")
		}
		return Document{}, err
	}
	root, ok := decoded.(map[string]any)
	if !ok {
		return Document{}, errors.New("audit content request root must be an object")
	}

	var document Document
	switch normalizedProtocol {
	case "openai_chat_completions", "openai_chat", "chat_completions":
		extractChat(&document, root)
	case "anthropic_messages", "claude_messages", "messages":
		extractAnthropic(&document, root)
	case "gemini", "gemini_generate_content":
		extractGeminiRoot(&document, root)
	case "openai_responses", "responses", "responses_websocket":
		extractResponsesRoot(&document, root)
	case "openai_live", "live":
		extractLiveRoot(&document, root)
	case "openai_alpha_search", "alpha_search":
		extractAlphaSearch(&document, root)
	case "openai_embeddings", "embeddings":
		extractEmbeddings(&document, root)
	case "openai_images", "grok_media", "media", "images":
		extractMediaPrompts(&document, root)
	case "typesafe_systemone", "systemone":
		extractSystemOne(&document, root)
	case "provider_files":
		// File bytes cannot be inspected by a prompt-text extractor. Metadata
		// (including a filename or purpose) never becomes a user prompt.
		// Empty management operations are known to carry no prompt content.
		if _, present := root["file"]; present {
			markIncomplete(&document, IncompleteReason{Kind: IncompleteUnextractable, Field: "file"})
		}
		for key := range root {
			if key != "file" && key != "operation" {
				markIncomplete(&document, IncompleteReason{Kind: IncompleteUnextractable, Field: "unknown"})
			}
		}
	default:
		extractDefault(&document, root)
	}
	normalizeDocument(&document)
	document.incompletePath = nil
	document.incompletePathUsed = false
	return document, nil
}

func isResponsesProtocol(protocol string) bool {
	switch protocol {
	case "openai_responses", "responses", "responses_websocket":
		return true
	default:
		return false
	}
}

func normalizeProtocol(protocol string) string {
	return strings.ToLower(strings.TrimSpace(protocol))
}

func normalizeDocument(document *Document) {
	if document == nil {
		return
	}
	out := make([]Segment, 0, len(document.Segments))
	for _, segment := range document.Segments {
		segment.Text = strings.TrimSpace(segment.Text)
		segment.Role = strings.ToLower(strings.TrimSpace(segment.Role))
		if segment.Text != "" {
			out = append(out, segment)
		}
	}
	document.Segments = out
	images := make([]Image, 0, len(document.Images))
	seenImages := make(map[string]struct{}, len(document.Images))
	for _, image := range document.Images {
		image.URL = strings.TrimSpace(image.URL)
		image.Role = strings.ToLower(strings.TrimSpace(image.Role))
		key := image.URL + "\x00" + image.Role + "\x00" + string(image.Source) + fmt.Sprintf("\x00%t\x00%t", image.Current, image.ClientControlled)
		if image.URL != "" {
			if _, duplicate := seenImages[key]; duplicate {
				continue
			}
			seenImages[key] = struct{}{}
			images = append(images, image)
		}
	}
	document.Images = images
	if len(document.IncompleteReasons) > 0 {
		document.Incomplete = true
		document.ContentBearing = true
	}
}

func extractDefault(document *Document, root map[string]any) {
	if _, ok := root["messages"]; ok {
		extractChat(document, root)
	}
	if _, input := root["input"]; input {
		extractResponsesRoot(document, root)
	} else if _, instructions := root["instructions"]; instructions {
		extractResponsesRoot(document, root)
	}
	if hasAnyKey(root, "contents", "content", "systemInstruction", "system_instruction", "instances", "requests") {
		extractGeminiRoot(document, root)
	}
	if _, ok := root["commands"]; ok {
		extractAlphaSearch(document, root)
	}
	if len(document.Segments) == 0 {
		extractMediaPrompts(document, root)
	}
}

func extractChat(document *Document, root map[string]any) {
	if instructions, exists := root["instructions"]; exists {
		markContentBearing(document, instructions)
		appendContent(document, instructions, "system", SourceInstruction, true, true)
	}
	appendToolDefinitions(document, root["tools"])
	appendToolDefinitions(document, root["functions"])
	messagesValue, messagesExist := root["messages"]
	appendChatMessages(document, messagesValue, messagesExist)
}

func appendChatMessages(document *Document, messagesValue any, messagesExist bool) {
	messages, ok := asSlice(messagesValue)
	if !ok {
		if messagesExist && hasNonEmptyValue(messagesValue) {
			markIncompleteContent(document)
		}
		return
	}
	if len(messages) == 0 {
		return
	}
	currentStart := len(messages) - 1
	// A Kimi system tool declaration changes available tools, not the turn
	// being answered. Keep the preceding user message or tool output current.
	for currentStart >= 0 {
		message, _ := messages[currentStart].(map[string]any)
		if !isChatToolDeclaration(message) {
			break
		}
		currentStart--
	}
	if currentStart >= 0 && isChatToolOutput(messages[currentStart]) {
		for currentStart > 0 && isChatToolOutput(messages[currentStart-1]) {
			currentStart--
		}
	}
	for index, item := range messages {
		pop := withIncompletePath(document, fmt.Sprintf("messages[%d]", index))
		message, ok := item.(map[string]any)
		if !ok {
			if hasNonEmptyValue(item) {
				markIncompleteContent(document)
			}
			pop()
			continue
		}
		if isChatToolDeclaration(message) {
			appendToolDefinitions(document, message["tools"])
			markUnknownNonEmptyFields(document, message, "role", "tools")
			pop()
			continue
		}
		role := normalizedRole(message["role"])
		current := currentStart >= 0 && index >= currentStart
		if content, exists := message["content"]; exists {
			markContentBearing(document, content)
		}
		if hasNonEmptyValue(message["tool_calls"]) || hasNonEmptyValue(message["function_call"]) {
			document.ContentBearing = true
		}
		source := SourceMessage
		controlled := true
		switch role {
		case "system", "developer":
			source = SourceInstruction
			current = true
		case "tool", "function":
			source = SourceToolOutput
		}
		if source == SourceToolOutput {
			appendToolOutput(document, message["content"], current)
		} else {
			appendContent(document, message["content"], role, source, current, controlled)
		}
		if refusal, exists := message["refusal"]; exists {
			markContentBearing(document, refusal)
			appendStructured(document, refusal, "assistant", SourceMessage, current, controlled)
		}
		if reasoning, exists := message["reasoning_content"]; exists {
			markContentBearing(document, reasoning)
			reasoningRole, reasoningSource := role, SourceMessage
			if reasoningRole == "assistant" {
				reasoningSource = SourceReasoning
			}
			appendStructured(document, reasoning, reasoningRole, reasoningSource, current, controlled)
		}
		appendChatToolCalls(document, message, role, current)
		markUnknownNonEmptyFields(document, message, "role", "content", "name", "tool_call_id", "tool_calls", "function_call", "refusal", "reasoning_content", "audio")
		pop()
	}
}

func isChatToolDeclaration(message map[string]any) bool {
	if message["role"] != "system" {
		return false
	}
	if _, exists := message["content"]; exists {
		return false
	}
	value, exists := message["tools"]
	if !exists {
		return false
	}
	// The Kimi bridge also removes null/empty tool lists. They do not add
	// definitions, but still cannot replace the preceding current user turn.
	if value == nil {
		return true
	}
	tools, ok := asSlice(value)
	if !ok {
		return false
	}
	for _, value := range tools {
		tool, _ := value.(map[string]any)
		function, _ := tool["function"].(map[string]any)
		name, _ := function["name"].(string)
		if tool["type"] != "function" || strings.TrimSpace(name) == "" {
			return false
		}
	}
	return true
}

func isChatToolOutput(value any) bool {
	message, ok := value.(map[string]any)
	if !ok {
		return false
	}
	role := normalizedRole(message["role"])
	return role == "tool" || role == "function"
}

func appendChatToolCalls(document *Document, message map[string]any, role string, current bool) {
	if callsValue, exists := message["tool_calls"]; exists && hasNonEmptyValue(callsValue) {
		calls, ok := asSlice(callsValue)
		if !ok {
			markIncompleteContent(document)
		} else {
			for _, value := range calls {
				call, ok := value.(map[string]any)
				if !ok {
					markIncompleteContent(document)
					continue
				}
				function, _ := call["function"].(map[string]any)
				if arguments, exists := function["arguments"]; exists {
					appendStructured(document, arguments, role, SourceToolCall, current, true)
				} else if hasNonEmptyValue(call) {
					markIncompleteContent(document)
				}
				markUnknownNonEmptyFields(document, call, "id", "type", "function")
				markUnknownNonEmptyFields(document, function, "name", "arguments")
			}
		}
	}
	if callValue, exists := message["function_call"]; exists && hasNonEmptyValue(callValue) {
		call, ok := callValue.(map[string]any)
		if !ok {
			markIncompleteContent(document)
			return
		}
		if arguments, exists := call["arguments"]; exists {
			appendStructured(document, arguments, role, SourceToolCall, current, true)
		} else {
			markIncompleteContent(document)
		}
		markUnknownNonEmptyFields(document, call, "name", "arguments")
	}
}

func extractAnthropic(document *Document, root map[string]any) {
	if system, exists := root["system"]; exists {
		markContentBearing(document, system)
		appendContent(document, system, "system", SourceInstruction, true, true)
	}
	appendToolDefinitions(document, root["tools"])
	messagesValue, messagesExist := root["messages"]
	messages, ok := asSlice(messagesValue)
	if !ok {
		if messagesExist && hasNonEmptyValue(messagesValue) {
			markIncompleteContent(document)
		}
		return
	}
	if len(messages) == 0 {
		return
	}
	currentStart := len(messages) - 1
	for currentStart >= 0 {
		message, _ := messages[currentStart].(map[string]any)
		if !isAnthropicNonTurnMessage(message) {
			break
		}
		currentStart--
	}
	for index, item := range messages {
		pop := withIncompletePath(document, fmt.Sprintf("messages[%d]", index))
		message, ok := item.(map[string]any)
		if !ok {
			if hasNonEmptyValue(item) {
				markIncompleteContent(document)
			}
			pop()
			continue
		}
		role := normalizedRole(message["role"])
		if content, exists := message["content"]; exists {
			markContentBearing(document, content)
		}
		appendAnthropicContent(document, message["content"], role, index >= currentStart)
		markUnknownNonEmptyFields(document, message, "role", "content")
		pop()
	}
}

func isAnthropicNonTurnMessage(message map[string]any) bool {
	if message == nil {
		return false
	}
	switch normalizedRole(message["role"]) {
	case "system", "developer":
		return !anthropicMessageCarriesToolChanges(message["content"])
	}
	return false
}

func anthropicMessageCarriesToolChanges(value any) bool {
	blocks, ok := value.([]any)
	if !ok {
		return false
	}
	for _, item := range blocks {
		block, ok := item.(map[string]any)
		if !ok {
			continue
		}
		switch normalizedType(block["type"]) {
		case "tool_addition", "tool_removal", "tool_change":
			return true
		}
	}
	return false
}

func appendAnthropicContent(document *Document, value any, role string, current bool) {
	switch typed := value.(type) {
	case string:
		appendText(document, typed, role, SourceMessage, current, true)
	case []any:
		for _, item := range typed {
			appendAnthropicContent(document, item, role, current)
		}
	case map[string]any:
		before := len(document.Segments)
		typeName := normalizedType(typed["type"])
		switch {
		case typeName == "tool_result" || strings.HasSuffix(typeName, "_tool_result"):
			content, exists := typed["content"]
			if !exists {
				markIncompleteContent(document)
				return
			}
			appendToolOutput(document, content, current)
			markUnknownNonEmptyFields(document, typed, "type", "tool_use_id", "content", "is_error", "cache_control")
		case typeName == "tool_use" || strings.HasSuffix(typeName, "_tool_use"):
			input, exists := typed["input"]
			if !exists {
				markIncompleteContent(document)
				return
			}
			appendStructured(document, input, role, SourceToolCall, current, true)
			markUnknownNonEmptyFields(document, typed, "type", "id", "name", "input", "cache_control")
		case typeName == "thinking":
			thinking, exists := typed["thinking"]
			if !exists {
				markIncompleteContent(document)
				return
			}
			appendStructured(document, thinking, "assistant", SourceReasoning, current, true)
			markUnknownNonEmptyFields(document, typed, "type", "thinking", "signature")
		case typeName == "redacted_thinking":
			markUnknownNonEmptyFields(document, typed, "type", "data")
			return
		case typeName == "image" || typeName == "image_url" || typeName == "input_image":
			appendImageValues(document, typed, role, SourceMessage, current, true, true)
			if text, exists := typed["text"]; exists {
				markContentBearing(document, text)
				appendStructured(document, text, role, SourceMessage, current, true)
			}
			if content, exists := typed["content"]; exists {
				markContentBearing(document, content)
				appendAnthropicContent(document, content, role, current)
			}
			markUnknownNonEmptyFields(document, typed, "type", "source", "image_url", "url", "text", "content", "cache_control")
			return
		default:
			contentRole := role
			if typeName == "output_text" {
				contentRole = "assistant"
			}
			appendImageValues(document, typed, contentRole, SourceMessage, current, true, false)
			if text, ok := typed["text"].(string); ok {
				appendText(document, text, contentRole, SourceMessage, current, true)
			}
			if content, exists := typed["content"]; exists {
				appendAnthropicContent(document, content, contentRole, current)
			}
			if typeName == "" || typeName == "text" || typeName == "input_text" || typeName == "output_text" {
				markUnknownNonEmptyFields(document, typed, "type", "text", "content", "citations", "cache_control")
			} else {
				markIncompleteContent(document)
			}
		}
		if len(document.Segments) == before && contentRequiresExtraction(typed) {
			markIncompleteContent(document)
		}
	default:
		if hasNonEmptyValue(typed) {
			markIncompleteContent(document)
		}
	}
}

func appendToolOutput(document *Document, value any, current bool) {
	if !hasNonEmptyValue(value) {
		return
	}
	appendStructured(document, value, "tool", SourceToolOutput, current, true)
}

func extractResponsesRoot(document *Document, root map[string]any) {
	typeName := normalizedType(root["type"])
	switch typeName {
	case "conversation.item.create":
		item, ok := root["item"].(map[string]any)
		if !ok {
			markIncompleteContent(document)
		} else {
			appendResponsesItem(document, item, true)
		}
		markUnknownNonEmptyFields(document, root, "type", "event_id", "item", "previous_item_id")
	case "session.update":
		session, ok := root["session"].(map[string]any)
		if !ok {
			markIncompleteContent(document)
		} else {
			extractResponsesSession(document, session)
		}
		markUnknownNonEmptyFields(document, root, "type", "event_id", "session")
	case "response.cancel":
		markUnknownNonEmptyFields(document, root, "type", "event_id", "response_id")
	case "conversation.item.retrieve", "conversation.item.delete":
		markUnknownNonEmptyFields(document, root, "type", "event_id", "item_id")
	case "conversation.item.truncate":
		markUnknownNonEmptyFields(document, root, "type", "event_id", "item_id", "content_index", "audio_end_ms")
	case "input_audio_buffer.append":
		markUnknownNonEmptyFields(document, root, "type", "event_id", "audio")
	case "input_audio_buffer.commit", "input_audio_buffer.clear", "session.close":
		markUnknownNonEmptyFields(document, root, "type", "event_id")
	case "output_audio_buffer.clear":
		markUnknownNonEmptyFields(document, root, "type", "event_id", "response_id")
	case "", "response.create":
		markUnknownResponsesRequestFields(document, root, true)
		markUnrecognizedResponsesObject(document, root, true)
	default:
		markIncomplete(document, IncompleteReason{Kind: IncompleteUnsupportedItemType, ItemType: typeName})
		if hasAnyKey(root, "instructions", "tools", "prompt", "input", "response") {
			markUnknownResponsesRequestFields(document, root, true)
		}
	}
	if _, exists := root["input_audio_transcription"]; exists {
		markIncomplete(document, IncompleteReason{Kind: IncompleteUnextractable, Field: "input_audio_transcription"})
	}
	if instructions, exists := root["instructions"]; exists {
		markContentBearing(document, instructions)
		appendContent(document, instructions, "system", SourceInstruction, true, true)
	}
	appendToolDefinitions(document, root["tools"])
	input, hasInput := root["input"]
	hasNativeInput := hasInput && input != nil
	hasLegacyMessages := false
	if !hasNativeInput {
		messages, hasMessages := root["messages"]
		messageItems, messagesAreArray := asSlice(messages)
		hasLegacyMessages = messagesAreArray && len(messageItems) > 0
		appendChatMessages(document, messages, hasMessages)
	}
	appendResponsesPromptOrLegacyAlias(document, root["prompt"], hasNativeInput || hasLegacyMessages)
	if hasInput {
		extractResponsesValue(document, input)
	}
	responseValue, responseExists := root["response"]
	if !responseExists {
		return
	}
	response, ok := responseValue.(map[string]any)
	if !ok {
		if hasNonEmptyValue(responseValue) {
			markIncompleteContent(document)
		}
		return
	}
	if instructions, exists := response["instructions"]; exists {
		markContentBearing(document, instructions)
		appendContent(document, instructions, "system", SourceInstruction, true, true)
	}
	appendToolDefinitions(document, response["tools"])
	input, hasInput = response["input"]
	hasNativeInput = hasInput && input != nil
	hasLegacyMessages = false
	if !hasNativeInput {
		messages, hasMessages := response["messages"]
		messageItems, messagesAreArray := asSlice(messages)
		hasLegacyMessages = messagesAreArray && len(messageItems) > 0
		appendChatMessages(document, messages, hasMessages)
	}
	appendResponsesPromptOrLegacyAlias(document, response["prompt"], hasNativeInput || hasLegacyMessages)
	if hasInput {
		extractResponsesValue(document, input)
	}
	markUnknownResponsesRequestFields(document, response, false)
	markUnrecognizedResponsesObject(document, response, false)
}

func extractResponsesSession(document *Document, session map[string]any) {
	if instructions, exists := session["instructions"]; exists {
		markContentBearing(document, instructions)
		appendContent(document, instructions, "system", SourceInstruction, true, true)
	}
	appendToolDefinitions(document, session["tools"])
	appendResponsesPrompt(document, session["prompt"])
	if input, exists := session["input"]; exists {
		extractResponsesValue(document, input)
	}
	markUnknownResponsesRequestFields(document, session, false)
	markUnrecognizedResponsesObject(document, session, false)
}

func responsesRequestFields(envelope bool) []string {
	fields := []string{
		"background", "context_management", "conversation", "include", "input", "instructions",
		"max_output_tokens", "max_tool_calls", "messages", "metadata", "model", "parallel_tool_calls",
		"previous_response_id", "prompt", "prompt_cache_key", "prompt_cache_options",
		"prompt_cache_retention", "reasoning", "reasoning_effort", "safety_identifier",
		"service_tier", "store", "stream", "stream_options", "temperature", "text",
		"tool_choice", "tools", "top_logprobs", "top_p", "truncation", "user",
	}
	if envelope {
		fields = append(fields, "type", "event_id", "response")
	}
	return fields
}

func markUnknownResponsesRequestFields(document *Document, values map[string]any, envelope bool) {
	markUnknownNonEmptyFields(document, values, responsesRequestFields(envelope)...)
}

func markUnrecognizedResponsesObject(document *Document, values map[string]any, envelope bool) {
	if !hasNonEmptyValue(values) || hasRecognizedObjectField(values, responsesRequestFields(envelope)) {
		return
	}
	markIncomplete(document, IncompleteReason{Kind: IncompleteUnextractable})
}

func appendResponsesPrompt(document *Document, value any) {
	if !hasNonEmptyValue(value) {
		return
	}
	prompt, ok := value.(map[string]any)
	if !ok {
		markIncompleteContent(document)
		return
	}
	markUnknownNonEmptyFields(document, prompt, "id", "version", "variables")
	variablesValue, exists := prompt["variables"]
	if !exists || !hasNonEmptyValue(variablesValue) {
		return
	}
	variables, ok := variablesValue.(map[string]any)
	if !ok {
		markIncompleteContent(document)
		return
	}
	keys := make([]string, 0, len(variables))
	for key := range variables {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		value := variables[key]
		if !hasNonEmptyValue(value) {
			continue
		}
		document.ContentBearing = true
		switch typed := value.(type) {
		case string:
			appendText(document, typed, "user", SourcePromptVariable, true, true)
		case map[string]any:
			typeName := normalizedType(typed["type"])
			switch typeName {
			case "text", "input_text":
				text, exists := typed["text"]
				if !exists {
					markIncompleteContent(document)
				} else {
					appendStructured(document, text, "user", SourcePromptVariable, true, true)
				}
				markUnknownNonEmptyFields(document, typed, "type", "text")
			case "image", "image_url", "input_image", "input_file", "file":
				appendImageValues(document, typed, "user", SourcePromptVariable, true, true, true)
				// Reusable prompt variables can contain media. Canonical image
				// attribution keeps it available to Prompt Audit without treating
				// it as a direct-user Content Moderation input.
				markUnknownNonEmptyFields(document, typed, "type", "image_url", "url", "file_id", "file_url", "file_data", "filename", "detail", "source", "data", "media_type", "mime_type")
			default:
				markIncompleteContent(document)
			}
		default:
			markIncompleteContent(document)
		}
	}
}

func appendResponsesPromptOrLegacyAlias(document *Document, value any, hasHigherPriorityInput bool) {
	if text, ok := value.(string); ok {
		if !hasHigherPriorityInput {
			markContentBearing(document, text)
			appendText(document, text, "user", SourceMessage, true, true)
		}
		return
	}
	appendResponsesPrompt(document, value)
}

func extractResponsesValue(document *Document, value any) {
	pop := withIncompletePath(document, "input")
	defer pop()
	switch typed := value.(type) {
	case string:
		markContentBearing(document, typed)
		appendText(document, typed, "user", SourceMessage, true, true)
	case []any:
		if len(typed) == 0 {
			return
		}
		currentStart := responsesCurrentStart(typed)
		if currentStart < len(typed) && isResponsesToolOutput(typed[currentStart]) {
			for currentStart > 0 && isResponsesToolOutput(typed[currentStart-1]) {
				currentStart--
			}
		}
		for index, item := range typed {
			itemPop := withIncompletePath(document, fmt.Sprintf("[%d]", index))
			appendResponsesItem(document, item, index >= currentStart)
			itemPop()
		}
	case map[string]any:
		appendResponsesItem(document, typed, true)
	default:
		if hasNonEmptyValue(typed) {
			markIncompleteContent(document)
		}
	}
}

func responsesCurrentStart(values []any) int {
	for index := len(values) - 1; index >= 0; index-- {
		if isResponsesNonTurnItem(values[index]) {
			continue
		}
		var candidate Document
		appendResponsesItem(&candidate, values[index], true)
		normalizeDocument(&candidate)
		if len(candidate.Segments) > 0 || len(candidate.Images) > 0 || !candidate.Incomplete {
			return index
		}
	}
	return len(values)
}

// isResponsesNonTurnItem reports trailing system/developer instructions that do
// not start a new model turn. Other control items, including configuration_update,
// are classified by responsesCurrentStart from the content they extract.
func isResponsesNonTurnItem(value any) bool {
	item, ok := value.(map[string]any)
	if !ok {
		return false
	}
	typeName := normalizedType(item["type"])
	switch normalizedRole(item["role"]) {
	case "system", "developer":
		return typeName == "" || typeName == "message"
	}
	return false
}

func appendResponsesItem(document *Document, value any, current bool) {
	switch typed := value.(type) {
	case string:
		markContentBearing(document, typed)
		appendText(document, typed, "user", SourceMessage, current, true)
	case map[string]any:
		typeName := normalizedType(typed["type"])
		role := normalizedRole(typed["role"])
		switch typeName {
		case "function_call_output", "custom_tool_call_output", "local_shell_call_output",
			"shell_call_output", "apply_patch_call_output", "mcp_tool_call_output":
			output, exists := typed["output"]
			if !exists {
				markIncompleteContent(document)
			} else {
				markContentBearing(document, output)
				appendToolOutput(document, output, current)
			}
			// Official named outputs carry source labels without a paired call_id.
			// Ordinary outputs retain paired tool-context policy. Recognized standalone
			// page snapshots were projected to attributed user messages before parsing.
			markUnknownNonEmptyFields(document, typed, "type", "id", "call_id", "name", "namespace", "output", "status")
			return
		case "computer_call_output":
			output, exists := typed["output"]
			if !exists {
				markIncompleteContent(document)
			} else {
				markContentBearing(document, output)
				appendToolOutput(document, output, current)
			}
			if checks, exists := typed["acknowledged_safety_checks"]; exists && hasNonEmptyValue(checks) {
				markContentBearing(document, checks)
				appendToolOutput(document, checks, current)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "call_id", "output", "status", "acknowledged_safety_checks")
			return
		case "tool_search_output":
			if tools, exists := typed["tools"]; exists {
				appendToolDefinitions(document, tools)
			} else if output, legacyExists := typed["output"]; legacyExists {
				// Keep accepting the pre-release output form used by older
				// compatible clients while auditing it with identical semantics.
				markContentBearing(document, output)
				appendToolOutput(document, output, current)
			} else {
				markIncompleteContent(document)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "execution", "call_id", "status", "tools", "output")
			return
		case "function_call", "mcp_tool_call":
			arguments, exists := typed["arguments"]
			if !exists {
				markIncompleteContent(document)
			} else {
				markContentBearing(document, arguments)
				appendStructured(document, arguments, roleOr(role, "assistant"), SourceToolCall, current, true)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "call_id", "name", "arguments", "status")
			return
		case "custom_tool_call":
			input, exists := typed["input"]
			if !exists {
				markIncompleteContent(document)
			} else {
				markContentBearing(document, input)
				appendStructured(document, input, roleOr(role, "assistant"), SourceToolCall, current, true)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "call_id", "name", "input", "status")
			return
		case "tool_search_call":
			arguments, exists := typed["arguments"]
			if !exists {
				markIncompleteContent(document)
			} else {
				markContentBearing(document, arguments)
				appendStructured(document, arguments, roleOr(role, "assistant"), SourceToolCall, current, true)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "call_id", "status", "arguments", "execution")
			return
		case "tool_call", "local_shell_call", "shell_call", "apply_patch_call", "computer_call":
			payload := firstExisting(typed, "arguments", "input", "action", "operation", "tool_calls")
			if payload == nil && hasNonEmptyValue(typed) {
				markIncompleteContent(document)
			} else if payload != nil {
				markContentBearing(document, payload)
				appendStructured(document, payload, roleOr(role, "assistant"), SourceToolCall, current, true)
			}
			if checks, exists := typed["pending_safety_checks"]; exists && hasNonEmptyValue(checks) {
				markContentBearing(document, checks)
				appendStructured(document, checks, roleOr(role, "assistant"), SourceToolCall, current, true)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "call_id", "status", "name", "arguments", "input", "action", "operation", "tool_calls", "pending_safety_checks")
			return
		case "mcp_call":
			found := false
			if arguments, exists := typed["arguments"]; exists {
				found = true
				markContentBearing(document, arguments)
				appendStructured(document, arguments, roleOr(role, "assistant"), SourceToolCall, current, true)
			}
			for _, key := range []string{"output", "error"} {
				if output, exists := typed[key]; exists && hasNonEmptyValue(output) {
					found = true
					markContentBearing(document, output)
					appendToolOutput(document, output, current)
				}
			}
			if !found {
				markIncompleteContent(document)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "status", "approval_request_id", "arguments", "error", "name", "output", "server_label")
			return
		case "mcp_list_tools":
			tools, exists := typed["tools"]
			if !exists {
				markIncompleteContent(document)
			} else {
				appendToolDefinitions(document, tools)
			}
			if output, exists := typed["error"]; exists && hasNonEmptyValue(output) {
				appendToolOutput(document, output, current)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "status", "server_label", "tools", "error")
			return
		case "mcp_approval_request":
			arguments, exists := typed["arguments"]
			if !exists {
				markIncompleteContent(document)
			} else {
				markContentBearing(document, arguments)
				appendStructured(document, arguments, roleOr(role, "assistant"), SourceToolCall, current, true)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "arguments", "name", "server_label")
			return
		case "mcp_approval_response":
			if reason, exists := typed["reason"]; exists {
				markContentBearing(document, reason)
				appendStructured(document, reason, roleOr(role, "user"), SourceToolOutput, current, true)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "approval_request_id", "approve", "reason")
			return
		case "code_interpreter_call":
			found := false
			if code, exists := typed["code"]; exists {
				found = true
				markContentBearing(document, code)
				appendStructured(document, code, roleOr(role, "assistant"), SourceToolCall, current, true)
			}
			if outputs, exists := typed["outputs"]; exists && hasNonEmptyValue(outputs) {
				found = true
				markContentBearing(document, outputs)
				appendToolOutput(document, outputs, current)
			}
			if !found {
				markIncompleteContent(document)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "status", "code", "container_id", "outputs")
			return
		case "program":
			code, exists := typed["code"]
			if !exists {
				markIncompleteContent(document)
			} else {
				markContentBearing(document, code)
				appendStructured(document, code, roleOr(role, "assistant"), SourceToolCall, current, true)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "status", "call_id", "code", "fingerprint")
			return
		case "program_output":
			result, exists := typed["result"]
			if !exists {
				markIncompleteContent(document)
			} else {
				markContentBearing(document, result)
				appendToolOutput(document, result, current)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "status", "call_id", "result")
			return
		case "additional_tools":
			tools, exists := typed["tools"]
			if !exists {
				markIncompleteContent(document)
			} else {
				appendToolDefinitions(document, tools)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "role", "tools")
			return
		case "compaction", "compaction_summary", "compaction_trigger":
			appendVisibleCompactionFields(document, typed, current)
			return
		case "reasoning":
			for _, key := range []string{"summary", "content", "text"} {
				if payload, exists := typed[key]; exists {
					markContentBearing(document, payload)
					appendContent(document, payload, "assistant", SourceReasoning, current, true)
				}
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "status", "summary", "content", "text", "encrypted_content")
			return
		case "item_reference":
			markUnknownNonEmptyFields(document, typed, "type", "id")
			return
		case "web_search_call", "file_search_call", "image_generation_call":
			payload := firstExisting(typed, "arguments", "action", "query", "revised_prompt", "prompt")
			if payload != nil {
				markContentBearing(document, payload)
				appendStructured(document, payload, roleOr(role, "assistant"), SourceToolCall, current, true)
			}
			markUnknownNonEmptyFields(document, typed, "type", "id", "status", "arguments", "action", "query", "result", "revised_prompt", "prompt")
			return
		case "refusal":
			refusal, exists := typed["refusal"]
			if !exists {
				markIncompleteContent(document)
			} else {
				markContentBearing(document, refusal)
				appendStructured(document, refusal, "assistant", SourceMessage, current, true)
			}
			markUnknownNonEmptyFields(document, typed, "type", "refusal")
			return
		}
		if content, exists := typed["content"]; exists {
			markContentBearing(document, content)
		}
		if text, exists := typed["text"]; exists {
			markContentBearing(document, text)
		}
		if _, hasContent := typed["content"]; !hasContent {
			if _, hasText := typed["text"]; !hasText && responsesItemRequiresExtraction(typeName, role, typed) {
				if typeName != "" {
					markIncomplete(document, IncompleteReason{Kind: IncompleteUnsupportedItemType, ItemType: typeName})
				} else {
					markIncompleteContent(document)
				}
			}
		}
		if typeName == "output_text" {
			role = "assistant"
		}
		controlled := true
		source := SourceMessage
		switch role {
		case "system", "developer":
			source = SourceInstruction
			current = true
		}
		appendContent(document, typed["content"], role, source, current, controlled)
		if text, exists := typed["text"]; exists {
			appendStructured(document, text, role, source, current, controlled)
		}
		switch typeName {
		case "":
			markUnknownNonEmptyFields(document, typed, "type", "role", "content", "text")
		case "message":
			markUnknownNonEmptyFields(document, typed, "type", "id", "status", "role", "content", "text")
		case "text", "input_text", "output_text":
			markUnknownNonEmptyFields(document, typed, "type", "text", "annotations", "logprobs")
		default:
			if isImageType(typeName) {
				markUnknownNonEmptyFields(document, typed, "type", "image_url", "url", "file_id", "detail", "source", "data", "media_type", "mime_type", "filename", "text", "content")
			} else if typeName != "" {
				markIncomplete(document, IncompleteReason{Kind: IncompleteUnsupportedItemType, ItemType: typeName})
			}
		}
	default:
		if hasNonEmptyValue(typed) {
			markIncompleteContent(document)
		}
	}
}

func isResponsesToolOutput(value any) bool {
	item, ok := value.(map[string]any)
	if !ok {
		return false
	}
	switch normalizedType(item["type"]) {
	case "function_call_output", "custom_tool_call_output", "tool_search_output", "mcp_tool_call_output",
		"local_shell_call_output", "shell_call_output", "apply_patch_call_output", "computer_call_output",
		"program_output", "mcp_approval_response", "mcp_call":
		return true
	default:
		return false
	}
}

func extractLiveRoot(document *Document, root map[string]any) {
	switch normalizedType(root["type"]) {
	case "", "realtime", "transcription":
		extractLiveSession(document, root)
	case "session.update", "transcription_session.update":
		session, ok := root["session"].(map[string]any)
		if !ok {
			markIncompleteContent(document)
			return
		}
		extractLiveSession(document, session)
		markUnknownNonEmptyFields(document, root, "type", "event_id", "session")
	case "conversation.item.create":
		item, ok := root["item"].(map[string]any)
		if !ok {
			markIncompleteContent(document)
			return
		}
		appendResponsesItem(document, item, true)
		markUnknownNonEmptyFields(document, root, "type", "event_id", "item", "previous_item_id")
	case "response.create":
		extractLiveResponseCreate(document, root)
	case "input_audio_buffer.append":
		markUnknownNonEmptyFields(document, root, "type", "event_id", "audio")
	case "input_audio_buffer.commit", "input_audio_buffer.clear", "session.close":
		markUnknownNonEmptyFields(document, root, "type", "event_id")
	case "output_audio_buffer.clear":
		markUnknownNonEmptyFields(document, root, "type", "event_id", "response_id")
	case "conversation.item.retrieve", "conversation.item.delete":
		markUnknownNonEmptyFields(document, root, "type", "event_id", "item_id")
	case "conversation.item.truncate":
		markUnknownNonEmptyFields(document, root, "type", "event_id", "item_id", "content_index", "audio_end_ms")
	case "response.cancel":
		markUnknownNonEmptyFields(document, root, "type", "event_id", "response_id")
	default:
		// New client event types remain observable until an adapter classifies
		// them, but extraction failure alone does not block forwarding.
		if hasAnyKey(root, "instructions", "tools", "prompt", "input", "input_audio_transcription", "audio") {
			extractLiveSession(document, root)
		}
		markIncompleteContent(document)
	}
}

func extractLiveSession(document *Document, session map[string]any) {
	extractLiveSessionFields(document, session)
	markUnknownLiveSessionFields(document, session, false)
	markUnrecognizedLiveSessionObject(document, session, false)
}

func extractLiveResponseCreate(document *Document, root map[string]any) {
	extractLiveSessionFields(document, root)
	markUnknownLiveSessionFields(document, root, true)
	markUnrecognizedLiveSessionObject(document, root, true)
	responseValue, exists := root["response"]
	if !exists || !hasNonEmptyValue(responseValue) {
		return
	}
	response, ok := responseValue.(map[string]any)
	if !ok {
		markIncompleteContent(document)
		return
	}
	extractLiveSession(document, response)
}

func extractLiveSessionFields(document *Document, session map[string]any) {
	if instructions, exists := session["instructions"]; exists {
		markContentBearing(document, instructions)
		appendContent(document, instructions, "system", SourceInstruction, true, true)
	}
	appendToolDefinitions(document, session["tools"])
	appendResponsesPrompt(document, session["prompt"])
	if input, exists := session["input"]; exists {
		extractResponsesValue(document, input)
	}
	extractLiveTranscription(document, session["input_audio_transcription"])
	extractLiveAudio(document, session["audio"])
	markKnownStringOrObjectFields(document, session["input_audio_format"], "type", "rate")
	markKnownStringOrObjectFields(document, session["output_audio_format"], "type", "rate")
	markKnownStringOrObjectFields(document, session["voice"], "id")
	markKnownConfigObjectFields(document, session["turn_detection"],
		"type", "create_response", "idle_timeout_ms", "interrupt_response",
		"prefix_padding_ms", "silence_duration_ms", "threshold", "eagerness",
	)
	markKnownConfigObjectFields(document, session["delegation"], "type")
	markKnownConfigObjectFields(document, session["reasoning"], "effort")
	markKnownStringOrObjectFields(document, session["tracing"], "group_id", "metadata", "workflow_name")
	markKnownStringOrObjectFields(document, session["truncation"], "type", "retention_ratio", "token_limits")
}

func liveSessionFields(envelope bool) []string {
	fields := []string{
		"type", "model", "instructions", "tools", "tool_choice", "prompt", "input",
		"audio", "input_audio_format", "output_audio_format", "input_audio_transcription",
		"turn_detection", "modalities", "output_modalities", "voice", "speed", "temperature",
		"max_response_output_tokens", "max_output_tokens", "include", "parallel_tool_calls",
		"reasoning", "tracing", "truncation", "delegation", "conversation", "metadata",
	}
	if envelope {
		fields = append(fields, "event_id", "response")
	}
	return fields
}

func markUnknownLiveSessionFields(document *Document, session map[string]any, envelope bool) {
	markUnknownNonEmptyFields(document, session, liveSessionFields(envelope)...)
}

func markUnrecognizedLiveSessionObject(document *Document, session map[string]any, envelope bool) {
	if !hasNonEmptyValue(session) || hasRecognizedObjectField(session, liveSessionFields(envelope)) {
		return
	}
	markIncomplete(document, IncompleteReason{Kind: IncompleteUnextractable})
}

func hasRecognizedObjectField(values map[string]any, fields []string) bool {
	for _, field := range fields {
		value, exists := values[field]
		if !exists {
			continue
		}
		// An empty discriminator does not classify an otherwise unknown object.
		// Other recognized fields count by presence because false, zero, and null
		// are valid configuration values.
		if field == "type" && normalizedType(value) == "" {
			continue
		}
		return true
	}
	return false
}

func extractLiveAudio(document *Document, value any) {
	if !hasNonEmptyValue(value) {
		return
	}
	audio, ok := value.(map[string]any)
	if !ok {
		markIncompleteContent(document)
		return
	}
	markUnknownNonEmptyFields(document, audio, "input", "output")

	if inputValue, exists := audio["input"]; exists && hasNonEmptyValue(inputValue) {
		input, inputOK := inputValue.(map[string]any)
		if !inputOK {
			markIncompleteContent(document)
		} else {
			extractLiveTranscription(document, input["transcription"])
			markKnownStringOrObjectFields(document, input["format"], "type", "rate")
			markKnownConfigObjectFields(document, input["noise_reduction"], "type")
			markKnownConfigObjectFields(document, input["turn_detection"],
				"type", "create_response", "idle_timeout_ms", "interrupt_response",
				"prefix_padding_ms", "silence_duration_ms", "threshold", "eagerness",
			)
			markUnknownNonEmptyFields(document, input, "format", "noise_reduction", "transcription", "turn_detection")
		}
	}
	if outputValue, exists := audio["output"]; exists && hasNonEmptyValue(outputValue) {
		output, outputOK := outputValue.(map[string]any)
		if !outputOK {
			markIncompleteContent(document)
		} else {
			markKnownStringOrObjectFields(document, output["format"], "type", "rate")
			markKnownStringOrObjectFields(document, output["voice"], "id")
			markUnknownNonEmptyFields(document, output, "format", "speed", "voice")
		}
	}
}

func extractLiveTranscription(document *Document, value any) {
	if !hasNonEmptyValue(value) {
		return
	}
	transcription, ok := value.(map[string]any)
	if !ok {
		markIncompleteContent(document)
		return
	}
	for _, key := range []string{"prompt", "keywords"} {
		content, exists := transcription[key]
		if !exists {
			continue
		}
		markContentBearing(document, content)
		appendContent(document, content, "system", SourceInstruction, true, true)
	}
	markUnknownNonEmptyFields(document, transcription,
		"delay", "keywords", "language", "languages", "model", "prompt",
	)
}

func markKnownConfigObjectFields(document *Document, value any, allowed ...string) {
	markKnownStringOrObjectFields(document, value, allowed...)
}

func markKnownStringOrObjectFields(*Document, any, ...string) {
	// Nested config objects may be strings or maps. Unknown sibling keys are
	// ignored; missing adapters and unextractable content remain observable.
}

func extractAlphaSearch(document *Document, root map[string]any) {
	// PAT fallback serializes all three fields into one upstream user prompt.
	for _, key := range []string{"commands", "settings", "input"} {
		value, exists := root[key]
		if !exists || !hasNonEmptyValue(value) {
			continue
		}
		markContentBearing(document, value)
		appendStructured(document, value, "user", SourceSearchQuery, true, true)
	}
}

func appendVisibleCompactionFields(document *Document, item map[string]any, current bool) {
	visible := visibleCompactionFields(item)
	if len(visible) == 0 {
		return
	}
	markContentBearing(document, visible)
	before := len(document.Segments)
	appendStructured(document, visible, "assistant", SourceReasoning, current, true)
	if len(document.Segments) == before && contentRequiresExtraction(visible) {
		markIncompleteContent(document)
	}
}

func extractEmbeddings(document *Document, root map[string]any) {
	input, exists := root["input"]
	if !exists || !hasNonEmptyValue(input) {
		return
	}
	switch typed := input.(type) {
	case []any:
		for _, value := range typed {
			text, ok := value.(string)
			if ok {
				markContentBearing(document, text)
				appendText(document, text, "user", SourceEmbeddingInput, true, true)
				continue
			}
			if hasNonEmptyValue(value) {
				markIncompleteContent(document)
			}
		}
	case string:
		markContentBearing(document, typed)
		appendText(document, typed, "user", SourceEmbeddingInput, true, true)
	default:
		markIncompleteContent(document)
	}
}

func extractGeminiRoot(document *Document, root map[string]any) {
	for _, key := range []string{"systemInstruction", "system_instruction"} {
		if value, exists := root[key]; exists {
			markContentBearing(document, value)
			appendGeminiSystem(document, value)
		}
	}
	appendToolDefinitions(document, root["tools"])
	for _, key := range []string{"contents", "content"} {
		if value, exists := root[key]; exists {
			appendGeminiContents(document, value)
		}
	}
	if input, exists := root["input"]; exists {
		appendGeminiInteractionInput(document, input)
	}
	if prompt, exists := root["prompt"]; exists {
		markContentBearing(document, prompt)
		appendStructured(document, prompt, "user", SourceMediaPrompt, true, true)
	}
	appendGeminiInstances(document, root["instances"])
	if requestsValue, exists := root["requests"]; exists && hasNonEmptyValue(requestsValue) {
		requests, ok := asSlice(requestsValue)
		if !ok {
			markIncompleteContent(document)
			return
		}
		for _, value := range requests {
			request, ok := value.(map[string]any)
			if !ok {
				markIncompleteContent(document)
				continue
			}
			for _, key := range []string{"systemInstruction", "system_instruction"} {
				if system, exists := request[key]; exists {
					markContentBearing(document, system)
					appendGeminiSystem(document, system)
				}
			}
			appendToolDefinitions(document, request["tools"])
			for _, key := range []string{"contents", "content"} {
				if contents, exists := request[key]; exists {
					appendGeminiContents(document, contents)
				}
			}
			appendGeminiInstances(document, request["instances"])
		}
	}
}

func appendGeminiSystem(document *Document, value any) {
	if object, ok := value.(map[string]any); ok {
		if parts, exists := object["parts"]; exists {
			appendGeminiParts(document, parts, "system", SourceInstruction, true)
			return
		}
	}
	appendContent(document, value, "system", SourceInstruction, true, true)
}

func appendGeminiContents(document *Document, value any) {
	contents, ok := asSlice(value)
	if !ok {
		if object, objectOK := value.(map[string]any); objectOK {
			contents = []any{object}
		} else {
			if hasNonEmptyValue(value) {
				markIncompleteContent(document)
			}
			return
		}
	}
	if len(contents) == 0 {
		return
	}
	for index, value := range contents {
		content, ok := value.(map[string]any)
		if !ok {
			if hasNonEmptyValue(value) {
				markIncompleteContent(document)
			}
			continue
		}
		parts, hasParts := content["parts"]
		if !hasParts {
			if len(content) > 1 || normalizedRole(content["role"]) == "" {
				markIncompleteContent(document)
			}
			continue
		}
		appendGeminiParts(document, parts, normalizedRole(content["role"]), SourceMessage, index == len(contents)-1)
	}
}

func appendGeminiInteractionInput(document *Document, value any) {
	switch typed := value.(type) {
	case string:
		markContentBearing(document, typed)
		appendText(document, typed, "user", SourceMessage, true, true)
	case map[string]any:
		appendGeminiInteractionItem(document, typed, true)
	case []any:
		if len(typed) == 0 {
			return
		}
		hasRoleTurn := false
		for _, item := range typed {
			if object, ok := item.(map[string]any); ok && normalizedRole(object["role"]) != "" {
				hasRoleTurn = true
				break
			}
		}
		if hasRoleTurn {
			// Only the last turn is current; earlier turns stay context.
			start := len(typed) - 1
			for start >= 0 {
				var candidate Document
				if object, ok := typed[start].(map[string]any); ok {
					appendGeminiInteractionItem(&candidate, object, true)
				} else if hasNonEmptyValue(typed[start]) {
					markIncompleteContent(&candidate)
				}
				normalizeDocument(&candidate)
				if len(candidate.Segments) > 0 || len(candidate.Images) > 0 || !candidate.Incomplete {
					break
				}
				start--
			}
			for index, item := range typed {
				if object, ok := item.(map[string]any); ok {
					appendGeminiInteractionItem(document, object, index >= start && start >= 0)
				} else if hasNonEmptyValue(item) {
					markIncompleteContent(document)
				}
			}
			return
		}
		appendGeminiParts(document, typed, "user", SourceMessage, true)
	default:
		if hasNonEmptyValue(value) {
			markIncompleteContent(document)
		}
	}
}

func appendGeminiInteractionItem(document *Document, item map[string]any, current bool) {
	role := normalizedRole(item["role"])
	userCurrent := current && (role == "" || role == "user")
	if parts, exists := item["parts"]; exists {
		appendGeminiParts(document, parts, roleOr(role, "user"), SourceMessage, userCurrent)
		markUnknownNonEmptyFields(document, item, "role", "parts")
		return
	}
	textRole := roleOr(role, "user")
	if content, exists := item["content"]; exists {
		markContentBearing(document, content)
		appendContent(document, content, textRole, SourceMessage, userCurrent, true)
	}
	if text, exists := item["text"]; exists {
		markContentBearing(document, text)
		appendStructured(document, text, textRole, SourceMessage, userCurrent, true)
	}
	if !hasNonEmptyKeyOrField(item, "content", "text") && hasNonEmptyValue(item) {
		markIncompleteContent(document)
	}
	markUnknownNonEmptyFields(document, item, "role", "parts", "content", "text", "type", "id", "status")
}

func hasNonEmptyKeyOrField(item map[string]any, keys ...string) bool {
	for _, key := range keys {
		if hasNonEmptyValue(item[key]) {
			return true
		}
	}
	return false
}

func appendGeminiParts(document *Document, value any, role string, source Source, current bool) {
	parts, ok := asSlice(value)
	if !ok {
		if hasNonEmptyValue(value) {
			markIncompleteContent(document)
		}
		return
	}
	for _, value := range parts {
		part, ok := value.(map[string]any)
		if !ok {
			if hasNonEmptyValue(value) {
				markIncompleteContent(document)
			}
			continue
		}
		recognized := false
		hasFunctionCall := false
		hasFunctionResponse := false
		if text, exists := part["text"]; exists {
			recognized = true
			markContentBearing(document, text)
			textRole, textSource := role, source
			if thought, _ := part["thought"].(bool); thought {
				textRole, textSource = "model", SourceReasoning
			}
			appendStructured(document, text, textRole, textSource, current, true)
		}
		for _, key := range []string{"functionCall", "function_call"} {
			if call, ok := part[key].(map[string]any); ok {
				recognized = true
				hasFunctionCall = true
				arguments := firstExisting(call, "args", "arguments")
				if arguments == nil {
					markIncompleteContent(document)
					continue
				}
				markContentBearing(document, arguments)
				appendStructured(document, arguments, roleOr(role, "model"), SourceToolCall, current, true)
			}
		}
		for _, key := range []string{"functionResponse", "function_response"} {
			if response, ok := part[key].(map[string]any); ok {
				recognized = true
				hasFunctionResponse = true
				output, exists := response["response"]
				if !exists {
					markIncompleteContent(document)
					continue
				}
				markContentBearing(document, output)
				appendToolOutput(document, output, current)
			}
		}
		imageRole, imageSource := role, source
		if thought, _ := part["thought"].(bool); thought {
			imageRole, imageSource = "model", SourceReasoning
		}
		switch {
		case hasFunctionResponse:
			imageRole, imageSource = "tool", SourceToolOutput
		case hasFunctionCall:
			imageRole, imageSource = roleOr(role, "model"), SourceToolCall
		}
		appendImageValues(document, part, imageRole, imageSource, current, true, false)
		if !recognized && !isGeminiMediaPart(part) && hasNonEmptyValue(part) {
			markIncompleteContent(document)
		}
		if recognized {
			markUnknownNonEmptyFields(document, part,
				"text", "functionCall", "function_call", "functionResponse", "function_response",
				"inlineData", "inline_data", "fileData", "file_data", "thought", "thoughtSignature",
				"videoMetadata", "video_metadata")
		}
	}
}

func appendGeminiInstances(document *Document, value any) {
	instances, ok := asSlice(value)
	if !ok {
		if hasNonEmptyValue(value) {
			markIncompleteContent(document)
		}
		return
	}
	if len(instances) == 0 {
		return
	}
	for _, value := range instances {
		instance, ok := value.(map[string]any)
		if !ok {
			if hasNonEmptyValue(value) {
				markIncompleteContent(document)
			}
			continue
		}
		prompt, exists := instance["prompt"]
		if !exists && hasNonEmptyValue(instance) {
			markIncompleteContent(document)
			continue
		}
		markContentBearing(document, prompt)
		appendStructured(document, prompt, "user", SourceMessage, true, true)
	}
}

func extractMediaPrompts(document *Document, root map[string]any) {
	for _, key := range []string{"image", "images", "mask", "markup", "reference_images"} {
		appendImageValues(document, root[key], "user", SourceMediaPrompt, true, true, true)
	}
	seen := make(map[string]struct{})
	var walk func(any, string)
	walk = func(value any, key string) {
		switch typed := value.(type) {
		case map[string]any:
			keys := make([]string, 0, len(typed))
			for childKey := range typed {
				keys = append(keys, childKey)
			}
			sort.Strings(keys)
			for _, childKey := range keys {
				walk(typed[childKey], childKey)
			}
		case []any:
			for _, item := range typed {
				walk(item, key)
			}
		case string:
			if !isMediaPromptKey(key) || looksLikeMediaPayload(typed) {
				return
			}
			text := strings.TrimSpace(typed)
			if text == "" {
				return
			}
			document.ContentBearing = true
			if _, duplicate := seen[text]; duplicate {
				return
			}
			seen[text] = struct{}{}
			appendText(document, text, "user", SourceMediaPrompt, true, true)
		}
	}
	walk(root, "")
}

// extractSystemOne collects every client-controlled text of a native TypeSafe
// System One request: question IDs, every question field except the validated
// type, unknown top-level extension fields, and the evaluated state. Object keys
// are part of the JSON the provider evaluates, so they are collected with their
// values. Keys are visited in sorted order so the canonical document, and the
// Prompt Audit hash derived from it, stay stable across map iteration. The state
// is emitted last: Content Moderation keeps that evaluated payload as the final
// text, while Prompt Audit promotes it to the prioritized segment.
func extractSystemOne(document *Document, root map[string]any) {
	if document == nil || root == nil {
		return
	}
	questions, isObject := root["questions"].(map[string]any)
	if !isObject {
		appendSystemOneValue(document, root["questions"])
	}
	for _, id := range sortedKeys(questions) {
		appendSystemOneValue(document, id)
		question, ok := questions[id].(map[string]any)
		if !ok {
			appendSystemOneValue(document, questions[id])
			continue
		}
		for _, field := range sortedKeys(question) {
			switch field {
			case "type":
				continue
			case "instructions", "criteria":
			default:
				appendSystemOneValue(document, field)
			}
			appendSystemOneValue(document, question[field])
		}
	}
	for _, field := range sortedKeys(root) {
		switch field {
		case "model", "stream", "state", "questions":
			continue
		}
		appendSystemOneValue(document, field)
		appendSystemOneValue(document, root[field])
	}
	appendSystemOneState(document, root["state"])
}

// appendSystemOneValue emits every string leaf of one System One field as its
// own current direct-user segment. Non-string scalars carry no text and, like
// upstream, do not mark the document incomplete.
func appendSystemOneValue(document *Document, value any) {
	for _, text := range systemOneStringLeaves(nil, value) {
		markContentBearing(document, text)
		appendText(document, text, "user", SourceMessage, true, true)
	}
}

// appendSystemOneState emits the evaluated state as one segment. Content
// Moderation joins segments with a newline and normalizes whitespace, so its
// text is unchanged; Prompt Audit can promote the whole state to its priority
// segment by moving the final segment first.
func appendSystemOneState(document *Document, value any) {
	leaves := systemOneStringLeaves(nil, value)
	if len(leaves) == 0 {
		return
	}
	text := strings.Join(leaves, "\n")
	markContentBearing(document, text)
	appendText(document, text, "user", SourceMessage, true, true)
}

// systemOneStringLeaves flattens a System One value into string leaves. Object
// keys are text too because the raw JSON is what the provider evaluates.
func systemOneStringLeaves(texts []string, value any) []string {
	switch typed := value.(type) {
	case string:
		if text := strings.TrimSpace(typed); text != "" {
			texts = append(texts, text)
		}
	case []any:
		for _, item := range typed {
			texts = systemOneStringLeaves(texts, item)
		}
	case map[string]any:
		for _, key := range sortedKeys(typed) {
			texts = systemOneStringLeaves(texts, key)
			texts = systemOneStringLeaves(texts, typed[key])
		}
	}
	return texts
}

func sortedKeys(values map[string]any) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

func appendToolDefinitions(document *Document, value any) {
	if !hasNonEmptyValue(value) {
		return
	}
	document.ContentBearing = true
	appendStructured(document, value, "system", SourceToolDefinition, true, true)
}

func markContentBearing(document *Document, value any) {
	if document != nil && contentRequiresExtraction(value) {
		document.ContentBearing = true
	}
}

func markIncompleteContent(document *Document) {
	markIncomplete(document, IncompleteReason{Kind: IncompleteUnextractable})
}

func withIncompletePath(document *Document, segment string) func() {
	if document == nil || strings.TrimSpace(segment) == "" {
		return func() {}
	}
	document.incompletePath = append(document.incompletePath, segment)
	document.incompletePathUsed = true
	return func() {
		if document == nil || len(document.incompletePath) == 0 {
			return
		}
		document.incompletePath = document.incompletePath[:len(document.incompletePath)-1]
	}
}

func currentIncompletePath(document *Document) string {
	if document == nil || len(document.incompletePath) == 0 {
		return ""
	}
	return strings.Join(document.incompletePath, ".")
}

func markIncomplete(document *Document, reason IncompleteReason) {
	if document == nil {
		return
	}
	document.ContentBearing = true
	document.Incomplete = true
	if reason.Kind == "" {
		reason.Kind = IncompleteUnextractable
	}
	if reason.Path == "" && document.incompletePathUsed {
		reason.Path = currentIncompletePath(document)
	}
	if reason.Field != "" {
		if reason.Path == "" {
			reason.Path = reason.Field
		} else if !strings.HasSuffix(reason.Path, "."+reason.Field) && reason.Path != reason.Field {
			reason.Path = reason.Path + "." + reason.Field
		}
	}
	reason = sanitizeIncompleteReason(reason)
	for _, existing := range document.IncompleteReasons {
		if existing.Kind == reason.Kind && existing.Path == reason.Path && existing.Field == reason.Field && existing.ItemType == reason.ItemType {
			return
		}
	}
	if len(document.IncompleteReasons) >= maxIncompleteReasons {
		return
	}
	document.IncompleteReasons = append(document.IncompleteReasons, reason)
}

// SanitizeIncompleteReasons returns a bounded copy that is safe to attach to
// structured logs. Incomplete item types originate in client-controlled JSON.
func SanitizeIncompleteReasons(reasons []IncompleteReason) []IncompleteReason {
	if len(reasons) == 0 {
		return nil
	}
	if len(reasons) > maxIncompleteReasons {
		reasons = reasons[:maxIncompleteReasons]
	}
	out := make([]IncompleteReason, 0, len(reasons))
	for _, reason := range reasons {
		reason = sanitizeIncompleteReason(reason)
		if reason.ItemType != "" {
			reason.ItemType = "unknown_item_type"
		}
		out = append(out, reason)
	}
	return out
}

func sanitizeIncompleteReason(reason IncompleteReason) IncompleteReason {
	switch reason.Kind {
	case IncompleteUnsupportedItemType, IncompleteUnextractable:
	default:
		reason.Kind = IncompleteUnextractable
	}
	reason.Path = sanitizeIncompleteIdentifier(reason.Path, maxIncompletePathLength, "unknown_path", true)
	reason.Field = sanitizeIncompleteIdentifier(reason.Field, maxIncompleteIdentifierLength, "unknown_field", false)
	reason.ItemType = sanitizeIncompleteIdentifier(reason.ItemType, maxIncompleteIdentifierLength, "unknown_item_type", false)
	return reason
}

func sanitizeIncompleteIdentifier(value string, maxLength int, fallback string, allowBrackets bool) string {
	value = strings.ToLower(strings.TrimSpace(value))
	if value == "" {
		return ""
	}
	if len(value) > maxLength {
		return fallback
	}
	for _, char := range value {
		if char >= 'a' && char <= 'z' || char >= '0' && char <= '9' || char == '_' || char == '-' || char == '.' {
			continue
		}
		if allowBrackets && (char == '[' || char == ']') {
			continue
		}
		return fallback
	}
	return value
}

func contentRequiresExtraction(value any) bool {
	switch typed := value.(type) {
	case nil:
		return false
	case string:
		return strings.TrimSpace(typed) != ""
	case []any:
		for _, item := range typed {
			if contentRequiresExtraction(item) {
				return true
			}
		}
		return false
	case map[string]any:
		typeName := normalizedType(typed["type"])
		if typeName == "redacted_thinking" {
			return false
		}
		if isCompactionAuditContentType(typeName) {
			return hasVisibleCompactionFields(typed)
		}
		if typeName == "tool_result" {
			return contentRequiresExtraction(typed["content"])
		}
		if text, exists := typed["text"]; exists && contentRequiresExtraction(text) {
			return true
		}
		if content, exists := typed["content"]; exists && contentRequiresExtraction(content) {
			return true
		}
		if isImageType(typeName) {
			return false
		}
		if typeName == "text" || typeName == "input_text" || typeName == "output_text" || typeName == "message" {
			return false
		}
		return len(typed) > 0
	default:
		return true
	}
}

func responsesItemRequiresExtraction(typeName, role string, item map[string]any) bool {
	if isImageType(typeName) {
		return false
	}
	switch typeName {
	case "message", "input_text", "output_text":
		return false
	case "":
		return role == "" && len(item) > 0
	default:
		return len(item) > 0
	}
}

func isGeminiMediaPart(part map[string]any) bool {
	return hasAnyKey(part, "inlineData", "inline_data", "fileData", "file_data")
}

func appendContent(document *Document, value any, role string, source Source, current, controlled bool) {
	switch typed := value.(type) {
	case string:
		appendText(document, typed, role, source, current, controlled)
	case []any:
		for _, item := range typed {
			appendContent(document, item, role, source, current, controlled)
		}
	case map[string]any:
		before := len(document.Segments)
		typeName := normalizedType(typed["type"])
		contentRole, contentSource := role, source
		switch typeName {
		case "output_text":
			contentRole = "assistant"
		case "summary_text", "reasoning_text":
			contentRole, contentSource = "assistant", SourceReasoning
		}
		if typeName != "tool_result" {
			appendImageValues(document, typed, contentRole, contentSource, current, controlled, false)
		}
		if isImageType(typeName) && !hasAnyKey(typed, "text", "content") {
			markUnknownNonEmptyFields(document, typed, "type", "image_url", "url", "file_id", "detail", "source", "data", "media_type", "mime_type", "filename")
			return
		}
		if typeName == "tool_result" {
			content, exists := typed["content"]
			if !exists {
				markIncompleteContent(document)
				return
			}
			appendContent(document, content, "tool", SourceToolOutput, current, true)
			if len(document.Segments) == before && contentRequiresExtraction(content) {
				markIncompleteContent(document)
			}
			markUnknownNonEmptyFields(document, typed, "type", "tool_use_id", "content", "is_error", "cache_control")
			return
		}
		if text, exists := typed["text"]; exists {
			appendStructured(document, text, contentRole, contentSource, current, controlled)
		}
		if content, exists := typed["content"]; exists {
			appendContent(document, content, contentRole, contentSource, current, controlled)
		}
		if typeName == "refusal" {
			refusal, exists := typed["refusal"]
			if !exists {
				markIncompleteContent(document)
			} else {
				appendStructured(document, refusal, "assistant", contentSource, current, controlled)
			}
		}
		if len(document.Segments) == before && contentRequiresExtraction(typed) {
			markIncompleteContent(document)
		}
		switch typeName {
		case "", "text", "input_text", "output_text", "summary_text", "reasoning_text":
			markUnknownNonEmptyFields(document, typed, "type", "text", "content", "annotations", "logprobs")
		case "message":
			markUnknownNonEmptyFields(document, typed, "type", "id", "status", "role", "content", "text")
		case "refusal":
			markUnknownNonEmptyFields(document, typed, "type", "refusal")
		default:
			if !isImageType(typeName) {
				markIncompleteContent(document)
			}
		}
	default:
		if hasNonEmptyValue(typed) {
			markIncompleteContent(document)
		}
	}
}

func appendStructured(document *Document, value any, role string, source Source, current, controlled bool) {
	if value == nil {
		return
	}
	appendImageValues(document, value, role, source, current, controlled, false)
	text, keep, err := structuredText(value)
	if err != nil {
		markIncompleteContent(document)
		return
	}
	if !keep {
		return
	}
	appendText(document, text, role, source, current, controlled)
}

// StructuredText returns the deterministic sanitized representation used by
// canonical structured audit segments.
func StructuredText(value any) (string, bool) {
	text, keep, _ := structuredText(value)
	return text, keep
}

func structuredText(value any) (string, bool, error) {
	if text, ok := value.(string); ok {
		if looksLikeEncodedMediaPayload(text) || strings.TrimSpace(text) == "" {
			return "", false, nil
		}
		return text, true, nil
	}
	sanitized, keep := sanitizeStructuredValue(value, false)
	if !keep {
		return "", false, nil
	}
	raw, err := json.Marshal(sanitized)
	if err != nil {
		return "", false, err
	}
	return string(raw), true, nil
}

func appendText(document *Document, text, role string, source Source, current, controlled bool) {
	if document == nil || strings.TrimSpace(text) == "" {
		return
	}
	document.Segments = append(document.Segments, Segment{
		Text: text, Role: role, Source: source, Current: current, ClientControlled: controlled,
	})
}

func appendImageValues(document *Document, value any, role string, source Source, current, controlled, mediaContext bool) {
	if document == nil || value == nil {
		return
	}
	switch typed := value.(type) {
	case string:
		candidate := strings.TrimSpace(typed)
		if mediaContext || strings.HasPrefix(strings.ToLower(candidate), "data:image/") {
			appendImage(document, candidate, role, source, current, controlled)
		}
	case []any:
		for _, item := range typed {
			appendImageValues(document, item, role, source, current, controlled, mediaContext)
		}
	case map[string]any:
		appendImageData(document, typed, role, source, current, controlled)
		objectMedia := mediaContext || isImageMediaType(normalizedType(typed["type"]))
		keys := make([]string, 0, len(typed))
		for key := range typed {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		for _, key := range keys {
			childMedia := objectMedia || isImageValueField(key)
			appendImageValues(document, typed[key], role, source, current, controlled, childMedia)
		}
	}
}

func appendImageData(document *Document, value map[string]any, role string, source Source, current, controlled bool) {
	mimeType := firstString(value, "media_type", "mediaType", "mime_type", "mimeType")
	if !strings.HasPrefix(strings.ToLower(strings.TrimSpace(mimeType)), "image/") {
		return
	}
	data := firstString(value, "data", "base64")
	if strings.TrimSpace(data) == "" {
		return
	}
	appendImage(document, fmt.Sprintf("data:%s;base64,%s", strings.TrimSpace(mimeType), strings.TrimSpace(data)), role, source, current, controlled)
}

func appendImage(document *Document, value, role string, source Source, current, controlled bool) {
	value = strings.TrimSpace(value)
	lower := strings.ToLower(value)
	if value == "" || !strings.HasPrefix(lower, "data:image/") && !strings.HasPrefix(lower, "http://") && !strings.HasPrefix(lower, "https://") {
		return
	}
	document.ContentBearing = true
	document.Images = append(document.Images, Image{
		URL: value, Role: role, Source: source, Current: current, ClientControlled: controlled,
	})
}

func firstString(values map[string]any, keys ...string) string {
	for _, key := range keys {
		if value, ok := values[key].(string); ok && strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

func isImageMediaType(typeName string) bool {
	switch typeName {
	case "image", "image_url", "input_image", "output_image", "computer_screenshot":
		return true
	default:
		return false
	}
}

func isImageValueField(key string) bool {
	normalized := strings.NewReplacer("_", "", "-", "").Replace(strings.ToLower(strings.TrimSpace(key)))
	switch normalized {
	case "image", "images", "imageurl", "screenshot", "partialscreenshot", "partialimage", "mask", "referenceimages", "inlinedata", "filedata", "fileuri":
		return true
	default:
		return false
	}
}

func normalizedRole(value any) string {
	role, _ := value.(string)
	return strings.ToLower(strings.TrimSpace(role))
}

func normalizedType(value any) string {
	typeName, _ := value.(string)
	return strings.ToLower(strings.TrimSpace(typeName))
}

func roleOr(role, fallback string) string {
	if strings.TrimSpace(role) != "" {
		return role
	}
	return fallback
}

func asSlice(value any) ([]any, bool) {
	values, ok := value.([]any)
	return values, ok
}

func firstExisting(values map[string]any, keys ...string) any {
	for _, key := range keys {
		if value, exists := values[key]; exists {
			return value
		}
	}
	return nil
}

func hasAnyKey(values map[string]any, keys ...string) bool {
	for _, key := range keys {
		if _, exists := values[key]; exists {
			return true
		}
	}
	return false
}

func hasNonEmptyValue(value any) bool {
	switch typed := value.(type) {
	case nil:
		return false
	case string:
		return strings.TrimSpace(typed) != ""
	case []any:
		return len(typed) > 0
	case map[string]any:
		return len(typed) > 0
	default:
		return true
	}
}

func markUnknownNonEmptyFields(*Document, map[string]any, ...string) {
	// Unknown sibling keys on a recognized object are ignored so both audit
	// engines continue with extracted text. Unsupported item types and
	// unextractable content remain observable through markIncomplete.
}

func sanitizeStructuredValue(value any, mediaContext bool) (any, bool) {
	switch typed := value.(type) {
	case nil:
		return nil, false
	case string:
		if looksLikeEncodedMediaPayload(typed) || mediaContext {
			return nil, false
		}
		return typed, strings.TrimSpace(typed) != ""
	case []any:
		out := make([]any, 0, len(typed))
		for _, item := range typed {
			if sanitized, keep := sanitizeStructuredValue(item, mediaContext); keep {
				out = append(out, sanitized)
			}
		}
		return out, len(out) > 0
	case map[string]any:
		typeName := normalizedType(typed["type"])
		if typeName == "redacted_thinking" {
			return nil, false
		}
		if isCompactionAuditContentType(typeName) {
			visible := visibleCompactionFields(typed)
			if len(visible) == 0 {
				return nil, false
			}
			return sanitizeStructuredValue(visible, mediaContext)
		}
		mediaObject := mediaContext || isImageType(typeName) || isMediaDescriptor(typed)
		out := make(map[string]any, len(typed))
		for key, item := range typed {
			lowerKey := strings.ToLower(strings.TrimSpace(key))
			if isOpaqueStructuredField(lowerKey) {
				continue
			}
			if mediaObject && lowerKey == "type" {
				continue
			}
			childMedia := isStructuredMediaField(lowerKey) && isLikelyMediaValue(item)
			if mediaObject && isDirectMediaPayloadField(lowerKey) {
				childMedia = true
			}
			if lowerKey == "result" && typeName == "image_generation_call" {
				childMedia = true
			}
			if sanitized, keep := sanitizeStructuredValue(item, childMedia); keep {
				out[key] = sanitized
			}
		}
		return out, len(out) > 0
	default:
		return typed, true
	}
}

func isCompactionAuditContentType(typeName string) bool {
	switch typeName {
	case "compaction", "compaction_summary", "compaction_trigger":
		return true
	default:
		return false
	}
}

func hasVisibleCompactionFields(item map[string]any) bool {
	return len(visibleCompactionFields(item)) > 0
}

func visibleCompactionFields(item map[string]any) map[string]any {
	visible := make(map[string]any)
	for key, value := range item {
		switch key {
		case "type", "id", "status", "encrypted_content":
			continue
		default:
			if hasNonEmptyValue(value) {
				visible[key] = value
			}
		}
	}
	return visible
}

func isMediaDescriptor(value map[string]any) bool {
	if !hasAnyKey(value, "data", "base64") {
		return false
	}
	for _, key := range []string{"media_type", "mediaType", "mime_type", "mimeType"} {
		if mime, ok := value[key].(string); ok {
			lower := strings.ToLower(strings.TrimSpace(mime))
			if strings.HasPrefix(lower, "image/") || strings.HasPrefix(lower, "video/") || strings.HasPrefix(lower, "audio/") || lower == "application/pdf" {
				return true
			}
		}
	}
	return false
}

func isOpaqueStructuredField(key string) bool {
	switch key {
	case "encrypted_content", "fingerprint":
		return true
	default:
		return false
	}
}

func isStructuredMediaField(key string) bool {
	switch key {
	case "image_url", "imageurl", "file_url", "fileurl", "file_id", "fileid", "file_data", "filedata", "base64":
		return true
	default:
		return false
	}
}

func isDirectMediaPayloadField(key string) bool {
	switch key {
	case "image_url", "imageurl", "url", "file_url", "fileurl", "file_id", "fileid",
		"file_data", "filedata", "data", "base64", "source", "media_type", "mediatype",
		"mime_type", "mimetype", "filename":
		return true
	default:
		return false
	}
}

func isLikelyMediaValue(value any) bool {
	switch typed := value.(type) {
	case string:
		return true
	case map[string]any:
		return isImageType(normalizedType(typed["type"])) || hasAnyKey(typed, "url", "image_url", "file_id", "file_data", "data", "base64")
	case []any:
		for _, item := range typed {
			if isLikelyMediaValue(item) {
				return true
			}
		}
	}
	return false
}

func isImageType(typeName string) bool {
	switch typeName {
	case "image", "image_url", "input_image", "output_image", "video", "input_video",
		"input_file", "file", "computer_screenshot", "input_audio", "audio":
		return true
	default:
		return false
	}
}

func isMediaPromptKey(key string) bool {
	normalized := strings.NewReplacer("_", "", "-", "").Replace(strings.ToLower(strings.TrimSpace(key)))
	switch normalized {
	case "prompt", "inputprompt", "textprompt", "description", "query", "lyrics", "negativeprompt",
		"positiveprompt", "gptdescriptionprompt", "prompten", "finalprompt", "finalzhprompt",
		"origprompt", "actualprompt", "imageprompt", "input":
		return true
	default:
		return false
	}
}

func looksLikeMediaPayload(value string) bool {
	trimmed := strings.TrimSpace(value)
	lower := strings.ToLower(trimmed)
	if strings.HasPrefix(lower, "data:image/") || strings.HasPrefix(lower, "data:video/") ||
		strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://") {
		return true
	}
	if len(trimmed) < 256 {
		return false
	}
	for _, r := range trimmed {
		alphaNumeric := r >= 'A' && r <= 'Z' || r >= 'a' && r <= 'z' || r >= '0' && r <= '9'
		if !alphaNumeric && r != '+' && r != '/' && r != '=' {
			return false
		}
	}
	return true
}

func looksLikeEncodedMediaPayload(value string) bool {
	trimmed := strings.TrimSpace(value)
	lower := strings.ToLower(trimmed)
	if strings.HasPrefix(lower, "data:image/") || strings.HasPrefix(lower, "data:video/") ||
		strings.HasPrefix(lower, "data:audio/") || strings.HasPrefix(lower, "data:application/pdf") {
		return true
	}
	if len(trimmed) < 256 {
		return false
	}
	for _, r := range trimmed {
		alphaNumeric := r >= 'A' && r <= 'Z' || r >= 'a' && r <= 'z' || r >= '0' && r <= '9'
		if !alphaNumeric && r != '+' && r != '/' && r != '=' {
			return false
		}
	}
	return true
}
