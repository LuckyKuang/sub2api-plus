Sub2API Plus v0.2.30+custom.002

## Highlights

- Release validation runs policy and packaging gates before application suites, stops on the first failed step, and reports per-step timing and cache restore outcomes.
- Release builds compile the frontend once and package the verified binaries into amd64 and arm64 OCI images concurrently. Moving multi-architecture tags are published only after both images succeed. The frontend and five binary-target dependency caches can be warmed manually from the default branch.
- Validation reports recover interrupted runs and remain safe to update across long checks. Frontend tests now reject undeclared browser requests and require explicit assertions for expected diagnostics.

## Changed

- Build and validation pin pnpm 10.34.10. The frontend allows only its required native build dependencies and keeps one forced production type check.
- Release workflows verify action pins to immutable commits and report observed preparation, frontend, packaging, and cache restore results.
- Dependency cache restores and post-job saves use the exact generation directory. Publisher and read-only rehearsal lanes remain separate and excluded from manual warming.

## Fixed

- Validation updates reports atomically while retaining the live file descriptor, rejects real replacement and symlinks, and releases descriptors before report locks.
- Interrupted validation recovery marks abandoned owner runs as interrupted without disturbing active runs, completed steps, or unrelated files.
- Release cache preparation runs as a direct workflow step after source staging, preserving the exact generation path used by post-job saves.

## Compatibility and migration

- Application `0.2.30+custom.002`, Git tag `v0.2.30+custom.002`, GHCR image `ghcr.io/luckykuang/sub2api-plus:v0.2.30-custom.002`.
- No database migration or runtime API change is included. Existing deployment configuration and the manually pinned Codex 0.177.4 identity remain in place.

## Known issues

- The upstream video features remain deferred. Composite Codex imports support HTTP only.
- Standalone PWA navigation is covered by manifest tests. iOS home-screen navigation has not been verified on a physical device.
- GitHub Actions emits a Node.js `DEP0005` warning for `actions/download-artifact` v8.0.2. The warning does not fail the affected checks.

## Upstream baseline

Official release: v0.2.30
Official commit: bbdd6de93857a7c3c1a678488f9a963ba4406896
