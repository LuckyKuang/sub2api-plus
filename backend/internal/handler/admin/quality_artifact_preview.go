package admin

import (
	"bytes"
	"regexp"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

var qualityCodeFence = regexp.MustCompile("(?ims)^[ \\t]*```(?:html|svg|xml)?[ \\t]*\\r?\\n(.*?)^[ \\t]*```[ \\t]*\\r?$")

// The stored response includes the model's explanation. Keep original script
// bytes intact, including strings that look like closing HTML tags.
func qualityPreviewDocument(response []byte) []byte {
	for _, match := range qualityCodeFence.FindAllSubmatch(response, -1) {
		if doc := qualityDrawingMarkup(bytes.TrimSpace(match[1]), true); doc != nil {
			return doc
		}
	}
	return qualityDrawingMarkup(bytes.TrimSpace(response), false)
}

func qualityDrawingMarkup(data []byte, fenced bool) []byte {
	tokens := html.NewTokenizer(bytes.NewReader(data))
	offset, doc, svg, svgEnd, depth := 0, -1, -1, -1, 0
	first, last := -1, 0
	for {
		kind := tokens.Next()
		if kind == html.ErrorToken {
			break
		}
		start := offset
		offset += len(tokens.Raw())
		if kind != html.StartTagToken && kind != html.EndTagToken {
			continue
		}
		if first < 0 && kind == html.StartTagToken {
			first = start
		}
		if kind == html.EndTagToken {
			last = offset
		}
		name, _ := tokens.TagName()
		switch atom.Lookup(name) {
		case atom.Html:
			if kind == html.StartTagToken && doc < 0 {
				doc = start
			} else if kind == html.EndTagToken && doc >= 0 {
				if depth != 0 {
					return nil
				}
				return append([]byte("<!doctype html>\n"), data[doc:offset]...)
			}
		case atom.Svg:
			if kind == html.StartTagToken {
				if svg < 0 {
					svg = start
				}
				depth++
			} else if depth > 0 {
				depth--
				if depth == 0 && svgEnd < 0 {
					svgEnd = offset
				}
			}
		}
	}
	if svgEnd < 0 || depth != 0 {
		return nil
	}
	// Keep adjacent styles and scripts used by SVG animations.
	if (first != svg || last != svgEnd) && (fenced || first == 0 || doc >= 0) {
		return append([]byte("<!doctype html>\n"), data[first:last]...)
	}
	return append([]byte(`<!doctype html><style>html,body{overflow:hidden}body{margin:0;min-height:100vh;display:grid;place-items:safe center}svg{display:block}svg:not([width]):not([height]){width:100%}</style>`), data[svg:svgEnd]...)
}

// A sandboxed frame has an opaque origin. Report only its geometry, never
// expose the signed URL or the document to the embedding page.
// Hide document scrollbars inside the sandbox: the frame is sized to the
// reported document size and scaled by the host, so inner scrollbars would only
// flicker or feed back into responsive layouts. The host's stage owns scrolling.
const qualityPreviewScript = `<style>html,body{overflow:hidden!important}</style><script>
addEventListener('load', () => {
  const root = document.documentElement
  const body = document.body
  let width = Math.max(root.scrollWidth, body ? body.scrollWidth : 0)
  let height = Math.max(root.scrollHeight, body ? body.scrollHeight : 0)
  for (const child of document.querySelectorAll('body > *, svg, canvas')) {
    const rect = child.getBoundingClientRect()
    width = Math.max(width, rect.width, rect.right)
    height = Math.max(height, rect.height, rect.bottom)
  }
  parent.postMessage({type:'quality-preview-size', width:Math.ceil(width), height:Math.ceil(height)}, '*')
})
addEventListener('keydown', e => {
  if (e.key === 'Escape' && !e.defaultPrevented) parent.postMessage({type:'quality-preview-close'}, '*')
})
</script>`
