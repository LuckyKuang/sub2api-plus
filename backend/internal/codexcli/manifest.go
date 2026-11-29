// Package codexcli manages the reviewed official Codex executable. It does not
// implement the Responses protocol or start an app-server.
package codexcli

const targetVersion = "0.172.0"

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

// These SHA-256 digests are the official rust-v0.172.0 release asset digests.
// Source: https://github.com/openai/codex/releases/tag/rust-v0.172.0
// Native digests were independently computed from those verified archives.
// Keep them embedded: release metadata downloaded at installation time cannot
// authorize another executable or another version.
var reviewedArtifacts = map[string]artifact{
	"darwin/arm64": {
		Name:         "codex-aarch64-apple-darwin.tar.gz",
		SHA256:       "bd121f8abd6b28b3fc476da04a348e25a83e89eda19d39107f68f8e966053092",
		BinarySHA256: "f30a99714dc984876864239ef60563949b1e21421a7c9180422f51fd39186bc6",
		Size:         120160776,
		Entry:        "codex-aarch64-apple-darwin",
	},
	"darwin/amd64": {
		Name:         "codex-x86_64-apple-darwin.tar.gz",
		SHA256:       "10a0972a1535206305e7b0ce2b096ddb4253542b4ac1599265b2d0c0898d278a",
		BinarySHA256: "1464635556e3092fc8a4a341013106491a6d38c024443a8c407129544f45686d",
		Size:         130339745,
		Entry:        "codex-x86_64-apple-darwin",
	},
	"linux/arm64": {
		Name:         "codex-aarch64-unknown-linux-musl.tar.gz",
		SHA256:       "0b99526c185a4425fe96a2214fb7b6a6a7f7c1471883b7afbebe97e15e83e79e",
		BinarySHA256: "28c24ad7fb3bf29c95cd66a12e72d2219f06170efefae8b02002ceb50e2866b9",
		Size:         127043934,
		Entry:        "codex-aarch64-unknown-linux-musl",
	},
	"linux/amd64": {
		Name:         "codex-x86_64-unknown-linux-musl.tar.gz",
		SHA256:       "a2342a8f7f68f088be30620ccfe9cb84162c93a6b56177855961cda3ed6be392",
		BinarySHA256: "ad83b94c093f0cdd8176a6bc8005a461bdf23a759863e157d40f562b8a9d664d",
		Size:         125369335,
		Entry:        "codex-x86_64-unknown-linux-musl",
	},
}
