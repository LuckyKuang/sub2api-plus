//go:build embed

package web

import (
	"io/fs"
	"strings"
	"testing"
)

func TestReactProductionBundleContract(t *testing.T) {
	index, err := fs.ReadFile(frontendFS, "dist/react/index.html")
	if err != nil {
		t.Fatalf("read embedded index: %v", err)
	}
	for _, required := range []string{`<div id="app"></div>`, `/__frontend/react/`, `</head>`} {
		if !strings.Contains(string(index), required) {
			t.Errorf("React index missing %q", required)
		}
	}

	var scripts int
	err = fs.WalkDir(frontendFS, "dist/react/assets", func(path string, entry fs.DirEntry, walkErr error) error {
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
