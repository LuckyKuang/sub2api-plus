# Release Process

This is the canonical pull-request-first process for custom Sub2API Plus
releases. Ordinary branch pushes are fast. Release candidates use a `release/*`
branch (excluding `release/finalize-*`), the typed `full` proof, and the complete
local and PR validation matrices once. After merge, release-cli verifies the
actual merge parents/tree against that fully validated PR head instead of
waiting for a second full matrix on `main`. Post-publication finalization uses a
separate, strictly deterministic proof profile.

Local release metadata and deterministic finalization checks run in the same
platform validation container required by `CONTRIBUTING.md`: Colima Docker containers
on macOS, Docker inside WSL2 Debian or Ubuntu on Windows, and Docker on Linux.
These are focused checks and do not repeat the application matrix. The host
launcher performs Git/GitHub operations and runtime management. A missing
container runtime is a blocking error, never a host-validation fallback.

CI and Release containers never receive GitHub identity or registry credentials.
Authenticated host `gh` captures remote provenance and immutable assets; containers
check source-bound offline evidence, build and inspect outputs. Host `gh` and
Docker transport publish only the verified bytes, with pricing assets last.
See [the packaging boundary](../.github/release-tools/README.md).

Release consistency applies to each release artifact and its own version
mapping. Historical finalization does not reset the current embedded version.
Release tags, Releases, and publication images require explicit publication
authorization; local validation image builds and scoped cleanup follow the
validation rules and require no publication request.

## Version Format

| Surface | Format |
| --- | --- |
| Git tag and GitHub Release | `vX.Y.Z+custom.NNN` |
| Embedded application version | `X.Y.Z+custom.NNN` |
| OCI image tag | `vX.Y.Z-custom.NNN` |

Increment `NNN` on the same upstream baseline and reset it to `001` after
merging a newer official baseline. `NNN` is always three digits.

## Repository Prerequisites

Before automatic PR promotion is enabled, repository administrators must:

1. Enable GitHub repository Auto-merge and merge-commit mode.
2. Protect `main` with a ruleset that requires pull requests.
3. Require the branch to be current with `main` and require these exact status
   contexts: `sub2api/local-validation`, `deployment-config`, `test`,
   `frontend`, `golangci-lint`, `goreleaser-config`, `repository-policy`,
   `backend-security`, and `frontend-security`.
4. Keep those contexts synchronized with the CI and Security Scan job IDs so a
   renamed or later unvalidated job cannot silently leave the merge gate.
5. Block force pushes and branch deletion; do not give release-cli an admin
   bypass.
6. Configure the Actions environment named `release` with administrator bypass
   disabled, no required reviewer, wait timer, or custom gate, and exactly one
   deployment policy for tags matching `v*+custom.*`.
7. Add an active repository Tag ruleset for `refs/tags/v*+custom.*`. Do not add
   bypass actors or a creation restriction; block tag updates and deletion.

The source tree cannot create these external governance settings safely.
`release-cli promote-pr` verifies Auto-merge, merge-commit mode, the required
pull-request rule, strict current-branch policy, and the complete context list.
Before tag transfer, `release-cli publish` verifies the complete Environment
and Tag ruleset policy. Both actions fail closed when an external prerequisite
is absent.

## Two-Stage PR Flow

Changes land on `main` in two separate pull requests:

1. **Ordinary PRs carry all feature, fix, dependency, documentation and
   cleanup work.** Branch from the latest `origin/main` with a non-`release/*`
   name (`fix/*`, `feat/*`, `docs/*`, ...), submit with
   `python3 skills/push-cli/scripts/push_cli.py submit-pr`, wait for every
   required PR check, and merge with a merge commit. Do not call
   `release-cli promote-pr` for an ordinary PR: promotion accepts only a
   `release/*` candidate or the deterministic finalization PR. Fix review or CI
   failures on that ordinary PR and resubmit after any head or base change.
2. **A `release/*` PR carries only release preparation metadata.** Create it
   from the latest `origin/main` after the ordinary PRs are merged. Its diff
   contains only `backend/cmd/server/VERSION`, the `ARG VERSION=` values in
   `Dockerfile` and `backend/Dockerfile`, the new `planned` row in
   `UPSTREAM.md`, the generated install/rollback/image examples from
   `python3 tools/update_release_docs.py`, and `release-notes.md`. Never mix
   feature, fix, dependency or documentation changes into a release PR; if a
   release blocker is found, fix it in an ordinary PR merged to `main`, then
   recreate or update the `release/*` branch from the new `origin/main` and
   submit again. The release-candidate flow below (`submit-pr` with the full
   profile, `promote-pr`, `validate`, `tag`, `publish`, `monitor`, `verify`,
   `finalize`) starts only after those ordinary changes are already on `main`.

## Prepare the Release PR

