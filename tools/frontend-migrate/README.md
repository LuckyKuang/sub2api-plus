# Frontend migration tools (upstream Vue reference)

A Python-standard-library-only tool suite retained for periodic upstream
Vue-reference synchronization. The production frontend is the React tree in
`frontend/`; Vue inputs are inspected from a temporary upstream worktree and
must never be merged into production `frontend/`. Pass that worktree as
`--root`:

```bash
git worktree add /tmp/sub2api-vue-reference <pre-cutover-sha>
python3 tools/frontend-migrate/dossier.py --root /tmp/sub2api-vue-reference --vue frontend/src/views/user/KeysView.vue --output /tmp/keys.json
python3 tools/frontend-migrate/scaffold.py --root . --dossier /tmp/keys.json --target frontend/src/features/keys
python3 tools/frontend-migrate/upstream_delta.py --root /tmp/sub2api-vue-reference --base <base-sha> --head <head-sha> --output /tmp/delta.json
python3 tools/frontend-migrate/manifest.py --path docs/frontend-migration/historical/frontend-migration.json
```

## Periodic upstream sync

1. Fetch upstream and create a temporary worktree for the exact base/head pair; never merge upstream Vue files into `frontend/`.
2. Generate and review the delta with the retained mapping baseline:

   ```bash
   python3 tools/frontend-migrate/upstream_delta.py --root /tmp/sub2api-upstream \
     --base <base-sha> --head <head-sha> \
     --manifest docs/frontend-migration/historical/frontend-migration.json \
     --output /tmp/upstream-delta.json
   ```

3. For each changed Vue SFC, run `dossier.py` or `contract` to extract its contract, implement the React target under `frontend/`, and add/update tests.
4. Update affected mappings in `docs/frontend-migration/historical/frontend-migration.json`, save the validated delta to `docs/frontend-migration/historical/upstream-frontend-delta.json`, and record the synchronized base/head in `UPSTREAM.md`.
5. Run focused tooling and frontend checks in the validation container, then remove the temporary worktree.

The package also supports `python3 -m frontend_migrate` when run from this tool
directory. Every command accepts global `--root REPO` and `--json`. Add `--help` for all
options. Exit codes are `0` success, `1` failed checks or dossier blockers, and
`2` invalid/corrupt input.

## Commands and outputs

### Inventory

```bash
python3 -m frontend_migrate inventory --output /tmp/inventory
python3 -m frontend_migrate inventory --check /tmp/inventory
```

`inventory` uses `git ls-files -z` for the historical dual-tree snapshot (`frontend/` and `frontend-react/`) when run against a pre-cutover reference worktree.
Untracked files are excluded; tracked files missing from the worktree fail.
`generated.json` records the exact ordered paths, counts, categories, route
records, imports/direct requests, SFC parse evidence, and external references.
Its source ref is the latest commit touching either frontend tree, so committing
inventory evidence alone does not invalidate it.
Markdown category lists, `routes.md`, and `summary.json` are also emitted. Counts
are computed independently of any documentation; they are not hard-coded.
`--check` recomputes the complete document and reports missing/extra paths.
Outputs use exclusive creation and never overwrite an existing file.

### Dossier

`dossier.py` accepts a tracked or untracked Vue path inside the repository. It
returns blocks, imports (including dynamic imports and Vue aliases), components,
API dependencies, locale/i18n keys, storage keys, browser APIs, timers, realtime,
state, lifecycle, directives, emitted/DOM events, route records, permission
evidence, related tests, mapping decisions, blockers, and unknowns. JSON and
Markdown output are deterministic. Markdown is selected by a `.md` suffix.

The parser recognizes empty/simple/Options API/`script setup` SFCs and scoped or
plain blocks. Unclosed blocks, duplicate scripts, invalid top-level content,
missing inputs, and non-UTF-8 text are diagnosed. Parse findings remain available
in JSON even for malformed SFCs; a dossier with blockers exits `1`.

### Mapping registries

`python3 -m frontend_migrate registry` prints versioned component, directive,
composable, and store registries. `--write` creates `registry.json` in this tool
directory and refuses to replace it. `dossier.py --registry FILE` loads an edited
registry. Names are matched across PascalCase/kebab-case/path/basename forms.
Unknown components, directives, composables, and stores are blockers, not silent
fallbacks. Registry targets are architectural decisions requiring review.

### Unverified scaffold

```bash
python3 -m frontend_migrate scaffold --dossier /tmp/keys.json --target frontend/src/features/keys --write
```

Without `--write`, this is a dry run. The compatibility `scaffold.py` writes by
default, matching the playbook. Existing targets/files are never overwritten.
Output is a `.tsx` skeleton, `BEHAVIOR_CHECKLIST.md`, and
`migration-status.json`, all explicitly `unverified`. No correctness claim is
made. Malformed dossiers and unresolved mapping blockers are refused.

### Contracts and manifest

```bash
python3 -m frontend_migrate --root /tmp/sub2api-vue-reference contract frontend/src/api/example.ts
python3 -m frontend_migrate --root /tmp/sub2api-vue-reference contract frontend/src/utils/date.ts --write-target /tmp/date-contract.ts
python3 -m frontend_migrate manifest --generate --path /tmp/manifest.json --plus-baseline HEAD --upstream-baseline HEAD --owner-task 1.1
python3 -m frontend_migrate manifest --path docs/frontend-migration/historical/frontend-migration.json --inventory /tmp/inventory/generated.json
python3 -m frontend_migrate manifest --path docs/frontend-migration/historical/frontend-migration.json --unmapped-base <sha> --unmapped-head <sha>
```

