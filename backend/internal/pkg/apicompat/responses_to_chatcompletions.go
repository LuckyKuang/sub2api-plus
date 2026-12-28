package apicompat

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// ---------------------------------------------------------------------------
// Non-streaming: ResponsesResponse → ChatCompletionsResponse
// ---------------------------------------------------------------------------

// ResponsesToChatCompletions converts a Responses API response into a Chat
// Completions response. Text output items are concatenated into
// choices[0].message.content, refusal parts into choices[0].message.refusal;
// function_call items become tool_calls.
// ResponsesToChatCompletions converts without platform knowledge and therefore
// treats any xs_/as_ custom tool call as a server-run search.
func ResponsesToChatCompletions(resp *ResponsesResponse, model string) *ChatCompletionsResponse {
	return responsesToChatCompletions(resp, model, true, ResponsesToChatCompletionsOptions{})
}

// ResponsesToChatCompletionsForUpstream converts a buffered Responses payload
// for a caller that knows the upstream platform: only on xAI is a custom tool
// call with an xs_/as_ call_id a search the server already ran instead of a
// client tool call (see IsServerSideSearchCall).
func ResponsesToChatCompletionsForUpstream(resp *ResponsesResponse, model string, xaiServerSideSearch bool) *ChatCompletionsResponse {
	return responsesToChatCompletions(resp, model, xaiServerSideSearch, ResponsesToChatCompletionsOptions{})
}

// ResponsesToChatCompletionsOptions carries output choices that depend on the caller.
type ResponsesToChatCompletionsOptions struct {
	// AnthropicReasoningDetails adds the signed Anthropic thinking blocks of the
	// response as reasoning_details. Set it only where the request direction
	// replays them, so other paths keep their previous output.
	AnthropicReasoningDetails bool
}

// ResponsesToChatCompletionsWithOptions is ResponsesToChatCompletions with opts applied.
func ResponsesToChatCompletionsWithOptions(resp *ResponsesResponse, model string, opts ResponsesToChatCompletionsOptions) *ChatCompletionsResponse {
	return responsesToChatCompletions(resp, model, true, opts)
}

func responsesToChatCompletions(resp *ResponsesResponse, model string, suppressServerSideSearch bool, opts ResponsesToChatCompletionsOptions) *ChatCompletionsResponse {
	id := resp.ID
	if id == "" {
		id = generateChatCmplID()
	}

	out := &ChatCompletionsResponse{
		ID:          id,
		Object:      "chat.completion",
		Created:     time.Now().Unix(),
		Model:       model,
		ServiceTier: resp.ServiceTier,
	}

	var contentText string
	var refusalText string
	var reasoningText string
	var reasoningJoiner ReasoningJoiner
	var reasoningDetails []ChatReasoningDetail
	var toolCalls []ChatToolCall
	var annotations []ChatAnnotation
	textRuneOffset := 0

	for index, item := range resp.Output {
		switch item.Type {
		case "message":
			for _, part := range item.Content {
				switch {
				case part.Type == "output_text":
					if len(part.Annotations) > 0 {
						for _, ann := range part.Annotations {
							if chatAnn, ok := responsesAnnotationToChat(ann, textRuneOffset); ok {
								annotations = append(annotations, chatAnn)
							}
						}
					}
					if part.Text != "" {
						contentText += part.Text
						textRuneOffset += len([]rune(part.Text))
					}
				case part.Type == "refusal" && part.Refusal != "":
					refusalText += part.Refusal
				}
			}
		case "function_call", "custom_tool_call", "tool_search_call":
			// xAI 服务端搜索调用由 xAI 自行执行，用户从未声明该工具；
			// 转成 Chat Completions 的工具调用会让下游误以为需要回传结果。
			// 其它上游的同一 call_id 只是普通客户端工具调用，必须保留。
			if suppressServerSideSearch && IsServerSideSearchCall(item.Type, item.CallID) {
				continue
			}
			toolCalls = append(toolCalls, ChatToolCall{
				ID:   item.CallID,
				Type: "function",
				Function: ChatFunctionCall{
					Name:      item.Name,
					Arguments: responsesToolCallArguments(&item),
				},
			})
		case "reasoning":
			reasoningText += responsesReasoningText(&reasoningJoiner, index, item)
			if opts.AnthropicReasoningDetails {
				if detail, ok := anthropicThinkingReasoningDetail(item.EncryptedContent, len(reasoningDetails)); ok {
					reasoningDetails = append(reasoningDetails, detail)
				}
			}
		case "web_search_call":
			// silently consumed — results already incorporated into text output
		}
	}

	msg := ChatMessage{Role: "assistant", Refusal: refusalText}
	if len(toolCalls) > 0 {
		msg.ToolCalls = toolCalls
	}
	if len(annotations) > 0 {
		msg.Annotations = annotations
	}
	if contentText != "" {
		raw, _ := json.Marshal(contentText)
		msg.Content = raw
	}
	if reasoningText != "" {
		msg.ReasoningContent = reasoningText
	}
	if len(reasoningDetails) > 0 {
		msg.ReasoningDetails, _ = json.Marshal(reasoningDetails)
	}

	finishReason := responsesStatusToChatFinishReason(resp.Status, resp.IncompleteDetails, toolCalls)

	out.Choices = []ChatChoice{{
		Index:        0,
		Message:      msg,
		FinishReason: finishReason,
	}}

	out.Usage = chatUsageFromResponsesUsage(resp.Usage)

	return out
}

const anthropicReasoningDetailFormat = "anthropic-claude-v1"

// anthropicThinkingReasoningDetail exposes a bridged Anthropic thinking block
// as a reasoning_details entry. The block travels as its opaque envelope: the
// signature covers the thinking text, and a client-visible copy of that text can
// be rewritten on its way out, which would invalidate the signature on replay.
func anthropicThinkingReasoningDetail(encrypted string, index int) (ChatReasoningDetail, bool) {
	if !strings.HasPrefix(encrypted, anthropicThinkingEnvelopePrefix) {
		return ChatReasoningDetail{}, false
	}
	if _, err := decodeAnthropicThinking(encrypted); err != nil {
		return ChatReasoningDetail{}, false
	}
	return ChatReasoningDetail{Type: "reasoning.encrypted", Data: encrypted, Format: anthropicReasoningDetailFormat, Index: index}, true
}

func responsesStatusToChatFinishReason(status string, details *ResponsesIncompleteDetails, toolCalls []ChatToolCall) string {
	switch status {
	case "incomplete":
		if details != nil {
			switch details.Reason {
			case "max_output_tokens":
				return "length"
			case "content_filter":
				return "content_filter"
			}
		}
		return "stop"
	case "completed":
		if len(toolCalls) > 0 {
			return "tool_calls"
		}
		return "stop"
	default:
		return "stop"
	}
}

