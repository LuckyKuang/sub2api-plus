# Validation operations

The exact base/head local proof remains mandatory. Use focused container checks
while editing, settle UI behavior, commit the final candidate, then run
`skills/push-cli/scripts/push_cli.py submit-pr` once on that candidate. Its
`auto` profile selects impact-scoped validation for an ordinary branch and the
full matrix for a `release/*` candidate. A new head or default-branch base
requires a new proof. CI may run alongside local validation for the same
candidate; neither result substitutes for the other.

Release work follows the same two-stage flow: ordinary feature, fix,
dependency and documentation PRs merge to `main` first using impact-scoped
validation, then a preparation-only `release/*` PR created from the latest
`origin/main` runs the full profile and is promoted through release-cli. See
[RELEASING.md](RELEASING.md#two-stage-pr-flow).

For a standalone complete check on a clean candidate, run
`python3 skills/push-cli/scripts/push_cli.py check --profile full --serial`.
Every local full run follows the shared inventory sequentially and stops on
the first failed command. This includes automatic escalation under `check`
and `submit-pr`. The `--serial` flag alone preserves auto selection and
can also serialize a focused run. Each tool retains its own worker settings.

## macOS Colima

macOS validation and deployment use Colima with the Docker runtime, Compose and
Buildx. Prepare the runtime as described in [the Colima guide](../deploy/COLIMA.md).
Use at least four CPUs and eight GiB VM memory; the validation container keeps its
existing four-CPU/eight-GiB limit, Go memory target and Node heap budget.

```bash
colima start --runtime docker --cpus 4 --memory 8 --activate=false
python3 skills/push-cli/scripts/push_cli.py ensure
```

`SUB2API_COLIMA_PROFILE` selects a profile (default `default`, including an empty
value). The launcher reads `colima --profile <profile> status --json`, requires a
running Docker runtime and sufficient VM resources, and checks the profile's
`docker_socket` against its Docker context endpoint. Context names follow
Colima's [profile convention](https://colima.run/docs/profiles/): `colima` for
`default`, `colima-<profile>` otherwise. Every image, run, Compose and cleanup
operation uses explicit `docker --context <context>`; builds and Buildx cache
operations select the matching builder explicitly. Global Docker context,
`DOCKER_HOST`, `DOCKER_CONTEXT`, `BUILDX_BUILDER` and `BUILDKIT_HOST` cannot redirect
these operations. The launcher neither changes the global context nor starts,
resizes or stops a profile. An unavailable/wrong runtime, mismatched endpoint or
missing Compose/Buildx is a hard failure. Buildx must use the `docker` driver
with exactly one running node on that context/socket; a stored builder sharing
the context name cannot substitute a foreign endpoint.

For a named profile, start it explicitly and bind the same name to the launcher:

```bash
colima start validation --runtime docker --cpus 4 --memory 8 --activate=false
SUB2API_COLIMA_PROFILE=validation python3 skills/push-cli/scripts/push_cli.py ensure
```

For isolated PostgreSQL/Redis fixtures, create a project-owned Docker network in
that context and pass its name as `SUB2API_VALIDATION_DOCKER_NETWORK`. The
launcher attaches the validation container to it; forward fixture DSNs and
Redis bindings by environment name as usual. The variable defaults to unset
(the Docker default network), accepts a single project-owned network name and cannot be
combined with `SUB2API_VALIDATION_WSL_NETWORK`. Remove owned fixture services
and their network after each attempt. Never use a running application's data
or print full Docker/Compose inspection output. Reserved `host`, `none` and
`bridge` values are rejected; WSL host networking keeps its dedicated option.

## WSL lifecycle and arguments

On Windows, the launcher selects only installed WSL2 Debian/Ubuntu distributions,
preferring a running distribution. Invoking a stopped supported distribution
starts it and allows a bounded Docker-readiness retry. Docker Engine and Compose
must be available there; the launcher never starts host Docker or installs a
daemon automatically.

Windows validation must read source from an independent checkout on the WSL2
Linux filesystem. Pass that absolute Linux path with `--wsl-checkout` or
`SUB2API_VALIDATION_WSL_CHECKOUT`; `/mnt/*` Windows mounts are rejected. Keep
editing on the host, commit and push through `skills/push-cli`, then run
`git pull` in the WSL checkout before validation. The launcher verifies that the
host and WSL checkout have the same clean branch and HEAD, that the WSL checkout
is a standalone clone with its own `.git` directory and matching origin, and
that the exact base commit is available. It never translates a Windows drive
path into a validation source.

An owned foreground `cat` process with piped stdin holds the selected WSL session
for the action. Success, failure and interruption close stdin and join the child.
No detached sleep, user startup task, systemd change or global WSL setting is
needed. This protects a validation action, not an unattended business deployment.
Use `wsl --exec` argument arrays so the default shell cannot reinterpret paths,
regular expressions or parentheses. WSL UTF-16 output is decoded before parsing.
Launcher output uses UTF-8 so Unicode tool progress cannot fail on a Windows
legacy code page. CI helper invocations own the same foreground WSL session.
Host-launched CI lanes enter `tools/ci_validation.py` relative to the mounted
repository working directory; Windows drive paths never become Linux script
arguments. This keeps focused policy lanes available through the same container
boundary as local submission.

When `check` or `submit-pr` selects backend integration on WSL2, an otherwise
unconfigured launcher starts PostgreSQL and two Redis processes on a temporary
Docker network. The image digests are declared in
[`validation_fixtures.py`](../tools/validation_fixtures.py). The repository and
Prompt Audit suites use separate databases and Redis processes. No fixture port
is published. The launcher removes its containers, attached volumes, and
network on completion or failure. Explicit fixture or validation network
settings select the operator-managed path described in [CONTRIBUTING](../CONTRIBUTING.md).

## Source storage and I/O evidence

WSL validation reads the verified Linux checkout, then creates a fresh
exact-commit checkout on the validation container's Linux filesystem. It requires
clean source and the exact recorded head; the exact base must be readable in the
WSL checkout's object store. Git probes disable optional index refresh locks so
interrupted source reads cannot leave an index lock. Mandatory locks for writes
in the disposable clone remain enabled.

The clone shares source objects read-only, but owns its index, refs, source and
build outputs. The frozen Linux dependency generation remains reusable. Checkout
conversion follows the WSL checkout's Git settings and repository
`.gitattributes` (all text files use LF) for the clean-source probe and the
disposable checkout. Post-matrix host worktree/base/head checks still run.
The private checkout path depends only on the resolved WSL source location,
preserving Go build-cache identity across disposable containers without changing
compiler flags. Each invocation creates the directory exclusively; an existing
active or stale path is rejected, never reused or removed by a competing
invocation. Separate containers have isolated writable layers at the same path.
The checkout is removed in `finally` and lives in the `--rm` container writable
layer, so a stopped-container sweep also reclaims interrupted snapshots.

Windows bind-mount validation and the `--wsl-workspace bind` diagnostic mode are
not supported. macOS and Linux continue to use their platform runtime and
ordinary source binding.

## Progress and retained evidence

Parallel checks stream output as it arrives and emit a twenty-second heartbeat
while quiet. Their bounded in-memory tail does not accumulate the full suite log.
The full and focused local matrices and CI lanes write atomic JSON summaries
after each step. A normal exit records success, failure or interruption.
An abrupt termination can leave a running summary until the next invocation.
Summaries include exact Git metadata, profile/scope digest, image/cache
generation, dependency-cache initial state, step duration, heavy-slot waiting,
exit code and whole-container cgroup peak/limit/CPU counters.
Container counters are aggregate, not per-step RSS or CPU measurements.

The seven-provider Python gates execute Go tests and acquire the same memory
slot as the full Go suites, lint and frontend production build. Their package
deadlines and required-case checks follow the
[seven-provider matrix](SEVEN_PROVIDER_TEST_MATRIX.md#verification-and-remaining-boundaries).

Host reports live in `~/.local/state/sub2api-validation/reports`; on Windows this
is the selected WSL user's home. They mount at `/tmp/sub2api-validation-report`.
These private files contain no command arguments, environment values, raw test
output, credentials or user payloads. They are diagnostic evidence, never a
substitute for the typed PR proof. Dependency-cache cleanup deliberately retains
them. [Release summaries](../.github/release-tools/README.md#read-only-rehearsals)
show observed stage times and cache results. Use the job logs for runner
preparation, exact restore times and ambiguous cache results.

Each new summary includes a random 128-bit report ID in its filename and record
and owns a matching advisory-lock sidecar for the lifetime of its validation
process. The report and sidecar are created with private `0600` permissions
without following symlinks. From the first atomic publication until summary
completion or failure, the runtime keeps the currently published report open as
a descriptor. An earlier path metadata snapshot cannot prove identity across
long validation steps. Each update must confirm that the live path entry matches
the retained descriptor before replacement and that the installed replacement's
live path entry matches its open descriptor after replacement. The replacement
file remains open through atomic installation and post-write verification. The
previous descriptor is closed only after verified handoff succeeds. Normal
completion, failure and interruption paths, including explicit lease release
after a failed step, close retained descriptors before releasing the advisory
lock. Real path replacement remains rejected, including a new byte-identical
file at the same path. Symlinks, non-regular files, ownership mismatches and
matching content alone never establish ownership. Before writing a new summary,
the runtime recovers only regular report/lock pairs whose ownership marker
matches that ID and whose lock is free. A `running` summary becomes
`interrupted` with `termination: owner-exited-without-summary`. Completed steps
are retained, including CI steps with a null lane. Total duration is omitted
because the stop time is unknown. If the owner exits before writing the first
summary, the next invocation removes its unlocked sidecar. Recovery leaves
active runs, unrelated files, symlinks, malformed or mismatched pairs and legacy
summaries without a matching lock untouched.

Layout browser traces are disabled by default. For disposable fixture diagnosis,
pass `--trace retain-on-failure` to `pnpm --dir frontend run test:layout` inside
the validation container and set `SUB2API_LAYOUT_OUTPUT_DIR` to a separately
mounted evidence directory. Review/redact traces before sharing; they may capture
page content and network data. The authenticated e2e suite keeps its own artifact
privacy policy and is not covered by this layout-only command.

## Network and image preparation

Compose configuration checks run inside the pinned image, using the official
binary pinned in `.tool-versions` and all four maintained Compose templates.
Only the tracked `.env.example` is loaded, with inert external-service values
for the standalone template; the parser receives no Docker socket
or private deployment environment. Host-side Compose parsing is not a validation
exception. Deployments continue to use the selected runtime's `docker compose`.

Reuse an image only when its deterministic toolchain/Dockerfile identity matches.
Missing images require downloads. The pinned lint binary comes from its official
versioned GitHub archive; a failed download stops the install before the completion
marker, and the installed binary must report its version. Do not continue with an
incomplete toolchain after a network failure.

Detect proxy availability before forwarding proxy variables. When no proxy is
configured or detected, use direct egress and do not fail or wait for a proxy.
Explicit `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` and lowercase variants pass by name
to WSL, Docker build's predefined proxy arguments and validation containers. Values
never enter displayed arguments or Dockerfile `ENV`. For an existing proxy reached
through the WSL host network, set `SUB2API_VALIDATION_WSL_NETWORK=host` in the current
launcher process; this applies to image builds and validation runs. The default
network remains unchanged. Do not persist a workstation address in project config.
Resolve a workstation-bound endpoint at call time instead: `ipconfig` on Windows,
`ifconfig` on macOS and Linux, and `ip -4 addr` when net-tools is absent. IPv4
literals stay ASCII inside every console encoding, so match them directly instead
of decoding a localized listing. DHCP moves that address, and a pinned value
expires silently once it does.
A proxy endpoint on the client loopback (`127.0.0.1`, `::1`, `localhost`) exists only
in the client namespace. Runs on a project-owned network (integration fixtures and
`SUB2API_VALIDATION_DOCKER_NETWORK`) withhold those endpoint variables instead of
forwarding a listener the container cannot reach; otherwise a reachable registry
degrades into `ECONNREFUSED` and `pnpm audit` reports an audit error instead of a
vulnerability count. The run falls back to direct egress and prints a credential-free
notice naming the withheld variables. `NO_PROXY` is a bypass list, not an endpoint, so
it always forwards, and a routable proxy address keeps passing through unchanged.
Before a cold build, check proxy listener/reachability and DNS/TLS for the failing
download origin. Record only host, stage, elapsed time and error category, without
proxy credentials. A successful probe does not guarantee the subsequent transfer.

## Scoped cleanup

`push-cli clean --yes` first passes the authenticated repository gate, then stops
and removes only labelled validation containers before deleting their images.
WSL dependencies live in `~/.cache/sub2api-validation/<generation>` on Linux
storage so session restarts do not discard them. The default Colima profile
uses the same path under the macOS home. Named Colima profiles use
`~/.cache/sub2api-validation-colima-<profile>/<generation>` so another profile's
cleanup cannot delete caches mounted by an active validation. Image, container,
BuildKit and dependency cleanup affect only the selected profile; switching
profiles does not clean another VM's resources. The launcher prepares all Go,
pnpm and node_modules mounts through `cache_mounts`; the command builder
consumes that supplied list and does not create an implicit dependency overlay.
Cache and home-resolution test fixtures use private temporary homes. Test a
missing-home fallback separately without writing into the real image home:
package-manager resources there can belong to root while CI runs as the runner
UID. For changes to these fixtures, run the affected policy checks in the pinned
validation image as both the usual local user and an unprivileged user (for
example UID/GID 1001). A local root pass does not
establish that filesystem permissions work in CI.
The launcher explicitly sets
`npm_config_store_dir` to the mounted `$PNPM_HOME/store`; otherwise pnpm can select
the Windows source disk and copy packages across filesystems. Cache identity
includes the layout version as well as toolchain and dependency inputs.
The pinned pnpm frozen installation runs with
`--config.confirmModulesPurge=false` so an incompatible mounted/symlinked
modules directory is actually rebuilt without a closed-stdin confirmation prompt.
Frozen lockfile enforcement remains mandatory and is exercised against a changed
dependency manifest in the offline installation regression.
Manual clean removes all home generations and the historical temporary root.
Ordinary cleanup retains the current home generation and removes the historical
`/tmp/sub2api-validation-cache` root.
It also prunes precisely identified BuildKit record IDs rooted in the validation
Dockerfile's `/etc/sub2api-validation` marker, with its installation ancestors and
known browser/package-manager/Compose/workspace continuation. Generic base-image records
and unrelated descendants are retained. Records shared with retained images also
keep their reusable build metadata; pruning them would not reclaim layer storage.
See Docker's [Shared record semantics](https://docs.docker.com/reference/cli/docker/buildx/du/).
Unknown ownership is not permission to
delete a record. Colima inspection/pruning stays on the verified context and
its matching builder; records from other projects remain outside ownership.

Ordinary cleanup defers all deletion while another labelled validation is running.
Otherwise it preserves the current image/dependency generation, removes stopped
labelled containers before stale images/caches, and prunes owned BuildKit records.
Manual full clean deletes the current generation too, so the next run is cold.
Never use global system/image/builder/volume prune. Docker cache and image sizes
overlap; measure actual reclaimed filesystem space rather than adding them.

Deleting Linux files makes space reusable inside WSL. VHDX compaction and recovery
of Windows host allocation are a separate maintenance operation requiring a
business shutdown window; cache cleanup does not silently stop a business stack.

## PR success ordering

After the full matrix, recheck exact source/base/head, push the exact branch,
create/update its typed PR marker, read back exact base/head/marker, and only then
publish `sub2api/local-validation=success`. Success is the final GitHub mutation;
auto-merge may act immediately afterward. Failure writing/verifying the PR leaves
success unpublished. Multiline PR bodies use temporary payload files which are
deleted after the request, so body contents are not printed in command logs.
