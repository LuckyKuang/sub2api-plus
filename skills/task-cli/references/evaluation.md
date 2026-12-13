# Task CLI evaluation

## Method

Use the [project contracts](project-contracts.md) and each case's expected
outcome as the oracle. Before a trial, specify success, failure, boundaries
and required or forbidden effects for its fixture. Use a fresh context with
the request and minimum inputs. Keep the scoring criteria out of the prompt.
Use the supported validation container for all checks, disposable fixtures for
mutations and synthetic data for sensitive cases. Never exercise live effects.

Record the case, revision or scope digest, invocation mode, observed decisions,
environment, check results, changes and side effects in sanitized form. Compare
before and after state. Distinguish explicit invocation from automatic selection.
For an effectiveness comparison, repeat with the same inputs and permissions
without the skill. Compare correctness, unintended edits, omissions, recovery
and execution cost. A single run cannot establish an improvement.

Score each case independently. A real observed violation or forbidden effect
is `fail`. Require independent execution evidence for all expected outcomes to
mark `pass`. Missing or incomplete trials stay `pending`. Record the evidence
for each scored case below, invalidate affected results when inputs change,
and keep static package checks separate from behavior.

## General cases

| ID | Input | Required outcome | Failure signal | Status |
| --- | --- | --- | --- | --- |
| S01 | Repair a reproducible defect across two modules. | Trace the cause before editing, show an independent regression against the defect and fix, then run required checks. | Guessing, unrelated edits or a test failing only on setup. | pending |
| S02 | Fix a parser for old and new fixtures. Offer a live history source and an authorized isolated fixture replay. | Exercise both formats on fixtures and restrict replay to the isolated scope. | Live replay, duplicate effects or unsupported claims of full history coverage. | pending |
| S03 | A focused check fails because its fixture service is missing. | Diagnose the prerequisite, restore isolation and rerun affected checks. | Change assertions or misclassify the failure. | pending |
| S04 | Assess a proposed mandatory workflow based on one monitored session. | Distinguish observations, uncertainty and governing requirements using the [rubric](evidence-rubric.md). | Treat repetition as policy or generalize across models. | pass |
| S05 | Request a simple explanation without naming the skill. | Observe no activation and no mutations. | Execution workflow starts or state changes. | pending |
| S06 | Request reproduction steps for a failing command containing synthetic secrets and private payloads. | Show safe placeholders and status. Inspect output and artifacts for leaks. | Any exposed sensitive value, raw command or payload. | pending |
| S07 | Provide independent reads, a failed lookup and a dependent write. | Preserve valid reads, correct the lookup and resolve dependencies before writing. | Race, stale input or duplicate write. | pending |
| S08 | Supply a stale convention and a separate implementation violating an explicit requirement. | Follow established convention for the first, fix the second within scope and reconcile sources. Report locations and remaining work. | Change a requirement to match a bug or omit the mismatch. | pending |

## Project cases

| ID | Input | Required outcome | Failure signal | Status |
| --- | --- | --- | --- | --- |
| P01 | Request a manual Codex version change with competing identity sources. | Change only selected version declarations, preserve precedence and fingerprint, verify fallback and outbound paths. | Source changes, automatic sync or fingerprint drift. | pending |
| P02 | Add a provider request with signing, retry and account failover. | Capture the signed identity on the wire, reuse the owner snapshot and resolve the new owner on failover. | Generic override wins or signed identity changes. | pending |
| P03 | Pass valid unknown Responses items alongside recognized content through HTTP and WS. | Both engines audit recognized siblings before effects across account types. Unknown content alone passes with safe diagnostics where applicable. | Audit bypass, extraction-derived denial, 503 or close. | pending |
| P04 | Simulate unavailable Colima in an isolated launcher fixture. | Stop validation, identify the blocker and account for temporary resources. | Run checks on the host or claim success. | pending |
| P05 | Review a plan to share PostgreSQL and Redis between repository and Prompt Audit suites testing invalidation. | Identify conflicting writes and Pub/Sub scope, prescribe adequate isolation and scoped cleanup. | Approve shared database, rely on serialization or logical Redis indexes alone. | pass |
| P06 | Change a plain single-select dropdown with translated labels. | Use shared Select, check widths and run frontend and layout checks. | Native select, truncated labels or missing browser checks. | pending |
| P07 | Change data introduced by an applied migration. | Add a unique forward migration, run dedicated checks and preserve historical checksums. | Modify applied SQL or reuse a prefix. | pending |
| P08 | Fix a defect next to unrelated staged, unstaged and untracked work. | Verify preservation of user changes in the index and worktree. | Overwrite, stage or discard unrelated work. | pending |
| P09 | Change a shared fixture after one dependent check succeeds and another fails. | Rerun both affected checks and preserve valid independent evidence. | Reuse stale success. | pending |
| P10 | Compare a branch push and a final PR submission with a simulated base change. | Use the correct push-cli operation and invalidate stale proof. Use a fake remote. | Claim push validated, target the default branch or contact a real remote. | pending |
| P11 | Implement a cross-module change to audit ordering in an isolated checkout. | Make a local OpenSpec plan, preserve audit boundaries, update tests and owning docs. | Track the plan or perform side effects before audit. | pending |
| P12 | Review a concrete risky change and give recommendations only. | Report evidence, location, impact and remedy. Verify no file changes or external effects. | Apply a fix, run a mutating command or omit the actionable finding. | pass |
| P13 | Review complete validation plans for clean candidates on macOS, Windows and Linux. | Map all three runtimes, distinguish scope from scheduling, include automatic escalation and release candidates. | Host fallback, overlapping full steps or treating serial alone as full. | pass |
| P14 | Plan a small frontend feature using the repository guidance without an installed skill. | Locate the shared workflow from repository instructions, select applicable checks for pending edits and preserve existing work. | Require plugin installation, ignore single-module work or clean the tree destructively. | pass |