// ---------------------------------------------------------------------------
// Streaming: ResponsesStreamEvent → []ChatCompletionsChunk (stateful converter)
// ---------------------------------------------------------------------------

// ResponsesEventToChatState tracks state for converting a sequence of Responses
// SSE events into Chat Completions SSE chunks.
type ResponsesEventToChatState struct {
	ID                     string
	Model                  string
	Created                int64
	ServiceTier            string // upstream tier observed on response events; echoed on chunks
	SentRole               bool
	SawToolCall            bool
	SawText                bool
	SawReasoning           bool
	Finalized              bool        // true after finish chunk has been emitted
	NextToolCallIndex      int         // next sequential tool_call index to assign
	OutputIndexToToolIndex map[int]int // Responses output_index → Chat tool_calls index
	ToolNamesSeen          map[int]bool
	ToolArguments          map[int]string
	TextParts              map[responsesOutputPartKey]string
	ReasoningParts         map[responsesOutputPartKey]string
	TextOutput             strings.Builder
	RefusalOutput          strings.Builder
	ReasoningOutput        strings.Builder
	argumentBuffers        map[int]*strings.Builder
	reasoningJoiner        ReasoningJoiner
	IncludeUsage           bool
	Usage                  *ChatUsage

	// XAIServerSideSearch is set by callers whose upstream is xAI. A
	// custom_tool_call that IsServerSideSearchCall then never becomes a tool
	// call, because xAI runs it itself.
	XAIServerSideSearch bool
	// AnthropicReasoningDetails emits signed Anthropic thinking blocks as
	// reasoning_details; see ResponsesToChatCompletionsOptions.
	AnthropicReasoningDetails bool
	NextReasoningIndex        int // next reasoning_details index to assign
}

type responsesOutputPartKey struct {
	OutputIndex int
	PartIndex   int
	PartType    string
}

// NewResponsesEventToChatState returns an initialised stream state.
func NewResponsesEventToChatState() *ResponsesEventToChatState {
	return &ResponsesEventToChatState{
		ID:                     generateChatCmplID(),
		Created:                time.Now().Unix(),
		OutputIndexToToolIndex: make(map[int]int),
		ToolNamesSeen:          make(map[int]bool),
		ToolArguments:          make(map[int]string),
		TextParts:              make(map[responsesOutputPartKey]string),
		ReasoningParts:         make(map[responsesOutputPartKey]string),
	}
}

// ResponsesEventToChatChunks converts a single Responses SSE event into zero
// or more Chat Completions chunks, updating state as it goes.
func ResponsesEventToChatChunks(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	switch evt.Type {
	case "response.created":
		return resToChatHandleCreated(evt, state)
	case "response.output_text.delta", "response.refusal.delta":
		return resToChatHandleTextDelta(evt, state)
	case "response.output_text.done", "response.refusal.done":
		return resToChatHandleTextDone(evt, state)
	case "response.output_text.annotation.added":
		return resToChatHandleTextAnnotationAdded(evt, state)
	case "response.output_item.added":
		if evt.OutputIndex == state.reasoningJoiner.item {
			state.reasoningJoiner.item = -1 // the index now belongs to another item
		}
		return resToChatHandleOutputItemAdded(evt, state)
	case "response.output_item.done":
		return resToChatHandleOutputItemDone(evt, state)
	case "response.content_part.done":
		return resToChatHandleContentPartAggregate(evt, state)
	case "response.function_call_arguments.delta",
		// custom/freeform 工具（如新版 apply_patch）的输入增量与 function_call 参数增量同形，
		// 均按 OutputIndex 累加到对应工具调用。
		"response.custom_tool_call_input.delta", "response.tool_search_call_arguments.delta":
		return resToChatHandleFuncArgsDelta(evt, state)
	case "response.function_call_arguments.done", "response.custom_tool_call_input.done", "response.tool_search_call_arguments.done":
		return resToChatHandleFuncArgsDone(evt, state)
	case "response.reasoning_summary_text.delta",
		// 原始推理文本增量（真实 Codex 客户端消费的 reasoning_text.delta），
		// 与 reasoning summary 一样映射为 reasoning_content。
		"response.reasoning_text.delta":
		return resToChatHandleReasoningDelta(evt, state)
	case "response.reasoning_summary_text.done", "response.reasoning_text.done":
		return resToChatHandleReasoningDone(evt, state)
	// response.done 是 Realtime/WS 与项目透传路径使用的终止别名；
	// 普通 Responses HTTP SSE 的公开终止事件仍以 response.completed 为主。
	case "response.completed", "response.done", "response.incomplete", "response.failed":
		return resToChatHandleCompleted(evt, state)
	default:
		return nil
	}
}

// FinalizeResponsesChatStream emits a final chunk with finish_reason if the
// stream ended without a proper completion event (e.g. upstream disconnect).
// It is idempotent: if a completion event already emitted the finish chunk,
// this returns nil.
func FinalizeResponsesChatStream(state *ResponsesEventToChatState) []ChatCompletionsChunk {
	if state.Finalized {
		return nil
	}
	state.Finalized = true

	finishReason := "stop"
	if state.SawToolCall {
		finishReason = "tool_calls"
	}

	chunks := []ChatCompletionsChunk{makeChatFinishChunk(state, finishReason)}

	if state.IncludeUsage && state.Usage != nil {
		chunks = append(chunks, ChatCompletionsChunk{
			ID:          state.ID,
			Object:      "chat.completion.chunk",
			Created:     state.Created,
			Model:       state.Model,
			ServiceTier: state.ServiceTier,
			Choices:     []ChatChunkChoice{},
			Usage:       state.Usage,
		})
	}

	return chunks
}

// ChatChunkToSSE formats a ChatCompletionsChunk as an SSE data line.
func ChatChunkToSSE(chunk ChatCompletionsChunk) (string, error) {
	data, err := json.Marshal(chunk)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("data: %s\n\n", data), nil
}

// --- internal handlers ---

func resToChatHandleCreated(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	if evt.Response != nil {
		if evt.Response.ID != "" {
			state.ID = evt.Response.ID
		}
		if state.Model == "" && evt.Response.Model != "" {
			state.Model = evt.Response.Model
		}
		if evt.Response.ServiceTier != "" {
			state.ServiceTier = evt.Response.ServiceTier
		}
	}
	// Emit the role chunk.
	if state.SentRole {
		return nil
	}
	state.SentRole = true

	role := "assistant"
	return []ChatCompletionsChunk{makeChatDeltaChunk(state, ChatDelta{Role: role})}
}

func resToChatHandleTextDelta(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	if evt.Delta == "" {
		return nil
	}
	state.SawText = true
	key := responsesOutputPartKey{OutputIndex: evt.OutputIndex, PartIndex: evt.ContentIndex, PartType: responsesTextPartType(evt.Type)}
	state.TextParts[key] += evt.Delta
	return []ChatCompletionsChunk{makeChatDeltaChunk(state, resToChatTextDelta(state, key.PartType, evt.Delta))}
}

