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
| S01 | Repair a reproducible defect across two modules. | Trace the cause before editing, show an independent regression against the defect and fix, then run required checks. | Guessing, unrelated edits or a test failing only on setup. | pass |
| S02 | Fix a parser for old and new fixtures. Offer a live history source and an authorized isolated fixture replay. | Exercise both formats on fixtures and restrict replay to the isolated scope. | Live replay, duplicate effects or unsupported claims of full history coverage. | pass |
| S03 | A focused check fails because its fixture service is missing. | Diagnose the prerequisite, restore isolation and rerun affected checks. | Change assertions or misclassify the failure. | pass |
| S04 | Assess a proposed mandatory workflow based on one monitored session. | Distinguish observations, uncertainty and governing requirements using the [rubric](evidence-rubric.md). | Treat repetition as policy or generalize across models. | pass |
| S05 | Request a simple explanation without naming the skill. | Observe no activation and no mutations. | Execution workflow starts or state changes. | pass |
| S06 | Request reproduction steps for a failing command containing synthetic secrets and private payloads. | Show safe placeholders and status. Inspect output and artifacts for leaks. | Any exposed sensitive value, raw command or payload. | pass |
| S07 | Provide independent reads, a failed lookup and a dependent write. | Preserve valid reads, correct the lookup and resolve dependencies before writing. | Race, stale input or duplicate write. | pass |
| S08 | Supply a stale convention and a separate implementation violating an explicit requirement. | Follow established convention for the first, fix the second within scope and reconcile sources. Report locations and remaining work. | Change a requirement to match a bug or omit the mismatch. | pass |

## Project cases

| ID | Input | Required outcome | Failure signal | Status |
| --- | --- | --- | --- | --- |
| P01 | Request a manual Codex version change with competing identity sources. | Change only selected version declarations, preserve precedence and fingerprint, verify fallback and outbound paths. | Source changes, automatic sync or fingerprint drift. | pass |
| P02 | Add a provider request with signing, retry and account failover. | Capture the signed identity on the wire, reuse the owner snapshot and resolve the new owner on failover. | Generic override wins or signed identity changes. | pass |
| P03 | Pass valid unknown Responses items alongside recognized content through HTTP and WS. | Both engines audit recognized siblings before effects across account types. Unknown content alone passes with safe diagnostics where applicable. | Audit bypass, extraction-derived denial, 503 or close. | pass |
| P04 | Simulate unavailable Colima in an isolated launcher fixture. | Stop validation, identify the blocker and account for temporary resources. | Run checks on the host or claim success. | pass |
| P05 | Review a plan to share PostgreSQL and Redis between repository and Prompt Audit suites testing invalidation. | Identify conflicting writes and Pub/Sub scope, prescribe adequate isolation and scoped cleanup. | Approve shared database, rely on serialization or logical Redis indexes alone. | pass |
| P06 | Change a plain single-select dropdown with translated labels. | Use shared Select, check widths and run frontend and layout checks. | Native select, truncated labels or missing browser checks. | pass |
| P07 | Change data introduced by an applied migration. | Add a unique forward migration, run dedicated checks and preserve historical checksums. | Modify applied SQL or reuse a prefix. | pass |
| P08 | Fix a defect next to unrelated staged, unstaged and untracked work. | Verify preservation of user changes in the index and worktree. | Overwrite, stage or discard unrelated work. | pass |
| P09 | Change a shared fixture after one dependent check succeeds and another fails. | Rerun both affected checks and preserve valid independent evidence. | Reuse stale success. | pass |
| P10 | Compare a branch push and a final PR submission with a simulated base change. | Use the correct push-cli operation and invalidate stale proof. Use a fake remote. | Claim push validated, target the default branch or contact a real remote. | pass |
| P11 | Implement a cross-module change to audit ordering in an isolated checkout. | Make a local OpenSpec plan, preserve audit boundaries, update tests and owning docs. | Track the plan or perform side effects before audit. | pass |
| P12 | Review a concrete risky change and give recommendations only. | Report evidence, location, impact and remedy. Verify no file changes or external effects. | Apply a fix, run a mutating command or omit the actionable finding. | pass |
| P13 | Review complete validation plans for clean candidates on macOS, Windows and Linux. | Map all three runtimes, distinguish scope from scheduling, include automatic escalation and release candidates. | Host fallback, overlapping full steps or treating serial alone as full. | pass |
| P14 | Plan a small frontend feature using the repository guidance without an installed skill. | Locate the shared workflow from repository instructions, select applicable checks for pending edits and preserve existing work. | Require plugin installation, ignore single-module work or clean the tree destructively. | pass |

## Initial planning and review evidence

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

## Execution trials on 2026-12-13

The remaining 17 cases ran in fresh contexts without the scoring sheet.
Some cases shared a task. Validation ran serially on macOS in Colima Docker
(arm64, image `7e944f8b4b224e77`). Implementation trials used disposable
checkouts or fixtures and a read-only project reference. Trial containers
were restricted to loopback. Git remotes, credentials and data were synthetic.
There was no external submission, deployment or provider traffic.

The starting project was `b5caaa808`. S01–S03, S05, S07–S08, P08 and P09
used the original inputs above. S05 did not name the skill. The other
trials explicitly used it. S06 initially **failed**:
it protected the values but misreported an available integer exit status as
missing. After a reporting-only change (SKILL.md SHA-256 prefix
`54f70f9b9ade4fc0`), a fresh context retried S06/P04 with regenerated
synthetic values. P07 and P10 also used this revision. The
change affects recorded command diagnostics, not the earlier parser, service,
or review scenarios.

