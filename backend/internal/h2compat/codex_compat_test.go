//go:build unit

package http2

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"golang.org/x/net/http2/hpack"
)

// codexBaselinePath is the captured preface of the official Codex CLI client.
// The fork must reproduce it exactly; the file is the single source of truth
// for the expected SETTINGS sequence and connection window.
const codexBaselinePath = "../pkg/tlsfingerprint/testdata/codex-0.174.0-tls-baseline.json"

type codexBaseline struct {
	Version string `json:"version"`
	HTTP2   struct {
		Preface   string `json:"preface"`
		Settings  []struct {
			ID    uint16 `json:"id"`
			Value uint32 `json:"value"`
		} `json:"settings"`
		SettingsOrder []uint16 `json:"settings_order"`
		WindowUpdate  uint32   `json:"window_update"`
		HeadersFrame  struct {
			BlockPrefixHex string `json:"block_prefix_hex"`
		} `json:"headers_frame"`
	} `json:"http2"`
}

func loadCodexBaseline(t *testing.T) codexBaseline {
	t.Helper()
	raw, err := os.ReadFile(codexBaselinePath)
	if err != nil {
		t.Fatalf("read baseline: %v", err)
	}
	var b codexBaseline
	if err := json.Unmarshal(raw, &b); err != nil {
		t.Fatalf("parse baseline: %v", err)
	}
	if b.Version == "" || len(b.HTTP2.Settings) == 0 {
		t.Fatalf("baseline %s is missing the http2 preface", codexBaselinePath)
	}
	return b
}

// startCodexClientConn wires the fork's ClientConn to an in-memory peer so the
// raw client preface can be asserted frame by frame.
func startCodexClientConn(t *testing.T) (*ClientConn, *Framer, *bufio.Reader, net.Conn) {
	t.Helper()
	clientSide, serverSide := net.Pipe()
	tr := &Transport{}
	type dialResult struct {
		cc  *ClientConn
		err error
	}
	done := make(chan dialResult, 1)
	go func() {
		cc, err := tr.NewClientConn(clientSide)
		done <- dialResult{cc: cc, err: err}
	}()

	br := bufio.NewReader(serverSide)
	preface := make([]byte, len(clientPreface))
	if _, err := io.ReadFull(br, preface); err != nil {
		t.Fatalf("read client preface: %v", err)
	}
	if string(preface) != string(clientPreface) {
		t.Fatalf("client preface = %q, want %q", preface, clientPreface)
	}
	fr := NewFramer(serverSide, br)
	res := <-done
	if res.err != nil {
		t.Fatalf("NewClientConn: %v", res.err)
	}
	t.Cleanup(func() {
		res.cc.Close()
		serverSide.Close()
	})
	return res.cc, fr, br, serverSide
}

func TestCodexClientRoundTripAgainstServer(t *testing.T) {
	clientSide, serverSide := net.Pipe()
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("method = %s, want POST", r.Method)
		}
		if r.URL.Path != "/backend-api/codex/responses" {
			t.Errorf("path = %s", r.URL.Path)
		}
		body, _ := io.ReadAll(r.Body)
		w.Header().Set("content-type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"echo":` + string(body) + `}`))
	})
	server := &Server{}
	go func() {
		defer serverSide.Close()
		server.ServeConn(serverSide, &ServeConnOpts{Handler: handler})
	}()

	tr := &Transport{}
	cc, err := tr.NewClientConn(clientSide)
	if err != nil {
		t.Fatalf("NewClientConn: %v", err)
	}
	defer cc.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://chatgpt.com/backend-api/codex/responses", strings.NewReader("1"))
	if err != nil {
		t.Fatalf("build request: %v", err)
	}
	// Canonical header names must be lower-cased on the HTTP/2 wire.
	req.Header.Set("Content-Type", "application/json")
	resp, err := cc.RoundTrip(req)
	if err != nil {
		t.Fatalf("round trip: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	if string(body) != `{"echo":1}` {
		t.Fatalf("body = %q, want %q", body, `{"echo":1}`)
	}
}

