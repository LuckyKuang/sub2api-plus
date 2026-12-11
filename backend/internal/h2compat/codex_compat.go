// Codex compatibility fork of golang.org/x/net/http2.
//
// This file holds every value the fork changes relative to the upstream
// client. It is the single place to review when following an upstream bump;
// see PATCHES.md for the patch set and the synchronization procedure.

package http2

// Captured from the official Codex CLI 0.174.0 client preface
// (backend/internal/pkg/tlsfingerprint/testdata/codex-0.174.0-tls-baseline.json).
const (
	// codexStreamUploadBuffer is SETTINGS_INITIAL_WINDOW_SIZE (id 4).
	codexStreamUploadBuffer = 2097152

	// codexMaxFrameSize is SETTINGS_MAX_FRAME_SIZE (id 5).
	codexMaxFrameSize = 16384

	// codexMaxHeaderListSize is SETTINGS_MAX_HEADER_LIST_SIZE (id 6).
	codexMaxHeaderListSize = 16384

	// codexConnUploadBuffer is the increment of the first connection-level
	// WINDOW_UPDATE: the official client raises the 65535-byte default
	// connection window to 5 MiB, so the delta is 5242880-65535.
	codexConnUploadBuffer = 5242880 - initialWindowSize
)
