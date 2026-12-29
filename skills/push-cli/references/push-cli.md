# Push CLI Reference

## Action Contract

| Action | Local matrix | GitHub mutation | Result |
| --- | --- | --- | --- |
| `push` | None | Exact current-branch push | Fast intermediate branch publication. |
| `submit-pr` | Auto-scoped platform-container matrix; full for `release/*`; deterministic published-release gate only for release-cli finalization | Exact push, verified PR create/update, typed commit status | Final candidate with exact typed proof. |
| `check` | Auto-scoped platform-container matrix; `--profile full` runs everything | None | Read-only validation result. |
| `ensure` | Image preparation only | None | Runtime and validation image ready. |
| `watch` | None | None | Watches PR Actions at current HEAD; main pushes have no validation workflow. |

All actions run the GitHub CLI repository gate. `push` and `submit-pr` also
resolve and reject the default branch and require a clean worktree with no
unfinished Git operation.

## Fast Push

The only branch transfer is:

    git push origin HEAD:<current-branch>

Ordinary push returns after Git accepts the ref. It does not run the local
matrix and does not wait for Actions. Feature-branch pushes do not start remote
`CI` or `Security Scan`; those workflows run on pull requests, and Security Scan
also runs weekly. Neither workflow runs on `main` pushes. Use `watch` when
remote PR observation is needed. Use `submit-pr`, never ordinary push, for the
final PR candidate.

