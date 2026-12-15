## ADDED Requirements

### Requirement: WebSocket connections SHALL preserve lifecycle behavior
The Ops WebSocket client SHALL preserve authentication, reconnect, exponential backoff, jitter, stale timeout, offline handling, maximum retries, and cleanup.

#### Scenario: Connection drops
- **WHEN** an Ops WebSocket disconnects unexpectedly
- **THEN** the client reconnects with bounded backoff and jitter
- **THEN** stale connections are closed, the retry cap applies after the first connection and REALTIME_DISABLED stops retries even before first success

### Requirement: POST SSE SHALL use fetch streaming
Account test SSE SHALL use `fetch` with `ReadableStream`, because the endpoints require POST and cannot use native `EventSource`.

#### Scenario: Streamed account test
- **WHEN** an account test starts
- **THEN** the client sends the POST request and parses chunked SSE events
- **THEN** aborting the test cancels the reader and prevents late events from updating the UI

### Requirement: Key tests SHALL use complete responses
The key test SHALL preserve the non-streaming request and protocol-specific output extraction.

#### Scenario: Key test returns text or images
- **WHEN** a key test runs through `api/keyTest.ts` and `components/keys/KeyTestModal.vue`
- **THEN** the client SHALL POST without cookies or caching and parse a complete JSON response, including error envelopes and empty outputs
- **THEN** cancellation and the distinct text and image timeouts cannot publish stale results or leak keys

### Requirement: Polling SHALL preserve budget and pause semantics
Each flow SHALL retain its own scheduling and teardown contract. Shared auto-refresh preserves visibility and offline pauses, Retry-After, backoff and concurrency merging. Payment polling retains its own timers and terminal states. User usage history remains manual.

#### Scenario: Browser tab hidden
- **WHEN** a view using useAutoRefresh becomes hidden
- **THEN** polling pauses and countdown state is cleared
- **WHEN** the tab becomes visible
- **THEN** polling resumes according to the configured interval and retry budget

#### Scenario: An order poll takes longer than its interval
- **WHEN** a Stripe popup reaches another three-second tick with an outstanding order read
- **THEN** it starts no duplicate request and accepts only the current order response
- **THEN** PAID or COMPLETED stops polling and triggers a single delayed close

### Requirement: Late realtime results SHALL be isolated
Every realtime or polling flow SHALL use generation, AbortController, or equivalent guards to prevent stale results from updating a replacement view.

#### Scenario: User changes account during test
- **WHEN** the selected account changes while a test is running
- **THEN** the old stream is aborted or ignored
- **THEN** only the replacement account can publish results
