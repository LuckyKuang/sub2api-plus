package service

import (
	"fmt"
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
	"regexp"
	"strings"
)

// ccVersionInBillingRe matches the semver part of cc_version (X.Y.Z).
var ccVersionInBillingRe = regexp.MustCompile(`cc_version=\d+\.\d+\.\d+`)

var ccVersionWithFingerprintInBillingRe = regexp.MustCompile(`cc_version=\d+\.\d+\.\d+\.[0-9a-fA-F]{3}\b`)

// ccEntrypointInBillingRe matches the cc_entrypoint declaration value.
var ccEntrypointInBillingRe = regexp.MustCompile(`cc_entrypoint=[A-Za-z0-9_-]+`)

// claudeCLIEntrypointInUARe extracts the entrypoint from "claude-cli/X.Y.Z (external, <entrypoint>, ...)".
var claudeCLIEntrypointInUARe = regexp.MustCompile(`^claude-cli/\d+\.\d+\.\d+\S* \(external, ([A-Za-z0-9_-]+)`)

// extractCLIEntrypoint returns the entrypoint declared by a Claude CLI User-Agent, or "".
func extractCLIEntrypoint(userAgent string) string {
	if m := claudeCLIEntrypointInUARe.FindStringSubmatch(strings.TrimSpace(userAgent)); m != nil {
		return m[1]
	}
	return ""
}

// syncBillingHeaderVersion rewrites cc_version in x-anthropic-billing-header
// system text blocks to match the version extracted from userAgent.
// Recompute any recognized fingerprint suffix because its input includes the version.
// cc_entrypoint likewise follows the entrypoint declared by userAgent, so a client
// such as Claude Desktop (cc_entrypoint=claude-desktop-3p) stays coherent with the
// selected outbound UA ("(external, cli)") instead of contradicting it.
// Only touches system array blocks whose text starts with "x-anthropic-billing-header".
func syncBillingHeaderVersion(body []byte, userAgent string) []byte {
	version := ExtractCLIVersion(userAgent)
	if version == "" {
		return body
	}
	entrypoint := extractCLIEntrypoint(userAgent)

	systemResult := gjson.GetBytes(body, "system")
	if !systemResult.Exists() || !systemResult.IsArray() {
		return body
	}

	replacement := "cc_version=" + version
	idx := 0
	systemResult.ForEach(func(_, item gjson.Result) bool {
		text := item.Get("text")
		if text.Exists() && text.Type == gjson.String &&
			strings.HasPrefix(text.String(), "x-anthropic-billing-header") {
			fingerprintedReplacement := replacement + "." + computeClaudeCodeFingerprint(body, version)
			newText := ccVersionWithFingerprintInBillingRe.ReplaceAllString(text.String(), fingerprintedReplacement)
			newText = ccVersionInBillingRe.ReplaceAllString(newText, replacement)
			if entrypoint != "" {
				newText = ccEntrypointInBillingRe.ReplaceAllString(newText, "cc_entrypoint="+entrypoint)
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
