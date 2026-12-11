//go:build unit

package tlsfingerprint

import (
	"bufio"
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"net"
	"net/url"
	"slices"
	"testing"
	"time"
)

// startCaptureTLSServer answers one TLS handshake and hands the raw ClientHello
// record to the returned channel. The peer never completes the handshake, so the
// assertion sees exactly the first flight the client emits.
// localTarget maps the captured SNI host onto the loopback capture server so the
// tunnel is real while the dialed name stays the official one.
func localTarget(host string) string {
	if host == "chatgpt.com" {
		return "127.0.0.1"
	}
	return host
}

func startCaptureTLSServer(t *testing.T) (addr string, helloCh chan []byte) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	helloCh = make(chan []byte, 1)
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		defer func() { _ = conn.Close() }()
		_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
		header := make([]byte, 5)
		if _, err := io.ReadFull(conn, header); err != nil {
			helloCh <- nil
			return
		}
		body := make([]byte, int(header[3])<<8|int(header[4]))
		if _, err := io.ReadFull(conn, body); err != nil {
			helloCh <- nil
			return
		}
		helloCh <- append(header, body...)
	}()
	return listener.Addr().String(), helloCh
}

// startSOCKS5Server runs a minimal no-auth SOCKS5 proxy so the tunnel path is
// exercised for real instead of only constructing a dialer.
func startSOCKS5Server(t *testing.T) (proxyURL *url.URL) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen socks5: %v", err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	go func() {
		for {
			client, err := listener.Accept()
			if err != nil {
				return
			}
			go serveSOCKS5(client)
		}
	}()
	parsed, err := url.Parse("socks5://" + listener.Addr().String())
	if err != nil {
		t.Fatalf("parse proxy url: %v", err)
	}
	return parsed
}

func serveSOCKS5(client net.Conn) {
	defer func() { _ = client.Close() }()
	br := bufio.NewReader(client)
	greeting := make([]byte, 2)
	if _, err := io.ReadFull(br, greeting); err != nil {
		return
	}
	methods := make([]byte, int(greeting[1]))
	if _, err := io.ReadFull(br, methods); err != nil {
		return
	}
	if _, err := client.Write([]byte{0x05, 0x00}); err != nil {
		return
	}
	request := make([]byte, 4)
	if _, err := io.ReadFull(br, request); err != nil {
		return
	}
	if request[1] != 0x01 { // CONNECT only
		return
	}
	var host string
	switch request[3] {
	case 0x01:
		raw := make([]byte, 4)
		if _, err := io.ReadFull(br, raw); err != nil {
			return
		}
		host = net.IP(raw).String()
	case 0x03:
		length := make([]byte, 1)
		if _, err := io.ReadFull(br, length); err != nil {
			return
		}
		raw := make([]byte, int(length[0]))
		if _, err := io.ReadFull(br, raw); err != nil {
			return
		}
		host = string(raw)
	case 0x04:
		raw := make([]byte, 16)
		if _, err := io.ReadFull(br, raw); err != nil {
			return
		}
		host = net.IP(raw).String()
	default:
		return
	}
	port := make([]byte, 2)
	if _, err := io.ReadFull(br, port); err != nil {
		return
	}
	target := net.JoinHostPort(localTarget(host), fmt.Sprint(binary.BigEndian.Uint16(port)))
	upstream, err := net.DialTimeout("tcp", target, 5*time.Second)
	if err != nil {
		_, _ = client.Write([]byte{0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		return
	}
	defer func() { _ = upstream.Close() }()
	if _, err := client.Write([]byte{0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0}); err != nil {
		return
	}
	go func() { _, _ = io.Copy(upstream, br) }()
	_, _ = io.Copy(client, upstream)
}

// startConnectProxy runs a minimal HTTP CONNECT proxy.
func startConnectProxy(t *testing.T) (proxyURL *url.URL) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen connect proxy: %v", err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	go func() {
		for {
			client, err := listener.Accept()
			if err != nil {
				return
			}
			go serveConnect(client)
		}
	}()
	parsed, err := url.Parse("http://" + listener.Addr().String())
	if err != nil {
		t.Fatalf("parse proxy url: %v", err)
	}
	return parsed
}