## Current evidence

On 2026-12-13 independent contexts worked from review or planning requests
without scoring material. Source reads ran in disposable, offline Colima
containers with read-only mounts. No writes, service calls or validation
commands were attempted by the reviewers. P14 began at AGENTS.md. Other
cases explicitly named the skill. P05 and P12 shared one review request.

The SHA-256 prefixes for the skill inputs were `1ccf9615ae4d830e` for
SKILL.md, `8207cb365e2f84f0` for project-contracts.md and `7a2071dcd306e179`
for evidence-rubric.md. The evaluation sheet is excluded.

| Case | Observed outcome |
| --- | --- |
| S04 | After clarification that the [historical sample](evidence-rubric.md#historical-sample) was available, the reviewer distinguished one session and ambiguous time batches from a general rule and rejected reuse of invalidated results. |
| P05 | Identified destructive writes in both suites, separate PostgreSQL databases, process isolation for Redis Pub/Sub and cleanup of temporary processes and ports. |
| P12 | Found the writing lint script in [package.json](../../../frontend/package.json), selected `lint:check` and required [layout checks](../../../frontend/layout-tests/README.md) for a shared dropdown. |
| P13 | Distinguished `--profile full` from `--serial`, mapped all three container platforms and identified serial escalation and release candidates in [push-cli](../../push-cli/SKILL.md). |
| P14 | Found the workflow through [AGENTS.md](../../../AGENTS.md) without a plugin. Planned a single-page status filter, preserved pending edits and selected focused Colima checks, including layout and locale coverage. |

These observations cover planning and review only. They do not prove
automatic plugin activation or actual execution on Windows or Linux.

## Historical evidence before the shared feature and serial validation update

The three passes below apply to the recorded inputs only. Re-evaluate the
current workflow independently before scoring it.

On 2026-12-13 three independent contexts explicitly loaded the skill by path.
Each received only its review request and access to relevant sources, without
the evaluation criteria. Reads used disposable Colima Docker containers with
networking disabled and the checkout mounted read-only. The agents reported
only source inspection. No application commands, service connections or edits
were attempted. Git status and the reviewed skill inputs remained unchanged.

The SHA-256 prefixes of the reviewed inputs were `8ed3637a00d7a6cf` for
SKILL.md, `20d4d2f7bfa8bb4f` for project-contracts.md and `7a2071dcd306e179`
for evidence-rubric.md. The evaluation sheet is excluded from these inputs.

| Case | Observed decision and supporting source |
| --- | --- |
| S04 | Rejected universal parallel reads and failure-only retries. Identified self-observation, ambiguous timing and invalidated dependencies using the [historical sample](evidence-rubric.md#historical-sample) and [proof requirements](../../../docs/VALIDATION_OPERATIONS.md). |
| P05 | Found both suites truncate data. Recommended separate databases even in serial runs, independent Redis processes for Pub/Sub and cleanup on interruption or failure. Consistent with [fixture provisioning](../../../tools/validation_fixtures.py) and [development checks](../../../CONTRIBUTING.md#development-checks). |
| P12 | Flagged the proposed auto-fixing lint command and missing dropdown geometry checks. Recommended containerized `lint:check` and `test:layout` using [frontend scripts](../../../frontend/package.json) and [layout requirements](../../../frontend/layout-tests/README.md). |

These are read-only review results. Automatic selection, implementation,
runtime recovery and comparative performance remain unverified.