Release candidates reuse full PR-head evidence after exact merge parent/tree
verification. Finalization keeps focused PR workflows enabled and retains its
deterministic `[skip ci]` merge subject. Complete it through release-cli's exact
parents/tree/subject and main-containment checks. See
[the finalization contract](../../../docs/RELEASING.md#finalize-through-a-pr).

## Validated Submission

The default `auto` `submit-pr` performs this fail-closed sequence:

1. Fetch `refs/heads/<default>` into `refs/remotes/origin/<default>` without
   fetching tags.
2. Require that exact base commit to be an ancestor of HEAD.
3. Record the 40-character base and head SHAs.
4. Probe and launch the required platform validation container.
5. Classify the exact diff in-container, then run the impact-scoped matrix or the
   complete matrix for a `release/*` candidate.
6. Require a clean worktree and unchanged HEAD.
7. Refetch the default branch and require the same base SHA.
8. Push exactly `HEAD:<current-branch>`.
9. Create or update one PR and read back its exact base/head and unique typed marker.
   If an existing PR still shows a different head immediately after push,
   re-read it up to five times at three-second intervals. Require the same
   unique open PR number and validated base throughout. Use its refreshed
   body only after the head matches. A persistent mismatch, a changed PR or
   base, or an API error stops submission before marker and status writes.
10. Publish commit status context `sub2api/local-validation` for the head as the
    final GitHub mutation. Auto-merge may act immediately; no open-PR query follows.

Marker formats are implementation-owned and must occur exactly once:

    <!-- sub2api-submit-pr: {"base":"<sha>","head":"<sha>","profile":"full"} -->
    <!-- sub2api-submit-pr: {"base":"<sha>","head":"<sha>","profile":"focused","scope":"<digest>"} -->

`focused` is valid only for a non-release branch whose classifier selected the
impact scope. `release/*` candidates always use `full`; high-risk or unknown
ordinary changes also escalate to `full`.

For post-publication metadata, release-cli invokes:

    python3 skills/push-cli/scripts/push_cli.py submit-pr \
      --profile release-finalization --tag vX.Y.Z+custom.NNN

That proof additionally includes the exact tag. Before any mutation, push-cli
requires the deterministic branch, regenerates its complete expected tree from
the recorded base, and verifies the published Release and immutable assets. No
other caller or branch may use this profile.

The tree check runs through `tools/release_validation.py` in the same platform
container as the full profile. Published-tag, workflow, and asset queries stay
with the authenticated host CLI. Runtime or tree-check failure stops submission
before the branch push, commit status, or PR mutation. The profile runs only its
focused checks, not the full application matrix.

## In-Container Matrix

Every local full matrix runs one command at a time in inventory order,
followed by the production audit. Both `check` and `submit-pr` apply this
after classification, including release candidates and automatic upgrades.
Use `check --profile full --serial` for a standalone complete check.

Commands are maintained in `tools/validation_checks.py` and shared with CI.
`tools/validation_scope.py` selects the focused subset from the exact diff and
escalates high-risk changes to full. `docs/CI_VALIDATION.md` records coverage
ownership and pending authority cutover; the local proof remains required. CI
suites do not produce local success.

- Go module tidiness, unit tests, integration tests, and golangci-lint.
- Compress CLI, push CLI, release CLI, and admin CLI self-tests.
- Frozen pnpm install, lint, typecheck, full Vitest with V8 coverage, production build, and production
  audit exception policy.
- Release policy, release metadata, README synchronization, Codex outbound
  identity, and migration checks against the validated default-branch base.
- Shared CI-coverage, validation operations/workspace regressions, release archive/OCI/pricing/workflow regressions,
  image-script syntax and Go test build-tag regressions.
- Installer syntax, pinned Compose configuration parsing, Docker deployment security/resources, Caddy cache policy,
  and the Colima runtime/deployment regressions.

In a full run, the CLI, policy, deployment and packaging checks run first.
Each step runs once. A failure stops the sequence before the remaining
commands and produces no submission proof. Module tidiness precedes unit
and integration tests. Both seven-provider Go gates finish before lint and
frontend work. Only focused
runs may overlap lighter frontend checks with backend checks. Their backend
tests precede lint, and Go tests, lint and the production build share a memory
slot. Pass `--serial` to serialize focused checks without adding more steps.
The shared launcher sets `GOMEMLIMIT=6GiB` for Go processes, including cold-cache
lint, while preserving the exact matrix commands. This per-process soft
managed-memory target leaves runtime headroom and does not replace heavy-step
serialization or cap total VM RSS.
The launcher's fixed Node budget also keeps production TypeScript builds
independent of host heap defaults; see the
[shared memory budgets](../../../docs/CI_VALIDATION.md#containers-and-platform-coverage).
The frontend lane keeps install before lint, typecheck, full Vitest with V8
coverage, build, and per-tree production audit. Full validation is serial;
focused parallel runs permit two Vitest workers and `--serial` permits four.
Every command and lane reports elapsed monotonic time. A failure stops new steps
and joins already-running commands; neither scheduling mode can publish a
partial proof.

Colima Docker, WSL2 Docker and Linux Docker all run the same Compose
configuration gate inside the pinned validation image. It parses all four
maintained Compose definitions with the tracked `.env.example` using
`deploy/tests/docker-compose-config-test.sh`. It needs neither a daemon socket
nor private deployment configuration. macOS uses the verified Colima context
and matching builder for image builds, runs and cleanup.
After each validation attempt, successful or failed, validation containers use
`--rm`, so their writable VM/container snapshots are removed. The launcher
retains the `sub2api-validation:<toolchain-digest>` image matching the resolved
Go, Node, pnpm, golangci-lint, GoReleaser, govulncheck, Compose and PyYAML pins. Dependency caches use a
separate generation derived from that image plus the current Go and pnpm lock
inputs. Cleanup removes only stale Sub2API validation image and cache
generations and does not run a global container, image, builder, volume, or
system prune.

Every validation container is launched with the label `sub2api-validation=<generation>`.
Before `check`, `submit-pr`, and `ensure` build or ensure the platform image,
the launcher runs an idempotent cleanup so a run always starts clean after a
previous crash. Automatic cleanup also removes stopped project containers
(`status=exited` and `status=created`) matching that label, which is how a
hard-killed `--rm` container is reclaimed without a forbidden global prune.
If another labelled validation is running, defer automatic cleanup entirely.
Docker cleanup also prunes precisely owned validation BuildKit records; generic
base-image records and unrelated descendants are retained.

`push-cli clean --yes` is the explicit, manual full purge: it deletes every
`sub2api-validation` image, every dependency-cache generation, and all project
containers in the selected runtime/profile. Named Colima profiles have separate
host dependency-cache roots under the [validation operations policy](../../../docs/VALIDATION_OPERATIONS.md#scoped-cleanup).
Other projects and shared generic builder
records remain untouched.
It is never run automatically because deleting the current generation forces
the next validation to rebuild the whole toolchain and re-download every
dependency.

WSL starts an installed supported distribution when needed and holds an owned
foreground session until exit. Windows validation requires `--wsl-checkout` or
`SUB2API_VALIDATION_WSL_CHECKOUT` to name an independent checkout on the WSL2
Linux filesystem; `/mnt/*` Windows mounts and bind-mount validation are rejected.
The host and WSL checkout must have the same clean branch/HEAD and origin, and the
WSL checkout must contain the exact base commit. Validation then uses a disposable
exact-commit Linux checkout inside the container. Streaming progress, durable
summaries, proxy setup and precise cleanup ownership are documented in
[validation operations](../../../docs/VALIDATION_OPERATIONS.md).
For backend integration on WSL, the launcher provisions isolated PostgreSQL and
Redis on a disposable Docker network when fixture and network settings are unset.

## Recovery

- If ordinary push succeeds but remote Actions fail, fix on the branch and push
  again; no local proof was issued. Feature branches only have remote runs after
  a pull request exists.
- If `submit-pr` validation fails, no push/status/PR mutation occurs.
- If the default branch changes during validation, rerun `submit-pr` after
  updating the branch.
- If push succeeds but status or PR creation fails, rerun `submit-pr`; the
  selected matrix runs again and the exact matching PR may be reused.
- If the PR head changes later, its old status and marker cannot authorize
  release promotion.
