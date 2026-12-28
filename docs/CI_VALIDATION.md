# CI validation coverage and migration

Validation is tiered by exact candidate scope. Ordinary pull requests classify
the impact and run the selected container checks. Release-candidate branches
(`release/*`, excluding `release/finalize-*`) run the complete matrix, and
pushes to `main` do not repeat either matrix. The local `submit-pr` proof remains
required even when CI passes. The proof binds the validated base and head. If GitHub still
reports the previous head after a push, the [submission tool](../skills/push-cli/references/push-cli.md)
can briefly recheck the same open PR. A mismatch never authorizes proof or
status publication.

## Maintained check definitions

[validation_scope.py](../tools/validation_scope.py) classifies the exact
`base...head` diff. [validation_checks.py](../tools/validation_checks.py) owns
both the complete inventory and its impact-selected subset, shared by local
validation and CI. [ci_validation.py](../tools/ci_validation.py) launches them
through [validation_runtime.py](../tools/validation_runtime.py). Host launchers
inspect metadata, manage images/caches and launch containers; application,
policy, scope-classification and deterministic-tree checks execute inside
containers.

Ordinary PRs select Go packages and reverse dependencies, frontend files and
related Vitest tests, deployment checks, and security lanes from changed paths.
Vue (`frontend/`) and React (`frontend-react/`) source trees are classified
independently: candidate-only source changes do not run Vue checks, and Vue
changes do not silently substitute for candidate coverage. Shared entrypoints,
dynamic imports and any non-source package/lock/test configuration escalate to
the full matrix. `tools/frontend-migrate/`, `frontend-migration.json`,
`frontend-unit-crosswalk.json`, and the unit-parity gate/schema are
validation-owned high-risk paths. Existing workflow/security/provider high-risk
and unknown/empty-path escalation remains unchanged. Both production frontend
suites remain in the full profile throughout dual-tree migration. A focused proof binds the exact
base/head and canonical schema-2 scope digest, including both trees' selected
files and full-suite flags.

The local launcher runs every resolved full matrix one step at a time,
including escalations from ordinary PRs and all release candidates. It runs
repository policy, deployment, release packaging and tooling regressions
before the Go application suites. A failure there stops the run before Go
module checks, unit and integration suites, lint and frontend work. The
frontend production audit runs last. Focused local checks can opt into
serial scheduling without expanding their scope. Separate CI jobs retain
their own scheduling and required status checks.

The full integration command uses `go test -count=1 -tags=integration ./...` in
both local submission and CI. PostgreSQL/Redis availability and fixture state
must be exercised in the current run. Setup and environment reads before
`TestMain` calls `m.Run` are outside Go's test-input logging, and remote service
state cannot be established by a cached test result. This disables only test
result reuse; the pinned compilation and dependency caches remain available.
Local WSL2 submission starts disposable PostgreSQL and Redis for selected
integration checks when no explicit fixture or network settings are supplied.
The [validation operations](VALIDATION_OPERATIONS.md) guide owns their lifecycle.

| Context / lane | Coverage | Relationship to local full |
| --- | --- | --- |
| `deployment-config` | Installer syntax and real archive/resource installation regressions, pinned in-container Compose parsing, real Redis authentication/readiness regressions, Docker security/gateway/resources, Caddy policy | Union of local and CI deployment checks; runtime regressions run in repository policy |
| `test` | Full unit suites on Linux amd64 and arm64; Docker-backed integration on amd64 | Same Go commands, additional architecture coverage |
| `frontend` | Vue frozen install, lint, typecheck, full Vitest with V8 coverage, required seven-provider Vue/API cases, production build/locales; independent React candidate frozen install, lint, typecheck, Vitest with V8 coverage, reviewed case-level unit parity, locales, production build, Playwright E2E and layout tests | Complete local coverage for both dual-tree packages; critical-only tests cannot substitute |
| `golangci-lint` | Complete backend lint | Same command |
| `repository-policy` | CLI/release/CI regressions, dual-tree package/script/lock contract, frontend-migrate tests, test-tag rules, identity, README, metadata and migrations | Shared full definition including local-only checks |
| `goreleaser-config` | Pinned configuration check with embedded Plus version | Additional CI check |
| `backend-security` | Pinned govulncheck | Additional security coverage |
| `frontend-security` | Production audit and documented exception gate for each package independently | Same local audit helpers; no duplicate audit in frontend CI |