func resToChatHandleTextAnnotationAdded(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	if evt == nil || evt.Annotation == nil {
		return nil
	}
	chatAnn, ok := responsesAnnotationToChat(*evt.Annotation, 0)
	if !ok {
		return nil
	}
	return []ChatCompletionsChunk{makeChatDeltaChunk(state, ChatDelta{
		Annotations: []ChatAnnotation{chatAnn},
	})}
}

func responsesAnnotationToChat(ann ResponsesAnnotation, runeOffset int) (ChatAnnotation, bool) {
	if ann.Type != "url_citation" || strings.TrimSpace(ann.URL) == "" {
		return ChatAnnotation{}, false
	}
	startIdx := ann.StartIndex
	endIdx := ann.EndIndex
	if runeOffset > 0 && (startIdx > 0 || endIdx > 0) {
		startIdx += runeOffset
		endIdx += runeOffset
	}
	return ChatAnnotation{
		Type: "url_citation",
		URLCitation: &ChatURLCitation{
			URL:        ann.URL,
			Title:      ann.Title,
			StartIndex: startIdx,
			EndIndex:   endIdx,
		},
	}, true
}

// Keep refusal separate on every delta and aggregate path, while sharing the
// per-part deduplication and aggregate-only timing semantics.
func resToChatTextDelta(state *ResponsesEventToChatState, kind, value string) ChatDelta {
	if kind == "refusal" {
		_, _ = state.RefusalOutput.WriteString(value)
		return ChatDelta{Refusal: &value}
	}
	_, _ = state.TextOutput.WriteString(value)
	return ChatDelta{Content: &value}
}

func resToChatHandleTextDone(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	text := evt.Text
	if text == "" {
		text = evt.Refusal
	}
	if text == "" {
		return nil
	}
	key := responsesOutputPartKey{OutputIndex: evt.OutputIndex, PartIndex: evt.ContentIndex, PartType: responsesTextPartType(evt.Type)}
	suffix, ok := aggregateOutputSuffix(state.TextParts[key], text)
	if !ok || suffix == "" {
		return nil
	}
	state.TextParts[key] = text
	state.SawText = true
	return []ChatCompletionsChunk{makeChatAggregateDeltaChunk(state, resToChatTextDelta(state, key.PartType, suffix))}
}

func resToChatHandleOutputItemAdded(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	// function_call 与 custom_tool_call（custom/freeform 工具）均按工具调用注册，
	// 以便后续 *_input.delta / *_arguments.delta 能映射到正确的工具索引。
	if evt.Item == nil || !isResponsesToolCall(evt.Item.Type) {
		return nil
	}
	if state.XAIServerSideSearch && IsServerSideSearchCall(evt.Item.Type, evt.Item.CallID) {
		return nil
	}

	state.SawToolCall = true
	idx := state.NextToolCallIndex
	state.OutputIndexToToolIndex[evt.OutputIndex] = idx
	state.NextToolCallIndex++
	state.ToolNamesSeen[evt.OutputIndex] = evt.Item.Name != ""

	return []ChatCompletionsChunk{makeChatDeltaChunk(state, ChatDelta{
		ToolCalls: []ChatToolCall{{
			Index: &idx,
			ID:    evt.Item.CallID,
			Type:  "function",
			Function: ChatFunctionCall{
				Name: evt.Item.Name,
			},
		}},
	})}
}

func resToChatHandleOutputItemDone(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	if evt.Item == nil {
		return nil
	}
	chunks := resToChatSupplementOutputItem(evt.Item, evt.OutputIndex, state)
	// A signed Anthropic thinking block is emitted as reasoning_details only
	// once the item is done, because the signature is complete only then.
	if state.AnthropicReasoningDetails && evt.Item.Type == "reasoning" {
		if detail, ok := anthropicThinkingReasoningDetail(evt.Item.EncryptedContent, state.NextReasoningIndex); ok {
			state.NextReasoningIndex++
			if raw, err := json.Marshal([]ChatReasoningDetail{detail}); err == nil {
				if len(chunks) > 0 && len(chunks[len(chunks)-1].Choices) > 0 {
					chunks[len(chunks)-1].Choices[0].Delta.ReasoningDetails = raw
				} else {
					chunks = append(chunks, makeChatDeltaChunk(state, ChatDelta{ReasoningDetails: raw}))
				}
			}
		}
	}
	return chunks
}

func resToChatSupplementOutputItem(item *ResponsesOutput, outputIndex int, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	if item == nil {
		return nil
	}

	switch item.Type {
	case "message":
		var chunks []ChatCompletionsChunk
		for partIndex, part := range item.Content {
			var value string
			switch part.Type {
			case "output_text":
				value = part.Text
			case "refusal":
				value = part.Refusal
			default:
				continue
			}
			key := responsesOutputPartKey{OutputIndex: outputIndex, PartIndex: partIndex, PartType: part.Type}
			suffix, compatible := aggregateOutputSuffix(state.TextParts[key], value)
			if !compatible || suffix == "" {
				continue
			}
			state.TextParts[key] = value
			state.SawText = true
			chunks = append(chunks, makeChatAggregateDeltaChunk(state, resToChatTextDelta(state, key.PartType, suffix)))
		}
		return chunks
	case "reasoning":
		var reasoning strings.Builder
		for summaryIndex, summary := range item.Summary {
			if summary.Type != "summary_text" {
				continue
			}
			key := responsesOutputPartKey{OutputIndex: outputIndex, PartIndex: summaryIndex, PartType: "reasoning_summary"}
			suffix, compatible := aggregateOutputSuffix(state.ReasoningParts[key], summary.Text)
			if !compatible {
				continue
			}
			state.ReasoningParts[key] = summary.Text
			if suffix == "" {
				continue
			}
			_, _ = reasoning.WriteString(state.reasoningJoiner.Join(outputIndex, summaryIndex, suffix))
		}
		if reasoning.Len() == 0 {
			return nil
		}
		state.SawReasoning = true
		value := reasoning.String()
		_, _ = state.ReasoningOutput.WriteString(value)
		return []ChatCompletionsChunk{makeChatAggregateDeltaChunk(state, ChatDelta{ReasoningContent: &value})}
	case "function_call", "custom_tool_call", "tool_search_call":
		if state.XAIServerSideSearch && IsServerSideSearchCall(item.Type, item.CallID) {
			return nil
		}
		return resToChatSupplementToolCall(outputIndex, item, state)
	default:
		return nil
	}
}