After the ordinary PRs are merged, start a `release/*` working branch from the
latest `origin/main`. Keep the branch limited to the release preparation
metadata below; do not include feature or fix changes. Then:

1. Confirm the official upstream tag and commit.
2. Update `backend/cmd/server/VERSION`.
3. Update every `ARG VERSION=` in `Dockerfile` and `backend/Dockerfile`.
4. Add the custom version to `UPSTREAM.md` with status `planned`.
5. Synchronize install, rollback, and image examples:
   `python3 tools/update_release_docs.py`.
6. Write `release-notes.md` from the template below.
7. Commit all repository changes. Never commit on or push directly to `main`.

Intermediate pushes are intentionally fast and skip local validation:

```bash
python3 skills/push-cli/scripts/push_cli.py push
```

When the branch is the final merge candidate, submit it once through the local
promotion gate:

```bash
python3 skills/push-cli/scripts/push_cli.py submit-pr
```

`submit-pr` defaults to `profile=auto`: it fetches the current `origin/main`,
requires it in the branch, records exact base/head SHAs, classifies the exact
diff inside the validation container, and runs the complete matrix for a
`release/*` candidate. It refetches and rechecks both SHAs, pushes the exact
head, creates or reuses the PR, verifies its marker, then publishes the typed
`sub2api/local-validation` status. Any later head or base change requires another `submit-pr`.
`--profile full` explicitly requests the complete matrix; `--profile focused`
is allowed only for non-release branches. Every local full matrix runs
serially, including release candidates and automatic escalation. The
`--serial` flag alone does not request full coverage.

The documentation updater reads the current version from
`backend/cmd/server/VERSION`. Its rollback example uses the nearest lower
`published` entry in `UPSTREAM.md`; it skips `planned`, `historical`,
`withdrawn`, and `invalid`. Check without writing files with:

```bash
python3 tools/update_release_docs.py --check
```

## Release Notes

The first non-empty line is the annotated-tag subject. `Changed` and `Fixed`
are optional; every other section below is required and non-empty.

```markdown
Sub2API Plus vX.Y.Z+custom.NNN

## Highlights

Describe the primary user-visible changes.

## Changed

Optional details.

## Compatibility and migration

None.

## Known issues

None.

## Upstream baseline

Official release: vX.Y.Z
Official commit: <40-character commit>
```

## Promote the Release PR

Release-candidate promotion applies only to the preparation-only `release/*`
PR; ordinary PRs merge through the repository's normal protected merge after
required checks.

