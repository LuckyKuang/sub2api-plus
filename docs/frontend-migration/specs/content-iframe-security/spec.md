## ADDED Requirements

### Requirement: Markdown SHALL be sanitized before rendering
Markdown and untrusted rich text SHALL be parsed and sanitized with the existing DOMPurify policy before insertion.

#### Scenario: Markdown contains unsafe HTML
- **WHEN** rendered content contains script tags or event handlers
- **THEN** the dangerous markup is removed
- **THEN** safe formatting remains visible

### Requirement: Custom HTML SHALL have an explicit trust boundary
The application SHALL distinguish administrator-configured public homepage HTML from user content, sanitized Markdown, SVG icons, sandboxed email previews and plugin frames. Each sink SHALL document its trust source, URL rules, permitted markup and safe fallback. The homepage exception SHALL NOT be reused for untrusted input.

#### Scenario: Custom page includes an iframe
- **WHEN** a custom page renders sanitized HTML
- **THEN** only approved iframe tags and attributes survive
- **THEN** script execution and unsafe URL schemes are blocked

### Requirement: Plugin iframe SHALL remain opaque-origin and sandboxed
Plugin UI SHALL load with `sandbox="allow-scripts"` without `allow-same-origin`, and bridge tokens SHALL remain in the URL fragment.

#### Scenario: Plugin UI sends a bridge message
- **WHEN** the host receives a plugin message
- **THEN** it verifies `event.source` is the plugin frame and `event.origin` is `null`
- **THEN** messages from any other source or origin are ignored

### Requirement: Plugin bridge SHALL invalidate stale sessions
The host SHALL expire UI sessions, time out bridge requests, invalidate pending requests on navigation, and remove listeners on unmount.

#### Scenario: Administrator leaves plugin configuration
- **WHEN** the plugin view unmounts or the session changes
- **THEN** pending requests are rejected or cancelled
- **THEN** late plugin messages cannot mutate the new view

### Requirement: Rendering failures SHALL not become security violations by accident
Content extraction or sanitization failures SHALL be logged with safe metadata and SHALL NOT silently render unsanitized content.

#### Scenario: Sanitizer dependency fails
- **WHEN** sanitization cannot complete
- **THEN** the content is not rendered as trusted HTML
- **THEN** a safe fallback or error state is shown

### Requirement: Public rendering SHALL respect content provenance
The application SHALL retain the distinct homepage modes without extending their trust to other content.

#### Scenario: Custom menu resolves an external page
- **WHEN** a permitted menu item selects an embedded URL instead of Markdown
- **THEN** only the documented HTTP(S) boundary uses the existing embedded-url parameter contract, with synthetic credentials in tests
- **THEN** no full URL, token or personal data is logged, captured in artifacts or copied into plugin messages

#### Scenario: Public homepage content is configured
- **WHEN** home_content is blank, an HTTP(S) URL or administrator-authored HTML
- **THEN** the default or compact landing page, embedded page or designated HTML boundary renders respectively
- **THEN** Markdown relative image resolution, unsafe path rejection, SVG sanitation and email preview isolation are tested separately
