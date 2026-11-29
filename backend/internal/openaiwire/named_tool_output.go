package openaiwire

import (
	"encoding/json"
	"fmt"
	"net/url"
	"strings"

	"github.com/tidwall/gjson"
)

// IsNamedUnpairedFunctionCallOutput recognizes the official Responses context
// output shape, which names its source instead of replying to a tool call.
// Source: openai/codex 6d8f311b00e823052622eac2b463919ad86a666d,
// context-fragments/src/additional_context.rs and protocol/src/models.rs's
// named_unpaired_function_call_output_round_trips_without_call_id contract.
// A malformed or blank call_id remains an ordinary invalid paired output.
func IsNamedUnpairedFunctionCallOutput(item map[string]any) bool {
	typ, _ := item["type"].(string)
	name, _ := item["name"].(string)
	namespace, namespaceExists := item["namespace"]
	namespaceString, namespaceIsString := namespace.(string)
	validNamespace := !namespaceExists || namespace == nil ||
		(namespaceIsString && validOutputName(namespaceString))
	_, textOutput := item["output"].(string)
	_, arrayOutput := item["output"].([]any)
	return isNamedUnpairedOutput(typ, item["call_id"] == nil, name, validNamespace, textOutput || arrayOutput)
}

// IsNamedUnpairedFunctionCallOutputJSON provides the same classification without
// decoding large output bodies. Duplicate discriminator fields are never used
// to bypass pairing validation, regardless of a JSON parser's key preference.
func IsNamedUnpairedFunctionCallOutputJSON(item gjson.Result) bool {
	if !item.IsObject() {
		return false
	}
	var typ, callID, name, namespace, output gjson.Result
	seen, duplicate := uint8(0), false
	item.ForEach(func(key, value gjson.Result) bool {
		var target *gjson.Result
		var bit uint8
		switch key.Str {
		case "type":
			target, bit = &typ, 1
		case "call_id":
			target, bit = &callID, 2
		case "name":
			target, bit = &name, 4
		case "namespace":
			target, bit = &namespace, 8
		case "output":
			target, bit = &output, 16
		default:
			return true
		}
		if seen&bit != 0 {
			duplicate = true
			return false
		}
		seen |= bit
		*target = value
		return true
	})
	if duplicate || typ.Type != gjson.String || name.Type != gjson.String {
		return false
	}
	validNamespace := namespace.Type == gjson.Null ||
		(namespace.Type == gjson.String && validOutputName(namespace.Str))
	return isNamedUnpairedOutput(typ.Str, callID.Type == gjson.Null, name.Str,
		validNamespace, output.Type == gjson.String || output.IsArray())
}

func isNamedUnpairedOutput(typ string, callIDAbsent bool, name string, validNamespace, validOutput bool) bool {
	return typ == "function_call_output" && callIDAbsent && validOutputName(name) && validNamespace && validOutput
}

func validOutputName(name string) bool {
	return name != "" && strings.TrimSpace(name) == name
}

// ConvertNamedContextToUserMessages adapts independent tool context to
// Responses servers that require every function result to reference a call.
// The source body and all other input items remain available for another owner.
func ConvertNamedContextToUserMessages(body []byte) ([]byte, error) {
	input := rawJSONView(body).Get("input")
	if !input.IsArray() {
		return body, nil
	}
	var out []byte
	var conversionErr error
	copyFrom, index := 0, 0
	input.ForEach(func(_, item gjson.Result) bool {
		itemIndex := index
		index++
		if !IsNamedUnpairedFunctionCallOutputJSON(item) {
			return true
		}
		text, ok := namedContextText(item.Get("output"))
		if !ok {
			conversionErr = fmt.Errorf("named additional context at input[%d] must contain only text for this upstream", itemIndex)
			return false
		}
		// A client-supplied name can contain markup or whitespace. Escape it
		// as a label so it cannot change the wrapper's delimiters.
		name := url.PathEscape(item.Get("name").String())
		encodedText, _ := json.Marshal("<external_" + name + ">" + text + "</external_" + name + ">")
		if out == nil {
			out = make([]byte, 0, len(body))
		}
		out = append(out, body[copyFrom:item.Index]...)
		out = append(out, `{"type":"message","role":"user","content":[{"type":"input_text","text":`...)
		out = append(out, encodedText...)
		out = append(out, `}]}`...)
		copyFrom = item.Index + len(item.Raw)
		return true
	})
	if conversionErr != nil {
		return nil, conversionErr
	}
	if out == nil {
		return body, nil
	}
	return append(out, body[copyFrom:]...), nil
}

func namedContextText(output gjson.Result) (string, bool) {
	if output.Type == gjson.String {
		return output.Str, true
	}
	var text strings.Builder
	valid := true
	output.ForEach(func(_, part gjson.Result) bool {
		var typeCount, textCount int
		part.ForEach(func(key, value gjson.Result) bool {
			switch {
			case key.Str == "type" && value.Type == gjson.String && value.Str == "input_text":
				typeCount++
			case key.Str == "text" && value.Type == gjson.String:
				textCount++
				_, _ = text.WriteString(value.Str)
			default:
				valid = false
			}
			return valid
		})
		valid = valid && typeCount == 1 && textCount == 1
		return valid
	})
	return text.String(), valid
}
