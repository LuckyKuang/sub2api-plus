package tlsfingerprint

// IsCodexCLIProfile reports whether p is the built-in compatibility profile
// captured from the official Codex CLI client. The profile is used by callers
// that need to select transport behavior tied to the official client: the
// compatibility profile speaks HTTP/2 with a captured client preface.
func IsCodexCLIProfile(p *Profile) bool {
	return p != nil && p.Name == CodexCLIProfileName
}
