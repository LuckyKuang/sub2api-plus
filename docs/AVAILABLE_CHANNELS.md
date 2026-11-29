# Available-channel model catalog

The authenticated `/available-channels` page lists configured models and their
prices in active channels bound to groups the current user can bind to an API
key. It uses `available_channels_enabled` independently of `model_plaza_enabled`.
The public model plaza and administrator support table retain their existing
contracts. A catalog entry is not a guarantee of live account health, available
quota or successful routing.

## Read API and access

`GET /api/v1/channels/available` preserves the existing channel-array response.
A single, case-sensitive `view=catalog` query selects the catalog. Missing,
empty, unknown or repeated `view` values return the legacy array. Both use the
existing success envelope (`code`, `message`, `data`), JWT authentication and
feature gate. Unauthenticated requests return 401. When disabled, the catalog
returns `data: {groups: [], user_rate_status: "not_requested"}` without reading
channel or user-rate dependencies; the legacy view returns `data: []`.

`GetAvailableGroups` authorizes groups before catalog assembly: standard groups
respect exclusivity and public-group restrictions; subscription groups require
an active subscription, including exclusive subscription groups. Only active
channels contribute groups and models. An authorized group bound to an active
channel without configured public models is retained with `models: []`.
Unbound groups and groups bound only to a disabled or deleted channel are
omitted, including Composite groups, even if group prices, account mappings
or routes still declare models. Each group can belong to at most one channel;
that database constraint is unchanged.

For a group bound to an active channel, its catalog models must be explicitly
covered by that channel's current model pricing, matched by concrete platform
and public model ID using billing's existing case-insensitive exact and trailing
wildcard rules. Removing some or all models removes those
offers on the next catalog request, even if channel/account mappings, group
prices, Composite routes or global reference prices still contain them. A price
card with missing prices or an explicit zero still declares a model; existing
billing rules determine its displayed price or unknown-price status.

Within an active bound group, prefix routes apply to finite configured IDs;
wildcards never become literal request IDs. Mappings
and routes resolve configured offers but cannot add a model/supplier pair outside
a bound channel's pricing rules. The group public-model allowlist filters every
source. Normal groups remain on their own platform; composite offers retain the
resolved concrete supplier. Global price catalogs supply prices, not additional
models. The request-local channel snapshot is shared by mappings and billing
resolution. Account-derived candidates come from one request-local projection
of authorized group IDs, concrete platform and model mappings, without loading
account credentials beyond those mappings, proxy records or group associations.
Only active, schedulable, undeleted accounts contribute; transient scheduling
and expiry windows remain irrelevant to configured model availability. Repository
errors abort the catalog instead of producing partial results. There is no
server-side shared user-directory cache or provider discovery,
credential refresh, account selection or usage write during this read.

## Catalog DTO

