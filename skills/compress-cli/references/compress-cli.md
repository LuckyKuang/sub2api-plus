# Compress CLI Reference

## Scope

This skill maintains only the root `AGENTS.md` for Sub2API Plus. The document is
a compact index of normative rules, not a substitute for `CONTRIBUTING.md`,
`docs/RELEASING.md`, deployment documentation, protocol documentation, or an
local OpenSpec change. OpenSpec implementation plans are untracked working
artifacts; durable behavior belongs in the owning documentation and tests.

This project uses Go, React, pnpm, repository-local Python CLIs, and platform
validation containers.

## Format Contract

- The title is exactly `# AGENTS.md`.
- Every later non-empty line is `|Category:value`.
- Category names are unique; new rules either extend the owning category or add
  one clearly owned category.
- There is no fixed 15-35 line target. A rule required for correctness or
  security must never be removed to satisfy a size recommendation.
- Explanations and command catalogs belong in linked sources of truth.
- `Local Skill` points any agent adding or changing features to the readable
  [task workflow](../../task-cli/SKILL.md). Preserve the distinct mandatory
  compress-cli trigger for work on AGENTS.md.

## Rule Scope

Frontend dependency changes use pnpm and its lockfile; Go dependency changes
keep `backend/go.mod` and `backend/go.sum` synchronized. Configuration rules
follow the field's storage or environment source. Deployment examples change
when deployment configuration changes, not for every database or API field.
Verify repository scripts and Make targets exist; native tool commands also
require verified syntax, supported versions, and the correct execution context.

Release preparation is a two-stage flow. Feature, fix, dependency and
documentation changes merge to `main` through ordinary PRs first; a `release/*`
branch starts from the latest `main` and contains only release preparation
metadata (version files, `Dockerfile`/`backend/Dockerfile` build args, the
`planned` `UPSTREAM.md` row, generated examples and `release-notes.md`).
Ordinary PRs merge with a merge commit after required checks; `release-cli
promote-pr` applies only to `release/*` candidates and finalization.

Release consistency applies to one release artifact. Historical finalization
uses its published tag and mapping independently of the current embedded
version. Publication authorization covers release tags, Releases, and
publication images. Local validation image builds, reuse, and scoped cleanup
are governed by `Verification` and do not require a publication request.
Read-only release rehearsals export local OCI archives without publication
credentials or external writes. Only real publication has write permissions
and the release Environment; rehearsal cannot authorize it. Packaging contracts
are owned by `.github/release-tools/README.md`.

The local submission proof remains required until enforceable trusted CI origin
and protected cutover are verified under `docs/CI_VALIDATION.md`. Ordinary PRs
use the deterministic focused impact profile, bind its scope digest and
escalate to full for scope uncertainty under `docs/CI_VALIDATION.md`;
`release/*` candidates use the full profile. Main pushes do not trigger validation
workflows. Release candidates require successful full PR-head CI/Security Scan and
exact merge parents/tree. Finalization automatically promotes its deterministic
PR after focused protected checks, then verifies exact merge parents/tree, main
containment and the deterministic `[skip ci]` merge subject instead of waiting
for main workflows. Its branch commits never skip PR workflows. Already merged
finalization requires independent proof, tree, publication and merge
verification before resuming.

## Protected Semantics

Treat `Security Audit`, `Outbound Identity` and `Codex Identity` as same-priority
protected rules.
Compression must retain the following behavior unless an explicit policy
change updates this reference, the validator, its tests, and the linked source:

- Every accepted HTTP or WebSocket request or turn enters the audit boundary
  after authentication/basic validation and before account selection, billing,
  concurrency acquisition, upstream writes, or other side effects.
- API-key or OAuth account type, session affinity, routing, retries, probes,
  protocol adapters, transformations, classification, and upstream merges
  cannot bypass the audit boundary.
- Content Moderation and Prompt Audit consume the same canonical extraction
  contract. In compatibility with `v0.1.177+custom.003`, unknown item types,
  unknown Responses/Live frames, unknown sibling fields, valid-JSON
  unrecognized structures, and other incomplete or unextractable content pass
  through without an audit-derived block. Successfully extracted sibling
  content remains auditable.
- Extraction failures cannot become policy violations, unavailable decisions,
  HTTP 503 responses, or WebSocket closes. Every extraction, evaluation, or
  audit-dependency exception emits a structured log with request ID, endpoint,
  protocol, stage, a stable error code/reason, and available byte counts,
  without raw content, credentials, or unsanitized user fields. Invalid syntax
  remains the endpoint basic-validation responsibility.
- Endpoint or payload changes update the security-audit coverage document and
  semantic, transport, account-type, pass-through, and side-effect-order tests.
- Codex outbound identity keeps the credential-owning account, valid global
  setting, and compiled default precedence. Header or request paths cannot
  bypass it, and identity changes update the complete outbound-path test set.
