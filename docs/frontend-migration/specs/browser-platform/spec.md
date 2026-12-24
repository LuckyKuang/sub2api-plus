## ADDED Requirements

### Requirement: File operations SHALL preserve validation and cleanup
The application SHALL preserve FormData upload, drag-and-drop, image compression, Blob download, ZIP/XLSX export, Object URL revocation, and cancellation.

#### Scenario: User uploads an avatar
- **WHEN** a user selects an avatar
- **THEN** the image is validated and compressed to the existing target
- **THEN** temporary object URLs and readers are cleaned up

### Requirement: Clipboard SHALL have a safe fallback
The application SHALL use the Clipboard API when available and SHALL preserve the legacy copy fallback without leaking temporary DOM nodes.

#### Scenario: Clipboard API denied
- **WHEN** `navigator.clipboard.writeText` fails
- **THEN** the legacy fallback is attempted
- **THEN** the user receives success or failure feedback and temporary nodes are removed

### Requirement: IndexedDB SHALL preserve cache compatibility
The Batch Image preview cache SHALL preserve database name, version, object stores, key schema, cleanup, and unavailable-browser fallback.

#### Scenario: Cached preview is reused
- **WHEN** a user reopens a cached image preview
- **THEN** the cached Blob is reused
- **THEN** object URLs are revoked when no longer needed

### Requirement: Pointer and viewport interactions SHALL be preserved
The application SHALL preserve Pointer Capture dragging, click suppression, ResizeObserver, visualViewport handling, anchored dropdowns, and edge clamping.

#### Scenario: Custom-page floating button drag
- **WHEN** a user drags the floating button beyond the threshold
- **THEN** the button moves within viewport bounds
- **THEN** the subsequent click is suppressed and pointer capture is released

### Requirement: Fullscreen workspace SHALL remain query-driven
The Ops fullscreen workspace SHALL use query parameters and Escape handling, SHALL preserve shared theme state, and SHALL NOT depend on the Fullscreen API.

#### Scenario: Enter and exit fullscreen workspace
- **WHEN** the user enters fullscreen mode
- **THEN** the shell is hidden and the query parameter is updated
- **WHEN** the user presses Escape or exits
- **THEN** the shell returns and theme state remains unchanged

### Requirement: Charts and onboarding SHALL preserve behavior
The application SHALL preserve Chart.js chart types, tooltips, colors, animation policy, and driver.js onboarding behavior.

#### Scenario: Onboarding replay
- **WHEN** an administrator replays the tour
- **THEN** existing `data-tour` targets resolve
- **THEN** the tour is destroyed on exit and does not duplicate global instances
