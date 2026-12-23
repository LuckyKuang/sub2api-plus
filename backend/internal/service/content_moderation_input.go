package service

import (
	"log/slog"
	"strings"

	"github.com/LuckyKuang/sub2api-plus/internal/auditcontent"
)

func ExtractContentModerationText(protocol string, body []byte) string {
	return ExtractContentModerationInput(protocol, body).Text
}

// extractContentModerationKeywordText is the keyword-scan view of the canonical
// extraction. Plus routes both moderation engines through the single
// auditcontent extraction contract (AGENTS.md security-audit boundary), so the
// keyword scan deliberately reuses ExtractContentModerationText instead of the
// official filterReminders variant, which has no analogue in the Plus
// extractor. It exists so upstream call sites keep compiling without
// reintroducing a second extraction path.
func extractContentModerationKeywordText(protocol string, body []byte) string {
	return ExtractContentModerationText(protocol, body)
}

func ExtractContentModerationInput(protocol string, body []byte) ContentModerationInput {
	input, _, _, _ := extractContentModerationInput(protocol, body)
	return input
}

func extractContentModerationInput(protocol string, body []byte) (ContentModerationInput, bool, []auditcontent.IncompleteReason, error) {
	document, err := auditcontent.Extract(protocol, body)
	if err != nil {
		return ContentModerationInput{}, false, nil, err
	}
	var parts []string
	for _, segment := range document.Segments {
		if !isModerationDirectUser(protocol, segment.Role, segment.Source, segment.Current) {
			continue
		}
		if text := moderationUserText(segment.Text); text != "" {
			parts = append(parts, text)
		}
	}

	images := make([]string, 0, len(document.Images))
	for _, image := range document.Images {
		if isModerationDirectUser(protocol, image.Role, image.Source, image.Current) {
			images = append(images, image.URL)
		}
	}
	out := ContentModerationInput{
		Text:   normalizeContentModerationText(strings.Join(parts, "\n")),
		Images: normalizeModerationImages(images),
	}
	out.Normalize()
	if document.Incomplete {
		return out, true, auditcontent.SanitizeIncompleteReasons(document.IncompleteReasons), nil
	}
	return out, !out.IsEmpty(), nil, nil
}

func isModerationDirectUser(protocol, role string, source auditcontent.Source, current bool) bool {
	if !current {
		return false
	}
	switch source {
	case auditcontent.SourceMessage, auditcontent.SourceSearchQuery, auditcontent.SourceEmbeddingInput, auditcontent.SourceMediaPrompt:
	default:
		return false
	}
	role = strings.ToLower(strings.TrimSpace(role))
	switch protocol {
	case ContentModerationProtocolOpenAIResponses, ContentModerationProtocolOpenAILive, ContentModerationProtocolGemini:
		return role == "user" || role == ""
	default:
		return role == "user"
	}
}

func moderationUserText(text string) string {
	return strings.TrimSpace(text)
}

func normalizeModerationImages(images []string) []string {
	out := make([]string, 0, len(images))
	seen := make(map[string]struct{}, len(images))
	for _, image := range images {
		image = strings.TrimSpace(image)
		if image == "" {
			continue
		}
		if _, ok := seen[image]; ok {
			continue
		}
		seen[image] = struct{}{}
		out = append(out, image)
	}
	return out
}

func limitContentModerationImages(images []string) []string {
	if len(images) <= maxContentModerationInputImages {
		return images
	}
	slog.Warn("content_moderation.images_truncated",
		"image_count", len(images),
		"kept", maxContentModerationInputImages)
	return images[:maxContentModerationInputImages]
}

func normalizeContentModerationText(text string) string {
	return strings.Join(strings.Fields(strings.TrimSpace(text)), " ")
}

