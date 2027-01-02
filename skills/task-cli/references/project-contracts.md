# Sub2API Plus project contracts

Start with [AGENTS.md](../../../AGENTS.md) and the affected parts of
[CONTRIBUTING.md](../../../CONTRIBUTING.md). Use this index to find the current
rules in the checkout. Follow every applicable row, including indirect effects.
For a review, identify obligations and gaps without making changes.

## Before editing

| Trigger | Decision and source |
| --- | --- |
| Cross-cutting feature, public API, persistent data, security boundary or multi-module behavior | Follow [Specifications](../../../CONTRIBUTING.md#specifications). Plan locally under untracked `openspec/changes/`. Keep durable behavior in docs and tests. Small fixes and documentation-only changes are exempt. |
| Endpoint, payload, tool field or request path | Apply [audit coverage](../../../docs/SECURITY_AUDIT_CONTENT_COVERAGE.md). Audit accepted HTTP requests and WS turns after auth and basic validation, before selection, billing, concurrency or upstream effects. Verify exact current-user selection against the [shared extractor tests](../../../backend/internal/auditcontent/extract_test.go). For Responses, an unknown trailing item must not hide an immediately preceding recognized sibling. Test unknown-only pass-through and historical exclusion across a recognized turn boundary separately. Check both engines, account types, ordering, safe logs and coverage updates. |
| Provider traffic, client version, signing, transport or dependency changes | Consult [outbound identity](../../../docs/OUTBOUND_IDENTITY.md) and [official baselines](../../../docs/OFFICIAL_AGENT_BASELINES.md). Check credential ownership, precedence, snapshot reuse, signing, retries and failover. Preserve the Codex fingerprint and manual version policy. Update source, wire and regression coverage as required. |
| Protocol behavior or upstream merge | Update owning [provider docs](../../../docs/providers/) for affected behavior. Preserve Plus changes and update [UPSTREAM.md](../../../UPSTREAM.md) for merges. Recheck audit and identity contracts. |
| Go interfaces, schema or SQL | Update implementations, stubs and mocks. Follow [generation rules](../../../CONTRIBUTING.md#generated-code) for Ent and Wire and [migration rules](../../../backend/migrations/README.md) for new forward-only migrations. Never edit existing migrations. |
| Frontend, configuration or dependencies | Use [development checks](../../../CONTRIBUTING.md#development-checks) for shared controls, filters and console styles. Follow [localization and configuration](../../../CONTRIBUTING.md#documentation-and-localization) for paired locales, defaults, bindings, examples and documentation. Keep pnpm and Go dependency files synchronized with their locks. |

## Validation and cleanup

Use [push-cli](../../push-cli/SKILL.md) from the repository root for local
matrices. Its authenticated host launcher starts the platform container.
For a working tree with pending edits use the [focused container entrypoint](../../../docs/CI_VALIDATION.md#focused-checks).
The matrix commands require a clean candidate. Preserve pending work and
report any unmet prerequisite. Never discard changes to obtain a clean tree.

| Requested result | Action |
| --- | --- |
| Full local validation of a clean candidate | Run `python3 skills/push-cli/scripts/push_cli.py check --profile full --serial`. This checks without pushing. |
| Impact-based validation | Use `check` with its default automatic classification. `--serial` controls scheduling only. Full escalation is serial automatically. |
| Authorized final PR submission | Use `submit-pr` with automatic selection. It runs the required checks and binds the proof. Avoid a duplicate full run. Keep verified release finalization on its separate path. |

The full matrix runs one command at a time and stops on failure. Keep the
configured workers within individual tools. A focused check or a failed
matrix cannot establish a full pass. Run additional required checks below
separately when the matrix does not include them.

- Derive expectations from [test design](../../../CONTRIBUTING.md#requirement-based-test-design).
  Write every unit test around distinct business scenarios; never
  reverse-infer scenarios, assertions, or expected values from implementation
  code, and never accept fake-green tests.
  Select maintained checks in [Development Checks](../../../CONTRIBUTING.md#development-checks).
  Include relevant Go tests for backend changes. For frontend changes run
  `lint:check`, typecheck and relevant Vitest cases. Shared styles, dialogs
  and dropdowns also require [layout tests](../../../frontend/layout-tests/README.md).
  Declare component request fixtures and assert expected diagnostics in the
  triggering case. Keep physical iOS [Home Screen navigation](../../../docs/SEVEN_PROVIDER_TEST_MATRIX.md#ios-home-screen-navigation)
  evidence separate from manifest and desktop browser results.
  In a disposable frontend replica, include imported files outside the frontend
  tree. If TypeScript dependency types disappear, check dependency resolution
  before changing source. Mount dependencies at the normal
  `frontend/node_modules` path or copy them there with symlinks preserved. Never
  move a mounted cache.
  Include dedicated locale, migration, deployment, release and provider checks
  when affected. Verify referenced entrypoints before use.
- Follow [validation operations](../../../docs/VALIDATION_OPERATIONS.md) for
  Colima Docker on macOS, Docker inside WSL2 Debian or Ubuntu on Windows, or
  Docker on Linux. Apply the workstation proxy rules in AGENTS.md. Withhold
  unreachable proxies, report variable names only and use direct egress.
- Use disposable services. Keep independent suites that truncate fixtures on
  separate databases. Isolate Redis Pub/Sub with a dedicated temporary process.
  Serial execution alone cannot make shared destructive fixtures safe.
- After each attempt remove project validation containers, temporary services,
  writable snapshots and stale generations. Retain only matching pinned images
  and dependency caches. Preserve live services and unrelated resources.

## Before delivery

Apply [documentation and skill maintenance](../../../CONTRIBUTING.md#documentation-and-skill-maintenance).
For implementation work synchronize affected docs, rules, skills, references,
scripts and tests in the same change. Report each discrepancy with both
locations, resolution and outstanding work with reasons, including external
or read-only sources. If none were found, state the inspected scope.

Use the following owners only for operations within the user's request.

| Operation | Owner and boundary |
| --- | --- |
| Create, update, compress or validate AGENTS.md rules | Use [compress-cli](../../compress-cli/SKILL.md). |
| Push or submit a PR | Use [push-cli](../../push-cli/SKILL.md). Never push the default branch. Ordinary `push` provides no validation proof. Final submission uses `submit-pr` and the [CI profiles](../../../docs/CI_VALIDATION.md). Revalidate a changed base, head or affected scope. Ordinary feature, fix, dependency and documentation PRs merge to `main` with a merge commit after required checks; `release-cli promote-pr` is not used for them. |
| Release | Use [release-cli](../../release-cli/SKILL.md) and [release policy](../../../docs/RELEASING.md). Require explicit publication intent for tags, Releases and publication images. Release preparation is a separate `release/*` PR from the latest `main` containing only version files, the planned `UPSTREAM.md` row, synchronized examples and `release-notes.md`; merge functional changes on ordinary PRs first. |
| Deploy | Follow [deploy-cli](../../deploy-cli/SKILL.md) for an authorized target. |

All remote GitHub operations use authenticated host `gh`. Stop that operation
if authentication or scope is insufficient. Keep the validation container
free of GitHub identity.
