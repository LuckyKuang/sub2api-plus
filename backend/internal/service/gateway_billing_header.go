package service

import (
	"fmt"
	"regexp"
	"strings"

	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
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
	if version == "" {
		return body
	}

	systemResult := gjson.GetBytes(body, "system")
	if !systemResult.Exists() || !systemResult.IsArray() {
		return body
	}

	replacement := "cc_version=" + version
	entrypoint := claudeCLIEntrypointInUARe.FindStringSubmatch(userAgent)
	// The fingerprint depends only on the original messages and version, so it
	// is the same for every billing block. Compute it lazily, at most once.
	fingerprintedReplacement := ""
	idx := 0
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
				if updated, err := sjson.SetBytes(body, fmt.Sprintf("system.%d.text", idx), newText); err == nil {
					body = updated
				}
			}
		}
		idx++
		return true
	})

	return body
}
