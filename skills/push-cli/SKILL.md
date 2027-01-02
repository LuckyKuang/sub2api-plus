---
name: push-cli
description: >-
  Safely push Sub2API Plus working branches and submit the final locally
  validated pull request. Use when the user asks to push code, publish the
  current branch, run the repository validation matrix, create or update a
  pull request, or verify branch CI. Ordinary push is fast and never runs the
  local matrix. submit-pr is the only final promotion boundary: its default
  auto profile requires the latest default-branch base, classifies the exact
  candidate inside the platform validation container, runs impact-scoped checks
  for ordinary PRs or the full matrix for release/* branches, binds the result
  to exact base/head SHAs plus a focused scope digest, pushes, creates or reuses
  and verifies the pull request, then publishes the local-validation commit
  status. The release-finalization profile is reserved for
  release-cli and requires a verified tag plus an exactly regenerated metadata
  tree. Never push the repository default branch.
---

# Push CLI

The required local proof is still active. Ordinary PRs use deterministic
impact-scoped validation; release candidates use the full matrix. Complete CI
coverage does not authorize removing the local proof until the enforceable
trusted-origin and protected-cutover requirements in
[CI validation](../../docs/CI_VALIDATION.md) are satisfied.

Run commands from the repository root:

    python3 skills/push-cli/scripts/push_cli.py push
    python3 skills/push-cli/scripts/push_cli.py submit-pr
    python3 skills/push-cli/scripts/push_cli.py check
    python3 skills/push-cli/scripts/push_cli.py check --profile full --serial
    python3 skills/push-cli/scripts/push_cli.py ensure
    python3 skills/push-cli/scripts/push_cli.py watch
    python3 skills/push-cli/scripts/push_cli.py clean --yes

`clean --yes` manually deletes Sub2API validation images, caches, and containers
for the selected runtime/profile (no `--yes` rejects). It is never automatic and deletes the current
generation, forcing the next validation to rebuild the toolchain and re-download
dependencies.

`push` performs an authenticated exact-ref push of the clean current working
branch. It does not probe a container runtime, run local tests, create a pull
request, or wait for Actions. It rejects the GitHub default branch, detached
HEAD, unfinished Git operations, an unexpected remote, and every force/tag/all
push form.

`submit-pr` is the final promotion action. Its default `auto` profile fetches
the current GitHub default branch, requires that commit to be contained by the
candidate branch, records the exact base and head, and classifies the candidate
inside the platform validation container. Ordinary branches run the
impact-scoped matrix; `release/*` branches run the complete matrix. After
validation it refetches the default branch and requires the worktree, base, and
head to be unchanged. It then pushes the exact head, creates or reuses one pull
request to the default branch, reads back its exact base/head/profile/scope
marker, and finally publishes the profile-specific
`sub2api/local-validation=success`. Auto-merge may act immediately after
success. No open-PR lookup follows that final mutation.

An existing PR may briefly show the previous head after a push. Before
updating its marker the CLI retries that read up to five times at three-second
intervals. The same unique PR and validated base must remain in place.

`release-cli finalize` alone invokes `submit-pr --profile
release-finalization --tag <tag>`. That path requires the deterministic branch,
regenerates the complete expected tree from the recorded base, and verifies the
already published Release and immutable assets. It does not start the full
application matrix; the focused tree validation still runs in the platform
validation container. Treat the profile and tag as implementation
inputs; do not use them to accelerate an ordinary or release-candidate PR.

`check` defaults to the same auto classification without pushing or creating a
PR. `--profile full` explicitly selects the complete matrix. Both `check` and
`submit-pr` execute every full matrix serially, including automatic escalation
and release candidates. Policy and packaging checks precede the Go and
frontend application suites. Revalidate an interrupted candidate to obtain
proof. Focused runs may overlap light checks by default.
`--serial` also serializes focused runs without changing their scope.
`ensure` only prepares the runtime and image. `watch` observes
pull-request Actions for the current branch and SHA when a PR exists; there are
no main-push validation runs. Release candidates reuse successful full PR-head
evidence after verifying exact merge parents/tree, and finalization keeps its
independent deterministic merge verification.

## Two-Stage PR Flow

Ordinary feature, fix, dependency and documentation changes land on `main`
through an ordinary (non-`release/*`) pull request: run `submit-pr` (focused
impact profile with conservative escalation), wait for every required PR check,
and merge with a merge commit. `release-cli promote-pr` is not used for an
ordinary PR; it accepts only `release/*` candidates and the deterministic
finalization PR. A `release/*` branch is created from the latest `origin/main`
after those PRs are merged and contains only release preparation metadata
(version files, the `planned` `UPSTREAM.md` row, synchronized examples and
`release-notes.md`). Never mix feature or fix changes into a release PR; fix a
release blocker on an ordinary PR, merge it to `main`, then recreate or update
the `release/*` branch from the new base and resubmit. See
[RELEASING.md](../../docs/RELEASING.md#two-stage-pr-flow).

## Mandatory GitHub CLI Gate

Every action requires an installed and authenticated GitHub CLI. Resolve the
origin repository exactly as `LuckyKuang/sub2api-plus`, verify repository
access and push permission, and resolve the default branch from GitHub. Never
run `gh auth login` automatically or fall back to another credential or HTTP
client. That CLI is the host installation: the validation container carries no
GitHub identity and never performs a remote GitHub operation. When `gh` is
absent, unauthenticated, or missing a required scope, stop and report it rather
than routing the request through a container, a raw API call or another token.

Before an authorized push, configure Git transport with `gh auth setup-git`.
Git transfers only `HEAD:<current-branch>`. Never use `--force`, `--all`,
`--tags`, or another local ref.

## Validation Runtime

Only `check`, `submit-pr`, `ensure`, and `clean` access the validation runtime.

- macOS: Colima with Docker, Compose and Buildx only. Use the verified Colima profile's
  explicit Docker context and matching builder; see the
  [macOS setup](../../docs/VALIDATION_OPERATIONS.md#macos-colima).
- Windows: Docker inside WSL2 Debian or Ubuntu only. Validation source must be
  an independent checkout on the WSL2 Linux filesystem, supplied with
  `--wsl-checkout` or `SUB2API_VALIDATION_WSL_CHECKOUT`; `/mnt/*` Windows mounts
  are forbidden. Keep editing on the host, push with this CLI, then pull the
  WSL checkout before validation. The launcher starts an installed supported
  distribution if stopped and owns its foreground session until the action ends.
- Linux: directly reachable Docker Engine and Compose plugin.

Every full-profile or impact-scoped Go, frontend, Python policy, installer, and
lifecycle check runs inside `deploy/Dockerfile.validation`. Host processes may
only perform GitHub/Git gates, runtime probes, image management, scope output
handling, or container launch. Focused release metadata and deterministic
finalization checks use the same container environment; there is no
host-validation exception.
The shared launcher fixes the Go and Node memory budgets described in
[CI validation](../../docs/CI_VALIDATION.md#containers-and-platform-coverage),
so local and CI builds do not inherit different host defaults.
WSL validation checks require a clean standalone Linux checkout with the same
branch/HEAD and origin as the host candidate, then use an exact-commit disposable
Linux checkout inside the container. Windows bind-mount validation is rejected.
WSL checks that select backend integration provision disposable PostgreSQL and
Redis unless an explicit fixture or validation network is configured. Complete commands, progress/report
retention, proxy handling and scoped BuildKit ownership are in
[validation operations](../../docs/VALIDATION_OPERATIONS.md).
After every container validation attempt, push-cli relies on `--rm` to remove
the one-shot container and its writable snapshot. It retains only the current
deterministic project validation image and dependency-cache generation, and
removes stale Sub2API validation generations. Cleanup is mandatory on success
and failure and never invokes a global prune that could affect unrelated
projects or runtime resources. Validation containers carry the label
`sub2api-validation=<generation>`; `check`/`submit-pr`/`ensure` run an idempotent
image/cache cleanup before ensuring the image. Docker also removes stopped
project containers by label and status, including leftovers from a hard kill.
`clean --yes` authenticates
before deletion, releases labelled project containers before deleting their
images, removes current/historical dependency caches and precisely owned
validation BuildKit records, and retains diagnostic summaries.

## Pull-Request Proof

The PR body contains one machine-readable typed marker and its head commit
carries the profile-specific `sub2api/local-validation` status description.
`full` binds base/head and forbids a tag. `focused` binds base/head plus the
canonical scope digest. `release-finalization` binds base/head/tag. A later
branch commit has no matching status; a later default-branch update no longer
matches the marker. Either condition requires another `submit-pr`; never edit
the marker or status manually.

`submit-pr` creates a ready PR by default. `--title` and `--body-file` may
provide reviewed PR text. If exactly one open PR already exists for the same
head/base, update only its validation marker. Refuse ambiguous PRs or mismatched
head/base SHAs.

## Safety

- Never push the repository default branch, a dirty worktree, detached HEAD,
  or an unfinished merge/rebase/cherry-pick/revert.
- Never imply that ordinary `push` performed local validation.
- Never publish a success status until the post-matrix base/head/worktree
  recheck and exact branch push both succeed.
- Never request `release-finalization` outside release-cli or accept it without
  exact deterministic-tree and published-release verification.
- Never create a PR for a stale default-branch base.
- Never run the matrix on the host or silently downgrade tool versions.
- Treat a local validation failure as a hard stop before push or PR mutation.

Read `references/push-cli.md` for the exact matrix, proof format, and recovery
rules. Use `scripts/push_cli.py` for every push or submission action.