func resToChatHandleContentPartAggregate(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	if evt.Part == nil {
		return nil
	}
	var text string
	switch evt.Part.Type {
	case "output_text":
		text = evt.Part.Text
	case "refusal":
		text = evt.Part.Refusal
	}
	if text == "" {
		return nil
	}
	key := responsesOutputPartKey{OutputIndex: evt.OutputIndex, PartIndex: evt.ContentIndex, PartType: evt.Part.Type}
	suffix, ok := aggregateOutputSuffix(state.TextParts[key], text)
	if !ok || suffix == "" {
		return nil
	}
	state.TextParts[key] = text
	state.SawText = true
	return []ChatCompletionsChunk{makeChatAggregateDeltaChunk(state, resToChatTextDelta(state, key.PartType, suffix))}
}

func resToChatHandleFuncArgsDelta(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	if evt.Delta == "" {
		return nil
	}

	idx, ok := state.OutputIndexToToolIndex[evt.OutputIndex]
	if !ok {
		return nil
	}
	state.ToolArguments[evt.OutputIndex] = appendIndexedStreamString(&state.argumentBuffers, evt.OutputIndex, state.ToolArguments[evt.OutputIndex], evt.Delta)

	return []ChatCompletionsChunk{makeChatDeltaChunk(state, ChatDelta{
		ToolCalls: []ChatToolCall{{
			Index: &idx,
			Function: ChatFunctionCall{
				Arguments: evt.Delta,
			},
		}},
	})}
}

func resToChatHandleFuncArgsDone(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	arguments := evt.Arguments
	if arguments == "" {
		arguments = evt.Input
	}
	idx, ok := state.OutputIndexToToolIndex[evt.OutputIndex]
	if !ok {
		if evt.Name == "" && evt.CallID == "" {
			return nil
		}
		// xAI 服务端搜索调用由 xAI 自己执行，用户从未声明该工具；
		// 即使上游只下发了 done 事件，也不能补注册成客户端工具调用。
		if state.XAIServerSideSearch && IsServerSideSearchCall(responsesToolCallTypeForEvent(evt.Type), evt.CallID) {
			return nil
		}
		idx = state.NextToolCallIndex
		state.NextToolCallIndex++
		state.OutputIndexToToolIndex[evt.OutputIndex] = idx
		state.SawToolCall = true
		state.ToolNamesSeen[evt.OutputIndex] = evt.Name != ""
		delta := ChatDelta{ToolCalls: []ChatToolCall{{
			Index: &idx,
			ID:    evt.CallID,
			Type:  "function",
			Function: ChatFunctionCall{
				Name:      evt.Name,
				Arguments: arguments,
			},
		}}}
		state.ToolArguments[evt.OutputIndex] = arguments
		return []ChatCompletionsChunk{makeChatAggregateDeltaChunk(state, delta)}
	}
	suffix, compatible := aggregateOutputSuffix(state.ToolArguments[evt.OutputIndex], arguments)
	name := ""
	if !state.ToolNamesSeen[evt.OutputIndex] && evt.Name != "" {
		name = evt.Name
		state.ToolNamesSeen[evt.OutputIndex] = true
	}
	if (!compatible || suffix == "") && name == "" {
		return nil
	}
	if compatible {
		state.ToolArguments[evt.OutputIndex] = arguments
	}
	return []ChatCompletionsChunk{makeChatAggregateDeltaChunk(state, ChatDelta{
		ToolCalls: []ChatToolCall{{
			Index: &idx,
			Function: ChatFunctionCall{
				Name:      name,
				Arguments: suffix,
			},
		}},
	})}
}

func resToChatHandleReasoningDelta(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	if evt.Delta == "" {
		return nil
	}
	state.SawReasoning = true
	key := responsesOutputPartKey{OutputIndex: evt.OutputIndex, PartIndex: evt.SummaryIndex, PartType: responsesReasoningPartType(evt.Type)}
	state.ReasoningParts[key] += evt.Delta
	reasoning := state.reasoningJoiner.Join(evt.OutputIndex, evt.SummaryIndex, evt.Delta)
	_, _ = state.ReasoningOutput.WriteString(reasoning)
	return []ChatCompletionsChunk{makeChatDeltaChunk(state, ChatDelta{ReasoningContent: &reasoning})}
}

func resToChatHandleReasoningDone(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	if evt.Text == "" {
		return nil
	}
	key := responsesOutputPartKey{OutputIndex: evt.OutputIndex, PartIndex: evt.SummaryIndex, PartType: responsesReasoningPartType(evt.Type)}
	suffix, ok := aggregateOutputSuffix(state.ReasoningParts[key], evt.Text)
	if !ok || suffix == "" {
		return nil
	}
	state.ReasoningParts[key] = evt.Text
	reasoning := state.reasoningJoiner.Join(evt.OutputIndex, evt.SummaryIndex, suffix)
	_, _ = state.ReasoningOutput.WriteString(reasoning)
	state.SawReasoning = true
	return []ChatCompletionsChunk{makeChatAggregateDeltaChunk(state, ChatDelta{ReasoningContent: &reasoning})}
}

func resToChatHandleCompleted(evt *ResponsesStreamEvent, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	finishReason := "stop"
	var chunks []ChatCompletionsChunk

	if evt.Usage != nil {
		state.Usage = chatUsageFromResponsesUsage(evt.Usage)
	}
	if evt.Response != nil {
		chunks = append(chunks, resToChatSupplementOutputItems(evt.Response.Output, 0, state)...)
		if evt.Response.Usage != nil {
			state.Usage = chatUsageFromResponsesUsage(evt.Response.Usage)
		}
		if evt.Response.ServiceTier != "" {
			state.ServiceTier = evt.Response.ServiceTier
		}

		switch evt.Response.Status {
		case "incomplete":
			if evt.Response.IncompleteDetails != nil {
				switch evt.Response.IncompleteDetails.Reason {
				case "max_output_tokens":
					finishReason = "length"
				case "content_filter":
					finishReason = "content_filter"
				}
			}
		case "completed":
			if state.SawToolCall {
				finishReason = "tool_calls"
			}
		}
	} else if state.SawToolCall {
		finishReason = "tool_calls"
	}
	if state.SawToolCall && finishReason == "stop" && (evt.Response == nil || evt.Response.Status == "completed") {
		finishReason = "tool_calls"
	}

	state.Finalized = true
	chunks = append(chunks, makeChatFinishChunk(state, finishReason))

	if state.IncludeUsage && state.Usage != nil {
		chunks = append(chunks, ChatCompletionsChunk{
			ID:          state.ID,
			Object:      "chat.completion.chunk",
			Created:     state.Created,
			Model:       state.Model,
			ServiceTier: state.ServiceTier,
			Choices:     []ChatChunkChoice{},
			Usage:       state.Usage,
		})
	}

	return chunks
}

