---
name: task-cli
description: >-
  Guide any agent adding or changing Sub2API Plus features, fixing defects,
  or reviewing risky changes. Select project contracts and container checks
  for the affected behavior. Preserve read-only scope for reviews. Skip pure
  explanations and standalone push, release, or deployment operations.
---

# Task CLI

Any agent can read this Markdown file directly in the checkout. No plugin or
shell command is required. Start with [AGENTS.md](../../AGENTS.md) and
[CONTRIBUTING.md](../../CONTRIBUTING.md). Use only the steps relevant to the
requested outcome, including small single-module features. A workflow does
not grant extra permissions.

## 1. Establish scope

Identify the acceptance criteria, allowed changes and forbidden effects. Read
the applicable repository instructions and inspect Git status, including
untracked work, before editing. Preserve unrelated work throughout the task.
Resolve uncertainties from available sources first. Ask only when a missing
decision materially affects scope, safety or correctness.

For a review or plan alone, inspect and report findings with locations, impact
and proposed remedies. Keep the workspace unchanged and avoid operations with
side effects. Use a short plan when dependencies or risks warrant one.

## 2. Establish what happened

For a feature, trace the user action or API request through affected consumers
to its expected result. Identify defaults, compatibility and failure behavior.
For defects, compare requirements, callers, implementation, tests and sanitized
diagnostics. Separate reproducible facts from hypotheses and distinguish likely
causes before choosing a fix.

Batch independent, safe reads when useful, including reading test source.
Running tests, linters and builds can write files, truncate fixtures or contact
services. Check their effects and isolation before execution. Serialize
dependent operations and work sharing mutable resources unless safely isolated.

## 3. Check affected contracts

Use the [project contract index](references/project-contracts.md) to select
the applicable sources before choosing a fix. Check planning requirements,
security boundaries, affected consumers and verification obligations. Revisit
this selection if the scope changes.

Explicit requirements, security boundaries and authoritative protocol and test
contracts govern correctness. For stale descriptive guidance, follow established
code conventions. Observations alone cannot create a requirement.

## 4. Design the change and its checks

Choose the smallest change that satisfies the full behavior across affected
paths. Before adding tests or changing defect regressions, enumerate success,
failure, boundaries and required or forbidden effects. Map each applicable
scenario to a case with an independent expectation and its source. Verify the
effect where it matters, such as a captured outbound request or unchanged
balance. Never use the implementation to generate its own expected values.

## 5. Implement within scope

Refresh stale edit context, follow existing patterns and remove superseded
behavior. Update affected callers, tests and owning documentation together.
Check the intended result at its destination before relying on an edit.
A command can exit successfully without receiving its input. For example,
when piping a script into `docker exec`, attach stdin with `-i` and confirm
the expected fixture diff inside that container before running checks.
Prefer synthetic fixtures. For parsing failures, inspect the actual schema
and exercise representative old and new inputs. Replay historical data only
within authorized scope, in isolation, with known effects and safeguards
against duplicate writes, billing and external requests. If those conditions
are missing, use safe fixtures and report the gap.

## 6. Verify in isolation

Use Colima Docker on macOS, Docker inside WSL2 Debian or Ubuntu on Windows,
and Docker on Linux for every check. Stop and report an unavailable runtime.
Never validate on the host. Run focused checks while iterating and all
applicable checks on the final change.

Run every full local matrix serially, one validation step at a time, including
automatic escalation and release candidates. Do not start overlapping checks
alongside the full run. Use the [validation entrypoints](references/project-contracts.md#validation-and-cleanup)
to distinguish full coverage from serial scheduling. Clean up after each
attempt, including failures.

For defects, demonstrate that the regression detects the original behavior
and passes after the fix where feasible. Otherwise explain the limitation
and supporting evidence. For visible UI changes, inspect the rendered result
and distinguish visual evidence from build and test results.

## 7. Recover from failures

- A failed read calls for a narrower query or a corrected source. A recovered
  read only restores investigation.
- For environment failures, check prerequisites and isolation before retrying.
  For assertion failures, recheck the governing requirement. Fix the incorrect
  behavior without weakening, skipping or re-anchoring tests to pass.
- Reuse successful results only while their inputs and dependencies remain
  valid. After changes to code, fixtures, tools or environment, rerun affected
  checks. Recompute any invalidated submission proof through its owner.
- Before retrying a write with an uncertain outcome, establish what took
  effect and whether repeating it is safe. Stop the affected operation if
  duplicate effects cannot be excluded.

## 8. Deliver evidence

Review the final diff and untracked paths against the original scope. Report
outcomes, relevant locations, validation platform, actual scope and scheduling,
exit status, skipped work and residual risks in proportion to the task.
For discrepancies, follow the reporting rules
in the project index. If interrupted, state what remains and why.

Use safe command templates with placeholders when useful. Redact before
display or storage. Never include secret values in arguments or logs, or
copy raw commands, tool output, messages, credentials, headers, environment
values or database contents into evidence. Preserve only necessary sanitized
facts. Stop unsafe collection if redaction cannot be guaranteed.

When diagnosing a recorded failure, inspect the record structure without
printing arbitrary keys or values. Extract only allowlisted, type-checked
status fields (for example an integer `exit`, `exit_code` or `returncode`).
Report the original command's status separately from any probe or retry.
Check the schema before declaring a status missing; report ambiguity if
records conflict. Build reproduction templates from safe labels, never by
echoing or replaying recorded arguments.

For skill trials use [evaluation.md](references/evaluation.md). Consult the
[evidence rubric](references/evidence-rubric.md) only to interpret observational
claims about the workflow.
