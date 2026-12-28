# Release CLI Reference

## Action Contract

| Action | Required state | Mutation | Result |
| --- | --- | --- | --- |
| `inspect` | Tag; optional PR | None | Reports PR, tag, workflow, and Release state. |
| `promote-pr` | Submitted `release/*` candidate PR and notes, or typed finalization PR without notes | Protected GitHub auto-merge; no new merge on finalization resume | Candidate: full PR evidence plus exact merge tree. Finalization: exact merge verified with `[skip ci]`. |
| `validate` | Merged PR and notes | None | Focused metadata gate passes at merge commit. |
| `tag` | Merged PR and notes | One local annotated tag | Tag targets tested merge commit. |
| `publish` | Reviewed local tag | Exact remote tag push | Release workflow is triggered. |
| `monitor` | Remote tag | None | Watches automatic workflow publication to completion. |
| `verify` | Successful workflow | None | Release and immutable assets verified. |
| `finalize` | Verified Release | Branch, commit, submit-pr, protected auto-merge | Mapping published; focused PR checks and exact merge verification complete; no main-push validation workflow is triggered. |

## Repository Prerequisites

The repository must expose:

- GitHub default branch `main`.
- Repository Auto-merge enabled.
- An active rule applying `pull_request` to `main`.
- Active strict `required_status_checks` for every repository CI, security, and
  local-validation context.
- Merge-commit mode enabled.
- A `release` Actions environment with administrator bypass disabled, no
  reviewer/timer/custom gate, and exactly one tag policy `v*+custom.*`.
- An active repository Tag ruleset matching `refs/tags/v*+custom.*`, with no
  bypass actors, that allows initial creation and blocks update and deletion.

The exact required contexts are `sub2api/local-validation`,
`deployment-config`, `test`, `frontend`, `golangci-lint`, `goreleaser-config`,
`repository-policy`, `backend-security`, and `frontend-security`.
`promote-pr` fails closed when Auto-merge, merge-commit mode, current-branch
strictness, a protected rule, or a context is missing. It invokes
`gh pr merge --auto --merge` only. It never invokes `--admin`.

## Submitted PR Proof

`push-cli submit-pr` owns the proof. Release promotion requires exactly one
typed PR marker with 40-character base/head SHAs, a matching current PR
base/head, and a successful profile-specific `sub2api/local-validation` status
on the head. `full` forbids a tag; `release-finalization` requires the exact
published tag. New promotion requires an open, non-draft PR from
`LuckyKuang/sub2api-plus` to the GitHub default branch. An already merged
finalization uses the independent proof/merge/tree/publication recovery path;
its historical base need not equal the now-current default branch.

After required checks complete, promotion refetches the default branch and PR.
Any head or base change stops the merge and requires another `submit-pr`.
Release-candidate promotion requires a `release/*` branch, the notes file,
`planned` metadata, and a `full` proof. The workflow paths, PR number, base/head,
and successful jobs for every full-matrix lane must match before auto-merge.
Promotion without notes requires the matching
`release-finalization` proof and deterministic branch, then independently
regenerates the tree and verifies the published Release and immutable assets.

## Release-Candidate Commit Gate

Auto-merge may create a commit different from the PR head. Promotion reads the
actual PR `mergeCommit.oid`, fetches `origin/main`, and requires containment.
For release candidates it verifies exact parents `[recorded base, PR head]` and
merge-tree equality with the fully validated head. It rechecks the full local
status and successful `pull_request` runs of `CI` and `Security Scan` at that
head. There is no post-merge main matrix.

For independently verified finalization, the branch commit keeps PR workflows
enabled. Each workflow classifies once, and irrelevant full-suite jobs are
skipped before allocating runners/containers. `sub2api/local-validation`,
`repository-policy`, `test` and `backend-security` must succeed. Only
`deployment-config`, `frontend`, `golangci-lint`, `goreleaser-config` and
`frontend-security` may report `SKIPPED`; ordinary promotion allows no skips.

Protected auto-merge specifies the exact subject
`docs(release): mark <tag> published [skip ci]`. An existing auto-merge request
with another subject is disabled and re-enabled with that message. Finalization
verifies merge parents equal the proof's base/head in order, the merge tree
equals the validated head, the subject is exact, and the commit is in main.
It then completes without waiting for main workflows; no main-push validation
workflow is triggered. The deterministic subject never authorizes a tag.

## Focused Release Gate

