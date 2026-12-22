package frontendflavor

import "strings"

const (
	Vue        = "vue"
	React      = "react"
	CookieName = "sub2api_frontend"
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