The contract command extracts exports, types, constants, locale keys, functions,
and endpoint literals. Its guarded codemod only accepts deterministic contract,
pure-logic, and locale inputs. It copies content with explicit warnings; Vue
runtime/reactive/lifecycle semantics and Vue component imports are refused.
This is extraction plus a safety gate, **not** a general TypeScript transpiler.

The manifest generator creates one pending entry per tracked Vue input and a
proposed React target. The React tree is the migration target and is never
treated as a historical Vue source. It never claims that the proposed paths
exist or are ported. Manifest validation implements the conditional rules from
the checked-in schema: `skipped` has no targets and requires reason plus
evidence; every other status requires a target; `ported` additionally requires
route/API/i18n/storage arrays, tests, evidence, and existing target/test/evidence
files. Pending targets may be plans. Duplicate sources, missing ported files,
unsafe paths, and coverage gaps fail. The unmapped-change gate compares a
trusted Git pair against manifest source coverage.

### Upstream delta

```bash
python3 tools/frontend-migrate/upstream_delta.py --root /tmp/sub2api-vue-reference --base <sha> --head <sha> --output /tmp/delta.json
python3 tools/frontend-migrate/upstream_delta.py --root /tmp/sub2api-vue-reference --path docs/frontend-migration/historical/upstream-frontend-delta.json --base <sha> --head <sha>
```

The generator resolves full commit SHAs locally, uses `git diff --no-renames
--name-status -z`, and represents renames as deletion plus addition. Run it
against a temporary upstream Vue reference worktree (or `--root` pointing to
one). It classifies each changed `frontend/` path as contract, pure logic, component,
page, test, asset, configuration, conflict, or locale and assigns conservative risk.
Draft rows are `pending`. `--manifest` may attach approved target/test mappings.

Validation independently recomputes the path/operation set, rejects duplicates,
missing/substituted paths, stale or swapped SHAs, pending rows (when complete),
weak skip reasons, absent migrated targets, and non-surviving tests. Deletions
using `removedPaths` must no longer exist at head and must have prior evidence.
The tool does not contact GitHub, fetch credentials, or determine trusted upstream
identity; callers must supply the authoritative repository/base/head pair and
keep that evidence outside this package.

### Parity and ledger

```bash
python3 -m frontend_migrate --root /tmp/sub2api-pre-cutover-reference parity --manifest /tmp/frontend-migration.json --vue-prefix frontend --react-prefix frontend-react --require-complete
python3 -m frontend_migrate --root /tmp/sub2api-pre-cutover-reference ledger --ledger /tmp/ledger.md --manifest /tmp/frontend-migration.json
```

Parity is a historical dual-tree comparison; pass a matching historical
manifest from Git history rather than the retained current-tree baseline.
It compares static route paths, API endpoint literals, locale leaf keys, and
storage key literals between Vue and React trees. It excludes test and layout
fixture inputs, expands the existing dynamic admin-support resource map and Vue
route aliases, recognizes React `route()`/JSX/template declarations, resolves
simple same-module API base constants, and normalizes path-parameter names.
Both missing and extra values are reported. `--require-complete` refuses
pending/in-progress entries. Prefixes support the final cutover
(`--vue-prefix`/`--react-prefix`). Historical Vue paths resolve through the
current inventory; after cutover, use a preserved inventory and React prefixes
as appropriate.

Ledger checking parses durable Markdown table rows, validates statuses and owner
references, requires complete tasks to have evidence, rejects completed tasks
with non-ported entries and mixed statuses under one owner, and optionally
compares an ignored OpenSpec checkbox mirror. The historical migration ledger
is available in Git history; pass its path explicitly when checking it.

## Tests

Formal tests must run in the project's validation container, never on the host:

```bash
python3 -m unittest discover -s tools/frontend-migrate/tests -t tools/frontend-migrate -v
```

Tests create temporary Git repositories and cover success, failure, boundary,
corrupt input, duplicate/missing paths, traversal, overwrite refusal, schema
conditionals, renames, stale deltas, parity failures, and ledger drift. No live
repository files or remotes are modified.

## Limitations

- Static extraction is lexical, not a JS/TS/Vue AST. Dynamic keys, aliases,
  re-exports, generated routes, computed imports, macros, and runtime behavior
  need human review; unknowns are surfaced rather than guessed.
- SFC script blocks are treated as opaque text for tag boundaries. A literal
  closing `</script>` inside a JS string is not valid HTML-style SFC escaping and
  is conservatively rejected/truncated as malformed.
- Route extraction handles explicit lazy route declarations and the existing
  `adminSupport` resource map, not arbitrary router composition.
- Test association uses filename/layout conventions; it cannot prove coverage.
- Existence of tests/evidence is not a passing result. Browser, unit, layout,
  accessibility, security, and lifecycle evidence must be supplied by the owning
  validation workflow.
- The bundled schema validator supports the assertion keywords used by the two
  schemas and fails closed on unsupported keywords. It does not implement the
  entire JSON Schema specification.
- Upstream trust/repository identity and CI wiring are intentionally outside this
  tool suite.
