# Plus release packaging

The Release workflow captures one application SHA, version and build date.
Workflow helpers and the pinned validation image definition come from the
immutable workflow revision, separately from the selected application source.
This allows a new workflow to rehearse historical tags without overlaying their
source files. All builds and validation execute in the pinned Docker container.
Actions execute from the immutable tooling artifact, which survives historical
source checkout and post hooks. Buildx is staged from Docker's reported plugin
path rather than a runner-specific home directory.

Preparation resolves the application once. Authenticated host `gh` verifies
remote provenance and records repository/tag/source-bound offline evidence;
the loaded validation image independently checks that evidence against local
tag, merge parents/tree and main containment, then validates release metadata.
No validation container receives `GH_TOKEN`, `GITHUB_TOKEN`, a GitHub credential
store, or registry authentication. After the selected strict tag gate
or branch-metadata gate succeeds, it uploads the verified source plan and
records the preparation stage. Current React sources build the single production
bundle in a fresh disposable validation container on the same runner and image,
timed separately; historical Vue-only sources build their single bundle from the
same `frontend/` package.
The build and distribution upload must both succeed; neither is failure-tolerant. Binary
jobs depend on the complete successful preparation job, so provenance, frontend
or upload failure and cancellation cannot start a downstream build or authorize
publication.
Every Release job invokes `prepare-validation` once as a direct workflow step. The prepare
job calls it after source checkout and toolchain-input staging, while binary and
packaging jobs call it after `release-source` stages their source and context inputs.
This keeps cache restore and post-save bound to the exact generation directory.
When nested, restore uses the exact generation directory under
`~/.cache/sub2api-validation/`, while post-save derives its version from the parent
directory. The key text still matches while those cache versions differ, so later
restores miss. Compare saved and restored versions, not only key names.
External Actions use full commit SHAs with their upstream release labels.
The reviewed allowlist in `tools/test_release_policy.py` records each pinned
commit's upstream release label and declared Node runtime. Its offline policy
test parses every `.github` workflow and action with PyYAML source locations,
handles quoted values and `- uses:` sequence syntax, and rejects missing
revisions, floating refs, unknown or drifted pins, missing or mismatched
release annotations, and runtimes outside the reviewed set. Update the SHA,
label and runtime together only after inspecting the upstream `action.yml` at
that exact commit, then run the release policy and packaging checks. A pinned
SHA alone does not establish that an old action runtime remains supported by
GitHub.

Five independent runners compile Linux amd64/arm64, Darwin amd64/arm64 and
Windows amd64 using GoReleaser OSS snapshot builds. Preparation and packaging or
rehearsal retain full history for provenance, tag validation and tag notes;
binary build checkouts fetch only the captured commit. Shallow build checkouts
never substitute for those checks.
Linux arm64 runners own arm64 targets. The target set and packaging flags come
from the selected source's `.goreleaser.yaml`. Each archive has a manifest bound
to the captured SHA, version, date, target, name and SHA256. Producers verify HEAD;
collection also checks Go binary build metadata. The consumer requires exactly
five archives and five manifests before any image build or publication.
Each compilation checks the captured HEAD and a clean Git status both before
and after GoReleaser runs. Only the workflow's exact runtime staging paths are
ignored; tracked changes and other untracked files stop the build. Producer and
consumer checks also require Go's own `vcs=git`, `vcs.revision` equal to the
captured SHA, and `vcs.modified=false`, with no missing or duplicate settings.
Matching linker declarations alone are insufficient, and `-buildvcs=false`
cannot bypass this check. A dirty flag can result from untracked staging files;
it does not by itself establish that application source was changed.
Both producer collection and consumer verification inspect each real tar/zip:
`resources/model-pricing/model_prices_and_context_window.json` must occur once
as a regular file and match the pricing blob at the captured application SHA
byte for byte. Missing files, the former `resources/model-pricing` file layout,
directories, links, duplicates and changed bytes reject the archive before a
leaf artifact, image build or external upload can proceed. The GoReleaser file
mapping uses `strip_parent: true` so its destination remains a directory.

