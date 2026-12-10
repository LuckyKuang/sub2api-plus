//go:build unit

package http2

import (
	"context"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"
)

// A peer that accepts the request but never sends HEADERS must not hold the call
// until the caller's context expires. net/http's HTTP/2 configuration has no
// response header timeout, so the fork provides one.
func TestCodexClientResponseHeaderTimeout(t *testing.T) {
	clientSide, serverSide := net.Pipe()
	tr := &Transport{ResponseHeaderTimeout: 75 * time.Millisecond}

	dialed := make(chan dialOutcome, 1)
	go func() {
		cc, err := tr.NewClientConn(clientSide)
		dialed <- dialOutcome{cc: cc, err: err}
	}()

	// Drain every client frame without ever answering.
	go func() {
		br := newFrameReader(serverSide)
		for {
			if _, err := br.readFrame(); err != nil {
				return
			}
		}
	}()

	result := <-dialed
	if result.err != nil {
		t.Fatalf("NewClientConn: %v", result.err)
	}
	t.Cleanup(func() {
		result.cc.Close()
		serverSide.Close()
	})

	// The caller keeps a long budget so a pass cannot come from context expiry.
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://chatgpt.com/backend-api/codex/responses", strings.NewReader("1"))
	if err != nil {
		t.Fatalf("build request: %v", err)
	}

	started := time.Now()
	resp, err := result.cc.RoundTrip(req)
	elapsed := time.Since(started)
	if resp != nil {
		resp.Body.Close()
	}
	if err == nil {
		t.Fatalf("RoundTrip returned a response after %v, want the response header timeout", elapsed)
	}
	if !strings.Contains(err.Error(), "timeout awaiting response headers") {
		t.Fatalf("RoundTrip error = %v, want the response header timeout", err)
	}
	if elapsed > 2*time.Second {
		t.Fatalf("RoundTrip waited %v, want it bounded near the 75ms timeout", elapsed)
	}
	// The stream must be aborted, not merely returned: a second request is a new
	// stream on the same connection and must also be bounded.
	second, err := result.cc.RoundTrip(req.Clone(ctx))
	if second != nil {
		second.Body.Close()
	}
	if err == nil || !strings.Contains(err.Error(), "timeout awaiting response headers") {
		t.Fatalf("second RoundTrip error = %v, want the response header timeout", err)
	}
}

func TestCodexClientResponseHeaderTimeoutDisabledStillCompletes(t *testing.T) {
	clientSide, serverSide := net.Pipe()
	tr := &Transport{}
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})
	server := &Server{}
	go func() {
		defer serverSide.Close()
		server.ServeConn(serverSide, &ServeConnOpts{Handler: handler})
	}()

	cc, err := tr.NewClientConn(clientSide)
	if err != nil {
		t.Fatalf("NewClientConn: %v", err)
	}
	defer cc.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://chatgpt.com/backend-api/codex/responses", nil)
	if err != nil {
		t.Fatalf("build request: %v", err)
	}
	resp, err := cc.RoundTrip(req)
	if err != nil {
		t.Fatalf("RoundTrip: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	if string(body) != "ok" {
		t.Fatalf("body = %q, want ok", body)
	}
}

type dialOutcome struct {
	cc  *ClientConn
	err error
}

type frameReader struct {
	conn net.Conn
	br   *bufioReader
}

type bufioReader struct {
	io.Reader
}

func newFrameReader(conn net.Conn) *frameReader {
	return &frameReader{conn: conn, br: &bufioReader{Reader: conn}}
}

// readFrame consumes one whole frame, including any CONTINUATION payload, so the
// writer never blocks on a synchronous pipe.
func (r *frameReader) readFrame() (FrameType, error) {
	var header [frameHeaderLen]byte
	if _, err := io.ReadFull(r.br, header[:]); err != nil {
		return 0, err
	}
	length := int(header[0])<<16 | int(header[1])<<8 | int(header[2])
	if _, err := io.CopyN(io.Discard, r.br, int64(length)); err != nil {
		return 0, err
	}
	return FrameType(header[3]), nil
}
