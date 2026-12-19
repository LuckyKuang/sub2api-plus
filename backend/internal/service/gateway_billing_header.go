package service

import (
	"regexp"
	"strings"

	"github.com/tidwall/gjson"
)

// ccVersionInBillingRe matches the semver part of cc_version (X.Y.Z).
var ccVersionInBillingRe = regexp.MustCompile(`cc_version=\d+\.\d+\.\d+`)

var ccVersionWithFingerprintInBillingRe = regexp.MustCompile(`cc_version=\d+\.\d+\.\d+\.[0-9a-fA-F]{3}\b`)

var claudeCLIEntrypointInUARe = regexp.MustCompile(`(?i)^claude-cli/\d+\.\d+\.\d+ +\(external *, *([a-z0-9_-]+) *(?:,[^()\r\n]+)?\)`)

const claudeBillingHeaderFieldPrefix = claudeCodeBillingHeaderPrefix + ":"

// Match a complete field, including its delimiter, to preserve adjacent fields.
var ccEntrypointInBillingRe = regexp.MustCompile(`(^` + claudeBillingHeaderFieldPrefix + `[ \t]*|;[ \t]*)cc_entrypoint=[^;\r\n]*`)

// syncClaudeBillingIdentity aligns cc_version and any existing cc_entrypoint
// in billing attribution blocks with the selected User-Agent. A recognized
// fingerprint suffix is recomputed because its input includes the version.
func syncClaudeBillingIdentity(body []byte, userAgent string) []byte {
	version := ExtractCLIVersion(userAgent)
	if version == "" || len(body) == 0 {
		return body
	}

	systemResult := parseRawJSONView(body).Get("system")
	if !systemResult.IsArray() {
		return body
	}

	replacement := "cc_version=" + version
	entrypoint := claudeCLIEntrypointInUARe.FindStringSubmatch(userAgent)
	// The fingerprint depends only on the original messages and version, so it
	// is the same for every billing block. Compute it lazily, at most once.
	fingerprintedReplacement := ""
	var edits []jsonSpanEdit
	systemResult.ForEach(func(_, item gjson.Result) bool {
		text := item.Get("text")
		if text.Type == gjson.String && strings.HasPrefix(text.String(), claudeBillingHeaderFieldPrefix) &&
			item.Get("type").String() == "text" {
			if fingerprintedReplacement == "" {
				fingerprintedReplacement = replacement + "." + computeClaudeCodeFingerprint(body, version)
			}
			newText := ccVersionWithFingerprintInBillingRe.ReplaceAllString(text.String(), fingerprintedReplacement)
			newText = ccVersionInBillingRe.ReplaceAllString(newText, replacement)
			if entrypoint != nil {
				newText = ccEntrypointInBillingRe.ReplaceAllString(newText, "${1}cc_entrypoint="+entrypoint[1])
			}
			if newText != text.String() {
				if edit, ok := newJSONSpanEdit(text, string(appendSJSONString(nil, newText))); ok {
					edits = append(edits, edit)
				}
			}
		}
		return true
	})
	if out, ok := applyJSONSpanEdits(body, edits); ok {
		return out
	}
	return body
}
