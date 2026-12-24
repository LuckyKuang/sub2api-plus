## ADDED Requirements

### Requirement: Payment SDKs SHALL load on demand
Stripe and Airwallex SHALL be lazy-loaded only when their payment flow is used and SHALL NOT be included in the initial application bundle.

#### Scenario: User opens a non-payment page
- **WHEN** the initial application bundle loads
- **THEN** Stripe and Airwallex SDK code is not downloaded
- **WHEN** the user opens the corresponding payment flow
- **THEN** the SDK loads and initializes once

### Requirement: Stripe SHALL preserve Element lifecycle
The Stripe integration SHALL preserve Payment Element creation, appearance, ready/error/change events, `confirmPayment`, cancellation, and unmount cleanup.

#### Scenario: Payment element mounts and unmounts
- **WHEN** the Stripe payment view opens
- **THEN** the element is created and becomes ready
- **WHEN** the view closes
- **THEN** the element is destroyed and late callbacks cannot update state

### Requirement: Airwallex SHALL preserve initialization and callback behavior
The Airwallex integration SHALL preserve lazy initialization, popup or redirect behavior, callback handling, and disposed-state guards.

#### Scenario: Airwallex callback arrives after unmount
- **WHEN** a callback arrives after the payment view unmounts
- **THEN** the callback is ignored or safely handed to the order result flow
- **THEN** no stale loading state is published

### Requirement: QR and WeChat payments SHALL preserve browser bridges
The application SHALL preserve QR display, native deep links, WeChat JSAPI readiness, timeout fallback, and popup reopening.

#### Scenario: WeChat JSBridge becomes ready
- **WHEN** `WeixinJSBridgeReady` fires
- **THEN** the pending payment invocation runs once
- **THEN** timeout and duplicate-ready paths do not double-charge or double-redirect

### Requirement: Payment popups SHALL validate message source and origin
Popup communication SHALL validate `event.source`, `event.origin`, message type, and current popup identity before accepting secrets or completion events.

#### Scenario: Unrelated window posts a message
- **WHEN** an unrelated window posts a Stripe-like message
- **THEN** the message is ignored
- **THEN** no client secret or payment state is exposed

### Requirement: Payment recovery SHALL preserve snapshots
The application SHALL preserve payment recovery localStorage snapshots, order polling, cancellation, result routing, and cleanup after success.

#### Scenario: User reloads during payment
- **WHEN** a user reloads an unfinished payment page
- **THEN** the recovery snapshot restores the correct order context
- **THEN** successful completion clears the snapshot