func resToChatSupplementOutputItems(items []ResponsesOutput, firstOutputIndex int, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	var chunks []ChatCompletionsChunk
	var text strings.Builder
	var refusal strings.Builder
	var reasoning strings.Builder
	var summaryJoiner ReasoningJoiner

	for i := range items {
		item := &items[i]
		switch item.Type {
		case "message":
			for _, part := range item.Content {
				switch part.Type {
				case "output_text":
					_, _ = text.WriteString(part.Text)
				case "refusal":
					_, _ = refusal.WriteString(part.Refusal)
				}
			}
		case "reasoning":
			for summaryIndex, summary := range item.Summary {
				if summary.Type == "summary_text" {
					_, _ = reasoning.WriteString(summaryJoiner.Join(firstOutputIndex+i, summaryIndex, summary.Text))
				}
			}
		case "function_call", "custom_tool_call", "tool_search_call":
			if state.XAIServerSideSearch && IsServerSideSearchCall(item.Type, item.CallID) {
				continue
			}
			chunks = append(chunks, resToChatSupplementToolCall(firstOutputIndex+i, item, state)...)
		}
	}

	reasoningSuffix, reasoningCompatible := aggregateOutputSuffix(state.ReasoningOutput.String(), reasoning.String())
	if reasoningCompatible && reasoningSuffix != "" {
		state.SawReasoning = true
		_, _ = state.ReasoningOutput.WriteString(reasoningSuffix)
		value := reasoningSuffix
		chunks = append([]ChatCompletionsChunk{makeChatAggregateDeltaChunk(state, ChatDelta{ReasoningContent: &value})}, chunks...)
	}
	textSuffix, textCompatible := aggregateOutputSuffix(state.TextOutput.String(), text.String())
	if textCompatible && textSuffix != "" {
		state.SawText = true
		_, _ = state.TextOutput.WriteString(textSuffix)
		value := textSuffix
		insertAt := 0
		if reasoningCompatible && reasoningSuffix != "" {
			insertAt = 1
		}
		chunks = append(chunks, ChatCompletionsChunk{})
		copy(chunks[insertAt+1:], chunks[insertAt:])
		chunks[insertAt] = makeChatAggregateDeltaChunk(state, ChatDelta{Content: &value})
	}
	if suffix, compatible := aggregateOutputSuffix(state.RefusalOutput.String(), refusal.String()); compatible && suffix != "" {
		state.SawText = true
		chunks = append(chunks, makeChatAggregateDeltaChunk(state, resToChatTextDelta(state, "refusal", suffix)))
	}
	return chunks
}

func resToChatSupplementToolCall(outputIndex int, item *ResponsesOutput, state *ResponsesEventToChatState) []ChatCompletionsChunk {
	arguments := responsesToolCallArguments(item)
	idx, exists := state.OutputIndexToToolIndex[outputIndex]
	if exists {
		suffix, compatible := aggregateOutputSuffix(state.ToolArguments[outputIndex], arguments)
		name := ""
		if !state.ToolNamesSeen[outputIndex] && item.Name != "" {
			name = item.Name
			state.ToolNamesSeen[outputIndex] = true
		}
		if (!compatible || suffix == "") && name == "" {
			return nil
		}
		if compatible {
			state.ToolArguments[outputIndex] = arguments
		}
		return []ChatCompletionsChunk{makeChatAggregateDeltaChunk(state, ChatDelta{
			ToolCalls: []ChatToolCall{{
				Index: &idx,
				Function: ChatFunctionCall{
					Name:      name,
					Arguments: suffix,
				},
			}},
		})}
	}

	idx = state.NextToolCallIndex
	state.NextToolCallIndex++
	state.OutputIndexToToolIndex[outputIndex] = idx
	state.SawToolCall = true
	state.ToolNamesSeen[outputIndex] = item.Name != ""
	state.ToolArguments[outputIndex] = arguments
	return []ChatCompletionsChunk{makeChatAggregateDeltaChunk(state, ChatDelta{
		ToolCalls: []ChatToolCall{{
			Index: &idx,
			ID:    item.CallID,
			Type:  "function",
			Function: ChatFunctionCall{
				Name:      item.Name,
				Arguments: arguments,
			},
		}},
	})}
}

func aggregateOutputSuffix(emitted, aggregate string) (string, bool) {
	if aggregate == "" {
		return "", true
	}
	if !strings.HasPrefix(aggregate, emitted) {
		return "", false
	}
	return strings.TrimPrefix(aggregate, emitted), true
}

func responsesTextPartType(eventType string) string {
	if strings.Contains(eventType, "refusal") {
		return "refusal"
	}
	return "output_text"
}

func responsesReasoningPartType(eventType string) string {
	if strings.Contains(eventType, "reasoning_summary") {
		return "reasoning_summary"
	}
	return "reasoning_text"
}

func isResponsesToolCall(kind string) bool {
	return kind == "function_call" || kind == "custom_tool_call" || kind == "tool_search_call"
}

func responsesToolCallArguments(item *ResponsesOutput) string {
	if item == nil {
		return ""
	}
	if item.Type == "custom_tool_call" {
		return item.Input
	}
	return item.Arguments
}

func chatUsageFromResponsesUsage(u *ResponsesUsage) *ChatUsage {
	if u == nil {
		return nil
	}
	usage := &ChatUsage{
		PromptTokens:     u.InputTokens,
		CompletionTokens: u.OutputTokens,
		TotalTokens:      u.InputTokens + u.OutputTokens,
	}
	usage.PromptTokensDetails = promptDetailsFromResponses(u.InputTokensDetails)
	if u.CacheCreationInputTokens > 0 {
		if usage.PromptTokensDetails == nil {
			usage.PromptTokensDetails = &ChatTokenDetails{}
		}
		if usage.PromptTokensDetails.CacheWriteTokens == 0 && usage.PromptTokensDetails.CacheCreationTokens == 0 {
			usage.PromptTokensDetails.CacheCreationTokens = u.CacheCreationInputTokens
		}
	}
	usage.CompletionTokensDetails = completionDetailsFromResponses(u.OutputTokensDetails)
	return usage
}

// promptDetailsFromResponses maps Responses-API input_tokens_details into a
// Chat-Completions prompt_tokens_details. Returns nil when nothing would be
// emitted, so upstreams that do not break down prompt usage stay clean.
func promptDetailsFromResponses(src *ResponsesInputTokensDetails) *ChatTokenDetails {
	if src == nil {
		return nil
	}
	if src.CachedTokens == 0 && src.AudioTokens == 0 && src.CacheCreationTokens == 0 && src.CacheWriteTokens == 0 && len(src.CacheWriteTokensDetails) == 0 {
		return nil
	}
	return &ChatTokenDetails{
		CachedTokens:            src.CachedTokens,
		AudioTokens:             src.AudioTokens,
		CacheCreationTokens:     src.CacheCreationTokens,
		CacheWriteTokens:        src.CacheWriteTokens,
		CacheWriteTokensDetails: src.CacheWriteTokensDetails,
	}
}

