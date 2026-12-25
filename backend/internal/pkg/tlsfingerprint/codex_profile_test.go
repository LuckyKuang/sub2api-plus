//go:build unit

package tlsfingerprint

import (
	"bytes"
	"crypto/md5" //nolint:gosec // JA3 is defined with MD5; it is a fingerprint, not a security primitive.
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"

	utls "github.com/refraction-networking/utls"
)

// baseline is the reviewed capture of the official client, produced by
// tools/capture_codex_clienthello.py. The test derives its expectations from
// this document only; it never recomputes them from the profile under test.
type baseline struct {
	Version string `json:"version"`
	TLS     struct {
		CipherSuites             []uint16   `json:"cipher_suites"`
		Extensions               []uint16   `json:"extensions"`
		SupportedVersions        []uint16   `json:"supported_versions"`
		SupportedGroups          []uint16   `json:"supported_groups"`
		PointFormats             []uint16   `json:"point_formats"`
		SignatureAlgorithms      []uint16   `json:"signature_algorithms"`
		ALPN                     []string   `json:"alpn"`
		KeyShareGroups           []uint16   `json:"key_share_groups"`
		PSKModes                 []uint16   `json:"psk_modes"`
		ServerName               string     `json:"server_name"`
		JA3Raw                   string     `json:"ja3_raw"`
		JA3Hash                  string     `json:"ja3_hash"`
		JA3HashSamples           []string   `json:"ja3_hash_samples"`
		JA4                      string     `json:"ja4"`
		ExtensionOrderSamples    [][]uint16 `json:"extension_order_samples"`
		ExtensionOrderRandomized bool       `json:"extension_order_randomized"`
	} `json:"tls"`
}

func loadBaseline(t *testing.T) baseline {
	t.Helper()
	path := filepath.Join("testdata", "codex-0.180.0-tls-baseline.json")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read baseline: %v", err)
	}
	var parsed baseline
	if err := json.Unmarshal(data, &parsed); err != nil {
		t.Fatalf("parse baseline: %v", err)
	}
	return parsed
}

// captureClientHello drives the real uTLS writer over an in-memory pipe so the
// assertion sees the encoded handshake, not the spec struct. Messages that only
// exist on the wire (SCSV retention, extension order, key share sizing) are
// therefore covered.
func captureClientHello(t *testing.T, profile *Profile) []byte {
	t.Helper()
	client, server := net.Pipe()
	defer func() { _ = server.Close() }()
	conn := utls.UClient(client, &utls.Config{ServerName: "chatgpt.com"}, utls.HelloCustom)
	if err := conn.ApplyPreset(buildClientHelloSpecFromProfile(profile)); err != nil {
		t.Fatalf("apply preset: %v", err)
	}
	go func() { _ = conn.Handshake() }() //nolint:errcheck // the peer never answers; only the first flight matters.
	_ = server.SetReadDeadline(time.Now().Add(5 * time.Second))
	header := make([]byte, 5)
	if _, err := io.ReadFull(server, header); err != nil {
		t.Fatalf("read record header: %v", err)
	}
	body := make([]byte, int(header[3])<<8|int(header[4]))
	if _, err := io.ReadFull(server, body); err != nil {
		t.Fatalf("read record body: %v", err)
	}
	return append(header, body...)
}

// parsedHello mirrors the subset of ClientHello the fingerprint depends on.
type parsedHello struct {
	legacyVersion     uint16
	cipherSuites      []uint16
	extensions        []uint16
	supportedVersions []uint16
	supportedGroups   []uint16
	pointFormats      []uint16
	signatureAlgs     []uint16
	alpn              []string
	keyShareGroups    []uint16
	pskModes          []uint16
	serverName        string
	grease            int
}

func u16(b []byte, off int) uint16 { return uint16(b[off])<<8 | uint16(b[off+1]) }

func u16s(b []byte) []uint16 {
	out := make([]uint16, 0, len(b)/2)
	for i := 0; i+1 < len(b); i += 2 {
		out = append(out, u16(b, i))
	}
	return out
}

