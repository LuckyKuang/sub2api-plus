//go:build unit

package http2

import (
	"bufio"
	"context"
	"encoding/hex"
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

type headerOrderBaseline struct {
	HeadersFrameSamples []struct {
		BlockHex string `json:"block_hex"`
	} `json:"headers_frame_samples"`
}

func loadCapturedHeaderOrder(t *testing.T) []string {
	t.Helper()
	raw, err := os.ReadFile("../pkg/tlsfingerprint/testdata/codex-0.174.0-tls-baseline.json")
	if err != nil {
		t.Fatalf("read baseline: %v", err)
	}
	var parsed headerOrderBaseline
	if err := json.Unmarshal(raw, &parsed); err != nil {
		t.Fatalf("parse baseline: %v", err)
	}
	if len(parsed.HeadersFrameSamples) == 0 {
		t.Fatalf("baseline carries no captured headers frame")
	}
	// The client also performs a models GET on the same connection; the Responses
	// POST is the block that carries the full header set.
	var richest []string
	for _, sample := range parsed.HeadersFrameSamples {
		block, err := hex.DecodeString(sample.BlockHex)
		if err != nil {
			t.Fatalf("decode block: %v", err)
		}
		fields, err := hpack.NewDecoder(4096, nil).DecodeFull(block)
		if err != nil {
			t.Fatalf("hpack decode: %v", err)
		}
		if len(fields) == 0 || fields[0].Name != ":method" || fields[0].Value != "POST" {
			continue
		}
		if len(fields) <= len(richest) {
			continue
		}
		names := make([]string, 0, len(fields))
		for _, field := range fields {
			names = append(names, field.Name)
		}
		richest = names
	}
	if len(richest) == 0 {
		t.Fatalf("baseline carries no captured Responses POST request")
	}
	return richest
}

// emitRequestHeaderOrder sends one request through the fork and returns the
// header names the peer received, in wire order.
func emitRequestHeaderOrder(t *testing.T, tr *Transport, req *http.Request) []string {
	t.Helper()
	clientSide, serverSide := net.Pipe()
	t.Cleanup(func() { serverSide.Close() })

	dialed := make(chan dialOutcome, 1)
	go func() {
		cc, err := tr.NewClientConn(clientSide)
		dialed <- dialOutcome{cc: cc, err: err}
	}()

	br := newMetaFrameReader(t, serverSide)
	// Client preface: the 24-byte magic, then SETTINGS and WINDOW_UPDATE.
	if _, err := br.readFrame(); err != nil {
		t.Fatalf("read settings: %v", err)
	}
	if _, err := br.readFrame(); err != nil {
		t.Fatalf("read window update: %v", err)
	}
	if _, err := serverSide.Write(emptySettingsFrame); err != nil {
		t.Fatalf("write settings: %v", err)
	}
	result := <-dialed
	if result.err != nil {
		t.Fatalf("NewClientConn: %v", result.err)
	}
	t.Cleanup(func() { result.cc.Close() })

	roundTripErr := make(chan error, 1)
	go func() {
		resp, err := result.cc.RoundTrip(req)
		if resp != nil {
			resp.Body.Close()
		}
		roundTripErr <- err
	}()

	type headersResult struct {
		names []string
		err   error
	}
	out := make(chan headersResult, 1)
	go func() {
		for {
			frame, err := br.readMetaFrame()
			if err != nil {
				out <- headersResult{err: err}
				return
			}
			meta, ok := frame.(*MetaHeadersFrame)
			if !ok {
				continue
			}
			names := make([]string, 0, len(meta.Fields))
			for _, field := range meta.Fields {
				names = append(names, field.Name)
			}
			out <- headersResult{names: names}
			return
		}
	}()

	select {
	case got := <-out:
		if got.err != nil {
			t.Fatalf("read headers frame: %v", got.err)
		}
		return got.names
	case err := <-roundTripErr:
		t.Fatalf("RoundTrip failed before sending headers: %v", err)
		return nil
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for the request headers frame")
		return nil
	}
}

var emptySettingsFrame = []byte{0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00}

// The fork must emit the captured order for the headers the official client
// sent, so the header block matches what the baseline recorded.
func TestCodexRequestHeaderOrderMatchesCapturedBaseline(t *testing.T) {
	want := loadCapturedHeaderOrder(t)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// A body reproduces the captured content-length, which the transport appends
	// after the ordered headers.
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://chatgpt.com/backend-api/codex/responses", strings.NewReader("{}"))
	if err != nil {
		t.Fatalf("build request: %v", err)
	}
	for _, name := range want {
		switch name {
		case ":method", ":scheme", ":authority", ":path", "content-length":
			continue
		default:
			req.Header.Set(name, "capture")
		}
	}
	// Compression is negotiated by the caller in production, so the test states
	// the header itself instead of letting the transport add it at the tail.
	tr := &Transport{HeaderOrder: want, DisableCompression: true}
	got := emitRequestHeaderOrder(t, tr, req)
	if len(got) != len(want) {
		t.Fatalf("header count = %d (%v), want %d (%v)", len(got), got, len(want), want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("header[%d] = %q, want %q (got %v, want %v)", i, got[i], want[i], got, want)
		}
	}
}

// Headers the captured table does not contain must still be deterministic and
// must never displace a captured header.
func TestCodexRequestHeaderOrderPutsUnknownHeadersLast(t *testing.T) {
	order := []string{":method", ":scheme", ":authority", ":path", "authorization", "user-agent"}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// GET keeps content-length out of the block so the comparison is exact.
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://chatgpt.com/backend-api/codex/responses", nil)
	if err != nil {
		t.Fatalf("build request: %v", err)
	}
	req.Header.Set("user-agent", "codex_cli_rs/0.174.0")
	req.Header.Set("authorization", "Bearer capture")
	req.Header.Set("zzz-unknown", "1")
	req.Header.Set("aaa-unknown", "1")

	got := emitRequestHeaderOrder(t, &Transport{HeaderOrder: order, DisableCompression: true}, req)
	want := []string{":method", ":scheme", ":authority", ":path", "authorization", "user-agent", "aaa-unknown", "zzz-unknown"}
	if len(got) != len(want) {
		t.Fatalf("headers = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("header[%d] = %q, want %q (got %v, want %v)", i, got[i], want[i], got, want)
		}
	}
}

func TestCodexRequestHeaderOrderWithoutTableStaysDeterministic(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	build := func() *http.Request {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://chatgpt.com/backend-api/codex/responses", nil)
		if err != nil {
			t.Fatalf("build request: %v", err)
		}
		req.Header.Set("user-agent", "codex_cli_rs/0.174.0")
		req.Header.Set("authorization", "Bearer capture")
		req.Header.Set("x-zulu", "1")
		req.Header.Set("x-alpha", "1")
		return req
	}
	first := emitRequestHeaderOrder(t, &Transport{DisableCompression: true}, build())
	second := emitRequestHeaderOrder(t, &Transport{DisableCompression: true}, build())
	if len(first) != len(second) {
		t.Fatalf("header count changed between identical requests: %v vs %v", first, second)
	}
	for i := range first {
		if first[i] != second[i] {
			t.Fatalf("header order changed between identical requests: %v vs %v", first, second)
		}
	}
	want := []string{":method", ":scheme", ":authority", ":path", "authorization", "user-agent", "x-alpha", "x-zulu"}
	if len(first) != len(want) {
		t.Fatalf("headers = %v, want %v", first, want)
	}
	for i := range want {
		if first[i] != want[i] {
			t.Fatalf("header[%d] = %q, want %q (got %v)", i, first[i], want[i], first)
		}
	}
}

// newMetaFrameReader consumes the client connection preface and returns a framer
// that yields the following frames in wire order.
func newMetaFrameReader(t *testing.T, conn net.Conn) *metaFrameReader {
	t.Helper()
	br := bufio.NewReader(conn)
	preface := make([]byte, len(clientPreface))
	if _, err := io.ReadFull(br, preface); err != nil {
		t.Fatalf("read client preface: %v", err)
	}
	if string(preface) != string(clientPreface) {
		t.Fatalf("client preface = %q, want %q", preface, clientPreface)
	}
	return &metaFrameReader{fr: NewFramer(conn, br)}
}

type metaFrameReader struct {
	fr *Framer
}

func (r *metaFrameReader) readFrame() (FrameType, error) {
	frame, err := r.fr.ReadFrame()
	if err != nil {
		return 0, err
	}
	return frame.Header().Type, nil
}

func (r *metaFrameReader) readMetaFrame() (Frame, error) {
	r.fr.ReadMetaHeaders = hpack.NewDecoder(4096, nil)
	return r.fr.ReadFrame()
}