// InferContentModerationProtocol maps an inbound gateway endpoint (and optional
// request body fallback) to the corresponding content moderation protocol.
func InferContentModerationProtocol(inboundEndpoint string, body []byte) string {
	ep := strings.ToLower(strings.TrimSpace(inboundEndpoint))
	switch {
	case strings.Contains(ep, "/messages"):
		return ContentModerationProtocolAnthropicMessages
	case strings.Contains(ep, "/chat/completions"):
		return ContentModerationProtocolOpenAIChat
	case strings.Contains(ep, "/images"):
		return ContentModerationProtocolOpenAIImages
	case strings.Contains(ep, "/responses"):
		return ContentModerationProtocolOpenAIResponses
	case strings.Contains(ep, ":generatecontent"), strings.Contains(ep, ":streamgeneratecontent"):
		return ContentModerationProtocolGemini
	}
	root := openAIRequestPayloadView(body)
	if root.Exists() && root.IsObject() {
		if root.Get("input").Exists() {
			return ContentModerationProtocolOpenAIResponses
		}
		if root.Get("messages").Exists() {
			if root.Get("system").Exists() || root.Get("metadata.user_id").Exists() {
				return ContentModerationProtocolAnthropicMessages
			}
			return ContentModerationProtocolOpenAIChat
		}
		if root.Get("contents").Exists() {
			return ContentModerationProtocolGemini
		}
		if root.Get("prompt").Exists() {
			return ContentModerationProtocolOpenAIImages
		}
	}
	return ContentModerationProtocolOpenAIResponses
}

// ExtractPostModerationAuditText extracts human-readable audit evidence from a
// request body AFTER an upstream safety/cyber/safeguard hit. Plus routes this
// evidence through the single canonical auditcontent extraction contract: only
// recognized current user prompts and current tool outputs are returned, while
// unknown items, unsupported sibling fields and incomplete structures remain
// pass-through (empty evidence) and can never block or create an audit failure.
func ExtractPostModerationAuditText(protocol string, body []byte) string {
	if len(body) == 0 {
		return ""
	}
	if strings.TrimSpace(protocol) == "" {
		protocol = InferContentModerationProtocol("", body)
	}
	document, err := auditcontent.Extract(protocol, body)
	if err != nil {
		return ""
	}
	var userParts, toolParts []string
	for _, segment := range document.Segments {
		if !segment.Current {
			continue
		}
		text := cleanPostAuditMultilineText(segment.Text)
		if text == "" {
			continue
		}
		switch segment.Source {
		case auditcontent.SourceMessage, auditcontent.SourceMediaPrompt,
			auditcontent.SourceSearchQuery, auditcontent.SourceEmbeddingInput,
			auditcontent.SourcePromptVariable:
			if isModerationDirectUser(protocol, segment.Role, segment.Source, segment.Current) {
				userParts = append(userParts, text)
			}
		case auditcontent.SourceToolOutput:
			toolParts = append(toolParts, text)
		}
	}
	latestUserText := cleanPostAuditMultilineText(strings.Join(userParts, "\n"))
	trailingToolText := cleanPostAuditMultilineText(strings.Join(toolParts, "\n"))
	switch {
	case latestUserText != "" && trailingToolText != "":
		const userBudget = 2600
		const toolBudget = 1200
		return trimRunes(latestUserText, userBudget) + "\n\n[Tool Output]\n" + trimRunes(trailingToolText, toolBudget)
	case latestUserText != "":
		return latestUserText
	case trailingToolText != "":
		return "[Tool Output]\n" + trailingToolText
	default:
		return ""
	}
}

func cleanPostAuditMultilineText(text string) string {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	text = strings.ReplaceAll(text, "\r", "\n")
	lines := strings.Split(text, "\n")
	out := make([]string, 0, len(lines))
	emptyRun := 0
	for _, line := range lines {
		trimmedRight := strings.TrimRight(line, " \t")
		if strings.TrimSpace(trimmedRight) == "" {
			emptyRun++
			if emptyRun <= 1 && len(out) > 0 {
				out = append(out, "")
			}
			continue
		}
		emptyRun = 0
		out = append(out, trimmedRight)
	}
	return strings.TrimSpace(strings.Join(out, "\n"))
}