`tools/release_preflight.py` no longer runs Go, frontend, lint, or deployment
matrices. It requires a clean worktree apart from an explicitly untracked notes
file, validates that the checked-out tree equals the requested merge-commit
tree, checks release metadata and notes with `tools/check_release.py`, verifies
local/remote tag absence, and optionally creates the annotated tag.

`tools/release_validation.py` routes local metadata and deterministic-tree
checks through the existing platform validation runtime. It runs only the
requested check, reuses an existing validation container when already inside
one, and otherwise requires Colima Docker containers on macOS, Docker inside WSL2
Debian/Ubuntu on Windows, or Docker on Linux. Git/GitHub gates and publication
remain host operations; a failed or unavailable container never permits a host
metadata check. Notes outside the repository are staged as one temporary file
and removed after validation. Current deterministic images/caches are retained
and stale validation generations are cleaned on success and failure.

The same runner protects mapping checks before commit and tree checks before
promotion or `submit-pr`. macOS/Linux check the generated published mapping and
restore the original `UPSTREAM.md` on failure before commit. Windows checks the
clean planned base before generation, then requires a committed/pushed/pulled
candidate for the published-mapping and exact-tree proof before submission.

The tag message is the validated release notes verbatim. The tag target is the
merged PR commit, even when local HEAD remains the PR head with an identical
tree.

## Publication State Machine

The workflow builds the frontend once and compiles five targets on independent
runners, using immutable workflow helpers and one captured application SHA.
The publisher verifies the complete archives and binary metadata before image
publication, reuses those archives through GoReleaser and uploads pricing last.
Only that job has write permissions and the release Environment. Read-only
branch/tag rehearsals share packaging commands but export local OCI archives.
See [the packaging contract](../../../.github/release-tools/README.md).

Before mutation, `publish` reads the Environment, deployment-policy, and
ruleset APIs and fails closed on drift. It then pushes only:

    git push origin vX.Y.Z+custom.NNN

It does not wait for Actions. The Release workflow verifies the tag first, then
automatically starts `Build and publish`. `monitor` resolves the exact remote
annotated tag and finds the Release push run by its target SHA, so recovery does
not depend on a local tag. A waiting `Build and publish` job triggers a fresh
automatic Environment/tag-policy check. Drift fails with its URL; transient
waiting under the verified automatic policy continues. Release-cli never
approves or bypasses a deployment.
The tag-triggered workflow first validates the annotated tag, release notes,
planned mapping, `main` containment, the merged release-candidate PR's full local
status and successful `pull_request` `CI`/`Security Scan` jobs for the exact PR
number and base/head SHAs, plus exact merge parents/tree. This focused provenance gate does not rerun the
complete application matrix. `verify` does not monitor. It
requires the same remote tag, the workflow already completed successfully, and
checks:

- a non-draft, non-prerelease GitHub Release for the exact tag;
- `model-pricing.json`;
- `model-pricing-manifest.json`.

## Recovery

- If auto-merge remains pending, rerun `promote-pr`; an existing matching
  auto-merge request is not duplicated. Finalization replaces an existing
  request only when its merge subject differs from the required skip message.
- If PR head/base or merge topology changes, rerun `push-cli submit-pr`; never
  rewrite its proof or substitute a different merge tree.
- If a local tag is created but not published, inspect it before `publish`.
- If remote tag transfer succeeds but the terminal disconnects, resume with
  `monitor`; never rerun `publish` against an existing immutable tag.
- If the workflow unexpectedly waits at an Environment gate, restore the
  checked automatic Environment policy and rerun `monitor`; never approve or
  bypass the drifted gate through release-cli.
- Missing/queued required checks or pending merge return status 2 with the exact
  PR URL and `promote-pr --tag <tag> --pr <number>` retry command. Failed checks,
  invalid evidence and API errors never become pending successes.
- An already merged finalization resumes after recorded-proof, merge parents/tree/subject,
  main containment, publication and deterministic metadata checks; it does not
  wait for main workflows.
  Check out the recorded PR head first. No second merge or mapping update occurs.
- If a deterministic finalize branch already exists, `finalize` resumes exactly
  one matching open/merged PR, or submits its unsubmitted Windows candidate; it
  never resets or overwrites the branch.
- If a newer release was prepared before finalization, validate the historical
  mapping independently and include only the rollback examples generated by
  `tools/update_release_docs.py` with the status change.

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
