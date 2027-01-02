//go:build unit

package admin

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/gin-gonic/gin"
)

func TestQualityArtifactSignature_ScopedAndStable(t *testing.T) {
	handler := NewQualityInspectionHandler(nil, nil, nil, nil, nil, "test-secret")
	first := handler.signArtifact(1, 100)
	if first == "" {
		t.Fatal("signature must not be empty")
	}
	if first != handler.signArtifact(1, 100) {
		t.Fatal("signature must be deterministic for the same input")
	}
	if first == handler.signArtifact(1, 101) {
		t.Fatal("signature must bind expiry")
	}
	if first == handler.signArtifact(2, 100) {
		t.Fatal("signature must bind result id")
	}
	other := NewQualityInspectionHandler(nil, nil, nil, nil, nil, "another-secret")
	if other.signArtifact(1, 100) == first {
		t.Fatal("different secrets must not produce the same signature")
	}
}

func TestQualityArtifactSignature_EmptySecretFallsBack(t *testing.T) {
	handler := NewQualityInspectionHandler(nil, nil, nil, nil, nil, "")
	first := handler.signArtifact(7, 200)
	if first == "" {
		t.Fatal("fallback key must still sign")
	}
	if first != handler.signArtifact(7, 200) {
		t.Fatal("fallback signing must stay deterministic within one process")
	}
}

func TestQualityQuestionsToView_SerializesSnakeCaseBuiltinQuestions(t *testing.T) {
	views := qualityQuestionsToView(service.BuiltinQualityQuestions())
	if len(views) == 0 {
		t.Fatal("builtin questions must not be empty")
	}
	raw, err := json.Marshal(views)
	if err != nil {
		t.Fatalf("marshal question views: %v", err)
	}
	var decoded []map[string]any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("unmarshal question views: %v", err)
	}
	for i, item := range decoded {
		for _, key := range []string{"id", "title", "kind", "prompt", "rounds", "enabled"} {
			if _, ok := item[key]; !ok {
				t.Fatalf("question[%d] missing snake_case key %q: %v", i, key, item)
			}
		}
		if title, _ := item["title"].(string); title == "" {
			t.Fatalf("question[%d] title must not be empty", i)
		}
		if prompt, _ := item["prompt"].(string); prompt == "" {
			t.Fatalf("question[%d] prompt must not be empty", i)
		}
	}
}

func TestQualityPreviewDocument(t *testing.T) {
	// Historical answers can surround markup with prose. Preserve animation
	// scripts and nested graphics, reject missing/truncated drawings, and never
	// overwrite the answer when preparing the signed response.
	const page = `<HTML lang="zh"><body><svg><svg></svg></svg><script>const text = "</html>"</script></body></HTML>`
	const svg = `<svg viewBox="0 0 640 480"><animate /></svg>`
	for _, test := range []struct{ name, input, want string }{
		{"plain", "<!DOCTYPE html>" + page, page},
		{"prose", "说明\n" + page + "\n说明", page},
		{"fenced", "说明\r\n```html\r\n" + page + "\r\n```\r\n说明", page},
		{"svg", "说明" + svg + "说明", svg},
		{"svg fence", "```svg\n" + svg + "\n```", svg},
		{"siblings", "```html\n" + svg + "<script>play()</script>\n```", svg + "<script>play()</script>"},
		{"styles", "<style>svg{color:red}</style>" + svg, "<style>svg{color:red}</style>" + svg},
		{"empty", "", ""},
		{"text", "use an <svg> tag", ""},
		{"truncated", "<html><svg><svg></svg></html>", ""},
	} {
		t.Run(test.name, func(t *testing.T) {
			data := []byte(test.input)
			doc := qualityPreviewDocument(data)
			if test.want == "" {
				if doc != nil {
					t.Fatalf("unexpected preview %q", doc)
				}
				return
			}
			if !strings.HasSuffix(string(doc), test.want) || strings.Contains(string(doc), "说明") || strings.Contains(string(doc), "```") {
				t.Fatalf("wrong preview %q", doc)
			}
			_ = append(doc, qualityPreviewScript...)
			if string(data) != test.input {
				t.Fatal("preview modified original answer")
			}
		})
	}
}

type previewRepository struct {
	service.QualityInspectionRepository
}

func (previewRepository) GetResult(context.Context, int64) (*service.QualityResult, error) {
	return &service.QualityResult{Kind: service.QualityKindDrawing, ArtifactKey: "drawing"}, nil
}

type previewStorage struct {
	service.ImageStorage
	data string
}

func (s *previewStorage) Open(context.Context, string) (*service.ImageStorageObject, error) {
	return &service.ImageStorageObject{Body: io.NopCloser(strings.NewReader(s.data))}, nil
}

func TestQualityArtifactPreviewResponse(t *testing.T) {
	// Signed historical reads work with writes disabled. Only valid markup
	// may return an executable preview, and it must stay sandboxed.
	storage := &previewStorage{data: "Explanation\n```html\n<html><body><svg></svg></body></html>\n```"}
	store := service.NewQualityArtifactStore(func() (*service.ImageResultUploader, bool) {
		return service.NewImageResultUploader(storage, "", false, 0, nil), false
	})
	h := NewQualityInspectionHandler(nil, nil, previewRepository{}, store, nil, "test-secret")
	expires := time.Now().Add(time.Minute).Unix()
	get := func() *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Params = gin.Params{{Key: "id", Value: "7"}}
		c.Request = httptest.NewRequest("GET", fmt.Sprintf("/?exp=%d&token=%s", expires, h.signArtifact(7, expires)), nil)
		h.Artifact(c)
		c.Writer.WriteHeaderNow()
		return w
	}
	w := get()
	if w.Code != 200 || strings.Contains(w.Body.String(), "Explanation") || !strings.Contains(w.Body.String(), "quality-preview-size") || !strings.Contains(w.Body.String(), "html,body{overflow:hidden!important}") {
		t.Fatalf("unexpected preview %d %q", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Header().Get("Content-Security-Policy"), "sandbox allow-scripts; default-src 'none'") || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("missing preview headers: %v", w.Header())
	}
	storage.data = "No drawing here"
	if w = get(); w.Code != 422 || w.Body.Len() != 0 {
		t.Fatalf("expected empty 422, got %d %q", w.Code, w.Body.String())
	}
}
