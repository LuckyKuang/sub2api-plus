// Package codexcli manages the reviewed official Codex executable. It does not
// implement the Responses protocol or start an app-server.
package codexcli

const targetVersion = "0.174.0"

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

// These SHA-256 digests are the official rust-v0.174.0 release asset digests.
// Source: https://github.com/openai/codex/releases/tag/rust-v0.174.0
// Native digests were independently computed from those verified archives.
// Keep them embedded: release metadata downloaded at installation time cannot
// authorize another executable or another version.
var reviewedArtifacts = map[string]artifact{
	"darwin/arm64": {
		Name:         "codex-aarch64-apple-darwin.tar.gz",
		SHA256:       "129aec211a2fcaffc7292fca4b7d9a413daa87b1cb562b83b31ed3058bb222d0",
		BinarySHA256: "5a636cfee64f3f39399a37ba9808fdeb737c6d90c5534dfa90deab7b8b9126c7",
		Size:         111757402,
		Entry:        "codex-aarch64-apple-darwin",
	},
	"darwin/amd64": {
		Name:         "codex-x86_64-apple-darwin.tar.gz",
		SHA256:       "aa52912c59d71e6bfd61ec8af2b5da193a36a333fb54bb81cc2a51da45d5957c",
		BinarySHA256: "eb2f2f803a94c7e2299f79c4fbd08c465bba0c09c6ab9e084f88e43cb4e054a8",
		Size:         121166866,
		Entry:        "codex-x86_64-apple-darwin",
	},
	"linux/arm64": {
		Name:         "codex-aarch64-unknown-linux-musl.tar.gz",
		SHA256:       "0e9d1672dababe7ff0acdb78126d44faefaba7481805e7f1adad6f96e371275f",
		BinarySHA256: "33a9518a5c8a23bb9e6706f57dae81db0dd48c2f7defd024edb3e060411806f7",
		Size:         118341914,
		Entry:        "codex-aarch64-unknown-linux-musl",
	},
	"linux/amd64": {
		Name:         "codex-x86_64-unknown-linux-musl.tar.gz",
		SHA256:       "f724403204e9c42ce4d4f7d4a3de15b1d7aadb267cd0dd86e1f8d6e6da54aca1",
		BinarySHA256: "3ad531ae35b6619a9a6545d8d337aefb6efe9a63c7595da813a2c1e837944c1f",
		Size:         116702170,
		Entry:        "codex-x86_64-unknown-linux-musl",
	},
}
