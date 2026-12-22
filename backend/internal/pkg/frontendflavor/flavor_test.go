//go:build unit

package frontendflavor

import "testing"

func TestNormalize(t *testing.T) {
	for input, want := range map[string]string{
		"vue": Vue, " Vue ": Vue, "react": React, "REACT": React,
		"": "", "default": "", "svelte": "",
	} {
		if got := Normalize(input); got != want {
			t.Errorf("Normalize(%q) = %q, want %q", input, got, want)
		}
	}
}
