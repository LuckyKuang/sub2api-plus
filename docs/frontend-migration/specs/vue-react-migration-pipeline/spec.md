## ADDED Requirements

### Requirement: The migration tool SHALL generate a Vue SFC dossier
The system SHALL parse a Vue single-file component and produce a migration dossier containing route metadata, imports, child components, API calls, i18n keys, storage keys, browser APIs, timers, realtime usage, state, lifecycle, events, and related tests.

#### Scenario: Agent starts a page migration
- **WHEN** an agent runs the dossier command for a Vue page
- **THEN** the tool writes a deterministic Markdown/JSON dossier
- **THEN** the dossier lists every detected dependency and unknown item requiring human review

### Requirement: The migration tool SHALL maintain a component mapping registry
The system SHALL map Vue components, directives, composables, and stores to approved React equivalents or explicit custom implementations.

#### Scenario: A Vue page uses shared components
- **WHEN** the dossier is generated
- **THEN** each shared Vue component is mapped to its React target
- **THEN** unmapped components are reported as blockers

### Requirement: Automated migration SHALL be limited to deterministic transformations
The tool MAY automate API modules, types, constants, locale resources, pure utilities, inventory extraction, and React scaffolding. The tool SHALL NOT claim automatic correctness for complex templates, state semantics, focus, animation, virtualization, or payment/realtime lifecycles.

#### Scenario: Complex account editor is scaffolded
- **WHEN** the scaffold command processes a complex SFC
- **THEN** it produces a React skeleton and behavior checklist
- **THEN** the generated code is marked unverified until tests and browser checks pass

### Requirement: Every migrated module SHALL have a mapping record
The repository SHALL maintain `frontend-migration.json` with historical input path, owner task, target React path where applicable, API dependencies, i18n namespaces, storage keys, tests, status, and skip reason when applicable.

#### Scenario: Module migration completes
- **WHEN** an agent completes a module
- **THEN** the mapping status changes to `ported`
- **THEN** the record links to passing contract, component, and browser tests

### Requirement: Migration inventory SHALL be complete and regenerable
The migration tool SHALL inventory every tracked frontend input, including every Vue file, production API/network module, utility, constant, type, composable, store, locale module, and test specification. The generated inventory SHALL be validated against the source tree so missing or extra entries fail the check.

#### Scenario: Inventory regeneration
- **WHEN** the inventory command runs against the Vue baseline
- **THEN** it reproduces the counts and file lists in `inventory/summary.json`
- **THEN** any source file not represented in the inventory fails the command

### Requirement: Migration records SHALL remain durable after OpenSpec archival
The repository SHALL keep `frontend-migration.json`, the generated inventory, and the implementation task ledger in a durable location outside `openspec/changes/`. OpenSpec MAY reference these files but SHALL NOT be their only storage location.

#### Scenario: Fresh clone after OpenSpec archive
- **WHEN** a new agent clones the repository after the OpenSpec change is archived
- **THEN** the migration manifest, inventory, and task ledger are still available
- **THEN** the agent can identify remaining work without recovering local OpenSpec files

### Requirement: Task progress SHALL be explicit
Implementation tasks SHALL use numbered checkboxes in `tasks.md`, and an agent SHALL mark a task complete only after its validation evidence exists. The same tasks SHALL be mirrored to a durable ledger before migration tooling or application implementation starts.

#### Scenario: Agent finishes a migration unit
- **WHEN** code and tests are complete
- **THEN** the agent runs the required focused checks
- **THEN** the agent marks the corresponding checkbox and records evidence in the task or PR description

### Requirement: Records SHALL remain checkable across directory changes
The ledger SHALL own task status in clean clones. CI SHALL compare exact input sets and owner references without requiring a local OpenSpec tree. Intermediate tasks MAY complete without closing the entire module.

#### Scenario: A mapping is incomplete
- **WHEN** a ported input has no tests, evidence, owning task or actual target
- **THEN** validation fails and the module cannot count toward parity

#### Scenario: The candidate directory replaces Vue
- **WHEN** the final path changes to frontend/
- **THEN** historical sources resolve against the frozen inventory and deltas while current target and test references resolve against the final tree
- **THEN** a late Vue edit without a reviewed mapping or new evidence blocks cutover