func parseHello(t *testing.T, record []byte) parsedHello {
	t.Helper()
	var h parsedHello
	if len(record) < 6 || record[0] != 0x16 {
		t.Fatalf("not a TLS handshake record")
	}
	msg := record[5:]
	if len(msg) < 4 || msg[0] != 0x01 {
		t.Fatalf("not a ClientHello")
	}
	body := msg[4:]
	h.legacyVersion = u16(body, 0)
	off := 2 + 32
	off += 1 + int(body[off])
	csLen := int(u16(body, off))
	off += 2
	h.cipherSuites = u16s(body[off : off+csLen])
	off += csLen
	off += 1 + int(body[off])
	if off+2 > len(body) {
		return h
	}
	extTotal := int(u16(body, off))
	off += 2
	end := off + extTotal
	for off+4 <= end {
		extType := u16(body, off)
		extLen := int(u16(body, off+2))
		data := body[off+4 : off+4+extLen]
		off += 4 + extLen
		h.extensions = append(h.extensions, extType)
		if isGREASEValue(extType) {
			h.grease++
			continue
		}
		switch extType {
		case 0:
			if len(data) >= 5 {
				nameLen := int(u16(data, 3))
				h.serverName = string(data[5 : 5+nameLen])
			}
		case 10:
			h.supportedGroups = u16s(data[2:])
		case 11:
			h.pointFormats = make([]uint16, 0, len(data)-1)
			for _, v := range data[1:] {
				h.pointFormats = append(h.pointFormats, uint16(v))
			}
		case 13:
			h.signatureAlgs = u16s(data[2:])
		case 16:
			for i := 2; i < len(data); {
				l := int(data[i])
				h.alpn = append(h.alpn, string(data[i+1:i+1+l]))
				i += 1 + l
			}
		case 43:
			h.supportedVersions = u16s(data[1:])
		case 45:
			for _, v := range data[1:] {
				h.pskModes = append(h.pskModes, uint16(v))
			}
		case 51:
			for i := 2; i+4 <= len(data); {
				h.keyShareGroups = append(h.keyShareGroups, u16(data, i))
				ksLen := int(u16(data, i+2))
				i += 4 + ksLen
			}
		}
	}
	for _, c := range h.cipherSuites {
		if isGREASEValue(c) {
			h.grease++
		}
	}
	return h
}

func ja3Of(h parsedHello) (string, string) {
	keep := func(in []uint16) string {
		parts := make([]string, 0, len(in))
		for _, v := range in {
			if !isGREASEValue(v) {
				parts = append(parts, fmt.Sprint(v))
			}
		}
		return strings.Join(parts, "-")
	}
	raw := fmt.Sprintf("%d,%s,%s,%s,%s", h.legacyVersion, keep(h.cipherSuites), keep(h.extensions), keep(h.supportedGroups), keep(h.pointFormats))
	sum := md5.Sum([]byte(raw)) //nolint:gosec // JA3 requires MD5.
	return raw, hex.EncodeToString(sum[:])
}

// The official client permutes its extension order on every connection, so an
// equality check on one sampled order would assert a coincidence. The contract is:
// identical everything, identical extension set, and the same per-dial
// permutation, which keeps JA4 stable while JA3 varies.
func TestCodexProfileReproducesOfficialClientHello(t *testing.T) {
	want := loadBaseline(t)
	if !want.TLS.ExtensionOrderRandomized {
		t.Fatalf("baseline does not record extension order randomization; recapture with --samples")
	}
	if len(want.TLS.ExtensionOrderSamples) < 2 {
		t.Fatalf("baseline carries %d extension orders, want at least 2", len(want.TLS.ExtensionOrderSamples))
	}
	if orderCount, setCount := countDistinctExtOrders(want.TLS.ExtensionOrderSamples); setCount != 1 || orderCount < 2 {
		t.Fatalf("baseline samples: %d orders, %d sets; want one set with several orders", orderCount, setCount)
	}
	baselineSet := sortedExtensions(want.TLS.Extensions)

	got := parseHello(t, captureClientHello(t, CodexCLIProfile))

	requireU16s(t, "cipher_suites", want.TLS.CipherSuites, got.cipherSuites)
	requireU16s(t, "supported_versions", want.TLS.SupportedVersions, got.supportedVersions)
	requireU16s(t, "supported_groups", want.TLS.SupportedGroups, got.supportedGroups)
	requireU16s(t, "point_formats", want.TLS.PointFormats, got.pointFormats)
	requireU16s(t, "signature_algorithms", want.TLS.SignatureAlgorithms, got.signatureAlgs)
	requireU16s(t, "key_share_groups", want.TLS.KeyShareGroups, got.keyShareGroups)
	requireU16s(t, "psk_modes", want.TLS.PSKModes, got.pskModes)
	requireU16s(t, "extensions (set)", baselineSet, sortedExtensions(got.extensions))
	if strings.Join(want.TLS.ALPN, ",") != strings.Join(got.alpn, ",") {
		t.Fatalf("alpn = %v, want %v", got.alpn, want.TLS.ALPN)
	}
	if got.serverName != want.TLS.ServerName {
		t.Fatalf("server_name = %q, want %q", got.serverName, want.TLS.ServerName)
	}
	if got.grease != 0 {
		t.Fatalf("grease = %d, want none", got.grease)
	}
	if ja4 := ja4Of(got); ja4 != want.TLS.JA4 {
		t.Fatalf("ja4 = %s, want %s", ja4, want.TLS.JA4)
	}
}

