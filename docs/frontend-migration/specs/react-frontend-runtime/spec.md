## ADDED Requirements

### Requirement: React application SHALL boot as a static SPA
The system SHALL serve the React application as static assets through the existing Go embed frontend server and SHALL retain public configuration, branding, CSP nonce, SPA fallback, and cache behavior.

#### Scenario: Production boot with injected configuration
- **WHEN** a browser requests any SPA route in production
- **THEN** Go serves the React `index.html` with public configuration, title, favicon, and a fresh CSP nonce
- **THEN** hashed assets are served with immutable caching and `index.html` is not long-cached

#### Scenario: Unknown route fallback
- **WHEN** a browser directly requests a client-side route that has no static file
- **THEN** the server returns the React `index.html`
- **THEN** React Router resolves the route or renders NotFound

### Requirement: Routing SHALL preserve all existing entries and guards
The React router SHALL reproduce every static route, dynamic admin-support route, redirect, alias, guard, title, and chunk-recovery behavior recorded in `inventory/routes.md`.

#### Scenario: Unauthenticated user opens a protected route
- **WHEN** an unauthenticated user opens a protected route
- **THEN** the router redirects to login with the original destination
- **WHEN** authentication completes
- **THEN** the router returns to the original destination

#### Scenario: Admin support route commits after confirmation
- **WHEN** an administrator navigates to a support route
- **THEN** the assistance scope is committed only after navigation is confirmed
- **THEN** superseded candidate requests cannot write into the active support scope

### Requirement: Server state and client state SHALL be separated
The system SHALL use TanStack Query for server state and Zustand for cross-page client state, with query keys scoped by user, support target, locale, and relevant environment dimensions.

#### Scenario: Administrator switches support target
- **WHEN** the support target changes
- **THEN** queries for the previous target are invalidated or isolated
- **THEN** late responses from the previous target cannot populate the new target view

### Requirement: Internationalization SHALL preserve runtime semantics
The React application SHALL load en/zh resources dynamically and SHALL preserve interpolation, pluralization, rich text, dynamic keys, HTML escaping, and key completeness without `unsafe-eval`.

#### Scenario: Locale changes at runtime
- **WHEN** the user switches language
- **THEN** visible text updates without reload
- **THEN** locale-dependent queries and cached labels are invalidated or recomputed

### Requirement: Runtime failures SHALL be recoverable
The application SHALL provide error boundaries, navigation failure handling, and bounded chunk-load recovery equivalent to the Vue application.

#### Scenario: Deployed chunk disappears
- **WHEN** a lazy route fails to load after a deployment
- **THEN** the application attempts at most one reload within the existing ten-second recovery window
- **THEN** a persistent failure renders a recoverable error state instead of an infinite reload loop

### Requirement: Boot and routing SHALL preserve failure behavior
The client SHALL apply theme, iOS viewport, injected public settings, branding and locale before initial navigation is rendered. It SHALL preserve saved scroll positions, backend and simple modes, pending auth, setup status and route-specific feature decisions.

#### Scenario: Settings are unavailable
- **WHEN** injected configuration is absent or refresh fails
- **THEN** the client uses the public settings API and preserves the per-flag unknown, disabled and enabled decisions from router/index.ts and utils/featureFlags.ts
- **THEN** setup remains reachable on status failure and channel monitor entry checks a fresh setting even in assistance

#### Scenario: Embedded document is requested again
- **WHEN** Go serves the built application
- **THEN** the HTML retains the title, icon and closing head markers and the injected script nonce matches CSP
- **THEN** a cached HTML response permits 304 only for the matching nonce-dependent ETag, a different nonce returns fresh HTML and failed injection serves the uncached base document
- **THEN** shouldBypassEmbeddedFrontend routes bypass SPA fallback, existing local asset overrides remain effective and only matching eight-character fingerprinted assets receive immutable caching

#### Scenario: An effect mounts twice or a window regains focus
- **WHEN** React remounts a feature, a connection resumes or a query is invalidated
- **THEN** the previous subscription is disposed and no write, payment, login, export or manual-only usage refresh is replayed