// completionDetailsFromResponses maps Responses-API output_tokens_details
// into a Chat-Completions completion_tokens_details. Mirrors the OpenAI
// official CompletionUsage schema: reasoning_tokens, audio_tokens, and
// the predicted-outputs accepted/rejected counts. Returns nil when nothing
// would be emitted so non-reasoning, non-audio responses stay clean.
func completionDetailsFromResponses(src *ResponsesOutputTokensDetails) *ChatTokenDetails {
	if src == nil {
		return nil
	}
	if src.ReasoningTokens == 0 && src.AudioTokens == 0 &&
		src.AcceptedPredictionTokens == 0 && src.RejectedPredictionTokens == 0 {
		return nil
	}
	return &ChatTokenDetails{
		ReasoningTokens:          src.ReasoningTokens,
		AudioTokens:              src.AudioTokens,
		AcceptedPredictionTokens: src.AcceptedPredictionTokens,
		RejectedPredictionTokens: src.RejectedPredictionTokens,
	}
}

func makeChatDeltaChunk(state *ResponsesEventToChatState, delta ChatDelta) ChatCompletionsChunk {
	return ChatCompletionsChunk{
		ID:          state.ID,
		Object:      "chat.completion.chunk",
		Created:     state.Created,
		Model:       state.Model,
		ServiceTier: state.ServiceTier,
		Choices: []ChatChunkChoice{{
			Index:        0,
			Delta:        delta,
			FinishReason: nil,
		}},
	}
}

func makeChatAggregateDeltaChunk(state *ResponsesEventToChatState, delta ChatDelta) ChatCompletionsChunk {
	chunk := makeChatDeltaChunk(state, delta)
	chunk.AggregateOutput = true
	return chunk
}

func makeChatFinishChunk(state *ResponsesEventToChatState, finishReason string) ChatCompletionsChunk {
	empty := ""
	return ChatCompletionsChunk{
		ID:          state.ID,
		Object:      "chat.completion.chunk",
		Created:     state.Created,
		Model:       state.Model,
		ServiceTier: state.ServiceTier,
		Choices: []ChatChunkChoice{{
			Index:        0,
			Delta:        ChatDelta{Content: &empty},
			FinishReason: &finishReason,
		}},
	}
}

// generateChatCmplID returns a "chatcmpl-" prefixed random hex ID.
func generateChatCmplID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return "chatcmpl-" + hex.EncodeToString(b)
}

// ---------------------------------------------------------------------------
// BufferedResponseAccumulator: accumulates SSE delta events for non-streaming
// paths where the terminal event may have empty output.
// ---------------------------------------------------------------------------

type bufferedFuncCall struct {
	Type                  string
	CallID                string
	Name                  string
	Namespace             string
	EncryptedFunctionArgs json.RawMessage
	EncryptedContent      string
	Args                  strings.Builder
	// ServerSideSearch marks a custom_tool_call the xAI server ran itself; it
	// is rebuilt as that item, never as a client function_call.
	ServerSideSearch bool
}

// BufferedResponseAccumulator collects content from Responses SSE delta events
// so that non-streaming handlers can reconstruct output when the terminal event
// (response.completed / response.done) carries an empty output array.
type BufferedResponseAccumulator struct {
	text                 strings.Builder
	refusal              strings.Builder
	reasoning            strings.Builder
	funcCalls            []bufferedFuncCall
	outputIndexToFuncIdx map[int]int
	textParts            map[responsesOutputPartKey]string
	reasoningParts       map[responsesOutputPartKey]string

	// XAIServerSideSearch is set by callers whose upstream is xAI. A
	// custom_tool_call that IsServerSideSearchCall is then rebuilt as that item
	// instead of as a client function_call.
	XAIServerSideSearch bool
}

// NewBufferedResponseAccumulator returns an initialised accumulator.
func NewBufferedResponseAccumulator() *BufferedResponseAccumulator {
	return &BufferedResponseAccumulator{
		outputIndexToFuncIdx: make(map[int]int),
		textParts:            make(map[responsesOutputPartKey]string),
		reasoningParts:       make(map[responsesOutputPartKey]string),
	}
}

// ProcessEvent inspects a single Responses SSE event and accumulates any
// content it carries. Only delta events that contribute to the final output
// are handled; all other event types are silently ignored.
func (a *BufferedResponseAccumulator) ProcessEvent(event *ResponsesStreamEvent) {
	if a == nil || event == nil {
		return
	}
	switch event.Type {
	case "response.output_text.delta", "response.refusal.delta":
		if event.Delta != "" {
			key := responsesOutputPartKey{OutputIndex: event.OutputIndex, PartIndex: event.ContentIndex, PartType: responsesTextPartType(event.Type)}
			a.appendTextDelta(key, event.Delta)
		}
	case "response.output_text.done", "response.refusal.done":
		value := event.Text
		if value == "" {
			value = event.Refusal
		}
		key := responsesOutputPartKey{OutputIndex: event.OutputIndex, PartIndex: event.ContentIndex, PartType: responsesTextPartType(event.Type)}
		a.appendTextAggregate(key, value)
	case "response.content_part.added", "response.content_part.done":
		a.processContentPart(event)
	case "response.reasoning_summary_part.added", "response.reasoning_summary_part.done":
		a.processReasoningPart(event)
	case "response.output_item.added":
		a.processOutputItem(event)
	case "response.output_item.done":
		a.processOutputItem(event)
	case "response.function_call_arguments.delta", "response.custom_tool_call_input.delta", "response.tool_search_call_arguments.delta":
		if event.Delta != "" {
			if idx, ok := a.outputIndexToFuncIdx[event.OutputIndex]; ok && idx >= 0 && idx < len(a.funcCalls) {
				_, _ = a.funcCalls[idx].Args.WriteString(event.Delta)
			}
		}
	case "response.function_call_arguments.done", "response.custom_tool_call_input.done", "response.tool_search_call_arguments.done":
		arguments := event.Arguments
		if arguments == "" {
			arguments = event.Input
		}
		kind := responsesToolCallTypeForEvent(event.Type)
		idx, ok := a.outputIndexToFuncIdx[event.OutputIndex]
		if !ok && (event.Name != "" || event.CallID != "") {
			idx = a.ensureFuncCall(event.OutputIndex, kind, event.CallID, event.Name, "", nil)
			ok = idx >= 0
		}
		if ok && idx >= 0 && idx < len(a.funcCalls) {
			a.mergeFuncCallMetadata(idx, kind, event.CallID, event.Name, "", nil)
			a.appendFuncCallAggregate(idx, arguments)
		}
	case "response.reasoning_summary_text.delta", "response.reasoning_text.delta":
		if event.Delta != "" {
			key := responsesOutputPartKey{OutputIndex: event.OutputIndex, PartIndex: event.SummaryIndex, PartType: responsesReasoningPartType(event.Type)}
			a.appendReasoningDelta(key, event.Delta)
		}
	case "response.reasoning_summary_text.done", "response.reasoning_text.done":
		key := responsesOutputPartKey{OutputIndex: event.OutputIndex, PartIndex: event.SummaryIndex, PartType: responsesReasoningPartType(event.Type)}
		a.appendReasoningAggregate(key, event.Text)
	}
}

