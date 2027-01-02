//go:build embed

package web

import (
	"io/fs"
	"strings"
	"testing"
)

func TestReactProductionBundleContract(t *testing.T) {
	index, err := fs.ReadFile(frontendFS, "dist/index.html")
	if err != nil {
		t.Fatalf("read embedded index: %v", err)
	}
	for _, required := range []string{`<div id="app"></div>`, `/assets/`, `</head>`} {
		if !strings.Contains(string(index), required) {
			t.Errorf("React index missing %q", required)
		}
	}
	for _, forbidden := range []string{`/__frontend/`} {
		if strings.Contains(string(index), forbidden) {
			t.Errorf("React index still contains legacy namespace %q", forbidden)
		}
	}
	for _, legacy := range []string{"dist/vue", "dist/react"} {
		if _, err := fs.Stat(frontendFS, legacy); err == nil {
			t.Errorf("embedded frontend still contains legacy variant directory %q", legacy)
		}
	}

	var scripts int
	err = fs.WalkDir(frontendFS, "dist/assets", func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() || !strings.HasSuffix(path, ".js") {
			return nil
		}
		scripts++
		body, readErr := fs.ReadFile(frontendFS, path)
		if readErr != nil {
			return readErr
		}
		for _, forbidden := range []string{"__VUE_PROD_DEVTOOLS__", "createPinia", "vue-router", "vue-i18n"} {
			if strings.Contains(string(body), forbidden) {
				t.Errorf("React production asset %s contains Vue runtime signature %q", path, forbidden)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walk embedded assets: %v", err)
	}
	if scripts == 0 {
		t.Fatal("React production bundle has no JavaScript assets")
	}
}
