//go:build unit || !integration

package apicompat

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestChatToResponsesBufferedRefusal(t *testing.T) {
	for _, tc := range []struct {
		name, refusal, finish, text string
		status, reason              string
	}{
		{"refusal and filter", "declined", "content_filter", "", "incomplete", "content_filter"},
		{"refusal with stop", "declined", "stop", "", "completed", ""},
		{"filter without text", "", "content_filter", "", "incomplete", "content_filter"},
		{"filter with text", "", "content_filter", "partial", "incomplete", "content_filter"},
		{"ordinary empty", "", "stop", "", "completed", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := ChatCompletionsResponseToResponses(&ChatCompletionsResponse{Choices: []ChatChoice{{
				Message: ChatMessage{Role: "assistant", Refusal: tc.refusal, Content: json.RawMessage(tc.text)}, FinishReason: tc.finish,
			}}}, "model", nil, nil, false, nil)
			require.Equal(t, tc.status, got.Status)
			if tc.reason == "" {
				require.Nil(t, got.IncompleteDetails)
			} else {
				require.NotNil(t, got.IncompleteDetails)
				require.Equal(t, tc.reason, got.IncompleteDetails.Reason)
			}
			if tc.refusal != "" {
				require.Equal(t, []ResponsesContentPart{{Type: "refusal", Refusal: tc.refusal}}, got.Output[0].Content)
			}
			for _, item := range got.Output {
				if tc.text == "" {
					for _, part := range item.Content {
						require.False(t, part.Type == "output_text" && part.Text != "")
					}
				}
			}
		})
	}
}

func TestChatToResponsesRefusalDoesNotPromoteReasoning(t *testing.T) {
	got := ChatCompletionsResponseToResponses(&ChatCompletionsResponse{Choices: []ChatChoice{{
		Message:      ChatMessage{Role: "assistant", ReasoningContent: "private reasoning", Refusal: "no"},
		FinishReason: "content_filter",
	}}}, "model", nil, nil, false, nil)
	require.Len(t, got.Output, 2)
	require.Equal(t, "reasoning", got.Output[0].Type)
	require.Equal(t, []ResponsesContentPart{{Type: "refusal", Refusal: "no"}}, got.Output[1].Content)
}

func TestChatToResponsesStreamRefusalWireSequence(t *testing.T) {
	state := NewChatCompletionsToResponsesStreamState("model")
	first, rest, stop := "The request ", "was declined.", "content_filter"
	events := ChatCompletionsChunkToResponsesEvents(&ChatCompletionsChunk{Choices: []ChatChunkChoice{{Delta: ChatDelta{Refusal: &first}}}}, state)
	events = append(events, ChatCompletionsChunkToResponsesEvents(&ChatCompletionsChunk{Choices: []ChatChunkChoice{{Delta: ChatDelta{Refusal: &rest}, FinishReason: &stop}}}, state)...)
	events = append(events, FinalizeChatCompletionsResponsesStream(state)...)

	wantTypes := []string{"response.created", "response.output_item.added", "response.content_part.added", "response.refusal.delta", "response.refusal.delta", "response.refusal.done", "response.content_part.done", "response.output_item.done", "response.incomplete"}
	require.Len(t, events, len(wantTypes))
	for i, event := range events {
		require.Equal(t, wantTypes[i], event.Type)
		require.Equal(t, i, event.SequenceNumber)
		wire, err := json.Marshal(event)
		require.NoError(t, err)
		switch event.Type {
		case "response.refusal.delta":
			require.Contains(t, string(wire), `"content_index":0`)
			require.Contains(t, string(wire), `"output_index":0`)
		case "response.refusal.done":
			require.Contains(t, string(wire), `"refusal":"The request was declined."`)
		}
	}
	terminal := events[len(events)-1]
	require.Equal(t, "content_filter", terminal.Response.IncompleteDetails.Reason)
	require.Len(t, terminal.Response.Output, 1)
	require.Equal(t, []ResponsesContentPart{{Type: "refusal", Refusal: first + rest}}, terminal.Response.Output[0].Content)
	require.Empty(t, FinalizeChatCompletionsResponsesStream(state), "finalization is idempotent")
}

func TestChatToResponsesStreamTerminalOutputPreservesRefusalToolOrder(t *testing.T) {
	state := NewChatCompletionsToResponsesStreamState("model")
	toolIndex := 0
	events := ChatCompletionsChunkToResponsesEvents(&ChatCompletionsChunk{Choices: []ChatChunkChoice{{Delta: ChatDelta{ToolCalls: []ChatToolCall{{
		Index: &toolIndex, ID: "call_1", Type: "function", Function: ChatFunctionCall{Name: "lookup", Arguments: `{}`},
	}}}}}}, state)
	refusal, stop := "declined", "stop"
	events = append(events, ChatCompletionsChunkToResponsesEvents(&ChatCompletionsChunk{Choices: []ChatChunkChoice{{
		Delta: ChatDelta{Refusal: &refusal}, FinishReason: &stop,
	}}}, state)...)
	events = append(events, FinalizeChatCompletionsResponsesStream(state)...)

	var addedTypes []string
	for _, event := range events {
		if event.Type == "response.output_item.added" {
			addedTypes = append(addedTypes, event.Item.Type)
		}
	}
	require.Equal(t, []string{"function_call", "message"}, addedTypes)
	terminal := events[len(events)-1]
	require.Equal(t, "response.completed", terminal.Type)
	require.Len(t, terminal.Response.Output, 2)
	require.Equal(t, "function_call", terminal.Response.Output[0].Type)
	require.Equal(t, []ResponsesContentPart{{Type: "refusal", Refusal: refusal}}, terminal.Response.Output[1].Content)
}

func TestChatToResponsesStreamContentFilterSuppressesReasoningFallback(t *testing.T) {
	state := NewChatCompletionsToResponsesStreamState("model")
	reasoning, stop := "private reasoning", "content_filter"
	events := ChatCompletionsChunkToResponsesEvents(&ChatCompletionsChunk{Choices: []ChatChunkChoice{{Delta: ChatDelta{ReasoningContent: &reasoning}, FinishReason: &stop}}}, state)
	events = append(events, FinalizeChatCompletionsResponsesStream(state)...)
	for _, event := range events {
		require.NotEqual(t, "response.output_text.delta", event.Type)
	}
	terminal := events[len(events)-1]
	require.Equal(t, "response.incomplete", terminal.Type)
	for _, item := range terminal.Response.Output {
		require.NotEqual(t, "message", item.Type, "reasoning must not become a substitute answer")
		for _, part := range item.Content {
			require.NotEqual(t, "output_text", part.Type)
		}
	}
}