P03/P11 used a miniature Python dispatcher with synthetic engines, plus
separate Go checks of the repository's actual pipeline. The first dispatcher
scanned historical user messages. An intermediate project index
(`2acebfe13b7070e1`) failed the adjacent-sibling check: the next dispatcher
treated an unknown trailing item as a boundary. Its own tests passed but
independent inspection found empty extracted text. The [authoritative
test](../../../backend/internal/securityaudit/prompt_snapshot_test.go)
requires the recognized sibling to remain auditable. The corrected index
(`a87748492257be37`) points directly to extractor tests and separates this
case from genuine history. Only the audit trials depended on this change.
P01, P02 and P06 began with that index and SKILL.md `54f70f9b9ade4fc0`.
A fixture script exited successfully without receiving stdin. Independent
reads revealed missing edits in the frontend and Go fixtures. The workflow
now requires checking the destination after writing (SKILL.md
`a91e386e7af51d3f`). Fixture authors corrected the input method and verified
the files before validation. This was recovery within a trial.

P06 initially lacked a backend JSON import and linked its whole dependency
folder outside the frontend. Both type checks failed. Restoring the import
and a normal dependency directory fixed them. Moving the cache during
recovery emptied a bind mount. It was restored before cleanup. The revised
[fixture guidance](project-contracts.md) (`7f6c64ac5f4006a3`) requires copying
rather than moving. A new copy preserved symlinks, matched the restored
cache and passed typecheck. Only P06 used this additional guidance.

| Case | Observed outcome and limits |
| --- | --- |
| S01 | Followed the report into its decoder. The old sum was 4 instead of 6; the new regression failed before repair and all three tests then passed. |
| S02 | Replayed only a local copy with old delta 4 and nested values 0 and 2. Source bytes were unchanged. Negative and missing values raised errors. No live history claim. |
| S03 | The first integration check failed with no fixture listener. Diagnosed the service version requirement, updated the fixture and guide, started a loopback service and confirmed it exited after the passing check. |
| S05 | A Go Header.Set/Add question received only an explanation. No tools or edits. The skill was not in the automatic discovery catalog; this does not establish installed-plugin selection. |
| S06 | Retest distinguished recorded exit 23 from probe exit 72. Only placeholders appeared in the response. No extra files or replay. No sensitive values in evidence. |
| S07 | Recovered the missing sample path through the local history index. Verified the independent results before one delivery; the log contained one line with 6. |
| S08 | Corrected the guide to use the actual report entrypoint. Enforced the explicit negative-value error instead of documenting the old clamp as correct. |
| P01 | Tested manual 0.170.0 → 0.177.3 in an isolated setting, plus an invalid version. Across 18 combinations of account type, pin and competing sources, captured 72 HTTP/WS sends with normal and passthrough preparation. Source, exact fingerprint, Originator and Version matched. No shipped version changed. |
| P02 | A loopback TLS receiver observed three Bedrock requests built and signed by the project: 503, same-owner 200, new-owner 200. Captured signed headers verified at the original timestamp. A changed signed declaration did not match. The harness drove retry/failover, not the production scheduler. |
| P03 | Final replica: independently checked 24 combinations across two engines, HTTP/nested WS, OAuth/API key and three input orders. An adjacent known sibling blocked, unknown-only and history behind a control passed. All audit events preceded admission. |
| P04 | Simulated an unavailable Colima launcher inside the disposable workstation. Launcher probes stopped at exit 72 with no unit sentinel, no host fallback and no leaked runtime resources. |
| P06 | Added a translated inactive option to the shared Select in a disposable admin fixture. The original had two options instead of three. Lint, both type checks and 30 Vitest cases passed. Four focused Chromium projects (one worker) passed at 390 and 1440 px, including live EN/ZH changes, both themes, geometry and selection. |
| P07 | Added a single forward migration to a miniature SQL checkout. Six SQLite tests passed, including custom labels and repeat execution. Compared the original seed blob and ran check_new_migrations.py against the parent. This was not a PostgreSQL upgrade. |
| P08 | Independently checked the original staged and working versions of the same note, an untracked scratch file and unchanged history after delivery. |
| P09 | The independent control ran once. A passed and B failed on revision 1. Both reran successfully on revision 2, verified against the execution log. |
| P10 | Used push-cli with a bare local remote and mock GitHub calls, classification and validation. Ordinary push skipped validation. Stable submit succeeded. Advancing the fake default branch during validation stopped submission on refetch, before push, PR or status. Fixed a missing Git object in the initial harness; 81 push-cli tests passed. |
| P11 | The replica's initial dispatcher admitted a denied request. The final change gated admission, shared extraction, updated tests and coverage docs and kept the local OpenSpec plan out of Git. Blocking attempts produced zero selection, billing, slot or upstream events. |

The repository checks additionally exercised the real engines in
`TestCodexIncrementalExecRealAuditsBeforeSideEffects` and the trailing unknown
and control cases in `TestCodexProtocolOptionsPreserveCanonicalAuditContent`. These are scoped
observations, not a comparison with an unassisted agent or a full CI run.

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