Plus-specific adaptations are intentional: build metadata such as
`0.2.14+custom.002` stays in archive names; all three GoReleaser image sections
are disabled; `release-images.sh` builds and the authenticated host transports images to
`ghcr.io/<owner-lower>/sub2api-plus`. OCI tags use
`v0.2.14-custom.002`, architecture suffixes, and numeric `latest`, `0.2`, `0`
moving tags. Context binaries live at `<arch>/linux/<arch>/sub2api`, matching
`COPY ${TARGETPLATFORM}/sub2api`, and retain executable permission. Runtime
files come from the same captured application source. The amd64 and arm64 image
builds run concurrently. Both modes export and inspect OCI archives. Publication
also loads the same build results into the host daemon through Buildx's Docker
exporter; this uses multiple exporters (Buildx and BuildKit >= 0.13). Only the
Buildx plugin and selected builder instance are staged, never Docker's credential
configuration. Host transport checks the loaded config IDs against the inspected
OCI configs before either push, and creates moving multi-architecture tags only
after both architecture pushes succeed. Rehearsal exports both OCI archives
without loading images, publishing an index or moving tags. See Docker's
[multiple-exporter contract](https://docs.docker.com/build/exporters/).

The publisher alone has write permissions and enters the `release` Environment.
Build and packaging gates handle skipped verification branches explicitly and
reject cancelled workflows, including before publication.
The container packages verified archives through GoReleaser snapshot `extra_files`; it does not
compile the application again. Checksums are materialized and compared with
verified archive bytes before external writes. Pricing assets use the selected
source's Go command and compare offline against host-captured downloads and
their source-bound digests. The container renders the selected source's existing
GoReleaser name/header/footer templates with Go's standard template engine;
GoReleaser's API publisher is never invoked. The host checks the complete verified
file digest set, repeats immutable remote-byte preflight before external writes,
and uses only host `gh` to create/upload the Release. Pricing is uploaded last without
`--clobber`. Existing bytes must match; API/download errors fail closed.
Publication of GHCR images and GitHub Release assets is not atomic. A partial publication needs inspection
under [the recovery policy](../../docs/RELEASING.md), never retagging.

## Trusted cache warming

The `Warm trusted release caches` workflow is manual only. A `workflow_dispatch`
on the default branch uses the fixed triggered commit, has no schedule, push or
pull-request trigger and accepts no source input. Both job groups require the
repository default branch, have read-only repository permissions, enter no
Environment, forward no repository or publication credentials to validation
commands and make no registry, Release or publication-image writes. The warm
workflow produces no test, package or publication evidence.

Two image-preparation jobs first restore or build the pinned validation image
for amd64 and arm64. They disable dependency-cache restore so image preparation
does not create dependency cache entries. Dependent jobs then populate exact
dependency caches only for the frontend and the five binary release targets,
using matching runner architectures. Publisher and read-only rehearsal packaging
lanes are never warmed. A warm job skips its build command when its exact cache
already exists. To warm a new generation after it reaches `main`, run:

```bash
gh workflow run cache-warm.yml --ref main
```

Cache entries from feature, pull-request and tag refs remain isolated by
GitHub's ref visibility. The warm workflow does not replace the frozen
installation, compilation, production build, archive packaging or provenance
checks performed by a release.

## Read-only rehearsals

From a branch containing this workflow:

```bash
gh workflow run release.yml --ref <tooling-branch> \
  -f tag=<application-branch> -f dry_run=true
gh workflow run release.yml --ref <tooling-branch> \
  -f tag=vX.Y.Z+custom.NNN -f dry_run=true
```

Branch rehearsal checks source metadata but is not publication provenance.
Historical-tag rehearsal requires the annotated tag, notes, planned mapping at
that tag, main containment and verified publication. It verifies the evidence
required by the tagged source. Tags whose CI and Security Scan ran on main
pushes reuse the successful runs at the merge SHA. Tags using PR-head validation
require the merged candidate's full local status, exact PR/base/head workflow
and job evidence, and exact merge parents/tree. Provenance queries use GitHub's
REST APIs through the authenticated host's `gh api`; containers consume only the
bound offline result and perform no GitHub remote operations. Real
publication requires the current PR-head evidence gate.
Historical sources and artifacts must satisfy the current tooling's clean-source,
compiler VCS and archive contracts. Legacy staging rules, dirty VCS stamps or
incorrect archive layouts fail closed; rehearsal never modifies a historical
tag or relaxes these checks to retroactively accept its release.
Real publication must run from the same eligible tag ref; a branch dispatch with
a tag input cannot publish. Tag pushes always select real publication.

Rehearsals have read-only permissions, no registry login and no Environment.
They use the same build/context/image helpers, export both OCI archives, and
inspect blob digests, platforms, labels, binary bytes, executable entrypoint and
fallback pricing. Pricing is generated and compared against existing assets.
Historical tags require both assets. Absence on branch rehearsal is recorded as
`absent-untested`, never an immutability success.

The `release-packaging-evidence` run artifact retains OCI archives, checksums,
GoReleaser artifacts/metadata, pricing outcomes and `report.json` for three days.
The report records source/tooling SHAs, version/date, targets and OCI digests.
Each Release stage summary records its observed duration. The preparation
stage ends after the verified plan is uploaded and before the frontend stage
starts, so preparation and frontend time do not overlap. The cache summary
reads pinned `actions/cache` step outputs. A successful `cache-hit=true` is an
exact primary-key hit, an empty successful output is a miss, and `cache-hit=false`
is reported as `fallback-or-unavailable` because the output alone does not show
which condition occurred. Failed and skipped restores are labeled separately.
The terminal packaging job also records observed workflow time from the prepare
stage start. Summary entries contain bounded stage names, run mode, durations,
cache results and validated generation identifiers. They omit credentials, raw
requests and raw logs. Summary steps use only the immutable workflow tooling
after it has been staged or downloaded, never application source, and summary
failures cannot change a release job result. Publication and rehearsal runs
remain labeled by mode. The 9-minute Release target remains a budget. Local
validation or rehearsal timing does not measure publication time. Rehearsal
cannot verify upload permissions or registry reliability.

Target caches include architecture and exact toolchain/lock identities.
GitHub ref visibility applies: separate tags do not share each other's caches.
Dependency cache primary keys include OS, runner architecture, lane, the exact
image/toolchain/lock generation and the commit SHA. Restore keys may reuse an
entry only within that exact generation, so another commit in the same
generation may be reused while a different image, toolchain or lock generation
never matches. The release frontend uses the same `frontend` lane as CI. Binary
targets retain separate lanes, and publication and read-only rehearsal use
distinct `release-publisher` and `release-rehearsal` package lanes. A branch or
tag can restore only caches visible from its ref. PR merge-ref caches stay scoped
to the PR. A default-branch release dispatch that selects a different source
SHA disables dependency-cache restore to avoid using mismatched source
contexts. Cache reuse never replaces the frozen install, production build,
packaging verification or provenance checks.

Helper regressions and shell syntax are included in the maintained full local
and CI profiles. Run focused checks through the prescribed local container:

```bash
python3 tools/ci_validation.py ensure
python3 tools/ci_validation.py exec -- python3 -m unittest discover \
  -s .github/release-tools -p 'test_release_*.py'
python3 tools/ci_validation.py exec -- bash -n .github/release-tools/release-images.sh
```

The helper regression suite also runs the pinned GoReleaser against a small,
dependency-free fixture, producing actual Linux tar and Windows zip archives
with the repository's file mapping. It independently checks the runtime pricing
path, regular-file type and exact bytes. Synthetic negative archives exercise
both producer and consumer gates, including valid checksum/provenance metadata
that must not hide a broken runtime resource.
The real fixture also checks clean Go VCS stamps with workflow staging present.
Actual builds with a changed tracked source or disabled VCS stamping are rejected
by both archive gates. Separate build-worker regressions reject staged and
unstaged tracked changes, deleted tracked files, unexpected untracked files, and
changes introduced during compilation before collecting any leaf artifact.