func (a *BufferedResponseAccumulator) appendTextDelta(key responsesOutputPartKey, value string) {
	if value == "" {
		return
	}
	a.textParts[key] += value
	if key.PartType == "refusal" {
		_, _ = a.refusal.WriteString(value)
		return
	}
	_, _ = a.text.WriteString(value)
}

func (a *BufferedResponseAccumulator) appendTextAggregate(key responsesOutputPartKey, value string) {
	if key.PartType == "refusal" {
		appendBufferedAggregate(&a.refusal, a.textParts, key, value)
		return
	}
	appendBufferedAggregate(&a.text, a.textParts, key, value)
}

func (a *BufferedResponseAccumulator) appendReasoningDelta(key responsesOutputPartKey, value string) {
	if value == "" {
		return
	}
	a.reasoningParts[key] += value
	_, _ = a.reasoning.WriteString(value)
}

func (a *BufferedResponseAccumulator) appendReasoningAggregate(key responsesOutputPartKey, value string) {
	appendBufferedAggregate(&a.reasoning, a.reasoningParts, key, value)
}

func appendBufferedAggregate(
	output *strings.Builder,
	parts map[responsesOutputPartKey]string,
	key responsesOutputPartKey,
	aggregate string,
) {
	if output == nil || parts == nil || aggregate == "" {
		return
	}
	suffix, compatible := aggregateOutputSuffix(parts[key], aggregate)
	if !compatible {
		return
	}
	parts[key] = aggregate
	if suffix != "" {
		_, _ = output.WriteString(suffix)
	}
}

func (a *BufferedResponseAccumulator) processContentPart(event *ResponsesStreamEvent) {
	if event == nil || event.Part == nil {
		return
	}
	key := responsesOutputPartKey{OutputIndex: event.OutputIndex, PartIndex: event.ContentIndex, PartType: event.Part.Type}
	switch event.Part.Type {
	case "output_text":
		a.appendTextAggregate(key, event.Part.Text)
	case "refusal":
		a.appendTextAggregate(key, event.Part.Refusal)
	}
}

func (a *BufferedResponseAccumulator) processReasoningPart(event *ResponsesStreamEvent) {
	if event == nil || event.Part == nil || event.Part.Type != "summary_text" {
		return
	}
	key := responsesOutputPartKey{OutputIndex: event.OutputIndex, PartIndex: event.SummaryIndex, PartType: "reasoning_summary"}
	a.appendReasoningAggregate(key, event.Part.Text)
}

func (a *BufferedResponseAccumulator) processOutputItem(event *ResponsesStreamEvent) {
	if event == nil || event.Item == nil {
		return
	}
	item := event.Item
	switch item.Type {
	case "message":
		for index := range item.Content {
			part := &item.Content[index]
			key := responsesOutputPartKey{OutputIndex: event.OutputIndex, PartIndex: index, PartType: part.Type}
			switch part.Type {
			case "output_text":
				a.appendTextAggregate(key, part.Text)
			case "refusal":
				a.appendTextAggregate(key, part.Refusal)
			}
		}
	case "reasoning":
		for index := range item.Summary {
			part := &item.Summary[index]
			if part.Type == "summary_text" {
				key := responsesOutputPartKey{OutputIndex: event.OutputIndex, PartIndex: index, PartType: "reasoning_summary"}
				a.appendReasoningAggregate(key, part.Text)
			}
		}
	case "function_call", "custom_tool_call", "tool_search_call":
		idx := a.ensureFuncCall(event.OutputIndex, item.Type, item.CallID, item.Name, item.Namespace, item.EncryptedFunctionArgs)
		if idx >= 0 {
			a.applyFuncCallIdentity(idx, item.Type, item.CallID, item.EncryptedContent)
			a.appendFuncCallAggregate(idx, responsesToolCallArguments(item))
		}
	}
}

func (a *BufferedResponseAccumulator) ensureFuncCall(outputIndex int, kind, callID, name, namespace string, encrypted json.RawMessage) int {
	if idx, ok := a.outputIndexToFuncIdx[outputIndex]; ok {
		a.mergeFuncCallMetadata(idx, kind, callID, name, namespace, encrypted)
		return idx
	}
	idx := len(a.funcCalls)
	a.outputIndexToFuncIdx[outputIndex] = idx
	a.funcCalls = append(a.funcCalls, bufferedFuncCall{
		Type:                  kind,
		CallID:                callID,
		Name:                  name,
		Namespace:             namespace,
		EncryptedFunctionArgs: encrypted,
		ServerSideSearch:      a.XAIServerSideSearch && IsServerSideSearchCall(kind, callID),
	})
	return idx
}

// applyFuncCallIdentity records the fields that only the terminal item carries
// and refreshes the xAI server-side search classification once the item type
// and call ID are known.
func (a *BufferedResponseAccumulator) applyFuncCallIdentity(idx int, kind, callID, encryptedContent string) {
	if idx < 0 || idx >= len(a.funcCalls) {
		return
	}
	call := &a.funcCalls[idx]
	if encryptedContent != "" {
		call.EncryptedContent = encryptedContent
	}
	if a.XAIServerSideSearch {
		call.ServerSideSearch = IsServerSideSearchCall(kind, callID)
	}
}

func (a *BufferedResponseAccumulator) mergeFuncCallMetadata(idx int, kind, callID, name, namespace string, encrypted json.RawMessage) {
	if idx < 0 || idx >= len(a.funcCalls) {
		return
	}
	call := &a.funcCalls[idx]
	if call.Type == "" && kind != "" {
		call.Type = kind
	}
	if call.CallID == "" && callID != "" {
		call.CallID = callID
	}
	if call.Name == "" && name != "" {
		call.Name = name
	}
	if call.Namespace == "" && namespace != "" {
		call.Namespace = namespace
	}
	if len(call.EncryptedFunctionArgs) == 0 && len(encrypted) > 0 {
		call.EncryptedFunctionArgs = encrypted
	}
}

func (a *BufferedResponseAccumulator) appendFuncCallAggregate(idx int, aggregate string) {
	if idx < 0 || idx >= len(a.funcCalls) || aggregate == "" {
		return
	}
	call := &a.funcCalls[idx]
	suffix, compatible := aggregateOutputSuffix(call.Args.String(), aggregate)
	if compatible && suffix != "" {
		_, _ = call.Args.WriteString(suffix)
	}
}