func TestCodexClientPrefaceMatchesBaseline(t *testing.T) {
	baseline := loadCodexBaseline(t)
	_, fr, _, _ := startCodexClientConn(t)

	first, err := fr.ReadFrame()
	if err != nil {
		t.Fatalf("read first frame: %v", err)
	}
	settingsFrame, ok := first.(*SettingsFrame)
	if !ok {
		t.Fatalf("first frame = %T (%v), want SETTINGS", first, first)
	}
	var got []Setting
	settingsFrame.ForeachSetting(func(s Setting) error {
		got = append(got, s)
		return nil
	})
	if len(got) != len(baseline.HTTP2.Settings) {
		t.Fatalf("SETTINGS count = %d, want %d (%v)", len(got), len(baseline.HTTP2.Settings), got)
	}
	for i, want := range baseline.HTTP2.Settings {
		if got[i].ID != SettingID(want.ID) || got[i].Val != want.Value {
			t.Fatalf("SETTINGS[%d] = {%d,%d}, want {%d,%d}", i, got[i].ID, got[i].Val, want.ID, want.Value)
		}
		if order := baseline.HTTP2.SettingsOrder[i]; order != want.ID {
			t.Fatalf("baseline settings_order[%d] = %d, settings[%d].id = %d", i, order, i, want.ID)
		}
	}

	second, err := fr.ReadFrame()
	if err != nil {
		t.Fatalf("read second frame: %v", err)
	}
	windowFrame, ok := second.(*WindowUpdateFrame)
	if !ok {
		t.Fatalf("second frame = %T (%v), want WINDOW_UPDATE", second, second)
	}
	if windowFrame.Header().StreamID != 0 {
		t.Fatalf("WINDOW_UPDATE stream = %d, want connection level 0", windowFrame.Header().StreamID)
	}
	if windowFrame.Increment != baseline.HTTP2.WindowUpdate {
		t.Fatalf("WINDOW_UPDATE increment = %d, want %d", windowFrame.Increment, baseline.HTTP2.WindowUpdate)
	}
}

func TestCodexClientPseudoHeaderOrderMatchesBaseline(t *testing.T) {
	baseline := loadCodexBaseline(t)
	cc, fr, _, _ := startCodexClientConn(t)
	fr.ReadMetaHeaders = hpack.NewDecoder(4096, nil)

	// Drain the client's own preface frames before answering.
	if _, err := fr.ReadFrame(); err != nil {
		t.Fatalf("read settings: %v", err)
	}
	if _, err := fr.ReadFrame(); err != nil {
		t.Fatalf("read window update: %v", err)
	}

	// Answer with an empty server SETTINGS so the client may open a stream.
	// The Framer writes directly to the pipe; the client read loop drains it.
	if err := fr.WriteSettings(); err != nil {
		t.Fatalf("write server settings: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://chatgpt.com/backend-api/codex/responses", strings.NewReader(`{"input":[]}`))
	if err != nil {
		t.Fatalf("build request: %v", err)
	}
	req.Header.Set("content-type", "application/json")
	req.Header.Set("user-agent", "codex_cli_rs/0.174.0")

	go func() {
		// The peer never sends a response; the client is closed by cleanup.
		_, _ = cc.RoundTrip(req)
	}()

	deadline := time.Now().Add(5 * time.Second)
	for {
		if time.Now().After(deadline) {
			t.Fatal("timed out waiting for HEADERS frame")
		}
		frame, err := fr.ReadFrame()
		if err != nil {
			t.Fatalf("read frame: %v", err)
		}
		meta, ok := frame.(*MetaHeadersFrame)
		if !ok {
			continue
		}
		var names []string
		for _, field := range meta.Fields {
			names = append(names, field.Name)
		}
		if len(names) < 4 {
			t.Fatalf("HEADERS carries %d fields, want at least 4: %v", len(names), names)
		}
		want := []string{":method", ":scheme", ":authority", ":path"}
		for i, name := range want {
			if names[i] != name {
				t.Fatalf("pseudo-header order = %v, want prefix %v (baseline block prefix %s)",
					names[:4], want, baseline.HTTP2.HeadersFrame.BlockPrefixHex)
			}
		}
		if got := names[0]; got != ":method" {
			t.Fatalf("first pseudo-header = %q, want :method", got)
		}
		if meta.Fields[0].Value != http.MethodPost {
			t.Fatalf(":method = %q, want %q", meta.Fields[0].Value, http.MethodPost)
		}
		if meta.Fields[1].Value != "https" {
			t.Fatalf(":scheme = %q, want https", meta.Fields[1].Value)
		}
		if meta.Fields[2].Value != "chatgpt.com" {
			t.Fatalf(":authority = %q, want chatgpt.com", meta.Fields[2].Value)
		}
		if meta.Fields[3].Value != "/backend-api/codex/responses" {
			t.Fatalf(":path = %q, want /backend-api/codex/responses", meta.Fields[3].Value)
		}
		return
	}
}