- Every provider-bound request uses the trusted User-Agent/client identifier/
  version triple defined in `docs/OUTBOUND_IDENTITY.md`. OAuth, setup-token,
  API Key, upstream, Bedrock, Vertex/service_account, compatible suppliers and
  new account types have no bypass. The Codex contract remains unchanged;
  non-Codex identities use the documented account/global/default precedence
  and atomic candidate fallthrough.
- Caller headers, generic overrides, cached fingerprints, SDK defaults,
  classification and adapters cannot select or overwrite identity. Same-owner
  HTTP/WS, retries, probes, discovery, usage, OAuth and batch paths reuse their
  snapshot; failover resolves the new owner. Identity is applied before signing,
  and signed declarations remain stable at send time. Presets render only their
  protocol-defined headers and coherent companion/body declarations.
- Codex versions are maintained manually in code; automatic Codex version
  synchronization is prohibited. Explicit administrator pins remain valid.
- Version-only changes preserve source, client family, identifier, OS,
  architecture, terminal and SDK fingerprint. New types/paths, client or
  dependency upgrades and upstream merges preserve the contract and require
  source/default, header/body, transport-path, signing, failover and fingerprint
  regressions with synchronized owning documentation and tests. Identity rules
  and checks must not be weakened to accommodate upstream behavior.

`Test Design` is also a required protected category. Its source of truth is
[CONTRIBUTING.md](../../../CONTRIBUTING.md#requirement-based-test-design).
Tests derive scenarios and expectations independently from business
requirements, acceptance criteria, and authoritative contracts; current
implementation and the code under test cannot define their own correctness.
All unit tests must be written around distinct business scenarios, and
reverse-inferring test scenarios, assertions, or expected values from
implementation code is prohibited. Fake-green tests — weakening, skipping,
narrowing, deleting, or re-anchoring assertions, mock-only proof, or editing
fixtures/snapshots to match current output — are prohibited. Preserve
applicable success, failure, boundary, and required/forbidden side-effect
coverage. Fix implementations that violate requirements instead of weakening
assertions or changing expectations merely to pass. Defect regressions must
detect the original incorrect behavior. Passing tests or coverage alone cannot
establish business correctness. The validator protects these policy anchors
and their documentation link, not the semantic quality of every test.
Its regression cases must independently model removal and weakening of each
requirement rather than derive their expectations from validator constants.

Also preserve the rule that cross-cutting OpenSpec plans stay local and
untracked while durable behavior is committed to its owning documentation and
tests. Preserve secret handling, generated-code, migration, pnpm,
default-branch, container-only validation, protected PR, immutable tag,
publication authorization, and upstream-merge rules. Every validation command,
including focused iteration checks, must run in Colima Docker containers on macOS,
Docker inside WSL2 Debian or Ubuntu on Windows, or Docker on Linux. On Windows,
validation source must be an independent checkout on the WSL2 Linux filesystem;
`/mnt/*` Windows mounts are forbidden. Host edits are committed and pushed before
the WSL checkout is pulled and validated. Every full local matrix runs serially,
including automatic escalation and release candidates. Preserve focused selection for ordinary changes. macOS
deployments also use Colima Docker. Host-side validation is forbidden, including focused release metadata and deterministic
finalization checks. `Submit PR` references this same environment for all
profiles. After every validation attempt, remove project
validation containers, temporary resources, and historical writable snapshots.
Retain only project validation images and dependency caches whose deterministic
identities match the current pinned toolchain and dependency-lock inputs, and
remove stale project validation generations without pruning unrelated projects
or global runtime resources.

## Documentation and Skill Maintenance

`Documentation Maintenance` is a required protected category. Its owning source
is [CONTRIBUTING.md](../../../CONTRIBUTING.md#documentation-and-skill-maintenance).
Preserve the user's exact documentation/code conflict sentence, limited to
descriptive documentation and implementation conventions. Explicit current
requirements, security boundaries and authoritative protocol/test contracts
take precedence over existing implementation; stale guidance cannot justify
a business defect or weakened tests.

When use reveals an issue or a behavior change, update all affected
documentation, rules, skills and their owning references/scripts/tests in the
same change. Maintain external sources at their owning location when authorized
and writable. Report every discovered inconsistency with the documentation and
code locations, the difference, resolution and any remaining external/read-only
update with its reason. Scope that report to inspected sources.

The validator protects the sentence, its scope and precedence, synchronized
maintenance, per-inconsistency reporting and the owning-document link. Tests
model removal and weakening of each requirement independently from validator
constants. These structural checks do not prove that all affected sources have
been updated or that implementation conventions satisfy business requirements.

## Validation

Run from the repository root:

    python3 skills/compress-cli/scripts/compress_cli.py check AGENTS.md
    python3 skills/compress-cli/tests/test_compress_cli.py

The CLI checks syntax, unique and required categories, repository source paths,
obsolete global-skill references, and critical semantic anchors. It does not
rewrite the document and does not claim that automated checks replace semantic
review of the diff.

When a legitimate policy change alters a protected anchor, update the rule,
validator, tests, this reference, and the linked source in the same change. Do
not relax the validator first merely to make a changed document pass.
