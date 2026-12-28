package frontendflavor

import "strings"

const (
	Vue   = "vue"
	React = "react"
	// CookieName is versioned so legacy sub2api_frontend=vue preferences do
	// not pin existing browsers to Vue after the React-default cutover.
	CookieName = "sub2api_frontend_v2"
)

// Normalize returns an empty string for unknown values.
func Normalize(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case Vue:
		return Vue
	case React:
		return React
	default:
		return ""
	}
}
