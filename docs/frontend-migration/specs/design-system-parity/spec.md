## ADDED Requirements

### Requirement: Design tokens SHALL be preserved
The React application SHALL use the existing color, surface, typography, spacing, radius, control-height, breakpoint, shadow, and motion tokens recorded in `frontend/src/styles/console.css` and related style files.

#### Scenario: Token parity check
- **WHEN** the design-system parity check runs
- **THEN** every React semantic token maps to an existing Vue token or an approved replacement
- **THEN** no page introduces an unrelated second scale

### Requirement: Layout SHALL preserve responsive behavior
The React shell and pages SHALL preserve the 1024px mobile breakpoint, sidebar geometry, header geometry, filter widths, sticky bars, safe areas, and mobile card behavior.

#### Scenario: Supported viewport sweep
- **WHEN** pages are rendered at 375, 768, 1000, 1023, 1024, and 1440 pixels
- **THEN** no horizontal page overflow occurs
- **THEN** filters stack below 1024px and sticky bars do not cover content

### Requirement: Components SHALL preserve all interaction states
Every interactive component SHALL implement default, hover, focus-visible, active, disabled, loading, empty, error, and overflow states.

#### Scenario: Keyboard and pointer interaction
- **WHEN** a user operates a control by keyboard and pointer
- **THEN** focus is visible and logical
- **THEN** disabled and loading states are announced and cannot be triggered accidentally

### Requirement: Motion SHALL be functional and reduced-motion safe
The React application SHALL preserve the existing short, quiet motion language and SHALL disable non-essential motion when `prefers-reduced-motion` is enabled.

#### Scenario: Reduced motion enabled
- **WHEN** the user enables reduced motion
- **THEN** page transitions, drawers, menus, and decorative animation become static or immediate
- **THEN** loading and status information remains understandable

### Requirement: Accessibility SHALL meet the existing product contract
The application SHALL preserve focus trapping, focus restoration, Escape ordering, `inert` behavior, semantic roles, labels, and non-color status cues.

#### Scenario: Nested overlays
- **WHEN** two overlays are open
- **THEN** only the top overlay handles Escape and traps Tab
- **THEN** closing the top overlay restores focus to a valid trigger

### Requirement: Shared controls SHALL preserve the repository interaction contract
React equivalents SHALL satisfy CONTRIBUTING.md for Select, SearchableSelect, filter fields, radius roles, row actions and numbered pagination.

#### Scenario: Filters cross the desktop threshold
- **WHEN** the same form is rendered at 1023 and 1024 pixels
- **THEN** stacked fields become token-sized desktop fields, search shares the control width, date fields use the date token and actions remain outside fields
- **THEN** shared dropdowns retain their content width, viewport-aware floor and 480px cap, including inside dialogs

#### Scenario: A translated composite selector is operated
- **WHEN** search is hidden, a disabled group is encountered or multiple items are selected
- **THEN** the shared panel retains integrated search, rich options or checkboxes as applicable, focus skips unavailable choices and multi-selection remains open
- **THEN** neither native selects nor separate search fields replace the shared control