func serveConnect(client net.Conn) {
	defer func() { _ = client.Close() }()
	br := bufio.NewReader(client)
	request, err := br.ReadString('\n')
	if err != nil {
		return
	}
	for {
		line, err := br.ReadString('\n')
		if err != nil {
			return
		}
		if line == "\r\n" || line == "\n" {
			break
		}
	}
	var method, target, proto string
	if _, err := fmt.Sscanf(request, "%s %s %s", &method, &target, &proto); err != nil || method != "CONNECT" {
		return
	}
	host, port, splitErr := net.SplitHostPort(target)
	if splitErr != nil {
		return
	}
	upstream, err := net.DialTimeout("tcp", net.JoinHostPort(localTarget(host), port), 5*time.Second)
	if err != nil {
		_, _ = client.Write([]byte("HTTP/1.1 502 Bad Gateway\r\n\r\n"))
		return
	}
	defer func() { _ = upstream.Close() }()
	if _, err := client.Write([]byte("HTTP/1.1 200 Connection Established\r\n\r\n")); err != nil {
		return
	}
	go func() { _, _ = io.Copy(upstream, br) }()
	_, _ = io.Copy(client, upstream)
}

// The tunnel dialers must emit the same ClientHello as the direct dialer: the
// proxy only forwards bytes, so any proxy-only divergence would show up here.
func TestCodexProfileClientHelloThroughProxies(t *testing.T) {
	baseline := loadBaseline(t)
	cases := []struct {
		name  string
		proxy func(*testing.T) *url.URL
		dial  func(*url.URL, *Profile) func(context.Context, string, string) (net.Conn, error)
	}{
		{
			name:  "socks5",
			proxy: startSOCKS5Server,
			dial: func(u *url.URL, p *Profile) func(context.Context, string, string) (net.Conn, error) {
				return NewSOCKS5ProxyDialer(p, u).DialTLSContext
			},
		},
		{
			name:  "http-connect",
			proxy: startConnectProxy,
			dial: func(u *url.URL, p *Profile) func(context.Context, string, string) (net.Conn, error) {
				return NewHTTPProxyDialer(p, u).DialTLSContext
			},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			captureAddr, helloCh := startCaptureTLSServer(t)
			_, port, err := net.SplitHostPort(captureAddr)
			if err != nil {
				t.Fatalf("split capture addr: %v", err)
			}
			targetAddr := net.JoinHostPort("chatgpt.com", port)
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			// The capture server never answers, so the dialer reports a handshake
			// error after sending its first flight. That error is expected; the
			// assertion below is about what arrived on the wire.
			dialErr := make(chan error, 1)
			go func() {
				conn, err := tc.dial(tc.proxy(t), CodexCLIProfile)(ctx, "tcp", targetAddr)
				if conn != nil {
					_ = conn.Close()
				}
				dialErr <- err
			}()

			select {
			case record := <-helloCh:
				if record == nil {
					t.Fatalf("server got no ClientHello through %s", tc.name)
				}
				hello := parseHello(t, record)
				if want := sortedExtensions(baseline.TLS.Extensions); !slices.Equal(sortedExtensions(hello.extensions), want) {
					t.Fatalf("extension set through %s = %v, want %v", tc.name, hello.extensions, want)
				}
				if got, want := ja4Of(hello), baseline.TLS.JA4; got != want {
					t.Fatalf("JA4 through %s = %s, want %s", tc.name, got, want)
				}
				if got, want := hello.serverName, baseline.TLS.ServerName; got != want {
					t.Fatalf("SNI through %s = %q, want %q", tc.name, got, want)
				}
				if err := <-dialErr; err == nil {
					t.Fatalf("dial through %s must fail: the capture server never answers the handshake", tc.name)
				}
			case <-ctx.Done():
				t.Fatalf("timed out waiting for the ClientHello through %s", tc.name)
			}
		})
	}
}