Both views localize group display text after authorization, using the
[group translation contract](MODEL_PLAZA.md#group-display-translations). The
catalog localizes its DTO without mutating the authorized service group or
changing model prices, personal rates, IDs or access decisions.

The `data` object contains `groups` and `user_rate_status`:

- `loaded`: user-rate lookup succeeded, including no overrides.
- `unavailable`: user-rate lookup failed; all model quotes and group summary
  defaults/ranges are null and the UI offers a retry. No personal or group-only
  substitute is presented as the buyer's effective rate.
- `not_requested`: the feature is disabled or there are no authorized groups.

Groups include `id`, `name`, `description`, `platform`, `subscription_type`,
`is_exclusive`, `rate_multiplier`, optional `user_rate_multiplier`, the
`peak_rate_enabled`, `peak_start`, `peak_end`, `peak_rate_multiplier`,
`peak_timezone` fields, independent image/video rate flags and multipliers,
`long_context_pricing_enabled`, and `models`. Exclusive membership, subscription
status and personal rates are independent concepts.
`policy_version` and server `as_of` identify the policy used for the offer quotes.
`rate_summary` contains `status` (`available`, `unavailable` or `empty`),
`policy_version`, `as_of`, and `entries`. Each entry is scoped to one actual
concrete supplier and billing unit and includes `default_quote` (M=1),
`rate_min`, `rate_max`, `model_count` and `has_model_exceptions`. Only configured
public offers contribute; an unused platform-rate rule cannot advertise a new
supplier. Distinct operation-specific media bases can leave the shared default
unknown while model details remain quotable. An invalid policy suppresses all
rate quotes rather than falling back to default 1.

Each model offer contains:

| Field | Meaning |
| --- | --- |
| `offer_key` | Opaque stable key for group, platform, case-insensitive request ID and bound channel; unaffected by names, prices or ordering. |
| `name`, `platform` | Request model ID and concrete platform; copy preserves spelling. |
| `source` | Bound channel's user-visible `name` and `description`. |
| `billing_mode` | `token`, `image`, `video`, `per_request`, or null when unknown. |
| `billing_unit` | `token`, `image`, `request`, `video`, `second`, or `unknown`; never infer units from mode alone. |
| `price_status` | `resolved` or `unknown`, independent of user-rate status. |
| `price_reason` | For unknown prices: `pricing_unavailable`, `request_dependent`, or `unsupported_unit`. |
| `pricing` | Existing whitelisted token/cache/image/per-request fields, reasoning multipliers and resolved intervals; null when unknown. |
| `official_pricing` | Optional same-model token reference, separately displayed without group rates. |
| `long_context_basis` | `whole_request` for resolved token schedules; removed marginal pricing is not restored. |
| `time_pricing` | Optional timezone, weekday restriction and half-open multiplier periods. |
| `media_tiers` | Optional `{label, unit, price}` resolution/size rows; not token thresholds. |
| `service_tier_pricing` | Optional `{name, pricing}` resolved price schedules for priority, flex and model-owned ultrafast. |
| `rate_quote` | Server-resolved `base_multiplier`, separate `platform_multiplier` and `model_multiplier`, their product `policy_multiplier`, `peak_multiplier` and `effective_multiplier`, source, supplier, public model, billing unit, policy version and `as_of`. New quotes use `rate_calculation: product_v2`; unknown personal rates, invalid policies or an unknown unit produce null. |
| `price_time_multiplier` | Current price-card period factor resolved through the billing rules; 1 outside an applicable period. |
| `endpoints` | Optional configured Composite route scope; it does not imply additional native upstream capabilities. |

Arrays for groups, models and pricing intervals remain arrays when empty.
Nullable price fields preserve null and explicit zero. Optional condition arrays
may be absent. Prices are USD per token or per declared original unit, **before**
the group/personal/media rate. The frontend converts token prices to USD per
million and applies `rate_quote.effective_multiplier` and
`price_time_multiplier` exactly once. It does not independently select personal,
media, platform or model policies. No credentials, account
identifiers, upstream URLs, mapping targets or internal channel/pricing IDs are
serialized. Catalog requests incorporate rates; the user page does not join a
separate `/groups/rates` response.

## Pricing semantics

Token prices and context/service tiers use `ResolveContextPricingSchedule` and
its existing pure billing calculations. Context intervals are `(min, max]`, on
input plus cache-write/read tokens. The group long-context switch is respected;
all tokens use the selected tier. Model-owned and configured service-tier prices
are resolved through billing, including field-specific priority rates. Cards
quote Standard service, standard period and base context/media tier. Additional
conditions are shown in details and do not imply provider capability. Peak-enabled
groups and model time schedules display an amber Dynamic billing badge; tiered
prices display a separate blue badge only when the group enables long-context
pricing and the offer contains context or media tiers. Dynamic billing indicates a configured
condition, not that the current request falls inside the peak window. A merged
card says “Some quotes” when only part of its quote set has that condition. Service
tiers start collapsed; official-reference tables remain expanded within an opened
quote, as described below.

Base-context image-token prices also use billing probes for Standard, priority
and flex. A configured zero image-input price follows billing's text-input
fallback; an explicit zero image-output price remains free. Stale per-request
fields on token-mode cards are ignored, as they are by billing.

Ordinary rate is `user_rate_multiplier ?? rate_multiplier`, including zero.
Independent image/video rates override that rate. Subscription peak rules use
the server billing timezone and `[start, end)`. New request quotes apply the
peak factor to every actual billing meter, including independent image/video
bases. The quote's `peak_scope` records `all_meters`; historical accepted task
snapshots without that field retain their `token_only` behavior. Channel time pricing
keeps its own timezone, weekday restriction and second precision. DeepSeek's
model-owned default peak periods are derived from its billing function; catalog
base prices use a standard period rather than the time of the catalog read.
The current `price_time_multiplier` and `rate_quote` carry the separately
resolved period and consumption factors; both share the catalog's `as_of`.
Residual negative rates are clamped to zero, matching billing. Non-finite final
amounts, including conversion overflow, render as unknown instead of a number.

Image size and video resolution prices use the same pure cost functions and
group/channel precedence as gateway usage. Video-mode prices are per second,
with total cost depending on duration and count. Per-request prices remain per
request. Audio or compound dimensions that cannot be represented safely are
marked unknown. Known media models with legacy per-request or mismatched media
cards are request-dependent because the gateway can charge per output or use
resolution-specific overrides; token-configured media keeps its token quote.
Missing prices are never rendered as free; explicit zero is
`$0`. The page does not change billing behavior to match its presentation.

The channel's requested/channel-mapped billing-model policy determines the
price model while the copied ID remains the request ID. Upstream/response-model
policies that require request-time evidence are shown as request-dependent,
without account selection or a provider probe. Cross-group quotes remain
separate even when the model and price match. Size, service and context tiers
are conditions of a quote, not extra cards.

## Navigation and lifecycle

Administrators select **Display layout** under **System Settings → Features →
Available Channels**. The DB-backed `available_channels_layout` setting accepts
`card` (cards only, the default), `list` (list only), or `both` (user choice).
It applies to all users, including administrator support views. An upgrade
keeps the saved value. Missing, empty or invalid stored values resolve to `card`.
The toolbar offers a layout switch only in `both` mode, which starts in cards.
Explicit invalid values return HTTP 400 before any settings are written;
omitted or JSON-null fields preserve the saved choice without rewriting it.
The setting is available through both public settings JSON and the
HTML-injected first-paint configuration. It uses
the existing settings table and requires no migration or environment variable.

The list is a unified four-column record-card directory (Model / Platform, Input
price, Output price, Available quotes) rendered inside a single directory card
rather than split into per-platform sections. Each model row shows a 34 px
platform icon badge, monospace `<h3>` model ID, inline copy-ID button with
temporary checkmark feedback, platform label, billing unit, condition chips,
right-aligned tabular-nums input/output prices, a quote-count pill, and a
details cue. The entire model row, including its prices and empty space, opens
the same complete quote dialog as cards; copying never opens details. Hover and
keyboard focus highlight the row card directly in CSS without JS measurements;
reduced-motion preferences disable transitions. Below a 900 px container width
each row reflows into a stacked mobile card with wrapping model IDs and no
horizontal overflow. Both layouts consume the same authorized catalog,
aggregation, effective price ranges, units and condition labels. In `both` mode,
users can toggle between list and card views for the current browser session
without triggering a catalog API request, preserving search text, platform
filter, page and any open details dialog; changes to the administrator's
`available_channels_layout` setting reset the session override. Unlike the
reference menu's raw-price/multiplier presentation, list prices here already
include the effective rate exactly once. Unknown prices are not free and zero
prices remain zero. No model descriptions or popularity flags are invented.

Cards fill the content width using container queries: 1/2/3 columns at
0/640/1020 px, with 14 px gaps, 12 px card corners, a 34 px platform icon badge,
and an inset two-row key-value pricing ledger so long price ranges stay aligned
without mid-number wrapping. Both themes, custom wallpapers, sidebar width
changes, long IDs and mobile details are supported; only price tables scroll
sideways.

`AppHeader` owns the visible page title and subtitle; the view keeps an
`sr-only` `<h1>` landmark and consolidates controls into a single pinned top
toolbar card above the independently scrolling results. The toolbar holds
optional category tabs, a model search field (up to 340 px wide on desktop,
36 px tall), a reset button that de-emphasizes when no filters are active, a
right-aligned `aria-live="polite"` summary and pricing-period pill, the shared
`.segmented-control` list/card switch with `aria-pressed` in `both` mode, and a manual refresh
button, over a borderless wrapping row of platform filter chips with tabular
counts. The directory has category and platform filters plus model name/ID
search, with no group filters, group headings or group counts. The layout
choice in `both` mode is held in memory for the browser session and survives
route unmounts. Changing the administrator's layout policy clears it.

The authorized response is already filtered and paged by the server. The
frontend aggregates each returned page by concrete platform plus
case-insensitive request model ID. Each identity produces exactly one entry;
identical names on different platforms remain separate. Each entry preserves an
actual request ID for copying. All underlying group quotes, source channels and
pricing conditions are retained in details. Search is sent to the server after
a 300 ms debounce and never removes some quotes from a matched model's
comparison.

Cards and list rows show per-unit input/output or unit-price ranges after
applying each quote's own effective rate exactly once. Equal endpoints show one
price. Input and output ranges are independent and may have minima from different
groups. Distinct units are displayed separately within each entry. Missing,
unknown or non-finite base prices are excluded from ranges, with an incomplete-price
notice; explicit zero remains zero. Failed personal-rate lookup labels ranges as
default-rate references. Minimum displayed price does not select a routing group.

Desktop controls remain fixed above the independently scrolling results.

Details identify the model in the `BaseDialog` title without repeating an
in-body `<h3>` heading. The dialog body starts with a compact top metadata bar
(platform badge, group quote count and copy-ID button) and a left-accented
billing notice, followed by a comparison hint row with a "Show all disclosures"
toggle and the right-aligned tabular-nums group comparison table. Clicking or
activating any comparison row toggles that group's lazy-mounted
`details.catalog-quote-disclosure` panel, rotates its row chevron, highlights
the selected row, and in default focused mode collapses any previously opened
disclosure while scrolling the revealed detail smoothly into view. Closed
disclosures carry the native `hidden` attribute by default so they neither form
a stacked scroll wall nor enter the dialog keyboard Tab loop; toggling "Show all
disclosures" reveals all disclosure summaries and allows multiple quotes to stay
open simultaneously. Escape, the close button and clicking the backdrop close
the dialog and restore focus. Quote details and each resolved service tier
(Fast/priority, Flex and Ultrafast) start collapsed; their price tables are
mounted only while expanded. Reopening details or switching models resets both
expanded quotes/tiers and the "Show all disclosures" toggle. Opening details
performs one targeted detail request for the selected model and never truncates
the authorized quote list.
Collapsed price regions are excluded from the dialog's Tab loop; their summaries
remain reachable, and expanded price regions rejoin that loop.
Official reference prices remain expanded inside an opened quote. Small price
tables keep their native header; only actual vertical overflow separates the
interactive header from its body scrollport. Transparent tables without frozen
columns use native overflow without per-cell layout measurements.
Exclusive membership is purple, an effective personal rate green, an
ordinary group rate blue, and an independent media rate cyan. Personal rates show
the default group rate as secondary text, including personal zero. Media rates
supersede personal rates; an overridden personal rate is explicitly marked. The
API key's bound group determines the actual charge. Exclusive membership and
personal rates remain independent concepts.

Ordinary group rates use compact text such as `1x`. Exclusive membership appears
as a purple inline suffix separated by a space from the group name (or the card's
quote count), rather than a separate badge or line.
Rate labels use 12 px text and compact padding to keep comparison rows short.
Each quote header places its group name, source channel, public/subscription
status and effective rate in one wrapping row, with descriptions below it.

Default filters are all platforms and empty search. The server selects the page
and applies model-name order; the page sorts the returned page consistently by
model name, platform and stable model key. The current toolbar exposes no price
sort control. Platform navigation uses the counts from the authorized response.
Groups with no models add no card or navigation item; a page with no models
displays the no-models message. Pagination uses the shared numbered pager and
retains the current category, platform and search text.

Refresh retains valid platform/search/sort filters and updates open details by
model identity. Removing one group quote updates the existing dialog; removing
all quotes for the model closes it and restores focus to refresh. A failed refresh clears stale directory data and details and
shows a retryable error. Request sequence and authenticated user identity guard
against stale completion; logout/user changes clear all previous data. Details
support keyboard focus containment, Escape and focus restoration. Copy awaits
the application clipboard helper and shows the checkmark only after it confirms
success for the current model; failures show the shared error feedback and never
leave a copied state behind. A late result for a previous model is discarded.

Successful catalogs with loaded user rates are reused for 180 seconds in
document memory, isolated by login session, actor, assistance target and locale.
The cache holds at most four scopes and clears on login/logout; reads do not
extend freshness. It never stores tokens or responses in persistent browser
storage. Entry and locale changes may reuse a fresh response; manual Refresh
and Retry always invalidate it and perform a real request. Failed, aborted,
unavailable-rate and superseded responses never populate the cache. Search and
filter changes trigger server reads after the 300 ms debounce, and page changes
read independently; there is no timer, focus or visibility refresh. Cached
quote timestamps remain visible evidence of their original snapshot.

Successful channel creation, editing (including pricing and status changes),
and deletion clear all catalog scopes in the same document and invalidate
in-flight reads. Failed channel saves preserve the existing cache. Other browser
sessions obtain the current configuration on Refresh or their next uncached
read; configuration edits do not broadcast across sessions.

## Validation

Run focused backend handler/service tests, frontend lint/typecheck, channel and
page Vitest, public-plaza/support regressions and locale completeness inside the
platform container described in [CONTRIBUTING.md](../CONTRIBUTING.md). Browser
checks cover column thresholds, sidebar changes, mobile overflow and keyboard
interaction. This read-only view adds no inference audit input or outbound
identity path; see [security audit coverage](SECURITY_AUDIT_CONTENT_COVERAGE.md).


### API Key group rate disclosure

`GET /api/v1/channels/available?view=key_quotes` returns the authorized commercial
group catalog used by Key group selection. Unlike `view=catalog`, this projection
also includes groups without an active bound channel; their configured group
prices, exact account mappings and enabled exact Composite routes may declare
models. Subscription sale catalogs retain the same unbound-group behavior.
These reads share the price assembler with the channel page, while the page
requires an active channel binding from that same request-local snapshot.
Key quotes remain available when the optional Available Channels page is
disabled. The `view=catalog` and
legacy list keep their existing page enablement gate. Authentication and
bindable-group permissions apply before model or personal-rate lookup; duplicate
`view` parameters do not select this mode. No account, supplier cost, credential
or private model mapping fields are included.

`rate_summary` groups current quotes by actual platform and billing unit, with a
default quote, model exception range, policy version, quote timestamp and explicit
availability status. Key creation, editing, inline changes and bulk changes use
this server projection. Failed or superseded requests never render a fallback
selling rate. A model without an explicit selling multiplier contributes `M=1`;
a missing base price remains unknown, and an explicit zero remains zero.

Create/edit dialogs show supplier/unit summaries inside the existing searchable
group dropdown and show the chosen group's expandable model details below it.
The inline group-change menu shows the same compact summaries. Bulk group
changes show summaries in each option and model details for the selected target
group. The default is the backend's effective quote with `M=1`, including the
applicable personal/group/media base and peak factor; it is not the raw platform
factor `P`. Model ranges also come from the backend and never merge units.

While the Key page is visible, quotes refresh every 60 seconds and on focus or
visibility restoration. Starting a refresh clears the previous quotes; a failed
request displays unavailable with retry. Aborted or late responses cannot
replace newer quotes. This display is current guidance, while actual usage
retains the request's accepted pricing evidence. A platform or factor rule with
no finite configured public models produces an explicitly empty model catalog.
