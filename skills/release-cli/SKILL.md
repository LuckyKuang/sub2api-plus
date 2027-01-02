---
name: release-cli
description: Promote a locally validated Sub2API Plus pull request through protected GitHub auto-merge, create an immutable vX.Y.Z+custom.NNN tag at the tested main merge commit, publish and monitor the automatically gated Release workflow, verify immutable assets, and finalize post-publication metadata through a protected follow-up PR with exact merged-main verification. Use for release PR promotion, tag creation/publication, release-environment monitoring, verification, or UPSTREAM.md finalization. Require an authenticated GitHub CLI, exact submit-pr base/head proof, protected default-branch required checks, repository auto-merge, an automatic tag-only release Environment, immutable custom-tag rules, and successful Actions. Never use admin bypass, directly push main, repeat the full local application matrix, approve a deployment, or combine tag publication with monitor/verify.
---

# Release CLI

Run from the repository root with an explicit custom tag:

    python3 skills/release-cli/scripts/release_cli.py inspect --tag vX.Y.Z+custom.NNN --pr <number>
    python3 skills/release-cli/scripts/release_cli.py promote-pr --tag vX.Y.Z+custom.NNN --pr <number> --notes-file release-notes.md
    python3 skills/release-cli/scripts/release_cli.py validate --tag vX.Y.Z+custom.NNN --pr <number> --notes-file release-notes.md
    python3 skills/release-cli/scripts/release_cli.py tag --tag vX.Y.Z+custom.NNN --pr <number> --notes-file release-notes.md
    python3 skills/release-cli/scripts/release_cli.py publish --tag vX.Y.Z+custom.NNN
    python3 skills/release-cli/scripts/release_cli.py monitor --tag vX.Y.Z+custom.NNN
    python3 skills/release-cli/scripts/release_cli.py verify --tag vX.Y.Z+custom.NNN
    python3 skills/release-cli/scripts/release_cli.py finalize --tag vX.Y.Z+custom.NNN

## Release Boundary

