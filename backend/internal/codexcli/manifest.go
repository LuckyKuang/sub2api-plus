// Package codexcli manages the reviewed official Codex executable. It does not
// implement the Responses protocol or start an app-server.
package codexcli

const targetVersion = "0.180.0"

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

// These SHA-256 digests are the official rust-v0.180.0 release asset digests.
// Source: https://github.com/openai/codex/releases/tag/rust-v0.180.0
// Native digests were independently computed from those verified archives.
// Keep them embedded: release metadata downloaded at installation time cannot
// authorize another executable or another version.
var reviewedArtifacts = map[string]artifact{
	"darwin/arm64": {
		Name:         "codex-aarch64-apple-darwin.tar.gz",
		SHA256:       "831d567bcae971710c6f8ea876dc25c386d25b1f4c9149fad421e506ab5ade8a",
		BinarySHA256: "80203a1d83c9e8ec14ae4089f33adc3cd0d9df1007498cb129f14b2fe811316c",
		Size:         121714133,
		Entry:        "codex-aarch64-apple-darwin",
	},
	"darwin/amd64": {
		Name:         "codex-x86_64-apple-darwin.tar.gz",
		SHA256:       "5254d568880ea6a8d255db68bd43d8e31e92a99e8b48514e23c5f3229a8beb9b",
		BinarySHA256: "7ce6b3eb5897d4606b5640a6ebafd35ff8dc991108843feff05ce29abb081eaa",
		Size:         131855945,
		Entry:        "codex-x86_64-apple-darwin",
	},
	"linux/arm64": {
		Name:         "codex-aarch64-unknown-linux-musl.tar.gz",
		SHA256:       "4ed8e88d543f90fb5d695303f739f3ec50a515cf1d8cf04f6c24e3d5c9b7409c",
		BinarySHA256: "d18547f82cd1c96d6610efd397cf313a64da3803bc2ee037fe20002ff65d624e",
		Size:         128786008,
		Entry:        "codex-aarch64-unknown-linux-musl",
	},
	"linux/amd64": {
		Name:         "codex-x86_64-unknown-linux-musl.tar.gz",
		SHA256:       "5e71d014a798f154f0bf569f7b3b580b6506ddc3981fadbe8c7947c9bb8ea008",
		BinarySHA256: "046cfe6da4cb02263537141873d63f8a7b457062aabc4a47d99a08c37ccec51b",
		Size:         127284127,
		Entry:        "codex-x86_64-unknown-linux-musl",
	},
}
