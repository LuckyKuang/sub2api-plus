## ADDED Requirements

### Requirement: Data tables SHALL support desktop and mobile presentations
The shared table SHALL render a desktop table at supported widths and record cards below the mobile breakpoint without hiding essential fields.

#### Scenario: Mobile table rendering
- **WHEN** a table is viewed below 1024px
- **THEN** each record renders as a card with essential fields and actions
- **THEN** the page does not require horizontal page scrolling

### Requirement: Large tables SHALL virtualize rows
The table SHALL use TanStack Virtual or an equivalent implementation for large datasets while preserving selection, sticky headers, and accessible row actions.

#### Scenario: Ten thousand rows
- **WHEN** a table contains at least 10,000 rows
- **THEN** only the visible window plus overscan is mounted
- **THEN** scrolling, selection, and sticky headers remain correct

### Requirement: Sticky columns and static headers SHALL remain synchronized
The table SHALL preserve pinned column offsets, static header/body synchronization, and transparent-surface clipping without layout feedback loops.

#### Scenario: Horizontal scroll with pinned columns
- **WHEN** the user scrolls a table horizontally
- **THEN** pinned columns remain fixed and clipped correctly
- **THEN** header and body widths stay aligned

### Requirement: Selection SHALL support checkbox and marquee behavior
The table SHALL support select-all, range selection, swipe/marquee selection, wheel continuation, and edge auto-scroll.

#### Scenario: Marquee selection across rows
- **WHEN** a user drags a selection rectangle across virtualized rows
- **THEN** intersecting rows are selected
- **THEN** releasing the pointer ends selection without leaking listeners

### Requirement: Table preferences SHALL persist
The table SHALL preserve sorting, page size, column visibility, and column order using existing storage keys and version rules.

#### Scenario: Existing user preferences load
- **WHEN** a user opens a migrated table
- **THEN** saved preferences are restored
- **THEN** obsolete or invalid preferences fall back safely

### Requirement: Table export SHALL preserve safety rules
Exports SHALL preserve XLSX writer-only usage, formula-injection defenses, cancellation, progress, and Blob cleanup.

#### Scenario: Usage export
- **WHEN** a user exports usage records
- **THEN** the file matches the selected filters
- **THEN** no parser-only XLSX API is introduced and export can be cancelled safely

### Requirement: Record presentation SHALL preserve action safety
Record tables SHALL use the shared record styling, hierarchical distinctions, fixed actions and numbered pagination.

#### Scenario: Row actions overflow
- **WHEN** a record exposes more than two everyday operations
- **THEN** remaining actions are reachable in one ActionMenu, mutating actions lock in assistance and keyboard focus returns after dismissal
