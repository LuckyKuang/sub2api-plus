## ADDED Requirements

### Requirement: Routes SHALL be 1:1
The React application SHALL implement all routes, redirects, aliases, dynamic support routes, guards, titles, and deep links in `inventory/routes.md`.

#### Scenario: Route inventory comparison
- **WHEN** the parity check runs
- **THEN** every Vue route has exactly one React equivalent
- **THEN** any missing, extra, or behaviorally changed route fails the check

### Requirement: API contracts SHALL be 1:1
The React API layer SHALL preserve endpoint, method, payload, response shape, error mapping, cancellation, retry, and authentication behavior for every module in `inventory/api-modules.md`.

#### Scenario: Account API migration
- **WHEN** the account API module is ported
- **THEN** contract tests assert the same requests and responses as the Vue baseline
- **THEN** support-scope and credential-owner guards remain enforced

### Requirement: Locale contracts SHALL be 1:1
The React application SHALL contain every en/zh key used by the Vue application and SHALL reject missing, empty, or colliding keys.

#### Scenario: Locale parity check
- **WHEN** the locale check runs
- **THEN** both languages have identical key sets
- **THEN** production references resolve to existing keys

### Requirement: Storage contracts SHALL be preserved
The React application SHALL preserve existing localStorage, sessionStorage, and IndexedDB keys, schemas, version checks, and cleanup behavior unless an explicit migration is documented.

#### Scenario: Existing user upgrades to React
- **WHEN** a user with saved Vue preferences opens the React application
- **THEN** theme, locale, table preferences, auth state, and recovery snapshots remain compatible
- **THEN** invalid data is safely discarded without breaking the application

### Requirement: Browser behavior SHALL be 1:1
The React application SHALL preserve clipboard, file upload/download, pointer, viewport, fullscreen workspace, chart, onboarding, and realtime behavior.

#### Scenario: Critical browser flow regression run
- **WHEN** the browser suite runs
- **THEN** all recorded critical flows pass at supported viewports
- **THEN** any behavioral difference is either fixed or explicitly accepted in the change record

### Requirement: Every product entry SHALL have accountable behavior
Each domain in inventory/route-owners.md and each embedded workflow in inventory/module-feature-map.md SHALL have task, source, target, acceptance and test evidence. Every existing scenario SHALL retain equivalent or stronger coverage before removal.

#### Scenario: A route exists but a feature is missing
- **WHEN** the administrator opens proxies, redeem codes or promo codes
- **THEN** F33, F34 and F35 cover their distinct permissions, filters, CRUD or batch operations, validation, rejection and recovery paths
- **THEN** a placeholder, an unowned route, a missing nested operation or a skipped existing behavior blocks acceptance

#### Scenario: Direct navigation uses a legacy entry
- **WHEN** the user opens /auth/oauth/callback or an old image URL
- **THEN** the OAuth alias retains its URL and callback parameters while each image redirect sets the documented mode
- **THEN** back, forward, query, hash, and applicable guards match the original destination rules

#### Scenario: Settings tabs have independent write ownership
- **WHEN** ordinary and batch image switches save concurrently and one request fails
- **THEN** only the rejected switch rolls back, successful updates refresh available modes and stale snapshots do not overwrite the other switch
- **THEN** image and backup panels own their saves, a cancelled step-up causes no mutation and the general save dock cannot submit their drafts

### Requirement: Transport checks SHALL cover direct calls
The inventory SHALL include direct fetch, standalone Axios clients, WebSocket and third-party integrations in addition to the API modules.

#### Scenario: The UI uses a custom backend origin
- **WHEN** a caller uses the API, gateway, setup, public pages, health probe or Ops socket
- **THEN** VITE_API_BASE_URL, VITE_WS_BASE_URL, gateway origin, paths, credentials, timezone, Accept-Language and both UI request markers follow their individual contracts
- **THEN** no console token or unrelated UI header is forwarded to third-party destinations
