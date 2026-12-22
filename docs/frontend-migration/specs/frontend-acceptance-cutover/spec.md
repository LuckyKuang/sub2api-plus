## ADDED Requirements

### Requirement: Acceptance SHALL cover all parity dimensions
The change SHALL not be accepted until route, API, locale, storage, feature, browser, security, layout, accessibility, performance, and build parity checks pass.

#### Scenario: Final acceptance review
- **WHEN** the team prepares the cutover PR
- **THEN** the acceptance matrix contains passing evidence for every dimension
- **THEN** any exception has an owner, rationale, and follow-up

### Requirement: Performance SHALL not regress beyond approved budgets
The React application SHALL meet agreed initial-load, route-load, table-scroll, memory, and animation budgets, and payment SDKs SHALL remain out of the initial bundle.

#### Scenario: Production bundle analysis
- **WHEN** the production build is analyzed
- **THEN** initial JavaScript and CSS are within the approved budget
- **THEN** lazy payment and admin-only chunks are not eagerly loaded

### Requirement: Upstream migration capability SHALL be proven before deletion
The team SHALL complete the historical upstream delta drill and the unmapped-change CI gate before deleting Vue.

#### Scenario: Pre-deletion gate
- **WHEN** Vue deletion is proposed
- **THEN** the drill report shows migrated or explicitly skipped changes
- **THEN** the delta gate passes on the candidate branch

### Requirement: Cutover SHALL preserve a rollback path
The cutover SHALL move React into `frontend/`, remove Vue production code and dependencies, and retain a known-good Git rollback point without database changes.

#### Scenario: Post-cutover regression
- **WHEN** a production regression requires rollback
- **THEN** the previous known-good image or commit can be restored
- **THEN** no schema rollback or data repair is required

### Requirement: Validation SHALL run in the approved container environment
All formal validation SHALL run in the repository's Colima/Docker validation environment, and temporary validation resources SHALL be removed afterward.

#### Scenario: Focused or full validation
- **WHEN** an agent runs lint, typecheck, tests, build, or browser validation
- **THEN** the command runs in the approved validation container
- **THEN** project validation containers and temporary writable snapshots are cleaned up

### Requirement: Acceptance SHALL be repeatable on both trees
The candidate and final frontend tree SHALL both pass A01–A23 with measured baselines and sanitized evidence. Publication and production operations SHALL require separate authorization.

#### Scenario: A visual contract conflicts with the observed baseline
- **WHEN** a layout assertion fails or a metric lacks a frozen budget
- **THEN** the affected baseline remains unresolved and acceptance fails until the owning requirement and regression are satisfied

#### Scenario: Management tests report partial execution
- **WHEN** any required provider or Composite title is absent, skipped or failed
- **THEN** the gate fails regardless of the aggregate browser pass count