Release work is two-stage. Feature, fix, dependency and documentation changes
merge to `main` through ordinary PRs first (with a merge commit after required
checks); `release-cli promote-pr` is not used for them. A `release/*` candidate
branch starts from the latest `origin/main` and contains only release
preparation metadata (version files, `Dockerfile`/`backend/Dockerfile` build
args, the `planned` `UPSTREAM.md` row, generated examples and
`release-notes.md`). Never mix functional changes into a release PR; if a
release blocker is found, fix it on an ordinary PR merged to `main`, then
recreate or update the release branch from the new base and resubmit. See
[RELEASING.md](../../docs/RELEASING.md#two-stage-pr-flow).

The release candidate must use a `release/*` branch (excluding
`release/finalize-*`) and the `full` profile of `push-cli submit-pr`.
Release-candidate `promote-pr` accepts an explicit open, non-draft,
same-repository PR to the GitHub default branch. Finalization may
also resume its already merged PR through the independently verified path below.
For an open PR, its typed PR marker and
profile-specific `sub2api/local-validation` status must match the current head
and current default-branch base exactly.

Before enabling auto-merge, require repository Auto-merge and merge-commit
mode, an active default-branch `pull_request` rule, strict current-branch
policy, and every repository CI, security, and local-validation status context.
Wait for GitHub required checks, recheck the unchanged proof, then run protected
native auto-merge. Never pass `--admin` or directly call a merge API that
bypasses branch policy.

After a release-candidate merge, resolve the actual merge commit and require it
in `origin/main`. Verify its parents are exactly the recorded base/head and its
tree equals the fully validated PR-head tree. Recheck the full local status and
successful `pull_request` runs of `CI` and `Security Scan` at that head. A tag
cannot be created before this evidence matches. The tag-triggered Release
workflow independently repeats these checks instead of rerunning the complete
application matrix or waiting for main-push workflows.

## Tag and Publication

The tag workflow captures one source SHA, shares one frontend build and compiles
five targets independently; the publisher consumes verified archives. Only real
publication has write permissions and enters the release Environment. Read-only
branch/tag rehearsals export local OCI archives without registry login or
publication. Follow [the packaging contract](../../.github/release-tools/README.md).
Remote provenance and asset capture run through authenticated host `gh` only.
Validation containers receive source-bound offline evidence, never GitHub or
registry credentials. Containers build, inspect and hash the complete output;
host `gh` and Docker transport publish only those verified bytes.
CI-only submission remains inactive until the protected trusted-origin cutover
in [CI validation](../../docs/CI_VALIDATION.md) is verified.

Local metadata and deterministic tree checks use `tools/release_validation.py`
and the container environment defined in `CONTRIBUTING.md`: Colima Docker containers on
macOS, Docker inside WSL2 Debian/Ubuntu on Windows, and Docker on Linux. The
launcher handles Git/GitHub operations and container management. Missing runtime
or failed checks stop the operation without a host-validation fallback.

`validate` and `tag` require the merged PR number. They run only the focused
release metadata/notes/tag-absence gate; the complete application matrix was
already performed by `submit-pr` and GitHub Actions. The checked-out tree must
match the merged commit tree. `tag` creates one verified annotated local tag at
the PR's merge commit and never pushes it. External notes are staged temporarily
for container access and removed after the check. Container cleanup runs on
success and failure and preserves only current validation generations.

`publish` verifies that exact annotated tag is contained by the fetched default
branch and absent remotely. Before transfer it requires an automatic `release`
Environment limited to `v*+custom.*` tags with administrator bypass disabled,
plus an active no-bypass Tag ruleset that blocks custom-tag updates and
deletion. It then pushes only the named tag and returns. It never monitors,
verifies, uses `git push --tags`, or creates a GitHub Release manually.

`monitor` resolves the canonical remote annotated tag and observes its
tag-triggered Release workflow through automatic `Build and publish` completion.
When publication waits, the CLI rechecks the automatic Environment/tag policy.
Policy drift fails closed; transient waiting under a valid automatic policy
continues monitoring. The CLI never approves a deployment. `verify` is separate and requires that same remote tag, a
successfully completed workflow, non-draft Release, and both immutable pricing
assets.

## Finalization

After verification, `finalize` fetches the latest `origin/main`, creates a
deterministic `release/finalize-<version>` branch, and changes exactly one
`UPSTREAM.md` status from `planned` to `published`. It validates that historical
mapping independently from the current embedded version, synchronizes rollback
examples when a newer release has already been prepared, commits only the
mapping and those generated documentation updates, then invokes `push-cli
submit-pr --profile release-finalization --tag <tag>`. Push-cli regenerates the
complete expected tree from the recorded base and re-verifies the published
Release and immutable assets; it never runs the full application matrix for
this profile or commits/pushes main.

`finalize` discovers the exact submitted PR and invokes the complete `promote-pr`
policy automatically, omitting `--notes-file`. That form requires the matching typed tag proof,
deterministic branch, regenerated tree, published metadata, Release workflow,
and immutable assets. Each PR workflow classifies the tree once and omits full
jobs before runner/container allocation. The local proof, repository policy,
test aggregator and backend-security classifier must pass; only the five
full-suite contexts in [CI validation](../../docs/CI_VALIDATION.md#focused-release-finalization)
may be skipped for this independently verified profile. Never accept failed,
cancelled or missing evidence, or a skipped required check for an ordinary PR.

The branch commit has no skip marker. Protected auto-merge retains the exact
subject `docs(release): mark <tag> published [skip ci]` as the deterministic
finalization contract; no main-push validation workflow is triggered.
Reconfigure an existing auto-merge request if its subject differs. Finalization
succeeds only after verifying the actual merge's exact parents, tree, subject
and containment in `origin/main`; it does not wait for main workflows.
Positively identified pending checks/merge return status 2 with
the PR URL and retry command. Failed checks and API errors remain failures.
An already merged finalization can resume after independent proof, merge
parents/tree/subject, main containment, published Release and deterministic metadata verification.
An existing deterministic branch resumes its exact matching PR or its unsubmitted
Windows candidate, without resetting the branch or creating another commit.

## Safety

- Open-PR promotion requires current head/base to match the validation proof;
  merged-finalization resume requires merge parents/tree to match recorded proof.
- Never auto-merge without repository Auto-merge and required protected rules.
- Never use administrator bypass or treat the current account's admin role as
  permission to skip checks.
- Never tag an unmerged or untested commit, reuse a tag, retag, force push, or
  overwrite a published asset.
- Never publish when the release Environment or immutable custom-tag ruleset
  differs from the checked automatic policy.
- Never combine `publish`, `monitor`, and `verify`; each is independently
  resumable.
- Never switch branches with a dirty worktree or overwrite an existing
  finalization branch.

Read `references/release-cli.md` for action contracts, repository prerequisites,
recovery behavior, and exact state transitions.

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