CI coverage includes full frontend tests/build and native amd64/arm64 unit
tests in pinned containers. This does not yet replace the required local proof;
see [CI authority cutover prerequisites](CI_VALIDATION.md#ci-authority-cutover-prerequisites).

Promotion requires the explicit PR number, intended tag, and reviewed notes:

```bash
python3 skills/release-cli/scripts/release_cli.py promote-pr \
  --tag vX.Y.Z+custom.NNN \
  --pr <number> \
  --notes-file release-notes.md
```

The tool verifies the PR is open, non-draft, same-repository, targets `main`,
and uses a `release/*` branch. Its machine marker and successful full
local-validation status must match the current head and current `main` base
exactly. It waits for GitHub required checks, rechecks both SHAs, and enables
native `--auto --merge` without admin bypass.

After GitHub merges the PR, release-cli resolves the actual merge commit,
fetches `origin/main`, and requires containment there. It verifies that the
merge parents are exactly the recorded base/head and that the merge tree equals
the fully validated PR-head tree. It also rechecks the full local status and
successful `pull_request` runs of `CI` and `Security Scan` at that exact head.
No post-merge full matrix runs on `main`.

If protected review or another required condition is still pending, promotion
returns status 2. Complete the GitHub requirement and rerun the same command.

## Validate and Create the Tag

After PR promotion, run the focused release metadata gate against the merged
PR commit, then repeat it while creating the local annotated tag:

```bash
python3 skills/release-cli/scripts/release_cli.py validate \
  --tag vX.Y.Z+custom.NNN \
  --pr <number> \
  --notes-file release-notes.md

python3 skills/release-cli/scripts/release_cli.py tag \
  --tag vX.Y.Z+custom.NNN \
  --pr <number> \
  --notes-file release-notes.md
```

This gate does not repeat Go, frontend, lint, integration, or deployment
matrices. Those ran in `submit-pr` and the release-candidate PR Actions. It
revalidates the full PR evidence and exact merge tree, then checks release
metadata, notes, synchronized examples, and local/remote tag absence. `tag`
targets the PR's actual merge commit and preserves the notes verbatim. It never
pushes.

The metadata check uses `tools/release_validation.py`. If the notes file is
outside the checkout, the launcher stages only that file for container access
and removes it afterwards. Each container attempt removes its temporary
resources and writable snapshot, retaining only current validation images and
dependency caches. Failed checks stop before tag creation.

Review the local tag, then explicitly publish only that tag:

```bash
git show --no-patch vX.Y.Z+custom.NNN
python3 skills/release-cli/scripts/release_cli.py publish \
  --tag vX.Y.Z+custom.NNN
```

`publish` first verifies the automatic `release` Environment and immutable
custom-tag ruleset, then returns after exact tag transfer. This explicit command
is the irreversible publication authorization point. Never use `git push
--tags`, reuse a version, retag, force push, or create the GitHub Release
manually.

## Monitor and Verify

Monitor publication separately. The remote annotated tag is the source of
truth, so this action can resume without relying on a local tag:

```bash
python3 skills/release-cli/scripts/release_cli.py monitor \
  --tag vX.Y.Z+custom.NNN
```

The Release workflow runs a focused provenance gate within preparation, sharing
the source checkout and prepared container environment before any build. It
requires the annotated tag to target a commit contained by `main`, validates the
tag notes and planned mapping, identifies the exact merged release-candidate
PR, and rechecks its full local status plus successful `pull_request` runs of
`CI` and `Security Scan` for that PR number, base SHA and head SHA. Every
full-matrix job must pass. The merge parents must equal the recorded base/head
and its tree must equal that validated head. It does not rerun backend,
frontend, lint, integration, deployment, or security application matrices.
After verified preparation and distributed builds succeed, `Build and publish` enters
the checked `release` Environment automatically. Waiting triggers a fresh
automatic Environment/tag-policy check: drift fails with the Actions URL;
transient waiting under valid policy continues. Restore any drifted policy
before retrying. The CLI never approves or bypasses a deployment.

After the workflow succeeds, verify the published state:

```bash
python3 skills/release-cli/scripts/release_cli.py verify \
  --tag vX.Y.Z+custom.NNN
```

Verification requires a successful workflow, a non-draft/non-prerelease GitHub
Release, and both immutable pricing assets:

- `model-pricing.json`
- `model-pricing-manifest.json`

The workflow accepts an existing pricing asset only when its bytes are
identical. Correct a bad asset with a new custom version, never by replacement
or retagging.

## Finalize Through a PR

After verification, finalize the published mapping:

```bash
python3 skills/release-cli/scripts/release_cli.py finalize \
  --tag vX.Y.Z+custom.NNN
```

`finalize` fetches the latest `origin/main`, creates deterministic branch
`release/finalize-X.Y.Z-custom.NNN`, and changes exactly one `UPSTREAM.md`
status from `planned` to `published`. It validates that historical mapping
independently from the current embedded version. If a newer release was already
prepared, it also synchronizes the generated rollback examples; otherwise only
`UPSTREAM.md` changes. It then calls `push-cli submit-pr --profile
release-finalization --tag <tag>` and never commits or pushes `main` directly.
Push-cli regenerates the complete expected tree from the recorded base and
verifies the published Release and immutable assets; it does not run the full
application container matrix.

`finalize` discovers the exact submitted PR and runs the complete protected
promotion flow without release notes. It independently regenerates the tree,
rechecks the published Release, waits for every required PR check, requests
native auto-merge with the exact head, and sets its merge subject to
`docs(release): mark <tag> published [skip ci]`. The branch commit has no skip
marker: its focused PR workflows must still succeed. CI classifies once in
`repository-policy`; Security Scan classifies once in `backend-security`. Full
jobs are omitted before their runners/containers start. Promotion requires the
local proof, repository policy, test aggregator and backend-security classifier
to pass; only the five full-suite contexts enumerated in
[CI validation](CI_VALIDATION.md#focused-release-finalization) may be skipped.
It never repeats the full application matrix for finalization.

GitHub's native `[skip ci]` instruction suppresses both CI and Security Scan
for the actual main merge. Finalization verifies that commit's exact parents,
tree, expected subject and main containment, then reports completion without
waiting for main workflows. An existing auto-merge request with another subject
is disabled and re-enabled through the same protected merge path with the
expected message. Release candidates require successful full PR-head evidence
and an exact merge-tree match before tagging; no main-push matrix is required.

Missing/queued checks or a pending merge return exit status 2 with the PR URL.
Resume that PR without release notes:

```bash
python3 skills/release-cli/scripts/release_cli.py promote-pr \
  --tag vX.Y.Z+custom.NNN \
  --pr <finalization-pr-number>
```

An already merged finalization completes after independently checking its
recorded proof, merge parents/tree/subject, main containment, deterministic
metadata and published assets. It does not wait for main workflows.
Check out the recorded PR head before resuming. API errors,
failed checks and changed proofs are failures. An existing local finalization
branch resumes exactly one matching PR or its unsubmitted Windows candidate;
it is never reset.

The no-notes form is accepted only when the typed proof carries the matching
tag and deterministic finalization branch. Promotion independently regenerates
the tree and requires the Release, immutable assets, and `published` mapping.
Each PR workflow runs the same classifier once before selecting focused
finalization validation; ambiguous or non-deterministic changes fail closed.
Do not add a skip marker to the branch commit or ignore `UPSTREAM.md` globally.

## Distributed Packaging and Read-only Rehearsal

The Release workflow captures one application SHA and verifies release provenance.
It builds the React production bundle once on the prepared runner, using the
loaded validation image in a distinct disposable container, then compiles five
targets on separate runners. The sole image script packages the verified Linux
binaries; the publishing runner never recompiles the app.
Only the real publisher has write permissions and enters the release Environment.
Pricing comparisons run before external writes; immutable pricing uploads run
last. Partial publication remains subject to the recovery rules below.

Manual `dry_run=true` supports branch and published-tag rehearsals with local
OCI exports and no publication. Tag rehearsal retains the formal provenance
gate; branch rehearsal cannot authorize publication. Real manual publication
must execute from the same eligible tag workflow ref. See the maintained
[packaging contract and commands](../.github/release-tools/README.md) for artifact,
image, cache and report details. The Release-only 9-minute target remains a
budget. Each Release job summary records the observed duration for that stage
and the validation cache step outputs. `cache-hit=true` is an exact primary-key
hit, an empty successful output is a miss, and `false` is reported as
`fallback-or-unavailable` because it does not prove the cache state. Failed and
skipped restores are labeled separately. The terminal packaging job also reports
observed workflow time from the prepare stage start. Summary helpers come only
from immutable workflow tooling and cannot change a release job result.
Publication and rehearsal runs carry explicit mode labels and are reported
separately. Local checks, PR CI and finalization remain outside this measurement,
and there is no post-merge main matrix.

Trusted dependency caches use primary keys containing OS, runner architecture,
lane, the exact image/toolchain/lock generation and `github.sha`. Same-generation
restore keys can reuse an entry from another commit but never cross an image,
toolchain or lock generation. On the default branch, dependency-cache restore
and save are disabled when a checkout differs from the triggered `github.sha`.
Each release job runs `prepare-validation` directly as its own step after source
and context staging. This keeps restore and save bound to the exact generation
directory. The [packaging contract](../.github/release-tools/README.md) requires
checking the saved and restored cache version and the actual restore result,
since matching key names alone do not establish reusable entries.
The read-only cache-warm workflow is manual only and restricted to the default
branch at the triggered commit. It restores or builds the pinned validation image
for amd64 and arm64, then warms only the frontend and five Go binary-target
dependency lanes. It has no schedule, never warms publisher or rehearsal
packaging lanes, runs no validation or packaging, uploads no artifacts, forwards
no credentials to warm tasks and publishes nothing. Publication uses the
`release-publisher` cache lane and read-only rehearsal uses `release-rehearsal`,
never a shared package lane. GitHub ref visibility still applies. The warm
workflow supplies cache contents only. Every release still performs frozen
installation, compilation, packaging verification and provenance checks.

## Pricing Assets

The manifest binds the release tag, fixed asset URL, and data SHA-256. Runtime
loading also validates dedicated HTTPS hosts, response sizes, JSON shape, and
version rollback. Release publication authority is the pricing trust boundary,
so tag-creation authority and Release/package permissions must remain limited
to trusted maintainers.

## Failed or Invalid Releases

- Never reuse or retag a published version.
- Record an externally visible bad release as `withdrawn` or `invalid` in
  `UPSTREAM.md` through a separate PR.
- Publish corrections under the next custom iteration.
- If tag push succeeded but local observation was interrupted, resume with
  `monitor`; do not rerun `publish`.
- If `Build and publish` unexpectedly waits, restore the checked Environment
  policy and rerun `monitor`; do not approve the drifted deployment through the
  CLI.
- Deleting an unpublished tag or artifact requires an explicit audit and
  maintainer decision.

## Windows finalization synchronization

On Windows, start finalization from the latest fetched default-branch commit
on a non-default working branch. Push that branch with `push-cli push` and pull
the independent WSL checkout before invoking `release-cli finalize`. Set
`SUB2API_VALIDATION_WSL_CHECKOUT` to that Linux checkout for release-cli actions.
The planned mapping is checked in the WSL Docker container before generation.
The CLI then commits and pushes the deterministic finalization candidate and
returns pending (status 2), without creating a PR or a validation status.
Pull the new `release/finalize-*` branch into the WSL checkout and rerun the
same `finalize --tag` command. It resumes the unsubmitted candidate without a
second commit, validates the published mapping and exact deterministic tree,
and submits the focused proof before protected promotion. A stale base,
missing runtime, mismatched checkout or ambiguous/closed PR fails closed;
never copy source to a Windows mount or perform these checks on the host.