For both `full` and `focused`, the required `test` context requires the native
unit jobs and integration lane to succeed. Unselected focused lanes run an
explicit successful no-op so required check names stay stable; failed, cancelled
or accidentally skipped dependencies cannot pass through the aggregator.
Verified finalization instead requires successful repository policy and
deliberately skipped unit/integration jobs. Missing or unknown profiles and
failed policy always fail the aggregator.

`CI` and `Security Scan` run on pull requests; Security Scan also runs weekly.
Neither workflow runs on `main` pushes. Release-candidate PRs use `full`;
ordinary PRs use `focused` unless the classifier escalates them.
The full local command inventory also runs CI regression tests and
gateway/test-tag checks formerly owned only by CI.
Release archive, workflow, OCI integrity and immutable pricing regressions and
the image script syntax check are also in the full local and CI profiles.
Admin CLI regressions run the real command against loopback HTTP fixtures in
both local full validation and the CI repository-policy lane. They cover the
JWT/password/TOTP export contract, body-only scope, output privacy and failures;
they never operate a deployed instance.
Validation operations/workspace regressions also run in repository policy and
the local full profile. They cover scoped cleanup, WSL lifecycle/encoding,
download failure, live progress, exact source isolation and PR proof ordering.

The image resolves Go, Node, pnpm, lint, GoReleaser, govulncheck, Compose and PyYAML from repository
declarations. Node uses an exact Node 24 LTS pin in
[`validation_runtime.py`](../tools/validation_runtime.py), mirrored by the
[`Dockerfile.validation`](../deploy/Dockerfile.validation) default, and must meet
the frontend's declared minimum engine version. The image identity includes
these pins and the Dockerfile. Each package must declare the same pnpm pin and
Playwright pin; both trees must also declare matching `vitest` and
`@vitest/coverage-v8` pins. The React candidate must retain non-empty
`lint:check`, `typecheck`, `test:run`, `test:coverage`, `check:i18n`, `build`,
`test:e2e` and `test:layout` scripts plus its own `pnpm-lock.yaml`. Repository
policy rejects missing or mismatched declarations before promotion. Focused
source checks use `vitest related` without coverage; full and escalated focused
checks run `test:coverage` and enforce the configured bootstrap floors. Vue/Go
dependency generation retains its own
identity; a separate candidate generation hashes `frontend-react/package.json`
and `frontend-react/pnpm-lock.yaml` under candidate-specific paths, so a
candidate lock change does not rotate Vue's generation. Remote dependency-cache
keys bind both generations and restore Vue and candidate caches into separate,
matching generation directories with non-overlapping restore prefixes. Historical
Vue-only inputs skip the candidate cache path. Cleanup retains exactly the two
current generations and removes stale generations. Cache layout version changes invalidate old layouts.
Vue and candidate `node_modules` are
mounted separately (`frontend-node-modules` and
`frontend-react-node-modules`), so neither install overwrites the other. Immutable
historical release/finalization inputs that predate `frontend-react` retain
Vue-only toolchain/cache identity; current repository policy still requires the
candidate and its complete contract. The pnpm store is explicitly
bound to the mounted Linux dependency generation rather than the source disk.
Frozen installation explicitly disables pnpm's modules-purge confirmation;
an offline regression checks actual dependency reconstruction and lockfile refusal,
rather than accepting a zero exit at an unanswered prompt.
Remote dependency caches use a primary key that includes OS, runner
architecture, lane, the exact toolchain/dependency generation and the triggering
commit SHA. Restore keys repeat the same OS, architecture, lane and generation
prefix, so another commit in that exact generation may be reused while a
different image, toolchain or lock generation never matches. When the default
branch checks out source whose HEAD differs from `github.sha`, dependency-cache
restore and save are disabled. GitHub ref visibility still applies. A separate
read-only manual `workflow_dispatch` cache-warm workflow, restricted to the
repository default branch at the triggered commit, restores or builds the
validation image for amd64 and arm64 before warming only the frontend and five
Go binary-target dependency lanes. It does not warm publication or rehearsal
packaging lanes, run validation or packaging, upload artifacts, forward
credentials to warm tasks or publish anything. No validation image is pushed to
a registry. Every Release job invokes `prepare-validation` directly. The
preparation job calls it after source checkout and toolchain-input staging,
while binary and packaging jobs call it after `release-source` stages their
source and context inputs. Restore and save then address the exact
dependency-generation directory. The [release packaging
contract](../.github/release-tools/README.md) explains why matching cache keys
alone do not establish reusable entries.
Pull-request CI and security scans use the same direct-step contract. For every
lane selected by the `repository-policy` or `backend-security` classifier in a
full profile or verified focused scope, `prepare-validation` runs directly
before `run-validation-lane` with the same lane condition. Excluded focused
lanes skip preparation and retain only the required no-op check. The classifier
outputs, lane selection and validation coverage remain unchanged.
Go security patch updates synchronize `backend/go.mod`, all application
Dockerfiles and the validation Dockerfile default. The backend security lane
scans the pinned compiler's standard library as well as application modules;
standard-library findings require updating that compiler, not an audit exception.
The [Go release history](https://go.dev/doc/devel/release#go1.27.5) records the
`encoding/json`, `net/http` and `mime/multipart` security fixes in the patch
adopted for GO-2026-7037 and the earlier `net/http` fixes for GO-2026-6859.
The image includes GCC and libc development headers so focused Go race tests
can execute with `CGO_ENABLED=1` under the same pinned container toolchain.
Compose's official Linux binary is pinned by `.tool-versions`, verified against
its release checksum and embedded version, and used only for `config --quiet`
against the four maintained Compose files and the tracked `.env.example`,
with explicit inert external-service values for the standalone template.
This shared local/CI gate needs neither a Docker socket nor deployment secrets;
there is no host-side Compose-validation exception.
Running an ordinary unit suite does not imply that its race profile was run.
The exact Playwright pin also determines the image's Chromium revision. Real
browser management tests use a separate root-owned disposable-service runner;
the full frontend lane's critical Vue/API tests do not imply browser execution.
The isolated management runner selects `--frontend-target frontend-react` to
typecheck, serve and execute the candidate's own Playwright configuration;
it never falls back to Vue when candidate browser inputs are missing. The
default remains `frontend`. Its separate real-service runner is not replaced
by the candidate package's standalone `test:e2e` gate.
Production Vue audits use `.github/audit-exceptions.yml`; React audits use
`.github/frontend-react-audit-exceptions.yml`, so an accepted Vue advisory cannot
suppress the candidate finding.
Release frontend builds share the `frontend` cache lane with pull-request CI
under the same exact OS, architecture, toolchain and lock generation. They still
run frozen installation and the complete production build. The frontend builds
once after release provenance on the same prepared runner, using the loaded
validation image in a distinct disposable container to avoid a second restore.
Binary targets retain separate cache lanes, while publication and read-only
rehearsal use distinct `release-publisher` and `release-rehearsal` package lanes.
Production builds force `vue-tsc -b --force` so restored incremental compiler
state cannot bypass the full compiler or conceal heap exhaustion. Lane execution
writes private JSON summaries with exact head/base/toolchain/cache identity,
initial dependency-cache presence, step timing and aggregate container counters.
These summaries neither establish remote cache hits nor replace submission proof.

## Wait states versus deadlock

`mergeStateStatus=BLOCKED` reports unmet required items. It is not evidence of a
stall, and it must be resolved from the checks rather than from the wait itself.

The required contexts of the `Protect main release promotion` ruleset include
`test`. `.github/workflows/backend-ci.yml` produces that context only after its
matrix jobs finish, because the job re-checks the results selected by the
verified profile. Its absence early in a run is expected, and `BLOCKED` is the
normal state until it appears. The aggregate waits for both native unit runners,
including `test-unit-arm64` on `ubuntu-24.04-arm`, and the integration job.

Distinguish waiting from a real fault with `gh pr checks <number>` plus a
job-level query:

    gh api repos/<owner>/<repo>/actions/runs/<run_id>/jobs \
      --jq '.jobs[] | "\(.name) | \(.status) | \(.conclusion // "-")"'

- `in_progress`: genuine progress. Wait; do not cancel or re-push.
- `queued` with no runner assigned: a capacity or label problem. Waiting cannot
  resolve it, so after roughly fifteen minutes treat it as an infrastructure
  failure and stop instead of polling the same run.
- missing entirely: a required context no workflow produces, or a branch that
  never triggered CI. Fix the configuration; waiting is pointless.

Never cancel a run, rewrite the proof, or push an empty commit merely because
the aggregate context has not appeared yet.

## Containers and platform coverage

CI uses Docker on Linux and executes unit suites natively on amd64/arm64.
Local checks use Colima Docker containers on macOS, Docker in supported
WSL2 Debian/Ubuntu, or Docker on Linux, with existing scoped cleanup.
The shared launcher fixes `GOMEMLIMIT=6GiB` inside its 8-GiB validation container,
so cold-cache Go lint leaves headroom without changing the command, linter scope
or heavy-step scheduling. This is a per-process soft managed-memory target;
non-Go memory and aggregate process RSS remain outside that target. Host
environment values cannot disable or replace the declared container setting.
The same launcher sets `NODE_OPTIONS=--max-old-space-size=4096` for a 4-GiB
Node old-space budget. Node's host-dependent default can be about 2 GiB on
GitHub runners and exhaust the heap during the full production `vue-tsc` build.
The fixed budget applies to local and CI containers and cannot be replaced by
host `NODE_OPTIONS`. It is a per-process old-space limit, not a total RSS cap;
the 8-GiB container limit and existing heavy-step serialization remain in force.
WSL local checks require an independent checkout on the WSL2 Linux filesystem,
reject `/mnt/*` Windows mounts, and use disposable exact-commit Linux checkouts
inside the validation container. Host edits are pushed before the WSL checkout is
pulled and validated. Local and CI checks share streaming output, report mounts
and scoped cleanup. See [validation operations](VALIDATION_OPERATIONS.md) for
lifecycle, network handling and evidence retention.

Colima runtime regressions verify profile/socket/context selection, resource
requirements, Buildx driver/node binding, profile-isolated dependency cleanup,
scoped Docker/Buildx operations and forbidden fallbacks. Deployment
checks cover maintained Compose security/resources and actual Redis probes.
Mocked runtime tests do not establish live platform integration; record an
actual launcher smoke result separately.

Redis health regressions also execute the actual deployment probe commands
against test-owned foreground Redis servers on private Unix sockets. The image
includes `redis-server` and `redis-tools` for this coverage. No live Redis or
TCP port is used; every child is terminated and waited for before removing its
temporary directory. Compose credential bindings are checked with stale
inherited authentication before executing the real Redis health probes.

Docker integration runs on a dedicated ephemeral GitHub Linux VM. Only that
validation lane may mount the VM's Docker socket and matching CLI and use host networking
for testcontainers ports. It has read-only GitHub permissions, no publication
or proof-producer credentials, and no persisted checkout credentials. The socket
grants control over the candidate VM; privileged result production must never
share that VM. Testcontainers and one-shot cleanup remain scoped to the job;
no global prune or live deployment services are used.
Release image packaging uses the socket only in its separate publisher or
read-only rehearsal VM; publisher credentials never enter candidate validation.

The classification action also runs its deterministic-tree checks inside the
validation container. It stages output in a temporary mounted file, copies
metadata to GitHub outputs, and removes the temporary file on success/failure.

## GitHub identity boundary

GitHub credentials stay on the authenticated workflow host. CI and Release
containers accept no `GH_TOKEN`, `GITHUB_TOKEN`, GitHub credential store or
registry authentication. Host `gh` captures remote provenance and immutable
assets; containers validate only the exact-source offline evidence. Publication
uses host `gh` and Docker transport only after container checks complete.
Finalization captures verified published-tag metadata on the host and checks its
repository/tag/target against the local immutable tag inside the container before
the focused metadata lane. No application validation moves to the host.

## Focused release finalization

Only an independently regenerated deterministic tree for an already verified
published tag may use `release-finalization`. Published tag, Release-workflow
and immutable-asset queries remain mandatory. Repository policy then runs the
focused published mapping check inside the container. Full application,
frontend and vulnerability suites are omitted for this verified profile.
Ordinary release preparation remains full-profile. Preparing/reusing a
toolchain image is not repeating the application matrix.

CI classifies once in `repository-policy`, which verifies the published Release,
immutable assets and focused mapping for finalization. Full-suite CI jobs are
skipped before allocating runners/containers only for that verified profile.
Security Scan classifies once in `backend-security`; finalization omits its
vulnerability scan and skips `frontend-security`. Ordinary focused PRs retain
all selected applicable suites; release candidates and scheduled scans use the
complete suites.

Existing required status contexts remain unchanged. Finalization promotion
requires `sub2api/local-validation`, `repository-policy`, `test` and
`backend-security` to pass. Only `deployment-config`, `frontend`,
`golangci-lint`, `goreleaser-config` and `frontend-security` may report `SKIPPED`.
Failed, cancelled, missing or unknown skipped contexts cannot authorize merge.
These exceptions apply only after independent typed-proof, publication and
deterministic-tree verification. Ordinary promotion rejects every skipped
required check.

Finalization branch commits keep PR workflows enabled. Protected auto-merge
retains the exact subject `docs(release): mark <tag> published [skip ci]` as
the deterministic finalization contract. No CI or Security Scan workflow is
triggered by the resulting main push. Completion checks the actual merge's
exact parents, tree, subject and containment in main without waiting for absent
main workflows. Weekly security scans remain unchanged.

Release provenance no longer depends on post-merge main workflows. The
release-candidate PR must have a `full` local proof and status, successful
`pull_request` runs from the expected workflow files at its exact head, and a
merge whose parents are exactly the recorded base/head and whose tree equals
the validated head tree. `CI` and `Security Scan` expose the PR number and event
base SHA in their run names. Promotion and tag verification match those values
and require successful jobs for every full-matrix lane, including ARM64 unit
tests. The tag workflow repeats these checks independently before any build or
publication.

## CI authority cutover prerequisites

These coverage jobs do not publish local-success or replacement-success
statuses. PR-controlled workflow names alone cannot replace local proof.
The focused profile is now the ordinary-PR policy, while CI-only submission
remains inactive. Before CI-only submission is activated:

1. Finish coverage/platform accounting and capture successful full/focused CI
   at exact inputs.
2. Establish an approved protected controller/definition, isolated read-only
   candidate jobs and metadata-only privileged result production.
3. Enforce the approved required workflow or exclusively controlled producer
   identity in actual protection. A generic Actions app/check name is insufficient.
4. Bind proof to repo/PR, base/head, tested merge SHA/tree, profile/tag,
   definition/pins, run ID/attempt and all applicable required jobs. Reject
   missing/skipped/failed/foreign/stale evidence.
5. Require the new gate before removing the old one; synchronize CLI proof,
   promotion, repository rules and docs. Submit migration under the old rules.
  Preserve exact full PR-head evidence plus merge parent/tree verification for
   release candidates and the independent finalization exception above.

Inspection found an active strict default-branch ruleset with required local,
CI and security contexts and no bypass actors. This is a personal repository
with no configured Actions secrets at inspection. An enforceable exclusive
producer remains a prerequisite, so the local scoped proof remains mandatory.
A maintainer's broad interactive OAuth credential must not be placed in
candidate jobs as a workaround.

## Focused checks

While editing, check the affected behavior first. For example, run the
release policy suite after editing a workflow, the operations suite after
changing report recovery, or the relevant Vitest files after changing a
component. These checks accept a working tree with pending edits and issue
no submission proof. Resolve failures before starting a full matrix.

Inside the prescribed validation container:

```bash
python3 tools/test_validation_scope.py
python3 tools/test_ci_validation.py
python3 tools/test_validation_operations.py
python3 tools/test_release_policy.py
python3 skills/push-cli/tests/test_push_cli.py
python3 skills/release-cli/tests/test_release_cli.py
```

For host orchestration of a focused local container check:

```bash
python3 tools/ci_validation.py ensure
python3 tools/ci_validation.py exec -- python3 tools/test_ci_validation.py
```

The helper performs no push, PR creation, successful local status or release
publication. Final submission still uses the maintained push-cli entrypoint.