// Sampling many dials proves the writer permutes: a fixed order would produce a
// single distinct order, and any set change would break JA4 against the baseline.
func TestCodexProfilePermutesExtensionOrderPerConnection(t *testing.T) {
	want := loadBaseline(t)
	baselineSet := sortedExtensions(want.TLS.Extensions)
	const dials = 24
	orders := make([][]uint16, 0, dials)
	for i := 0; i < dials; i++ {
		got := parseHello(t, captureClientHello(t, CodexCLIProfile))
		requireU16s(t, "extensions (set)", baselineSet, sortedExtensions(got.extensions))
		orders = append(orders, got.extensions)
	}
	orderCount, setCount := countDistinctExtOrders(orders)
	if setCount != 1 {
		t.Fatalf("%d dials produced %d distinct extension sets, want the baseline set", dials, setCount)
	}
	if orderCount < 2 {
		t.Fatalf("%d dials produced %d distinct extension orders, want the official client's per-connection permutation", dials, orderCount)
	}
}

func sortedExtensions(in []uint16) []uint16 {
	out := append([]uint16(nil), in...)
	sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
	return out
}

// countDistinctExtOrders reports how many distinct wire orders and how many
// distinct extension sets the samples produced. The official client keeps one set
// and varies the order, so both numbers together describe the contract.
func countDistinctExtOrders(orders [][]uint16) (int, int) {
	seenOrders := map[string]struct{}{}
	seenSets := map[string]struct{}{}
	for _, order := range orders {
		seenOrders[fmt.Sprint(order)] = struct{}{}
		seenSets[fmt.Sprint(sortedExtensions(order))] = struct{}{}
	}
	return len(seenOrders), len(seenSets)
}

// ja4Of mirrors the JA4 definition used by the capture tool: SNI and ALPN are
// excluded from the extension hash, and the remaining extensions are sorted, so a
// permuted order still yields one stable fingerprint.
func ja4Of(h parsedHello) string {
	keep := func(in []uint16) []uint16 {
		out := make([]uint16, 0, len(in))
		for _, v := range in {
			if !isGREASEValue(v) {
				out = append(out, v)
			}
		}
		return out
	}
	ciphers := keep(h.cipherSuites)
	exts := keep(h.extensions)
	hashInput := make([]uint16, 0, len(exts))
	for _, e := range exts {
		if e != 0 && e != 16 {
			hashInput = append(hashInput, e)
		}
	}
	sort.Slice(hashInput, func(i, j int) bool { return hashInput[i] < hashInput[j] })
	version := "12"
	for _, v := range h.supportedVersions {
		if v == 0x0304 {
			version = "13"
		}
	}
	sni := "i"
	if h.serverName != "" {
		sni = "d"
	}
	alpn := ""
	if len(h.alpn) > 0 {
		first := h.alpn[0]
		if len(first) > 1 {
			alpn = string(first[0]) + string(first[len(first)-1])
		} else {
			alpn = first + first
		}
	}
	cipherHex := make([]string, 0, len(ciphers))
	for _, c := range ciphers {
		cipherHex = append(cipherHex, fmt.Sprintf("%04x", c))
	}
	extHex := make([]string, 0, len(hashInput))
	for _, e := range hashInput {
		extHex = append(extHex, fmt.Sprintf("%04x", e))
	}
	cipherHash := sha256.Sum256([]byte(strings.Join(cipherHex, ",")))
	extHash := sha256.Sum256([]byte(strings.Join(extHex, ",")))
	return fmt.Sprintf("t%s%s%02d%02d%s_%s_%s", version, sni, len(ciphers), len(exts), alpn,
		hex.EncodeToString(cipherHash[:])[:12], hex.EncodeToString(extHash[:])[:12])
}

func canonicalBaseline(data []byte) []byte {
	return bytes.ReplaceAll(data, []byte("\r\n"), []byte("\n"))
}

func TestCanonicalBaselineNormalizesLineEndings(t *testing.T) {
	lf := []byte("{\n  \"version\": \"test\"\n}\n")
	crlf := bytes.ReplaceAll(lf, []byte("\n"), []byte("\r\n"))
	if got, want := sha256.Sum256(canonicalBaseline(crlf)), sha256.Sum256(lf); got != want {
		t.Fatalf("canonical baseline hash = %x, want %x", got, want)
	}
}

func TestCodexProfileBaselinePinMatchesDocument(t *testing.T) {
	path := filepath.Join("testdata", "codex-0.180.0-tls-baseline.json")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read baseline: %v", err)
	}
	sum := sha256.Sum256(canonicalBaseline(data))
	if hex.EncodeToString(sum[:]) != CodexCLIProfileBaselineSHA256 {
		t.Fatalf("baseline digest drifted: regenerate codex_profile.go with tools/gen_codex_tls_profile.py")
	}
	if !strings.Contains(CodexCLIProfileName, loadBaseline(t).Version) {
		t.Fatalf("profile name %q must carry the reviewed version", CodexCLIProfileName)
	}
}

func requireU16s(t *testing.T, name string, want, got []uint16) {
	t.Helper()
	if len(want) != len(got) {
		t.Fatalf("%s length = %d (%v), want %d (%v)", name, len(got), got, len(want), want)
	}
	for i := range want {
		if want[i] != got[i] {
			t.Fatalf("%s[%d] = %d, want %d (%v vs %v)", name, i, got[i], want[i], got, want)
		}
	}
}
