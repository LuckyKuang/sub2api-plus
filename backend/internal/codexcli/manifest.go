// Package codexcli manages the reviewed official Codex executable. It does not
// implement the Responses protocol or start an app-server.
package codexcli

const targetVersion = "0.177.4"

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

// These SHA-256 digests are the official rust-v0.177.4 release asset digests.
// Source: https://github.com/openai/codex/releases/tag/rust-v0.177.4
// Native digests were independently computed from those verified archives.
// Keep them embedded: release metadata downloaded at installation time cannot
// authorize another executable or another version.
var reviewedArtifacts = map[string]artifact{
	"darwin/arm64": {
		Name:         "codex-aarch64-apple-darwin.tar.gz",
		SHA256:       "3e43ec65bf306ff632639c68dda3be8569abae488898e5ac32fd33ddaf0338f1",
		BinarySHA256: "6d04966587a2a8e4673cb93d1e2ea42c750b272b30abfa03c69e70a32012dd53",
		Size:         115173177,
		Entry:        "codex-aarch64-apple-darwin",
	},
	"darwin/amd64": {
		Name:         "codex-x86_64-apple-darwin.tar.gz",
		SHA256:       "9e1e400b020b294c79b3b4ea9a29a7c55a87c7ad6a8d242cbda2ecb9a51a139d",
		BinarySHA256: "bad17514757c689e7cec0f0a62af85b6e7fc19890e3f2b6c12a0cebe8b9c91d2",
		Size:         124624975,
		Entry:        "codex-x86_64-apple-darwin",
	},
	"linux/arm64": {
		Name:         "codex-aarch64-unknown-linux-musl.tar.gz",
		SHA256:       "191243322a421a9d6004051abae7258438566b726ac748d91a10c6aaf01bfeff",
		BinarySHA256: "8258eb0e4ebc1e36afd199f9f043b3b7c81fd3bbd164f497838d5a3c0566c8a5",
		Size:         121832776,
		Entry:        "codex-aarch64-unknown-linux-musl",
	},
	"linux/amd64": {
		Name:         "codex-x86_64-unknown-linux-musl.tar.gz",
		SHA256:       "ce7f935d57c42f85e579062da33705e99bd1f88dd174d2abd866db077e63d22c",
		BinarySHA256: "3a06dba71debee8e224a2456767df20081b94478eae5341af05a8ba5f132885f",
		Size:         120137798,
		Entry:        "codex-x86_64-unknown-linux-musl",
	},
}
