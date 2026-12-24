## ADDED Requirements

### Requirement: Upstream Vue SHALL remain a reference input only
The system SHALL import upstream Vue changes into a temporary reference worktree and SHALL NOT merge upstream Vue source directly into the production React tree.

#### Scenario: Upstream release is synchronized
- **WHEN** a maintainer imports a new upstream release
- **THEN** the upstream Vue tree is checked out in a temporary worktree
- **THEN** production React files are changed only through mapped migration or an explicit skip decision

### Requirement: Upstream frontend deltas SHALL be classified
The migration tool SHALL classify changed upstream files as contract, pure logic, component, page, test, asset, configuration, locale, or conflicting Plus behavior.

#### Scenario: Upstream changes an API module and a page
- **WHEN** the delta command compares old and new upstream refs
- **THEN** the API module is queued for deterministic contract migration
- **THEN** the page is queued for dossier-guided React migration

### Requirement: Unmapped upstream frontend changes SHALL fail CI
A synchronization PR SHALL fail if any changed upstream frontend file lacks a React mapping or an explicit documented skip reason.

#### Scenario: New upstream Vue page is ignored
- **WHEN** a sync PR contains a new Vue page without a mapping
- **THEN** the frontend delta gate fails
- **THEN** the PR cannot merge until the page is migrated or explicitly excluded

### Requirement: Each sync SHALL commit a durable upstream delta record
Every upstream frontend synchronization SHALL commit a machine-readable delta record containing the upstream base and head commits, every changed frontend file, its classification, risk, React targets or removed paths, applicable tests, status, and skip reason when applicable. CI SHALL validate this record against `upstream-frontend-delta.schema.json` and SHALL reject pending or unmapped entries.

#### Scenario: Sync PR contains only React changes
- **WHEN** a synchronization PR changes React files but does not include upstream Vue files
- **THEN** the committed delta record still lists every upstream frontend change
- **THEN** CI validates base/head, mappings, tests, and skip reasons from that record

#### Scenario: Delta record has a pending page
- **WHEN** an upstream page remains `pending` in the delta record
- **THEN** CI fails the synchronization gate
- **THEN** the PR cannot merge until the page is migrated or explicitly skipped

### Requirement: Sync records SHALL preserve Plus behavior
The sync SHALL update `UPSTREAM.md` and the migration manifest with imported, migrated, deferred, and skipped frontend behavior.

#### Scenario: Upstream UI conflicts with a Plus security contract
- **WHEN** an upstream UI change conflicts with an intentional Plus rule
- **THEN** the React implementation preserves the Plus rule
- **THEN** the skip reason and owning contract are recorded

### Requirement: The sync process SHALL be rehearsed before Vue deletion
The team SHALL complete at least one real historical upstream delta drill before deleting Vue.

#### Scenario: Historical delta drill
- **WHEN** the drill imports a previous upstream frontend delta
- **THEN** the tool produces a React change set or explicit skip list
- **THEN** focused tests and the delta gate pass

### Requirement: Delta completeness SHALL be independently reproducible
CI SHALL compare the committed record against a trusted, independently computed repository and commit-pair difference, including deletions and renames represented as delete and add.

#### Scenario: A plausible partial record is submitted
- **WHEN** a path is missing, duplicated or substituted, a stale commit pair is replayed or trusted inputs are missing
- **THEN** the gate fails even if the record is schema-valid and contains no pending items

#### Scenario: A deleted feature has no remaining target
- **WHEN** a deletion is migrated
- **THEN** the gate checks removedPaths against the prior and current trees and requires a passing surviving regression, or verifies a documented Plus retention decision
