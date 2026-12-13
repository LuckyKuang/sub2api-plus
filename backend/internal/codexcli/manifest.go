// Package codexcli manages the reviewed official Codex executable. It does not
// implement the Responses protocol or start an app-server.
package codexcli

const targetVersion = "0.177.3"

const releaseURL = "https://github.com/openai/codex/releases/download/rust-v" + targetVersion + "/"

// TargetVersion is the official version reviewed with this application release.
// Its manifest advances with the compiled outbound identity; the consistency
// gate rejects drift. Installation never resolves latest or changes identity.
func TargetVersion() string { return targetVersion }

type artifact struct {
	Name   string
	SHA256 string
	// BinarySHA256 authorizes directly installed native executables. Empty
	// values never authorize a system CLI; managed archives remain verifiable.
	BinarySHA256 string
	Size         int64
	Entry        string
}

// These SHA-256 digests are the official rust-v0.177.3 release asset digests.
// Source: https://github.com/openai/codex/releases/tag/rust-v0.177.3
// Native digests were independently computed from those verified archives.
// Keep them embedded: release metadata downloaded at installation time cannot
// authorize another executable or another version.
var reviewedArtifacts = map[string]artifact{
	"darwin/arm64": {
		Name:         "codex-aarch64-apple-darwin.tar.gz",
		SHA256:       "f6b0aa9a547a3e51c160103e7bc75d5070842e8986d9b134b52d25ee4b70ba34",
		BinarySHA256: "cc8389183181e651fcab5c92413918be51dfaf8fda5b03fb610dd52546fff377",
		Size:         115004227,
		Entry:        "codex-aarch64-apple-darwin",
	},
	"darwin/amd64": {
		Name:         "codex-x86_64-apple-darwin.tar.gz",
		SHA256:       "01a5ec94887b2ae908799de10a68f9f7e5555e725a970e7b255f3eb74adcbef4",
		BinarySHA256: "c55dde71aca623ba749c57dd0ef70415d7d0f64a952ba4c247b42ccde6306a97",
		Size:         124798406,
		Entry:        "codex-x86_64-apple-darwin",
	},
	"linux/arm64": {
		Name:         "codex-aarch64-unknown-linux-musl.tar.gz",
		SHA256:       "88db59695c8cf9637ae9ac9978e037d969d11c1d862f7e26847af44803746080",
		BinarySHA256: "84ca8a7c07da3efff57c517d4e7936b73c6297d6be744c2281acebcd48de82f8",
		Size:         121820841,
		Entry:        "codex-aarch64-unknown-linux-musl",
	},
	"linux/amd64": {
		Name:         "codex-x86_64-unknown-linux-musl.tar.gz",
		SHA256:       "bd983f2a0525cef736287e86eccc741b51867252eea891ecc2967ad6c83e191a",
		BinarySHA256: "09896056e5ecc23fa753f5bc300cdde6bf0226f5d09aa2fe9f3e7271bfc72d5e",
		Size:         120040306,
		Entry:        "codex-x86_64-unknown-linux-musl",
	},
}
