# Evidence Rubric

Use this rubric only when interpreting observations about an execution strategy.
The historical sample below predates the revised workflow. It cannot establish
activation, compliance or effectiveness of the current skill.

## Evidence levels

| Level | Definition | Allowed use | Forbidden inference |
|---|---|---|---|
| E1 | Directly reproducible fact from sanitized events, counts, timestamps, offsets, or status | State counts, ordering, duration, exit code, coverage, and stop reason | Infer intent, private reasoning, or task semantics from a tool name alone |
| E2 | Repeated E1 sequence with a stated sample, window, and exceptions | Propose a recovery or investigation pattern for independent trials | Claim a stable model-wide law or ignore contradictory samples |
| E3 | Candidate explanation not independently confirmed | Record as a hypothesis or open question | Promote to a hard rule or claim the root cause is fixed |

No evidence level creates policy. Trace a mandatory rule to an explicit
requirement or governing contract. Evaluate proposed heuristics against
independent tasks, including counterexamples and forbidden side effects.

## Confidence

- **Low**: isolated events or incomplete evidence for the claimed pattern.
- **Medium**: repeated within one session and supported by coverage or independent logs.
- **High**: repeated across tasks/sessions and confirmed by requirement-based trials.

One session supports at most medium confidence in repeated patterns within
the observed window. It cannot establish performance across tasks or models.

## Historical sample

- Confirmed model sessions: 1.
- Unattributed rollout files: 2, excluded from model-capability evidence.
- Command executions: 3,083.
- Time batches: 840.
- Failed commands: 64.
- Covered source records: 8,369.
- Duplicate records: 0.
- Missing records at offset: 0.
- Final lag: 0 bytes.
- Heartbeats: 4,268.
- Parse errors: 0.
- Stop event: `monitor_stopped` at `2026-12-13T15:30:52+08:00`, reason `interrupted`.
- Stop initiator: user explicitly declared the observation task ended.
- Target process: still alive when monitoring stopped; no natural-exit event was captured by the monitor.
- Post-stop check: at `2026-12-13T15:33:37+08:00`, both the target PID and monitor PID were absent; this does not change the recorded `interrupted` stop reason.

## Interpretation limits

- The monitor observed its own execution work, creating self-observation bias.
- Time batches can merge fast serial calls; they do not prove semantic parallelism.
- Tool categories are weak signals and must not be used alone to infer a task phase.
- Thread-token totals are cumulative context usage, not per-task cost.
- The session does not establish universal `gpt-6.3-astra` behavior.
- Static package checks do not demonstrate that a model activated or followed the skill.

## Interpreting a monitoring run

When reviewing a monitoring run, distinguish these stop conditions.

- The target PID exits or is verifiably replaced.
- The user explicitly stops observation.
- The monitor cannot continue safely; record the gap rather than hiding it.

Check the following before claiming complete coverage.

1. The stop event and reason are known.
2. Coverage was measured after the stop event.
3. There are no unexplained duplicates, missing records or lag.
4. Any uncovered windows and unattributed files are disclosed.

A user-requested stop is a valid observation boundary, but it must not be described
as natural process completion.