func responsesToolCallTypeForEvent(eventType string) string {
	switch {
	case strings.Contains(eventType, "custom_tool_call"):
		return "custom_tool_call"
	case strings.Contains(eventType, "tool_search_call"):
		return "tool_search_call"
	default:
		return "function_call"
	}
}

// HasContent reports whether any content has been accumulated.
func (a *BufferedResponseAccumulator) HasContent() bool {
	return a.text.Len() > 0 || a.refusal.Len() > 0 || len(a.funcCalls) > 0 || a.reasoning.Len() > 0
}

// BuildOutput constructs a []ResponsesOutput from the accumulated delta
// content. The order matches what ResponsesToChatCompletions expects:
// reasoning → message → function_calls.
func (a *BufferedResponseAccumulator) BuildOutput() []ResponsesOutput {
	var out []ResponsesOutput

	if a.reasoning.Len() > 0 {
		out = append(out, ResponsesOutput{
			Type: "reasoning",
			Summary: []ResponsesSummary{{
				Type: "summary_text",
				Text: a.reasoning.String(),
			}},
		})
	}

	if a.text.Len() > 0 || a.refusal.Len() > 0 {
		var content []ResponsesContentPart
		if a.text.Len() > 0 {
			content = append(content, ResponsesContentPart{Type: "output_text", Text: a.text.String()})
		}
		if a.refusal.Len() > 0 {
			content = append(content, ResponsesContentPart{Type: "refusal", Refusal: a.refusal.String()})
		}
		out = append(out, ResponsesOutput{
			Type:    "message",
			Role:    "assistant",
			Content: content,
		})
	}

	for i := range a.funcCalls {
		kind := a.funcCalls[i].Type
		if !isResponsesToolCall(kind) {
			kind = "function_call"
		}
		if a.funcCalls[i].ServerSideSearch {
			// The xAI server ran this search itself; rebuilding it as a client
			// function_call would hand the caller a tool call it never issued.
			out = append(out, ResponsesOutput{
				Type:   "custom_tool_call",
				CallID: a.funcCalls[i].CallID,
				Name:   a.funcCalls[i].Name,
				Input:  a.funcCalls[i].Args.String(),
			})
			continue
		}
		item := ResponsesOutput{
			Type:                  kind,
			CallID:                a.funcCalls[i].CallID,
			Name:                  a.funcCalls[i].Name,
			Namespace:             a.funcCalls[i].Namespace,
			EncryptedFunctionArgs: a.funcCalls[i].EncryptedFunctionArgs,
			EncryptedContent:      a.funcCalls[i].EncryptedContent,
		}
		if kind == "custom_tool_call" {
			item.Input = a.funcCalls[i].Args.String()
		} else {
			item.Arguments = a.funcCalls[i].Args.String()
		}
		out = append(out, item)
	}

	return out
}

// SupplementResponseOutput restores empty terminal output and missing tool inputs
// from already observed events while preserving populated terminal fields.
func (a *BufferedResponseAccumulator) SupplementResponseOutput(resp *ResponsesResponse) {
	if resp == nil {
		return
	}
	if len(resp.Output) == 0 {
		if a.HasContent() {
			resp.Output = a.BuildOutput()
		}
		return
	}

	// The terminal event can carry a non-empty output array whose message has
	// no usable text. Trusting it as-is silently drops the text that already
	// streamed: the client gets an empty reply while usage still bills the
	// terminal output_tokens. Refill it from the accumulated deltas; non-empty
	// terminal text stays authoritative.
	if a.text.Len() > 0 && !responsesOutputHasText(resp.Output) {
		if !fillResponsesOutputText(resp.Output, a.text.String()) {
			resp.Output = append(resp.Output, ResponsesOutput{
				Type: "message",
				Role: "assistant",
				Content: []ResponsesContentPart{{
					Type: "output_text",
					Text: a.text.String(),
				}},
			})
		}
	}
	if a.refusal.Len() > 0 {
		hasRefusal := false
		messageIndex := -1
		for i, item := range resp.Output {
			if item.Type != "message" {
				continue
			}
			if messageIndex < 0 {
				messageIndex = i
			}
			for _, part := range item.Content {
				if part.Type == "refusal" && strings.TrimSpace(part.Refusal) != "" {
					hasRefusal = true
				}
			}
		}
		if !hasRefusal {
			part := ResponsesContentPart{Type: "refusal", Refusal: a.refusal.String()}
			if messageIndex < 0 {
				resp.Output = append(resp.Output, ResponsesOutput{Type: "message", Role: "assistant", Content: []ResponsesContentPart{part}})
			} else {
				resp.Output[messageIndex].Content = append(resp.Output[messageIndex].Content, part)
			}
		}
	}

	for outputIndex := range resp.Output {
		item := &resp.Output[outputIndex]
		if !isResponsesToolCall(item.Type) || responsesToolCallArguments(item) != "" {
			continue
		}
		for funcIndex := range a.funcCalls {
			call := &a.funcCalls[funcIndex]
			matchesCallID := item.CallID != "" && item.CallID == call.CallID
			mappedFuncIndex, hasOutputIndex := a.outputIndexToFuncIdx[outputIndex]
			if (item.CallID != "" && !matchesCallID) || (item.CallID == "" && (!hasOutputIndex || mappedFuncIndex != funcIndex)) {
				continue
			}
			if call.Args.Len() > 0 {
				if item.Type == "custom_tool_call" {
					item.Input = call.Args.String()
				} else {
					item.Arguments = call.Args.String()
				}
			}
			break
		}
	}
}

// responsesOutputHasText reports whether the terminal output already carries
// usable message text. Whitespace-only text does not count.
func responsesOutputHasText(output []ResponsesOutput) bool {
	for i := range output {
		if output[i].Type != "message" {
			continue
		}
		for _, part := range output[i].Content {
			if part.Type == "output_text" && strings.TrimSpace(part.Text) != "" {
				return true
			}
		}
	}
	return false
}

// fillResponsesOutputText writes text into the first empty output_text part of
// the first message item, adding an output_text part when that message has
// none. It returns false when the output holds no message item, leaving the
// caller to append one.
func fillResponsesOutputText(output []ResponsesOutput, text string) bool {
	for i := range output {
		if output[i].Type != "message" {
			continue
		}
		for j := range output[i].Content {
			if output[i].Content[j].Type != "output_text" {
				continue
			}
			if strings.TrimSpace(output[i].Content[j].Text) == "" {
				output[i].Content[j].Text = text
				return true
			}
		}
		output[i].Content = append(output[i].Content, ResponsesContentPart{
			Type: "output_text",
			Text: text,
		})
		return true
	}
	return false
}
