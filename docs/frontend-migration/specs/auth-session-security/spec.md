## ADDED Requirements

### Requirement: Token refresh SHALL preserve concurrency and cross-tab semantics
The React auth layer SHALL preserve same-document refresh deduplication, Web Locks serialization, expiry storage, logout cleanup, and late-refresh isolation.

#### Scenario: Parallel requests encounter an expired token
- **WHEN** multiple requests receive an authentication expiry
- **THEN** only one refresh result may be committed for the same credential snapshot
- **THEN** all waiting requests use the winning token or fail safely without overwriting newer credentials, including when Web Locks are unavailable

### Requirement: Authentication flows SHALL be 1:1
The application SHALL preserve password, registration, email verification, reset, TOTP, Passkey, OAuth, CAPTCHA, pending-account, invitation, and promo-code behavior.

#### Scenario: Passkey login with CAPTCHA
- **WHEN** a user logs in with a Passkey and CAPTCHA proof is required
- **THEN** the proof is sent only with the begin request
- **THEN** challenge and credential conversions remain base64URL correct

### Requirement: Admin support scope SHALL remain a security boundary
The application SHALL enforce read-only admin support behavior, generation isolation, request cancellation, and route-to-resource mapping.

#### Scenario: Administrator switches target during a request
- **WHEN** the target changes while an old request is pending
- **THEN** the old response is discarded
- **THEN** no write action is enabled for the support view

### Requirement: Compliance interception SHALL remain global
The API client SHALL preserve compliance-required events and the global dialog SHALL block restricted actions until compliance is satisfied.

#### Scenario: Restricted admin action
- **WHEN** the backend returns a compliance-required response
- **THEN** the global dialog appears
- **THEN** the restricted action is not retried or treated as a generic network error

### Requirement: Sensitive browser APIs SHALL fail safely
Passkey, CAPTCHA, OAuth popup, clipboard, and storage flows SHALL handle unsupported browsers, denied permissions, malformed data, and cleanup without exposing credentials.

#### Scenario: Passkey API unavailable
- **WHEN** the browser does not support WebAuthn
- **THEN** the Passkey action is hidden or disabled with an explanation
- **THEN** password login remains available

### Requirement: Support transitions SHALL fail closed
The client SHALL preserve the allowlist and mutation locks in api/client.ts, utils/adminSupportContext.ts and directives/supportReadonly.ts across portals, retries, pending navigation and direct requests.

#### Scenario: Assistance changes or exits
- **WHEN** a navigation is abandoned, an invalid target is supplied, self is selected or browser history is restored
- **THEN** an abandoned candidate cannot commit, invalid targets land on /admin/users and self or history navigation cannot be rewritten to the old target
- **THEN** old reads, errors, caches and images cannot publish into another actor, target or generation

#### Scenario: A support page tries to write
- **WHEN** a mutation is attempted through a form, menu, keyboard or transport
- **THEN** the operation fails before transmission, logout remains available and permitted browsing, copying and downloads still work
- **THEN** the dashboard key usage batch read is translated to scoped GET with repeated api_key_ids and scoped image reads use the administrator token plus key ID without sending the user's key

### Requirement: Plus identity and audit contracts SHALL survive migration
The UI SHALL preserve the account owner, version-only manual identity updates, all trusted identity precedence and security audit requirements in AGENTS.md and the owning provider and security documentation.

#### Scenario: A grant outlives its initiating owner
- **WHEN** an applicable existing-account OAuth apply is prepared
- **THEN** missing or invalid oauth_credential_owner prevents transmission, expected_owner binds the original grant and a conflict requires fresh authorization
- **THEN** the unchanged-owner success control, unrelated observation updates, UI late-response isolation and server persistence conflict are tested separately

#### Scenario: A runtime setting is inspected
- **WHEN** the settings screen opens or verification fails
- **THEN** no automatic install or identity synchronization occurs, unverified runtimes cannot be enabled and hidden identity fields are preserved
