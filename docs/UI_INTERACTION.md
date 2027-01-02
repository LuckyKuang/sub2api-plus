# Console layout and request inspection

The console retains its typography, navigation and business permissions.
Public, user and administrator pages share the modern colorful palette: a soft
neutral indigo-tinted light canvas (`#f4f5fb`) and a WorkBuddy-style neutral
dark theme (`#1f1f1f` canvas, `#242424` cards), configurable
indigo accent (`#6366f1` default) with flat solid primary actions and
semantic tone colors (emerald, amber, rose, cyan, pink) and quiet shadows.
No gradients are used: primary actions, active navigation and the current
pager, progress bars, the recommended badge, chart fills, health bands and
platform marks all render as single-tone solid colors. Cards, icon tiles,
headings and page backgrounds stay flat solid fills. The shell is a
centered container (1800px cap on both consoles) laid out as a two-row grid:
the brand small card (logo, site name, version badge; 56px, 18px radius) and the
top bar card (56px, 18px glass card; page title + description on the left, tools
on the right) share the first row, while the 24px navigation card (240px, 64px
collapsed, solid accent active item) and the main column share the second. Page
cards are rounded cards with a 1px edge and soft shadow: query and pagination
bars use the 24px container radius, the table card and content cards use the
18px card radius. The canvas stays a flat neutral color (custom background
images remain supported with a flat mask). Workspace controls, table bodies and
pagination occupy separate rounded cards with `--shell-gap` vertical gaps
(8px phone, 10px tablet, 14px desktop).
Inactive navigation links and tabs remain transparent inside their containers.
The active navigation item uses the solid accent color with a soft glow. Admin and
operations pages use fluid content
columns. User and support-user
content shares the centered width and responsive insets described below.
Individual forms and external
content may retain a readable inner width.

`frontend/src/styles/console.css` owns the shared shell and default surface tokens;
`frontend/src/styles/product.css` owns the shared neutral palette and separate
user/admin presentation rules. User content geometry remains explicitly scoped
to `.app-layout-user`; administrator pages keep their existing horizontal
insets and fluid width, including the 14px desktop sidebar-to-content spacing.
Applying shared appearance through AppShell does not opt administrator pages
into the user layout's centered width or horizontal padding.

Locale modules remain lazy-loaded TypeScript strings. Production and Vitest use
the React i18next runtime with single-brace interpolation; no runtime
`unsafe-eval` is used. Locale tests verify placeholder parity, valid literal
escapes and message syntax without a compiler dependency. Runtime regressions
cover English/Chinese switching, named/list interpolation, plurals, fallback,
trusted onboarding HTML and message safety.
Trusted tour markup remains separate from user-provided content; existing Markdown
sanitization and sandboxed email previews retain their own protections.

| Viewport | Container inset | Card gap | Navigation |
| --- | --- | --- | --- |
| Desktop, at least 1280px | 20px | 14px | 240px column, 64px when collapsed |
| Desktop, 1024–1279px | 16px | 10px | 240px column, 64px when collapsed |
| Tablet, 768–1023px | 16px | 10px | Drawer |
| Phone, below 768px | 12px | 8px | Drawer |

Safe-area insets may increase the outer inset. The brand card and the top bar
card are 56px high and share the first row; the navigation card sits below the
brand card and is sticky. The top bar carries the page's only visible `h1`
title and description on the left; the page body never repeats them.
The shell scrolls with the document by default. On phones the user portal
scrolls inside the main column above the fixed bottom navigation, keeping the
header in the first grid row; list pagination follows the content in flow so it
never slides behind the navigation. The mobile drawer starts directly with the
brand card (no separate drawer header or close button); drawer cards stay
near-opaque over the page and the version panel extends past the drawer into
the viewport instead of being clipped. List pages built from
`TablePageLayout` or the usage workspace keep a definite main height on desktop
(`100dvh - sticky offset - bottom inset`): the page itself does not scroll, the
table card fills the remaining height and scrolls internally with its own header
rail (the opaque header covers the rows and the scrolling rows are clipped inside
the 18px card), and the pagination card sits in normal flow at the bottom of the
main column with the regular `--shell-gap` gap (never overlapping the table
card). Other pages scroll naturally and their standalone pagination card stays
sticky at the viewport bottom. Below 1024px, pages return to normal document
scrolling. Public/auth layouts retain their own geometry, and operations
fullscreen remains a dedicated full-screen view.

Dashboard quick actions are removed. Administrator desktop dashboards fit their available
height; shorter administrator windows switch between the model/trend charts and
user trend instead of hiding charts below the viewport. The user dashboard shows
charts, platform/quota information and recent usage together in one independently
scrolling region below its fixed refresh toolbar, without section tabs. The rounded
outer frame is transparent. Its cards share the toolbar's overall left and right
edges, with any scrollbar outside the card column. Performance metrics use a permanent card
with four bordered inner cards and the single Performance heading. The platform
breakdown remains a separate card with a 16px gap. Date controls and
refresh remain available; chart dates do not change the semantics of today's KPI
cards. Both dashboards default to today's range with hourly granularity. The
granularity selector lives on the chart cards instead of the top toolbar: on the
administrator dashboard it sits in the Token Usage Trend card header and the
Recent Usage (Top 12) card header (sharing one selection), and on the user
dashboard it floats in the top-right corner of the Token Usage Trend card. The
user dashboard labels the date picker with "Time Range:". Changing the date
range re-syncs granularity on both dashboards: ranges of one day or less use
hourly granularity, longer ranges use daily granularity, and "This Month" always
selects daily granularity even when its calendar span is one day or less (the
chosen preset stays active and labelled when presets share the same dates, such
as This Month and Last 24 Hours on the 2nd). On the user dashboard the model
distribution card sits on the left and the Token Usage Trend card on the right;
the platform breakdown card sits on the left and recent usage on the right on
one shared row, matching the recent card's height while the platform grid
scrolls internally when more platforms exist than fit.
On administrator desktop windows shorter than 800px, KPI cards share a horizontally scrolling
row so the charts retain usable height. All KPI cards remain available; phone
layouts keep their natural vertical flow.
The administrator Model Distribution table shows expanded user details as
indented record rows with 12px corners, aligned with the model summary columns.

Operations separates monitoring, alert events and system logs; risk control
separates configuration and audit records; IP access control separates automatic
protection, trusted proxies, login failures and rules. Existing rule links activate
the rules tab. Below the risk-control title, frameless tabs and right-aligned
actions share a toolbar. The actions wrap below the tabs on narrow screens.
Admin usage is the usage-list workspace, retaining its
history/error/ranking/client-disconnect subviews; the chart statistics that used
to share the page now live on the dashboard, whose cards scroll vertically in one
column. Administrator history and error lists use separate rounded control and
table surfaces, with independent fixed bottom pagination cards for history and
errors even when empty. The shared `--shell-gap` desktop card gaps (14px) do not
change administrator shell insets or horizontal scrolling. User
usage
opens directly to historical records and provides history/error lists only;
statistics remain on the dashboard. User usage does not fetch aggregate
statistics or show chart granularity. Its history view uses manual Refresh and
Reset without background history polling. History and errors retain their bottom
pagination card for empty results. Controls, scrolling content and footer cards
share the `--shell-gap` gaps. Both consoles place the current page's pending IP
count and
batch lookup before the date range, above it on phones. User history places
reasoning and the three-state request Fast indicator below the model name, removing the separate reasoning
column. This indicator describes recorded final request intent, independently
of upstream response tier or billing; raw administrator tier snapshots stay private.
Its model filter suggests loaded record models and accepts other model names.
Switching record tabs does not reset filters,
pagination or drafts. Channel-monitor mode switching retains its original
component lifecycle so inactive modes do not acquire background polling.
Fixed filter areas use the available width before wrapping. In shorter usage
workspaces, the filter fields share a horizontal row with actions below it;
search results stay portalled outside that row so scrolling cannot clip them.
Below 1024px, TablePageLayout initially folds query rows with at least three
filter fields. The toggle hides only those fields; refresh, creation, column
settings and other page actions remain reachable in the same query row.
The usage cleanup dialog exposes only filters accepted by the cleanup API. Its
preview and confirmation show the same effective dates, timezone, model/all-models
and active user, key, account, group, request-type and billing-type constraints.
An inherited legacy stream flag initializes the request type only when no
explicit type is set. Selecting all types clears both constraints.
List-only filters such as billing mode, native compaction, upstream-model audit,
completion status and usage source are excluded from cleanup controls, counts,
preview and submission. Missing dates or cancellation never create a task.

Plugin management and channel monitoring keep their heading/control cards fixed.
Prompt Audit keeps its title, events/configuration navigation, event filters and
pagination fixed, scrolling only event rows; configuration scrolls independently.
The primary event filters end with the advanced filter toggle and right-aligned
actions. The optional second row contains the start and end times.
System Settings keeps its navigation and save actions in the same form with an
independently scrolling configuration body, preserving hidden sections and drafts.
User usage, My Orders, API Keys, asynchronous-image and batch-image lists use
`app-layout-workspace` to retain the same bounded table scroll layout as
the main branch. Both native tables and responsive record cards scroll inside
the remaining space; pagination and filters remain visible. User usage keeps its
server-side `page`/`page_size` interface and loads only the selected page.
Image task mode buttons stack below 360px and share a row at wider sizes.
The mode switch is shown only when both modes are available; with a single mode
the whole mode header row is hidden and the query card starts with its filters.
When shown it is a standard tab row (12px vertical padding around 36px tabs).
Multi-option header rows on usage records and page-head cards that host tab
switches use the same 60px row as the ops header.
API-key create/edit failures use the shared API error extractor, preserving the
response interceptor's normalized message. Count and creation-frequency limits
show localized recovery guidance; other API/network failures retain their
specific message. Rejected saves leave the form draft open. These messages do
not change the creation limits described in [deployment settings](../deploy/README.md#balance-reservations-and-api-key-creation-limits).
Admin Order Management and Subscription Plans also use the fixed workspace:
query controls, refresh/create actions and pagination stay outside the scrolling
table. Available Channels keeps controls outside its scrolling model catalog,
shows up to four cards per desktop row and retains the natural width of wrapped
platform buttons. Filters operate locally. On entry and locale changes it reuses
a successful catalog for up to three minutes in document memory, isolated by
signed-in actor, assistance target and locale. Logging out clears this cache.
Manual refresh and Retry bypass it; failed, cancelled and unavailable-rate
responses never become fresh cache entries. Timer, focus and visibility changes
do not refresh it. Cached prices retain their original quote timestamps.
The purchase catalog keeps the subscription/recharge navigation visible,
uses four columns for desktop plans and preset recharge amounts, and keeps checkout
actions visible. On desktop, navigation and checkout actions occupy separate fixed
layout slots around the catalog's scrolling body. The channel-status monitoring
toolbar likewise sits above its own scrolling activity area. Content cannot pass
behind these controls, including at 100% transparency. Mobile layouts retain
natural page scrolling without transparent sticky cards overlapping content.

My Subscriptions paginates nine current subscriptions between aligned fixed
header and bottom cards. The card grid ranges from one column on phones to four
on wide desktops. Subscription History sits below the current cards and is
collapsed by default: its header shows the title with the expired count and a
chevron, and clicking it expands the ended subscriptions (most recent expiration
first) without pagination. Each expanded row shows the platform icon, the
subscription name, "Expired · Ended <date>" and a buy-again action. Usage and
renewal controls appear in the current section.

Redeem pairs the balance and redemption form in aligned cards, followed by
four guide cards. Affiliate keeps
its four statistics, pairs invitation details and the existing balance transfer,
and shows four guide cards. Its invited-user list paginates ten real entries
locally. Both pages allocate the remaining desktop height to records alone;
aligned bottom pagination stays fixed. Changing page resets the record viewport,
and reduced results clamp the page. Redemption, copying and balance-transfer
business rules stay unchanged. Mobile layouts keep natural page scrolling.
The four guide cards have their own card surfaces and share the top row's outer
edges; an additional inset card must not indent the guide grid.

Scroll clipping belongs to the actual viewport: large content viewports use the
outer card radius, and inset table viewports use the panel radius. Their corners
remain rounded at the start, middle and end of scrolling. Table headers and frozen
columns keep their column alignment. Desktop scrolling tables place the visible
header above the body scrollport, so even rapid upward scrolling cannot paint
records behind a transparent header. Portalled menus and dialogs retain their
positioning; no global mask, transform or clip-path is used.

Administrator and user workspace controls, table viewports and pagination use
independent theme fills, 1px edges and rounded corners, separated by
`--shell-gap` vertical gaps. Transparent outer scrolling frames add no second
fill or outline. Nested
business cards and controls retain their own borders. Secondary navigation has
transparent inactive tabs and a soft accent fill with an outline on selection;
hover and keyboard focus remain visible. Administrator desktop tables keep
their horizontal scroll and fixed control/footer slots; no table pins columns,
so headers and data scroll horizontally as a whole. Sharing surface
presentation does not change those behaviors or the administrator content
column's existing horizontal insets. Responsive administrator record
cards align labels and values left, use an available-width field grid and put
selection and actions across the full card. Phone-width cards keep one field per
row with its short label and value side by side and 8px field gaps; long values
wrap and card height follows content. Phone record cards never clip long emails,
actions, request paths or names: values that truncate in desktop table cells
wrap inside the card. Toolbar popovers and "more actions" panels dock as
in-viewport bottom sheets above the bottom navigation (or the viewport edge on
administrator pages). Usage detail popovers flip sides and clamp within the
viewport, and center over their trigger on phones. Tables without the shared
responsive card view switch to record cards on phones: quality-inspection
plans and results, risk-control audit records, session blocks and policy
matrix, prompt-audit events, usage user ranking and client-disconnect events,
backup records, affiliate invitees, key-usage daily/model tables, and the
administrator dialogs for group rate multipliers, RPM overrides, monitor
details, key picker, group balances, proxy quality/accounts, Codex error
messages, TLS fingerprint profiles, error passthrough rules, composite routes
and affiliate custom users. Each card keeps the primary field as its heading
and renders the remaining cells as labeled lines with actions in a bottom row.
The platform-quota dialog turns each platform row into a card with labeled
limit inputs, and the user group-configuration dialog stacks its custom-rate
row below the group identity so long names stay readable.

Administrator dashboard and usage date toolbars wrap their labels and controls
within the card. Granularity occupies its own row on phones. Order searches and
single-selection filters use the available mobile width and retain compact
individual controls on larger screens. Order row actions use the shared wrapping
`table-actions`/`table-action` presentation, preserving warning/danger semantics,
loading states and the existing cancel, retry, details and refund operations.
Long order references and user notes may break within their cells.

System Settings tabs use the shared surface, accent and focus variables in both
themes instead of fixed primary colors or separate dark-mode paint overrides.
Their horizontally scrolling navigation and the independently scrolling form
body retain keyboard navigation, hidden drafts and the existing save interface.
The email test controls wrap on narrow screens. Operations fullscreen uses the
shared canvas and text palette while retaining its dedicated fullscreen layout.
Entering fullscreen requests the browser Fullscreen API and hides the console
shell (header, sidebar and mobile bottom navigation) so the dashboard fills the
screen; a floating exit control stays at the top-right, and leaving browser
fullscreen (Escape or browser UI) also removes the fullscreen query. The
operations view owns shared presentation independently of AppShell, so entering
fullscreen retains its palette when that layout unmounts; exiting fullscreen and
leaving the route preserve the normal presentation lifecycle.

Cards, nested sections, inputs, buttons, Select triggers, menus and dialogs use
solid theme fills with their existing edges, soft shadows, highlights and focus
states. Console surfaces use no backdrop filters or filter-only pseudo-elements.
The shared background image (with a flat single-tone mask) remains visible on
the page canvas between surfaces. Dropdowns must paint above subsequent cards, and fixed dialogs
must retain viewport positioning. Explicit scroll containers still own clipping;
searchable selects and shared dialogs retain their body portals.
Surface positioning is a low-specificity fallback and must preserve component
and utility positioning, including the sticky toolbar and absolute dropdowns.
Keep that fallback outside Tailwind's generated utilities so important
card/dropdown variants cannot promote positioning on unrelated surfaces.
Light/dark themes share geometry and solid surface behavior, including when
reduced transparency is requested. Reduced-motion preferences disable transitions.

## Rounded surfaces and hover cards

Shape belongs to the shared surface system, including transient UI. Shared radius
defaults follow the five-step ladder: `--surface-radius` (24px) for shell chrome,
page zones and dialogs, `--surface-radius-card` / `--surface-radius-panel` (18px)
for business cards and floating panels, `--surface-radius-control` /
`--surface-radius-item` (14px) for controls, menu items and table rows,
`--surface-radius-tag` (10px) for chips and compact buttons, and
`--surface-radius-xs` (6px) for checkboxes and micro marks. Single-row bars
(query, pagination, tab, toolbar and page-action cards) take the container
radius (24px) so their corners match the rounded shell; content cards keep the
card radius (18px). Transparent layout wrappers (page zones, workspace columns,
the table page layout) paint no radius of their own, so they never clip the
corners of the cards inside them. Pagination nested inside a card or pagination
wrapper is flattened into its owner instead of painting a second
square-cornered frame. Cards in the same grid row share one height and pin
their footer actions to the card bottom. Selectable tables attach their bulk
selection bar inside the bottom edge of the query card as a full-bleed row
(same surface, 1px divider above, shared bottom corners, never a standalone
card between the query and table cards); its single row keeps the selection
summary and clear-selection link on the left and action buttons on the right.
Filter panels without a separate query card (prompt audit) attach the same row
as a full-bleed strip under the filter row with dividers above and below.
A query card that carries an optional
header row (for example the image-task mode switch) is one card at the 18px card
radius with a divider between the header and the filters. Subscription plan
cards are borderless surfaces (no outer border, top rail or recommended ring);
the recommended card keeps its glow and a badge pairing the sparkles icon with
a same-size `推荐`/`Recommended` wordmark. Brand logos render as bare
icons without a frame, background, radius or shadow. Redeem and Profile fill
the workspace width on desktop like the other workspace pages. The profile
overview uses a 64px avatar and its three metric cards (account balance,
concurrency limit, member since) span the full content width like the
group-balances card below, with the icon and label on the left and the value
right-aligned on the same row.
Badges and status
tags use pill radius (`--surface-radius-pill`, 9999px); avatars, dots, switches,
progress tracks and spinners are the other full-radius shapes.
Menus have inner padding so hover, focus and selection backgrounds remain
independent rounded regions.
Searchable select menus fit the available viewport height, keeping their search
field visible while options scroll.
Pagination uses separate rounded buttons rather than connected square segments.
Modal/card headers inherit the parent's top corners and footers inherit its
bottom corners; changing the background must never repaint square outer corners.
Do not add global overflow clipping: inline overlays must still escape cards,
and explicit table/body scroll containers keep ownership of scrolling. Page
content scroll areas (dashboard card scrollers, platform grid, table viewports
and the sidebar navigation) never trap the wheel: once they reach their edge,
vertical scrolling continues on the page. Only overlays, dialogs, menus and the
phone main column keep `overscroll-behavior: contain`. The API
endpoint copy hint is click-only feedback: hidden until the endpoint is copied,
then shown briefly and dismissed automatically. The default endpoint is labeled
"默认API端点" ("Default API Endpoint") in the theme accent color, which follows
the configured console accent; custom endpoint names use the green accent. Each endpoint shows a browser `/health` timing badge: a green dot
with the measured milliseconds when reachable, and a red dot with "Unreachable"
only when the probe fails or times out; a refresh control re-runs the probes and
a hint explains that the reading does not represent model response speed.

Right-side details are floating cards inset from every viewport edge, including
safe areas. Their height excludes the top/bottom shell insets and their width
fits the remaining viewport; mobile views keep all four rounded corners. Existing
dialog focus loops, Escape, background scroll locks and focus restoration remain.

Transient motion is owned by `styles/motion.css`, outside Tailwind's generated
layers so dynamically applied transition states survive production builds.
Dialog and announcement roots and panels enter together in 200ms and leave in
140ms, using a short vertical movement and restrained scale. Details drawers use
a short horizontal movement. Selects and menus enter in 150ms and leave in 100ms;
only opacity and transform animate, preserving their measured positions and
dimensions. Date panels fade without transforms. Conditional menus retain their DOM during their leave transition.
Reduced-motion preferences use 1ms
transitions without movement. Production-built Chromium regressions verify root
and panel timing, intermediate frames, removal timing and reduced motion.

`HelpTooltip` and delegated `TitleTooltip` render themed, arrowless rounded panels
through body portals. Legacy HTML title attributes are suppressed while their
card is active and restored when leaving or unmounting; dynamic title changes
remain visible and existing accessible descriptions are preserved. Hover and
keyboard focus expose the same text. Delegated title tips dismiss on Escape
without consuming the key; HelpTooltip closes first while leaving its enclosing
dialog open, so a subsequent Escape can close the dialog.
Positions use viewport coordinates, clamp to viewport edges and remain correct
after scrolling; usage-table detail popovers follow the same clamping and flip
to the trigger's left when the right side would overflow. Tooltip text is never
interpreted as HTML. Canvas chart tooltips
use the same rounded panel shape and omit pointed carets; tour popovers also omit
arrows. Existing searchable/multi-select controls retain their integrated behavior.

Custom HTML and external iframe documents retain ownership of their internal
styles. The application provides the rounded embedding card; QR codes retain
their opaque white quiet zone and are not clipped into rounded code pixels.

Date, local date/time and time fields share `DateTimePicker` for their expanded
UI: an opaque themed card with a calendar, local-time controls where applicable,
and clear/cancel/apply actions. Browsing or cancelling does not change a bound
value; applying or clearing preserves the field's existing model and event
contract. Date-only fields remain dates, local date/time values are never shifted
through UTC, and second-resolution time fields retain seconds. Min/max, step,
required, disabled and readonly semantics remain enforced. Any native input is
only a hidden form/constraint proxy, never the visible expanded picker. Calendar
panels escape scrollable cards through body portals, fit the viewport, and share
the dialog focus/Escape stack without independently locking page scrolling.

The shared date-range panel also uses a body portal and viewport positioning,
including inside dialogs and scrolling workspaces. It opens above its trigger
when needed, fits the visible viewport on all four sides, and scrolls internally
when its calendars and actions exceed the available height. Opening, browsing
or dismissing a range does not commit it; Apply retains the existing change
contract. Select menus and date panels reposition after container scrolling,
window resizing and visual-viewport resizing or panning, so a mobile keyboard
or zoomed viewport cannot leave their options outside the visible area.

Shared dialogs bound their height to the dynamic viewport. Long titles wrap
without shrinking the close button; exceptionally long titles scroll within a
bounded heading and enter the Tab sequence only when scrolling is needed.
Footer actions, including existing inner flex groups, wrap within the panel.
The body owns scrolling and can shrink between the header and footer, keeping
the final form fields and footer actions reachable in narrow or short windows.
Visual changes must preserve these layout boundaries and must not introduce
global clipping or stacking contexts on shared cards. The independent
`pnpm --dir frontend run test:layout` suite exercises real shared components and
production CSS in container Chromium, checking viewport bounds and hit targets
for menus, date panels and dialog actions without requiring backend credentials.
It also covers translated tabs, segmented options, horizontal row actions,
error/disabled selection triggers and long form actions at opaque, reference
and fully transparent fills in both themes. Administrator regressions also
check unchanged outer horizontal geometry, independent control/table/footer
surfaces, left-aligned responsive record fields and accessible wrapped actions.
Page Vitest suites cover settings navigation/save behavior, dashboard and usage
requests, order filters and operations, and operations workspace transitions;
DOM-only tests do not establish browser geometry. Deployment browser checks use
the real login and deployed pages inside Docker, separately from isolated
component fixtures and the full submission matrix.

Error, warning, success and information notifications share a 24px rounded solid
card with a rounded semantic icon well, close button and inset progress track.
Color identifies severity without changing the card shape. The stack follows
the shell's top/right inset, fits narrow screens, and preserves announcement,
timeout and dismissal behavior.

Record tables retain table semantics as modern row-based tables inside the
table card: hairline bottom edges, soft hover and selection fills, sticky
header, frozen columns with surface fills, and no per-row card outlines. Narrow
screens switch to 18px record cards. The fill stays visible at every card
transparency setting, including grouped price tiers in Model Plaza.
Frozen columns paint these states directly on their cells without a negative-z
pseudo layer; horizontal clipping still keeps scrolling content out of their
transparent cutouts.
Headers use the inset surface and a hairline bottom edge. Every record table
keeps the 16px card content gutter on its outer edges: the first column's left
inset and the last column's right inset match the query card padding, while
interior cells keep their own rhythm. Checkbox-only cells render the box as a
block so header and row checkboxes share the row text's vertical center;
centered cells keep centering and top-aligned multi-line rows keep baseline
alignment. A static header rail
and a separate body scrollport prevent vertical overlap without a scroll-driven
masking delay. Their geometry remains stable during reactive row updates and
resize, including empty lists.
Every constrained scrolling record table uses this separation, including distribution tables whose
headers were not previously sticky. Long dialog tables have a local, bounded body
viewport; short reference tables retain their natural height. Header sorting,
selection and column visibility stay synchronized with the source table; frozen
columns and horizontal scrolling retain column alignment. At every transparency
setting, horizontal cell clipping prevents content from overlapping frozen
columns. Grouped, spanning and expanded records keep their business grouping;
virtual rows retain accurate measurement.
The split header/body frame retains the available container width even when
a distribution chart centers its flex children. Wide distribution names remain
inside the native horizontal scrollport instead of widening the page. Container
Chromium checks a narrow centered parent, long columns and synchronized header
scrolling independently of the production CSS declarations.

Short rows in `record-table-compact` tables use the tag radius (10px); adding
`record-table-dense` reduces it to the xs radius (6px). Hover and selected states
keep the same corners. Available channel cards use one to four columns
depending on container width. Redeem balance cards use the ordinary theme surface.

Pagination responds to its containing card rather than the browser width. Wide
cards keep information and navigation on one line; narrower cards put controls
below their information and keep previous/next actions together. Page-size
labels stay on one line. Redeem activity and batch-image footers follow the same
container-based layout rules. Prompt Audit and V2 settings fill the console's
content column. Prompt Audit's save card occupies a fixed layout slot below
configuration; wrapped actions reserve their actual height so the last setting
remains reachable when navigation collapses or the viewport changes.

Sidebar links have no card frame or shadow. Hover has a subtle neutral tint;
the active link wears the solid accent color with a soft glow. Keyboard focus keeps
its visible outline. Links have a 34px minimum height, or 30px in submenus.

Shared buttons use 14px corners, 13px text and a 36px minimum height. Small
buttons use 10px corners, 12px text and a 30px minimum height. Compact
table actions have a 24px minimum height on desktop.
Primary actions use the configured accent color with a soft glow,
with fill alpha following appearance settings and an opaque black/white
foreground chosen after compositing the configured accent over the active
theme surface. Both theme choices update when transparency changes; switching
themes selects the corresponding choice immediately. Hover deepens the accent
to its next darker shade; the foreground keeps that contrast. Secondary controls use theme
surfaces and visible edges. Long labels wrap and buttons grow vertically rather
than using a fixed height. Hover lifts controls by 1px and active presses scale
them slightly; reduced-motion preferences disable the movement.
Public/auth forms and both consoles use the same button/input/Select styles.
This contrast calculation uses the known theme surfaces; arbitrary custom
background images beneath transparent fills can change the resulting contrast.

Workspace tabs use `--surface-radius-control` for corners and `--control-height`
as their minimum height; overflowing tab lists scroll horizontally. Card tabs
wrap, including long translated labels. Explicit
single-choice groups use `segmented-control` and `segmented-option`: a
control-radius track with 2px padding and 2px spacing and options of at least
`--control-height-xs` height. Selection
uses a subtle raised theme surface; long options can wrap and grow. Other
pressed controls, color swatches and composite editors retain their own styles.

Table actions use `table-actions` and `table-action` to place icons and labels
horizontally in compact 8px tags. Action groups wrap within their column and
long labels grow vertically. Disabled/busy controls, danger colors and existing
action handlers retain their semantics. Shared surfaces and controls introduce
no hover transforms, global clipping or additional stacking contexts.

The V2 channel pulse matrix mounts only visible rows with a small overscan and
measures actual row heights, including mobile wrapping. Its header remains sticky;
the body clips at the header edge using the saved scroll offset, including after
restoration and filter clamping, so transparent headers never show rows behind them.
Filtering clamps the scroll position and keyboard navigation can reach unmounted
rows. Ordinary wheel input scrolls; Ctrl + wheel zooms the time axis. The pulse
matrix preserves its zoom and scroll after polling or a switch to line view and
back. A change of
range or dimensions resets zoom after the new response arrives. One shared
tooltip follows the pointer without rerendering the matrix or allocating time
formatters on every movement.

V2 settings use a searchable platform rail and responsive model cards with
search, selection, batch actions and undo. Separate tabs show individual models,
actual observed members of Other, and excluded models. Exclusion removes a model
from every V2 statistic; moving it to Other retains its traffic. The integrated
model picker distinguishes observed traffic, configured names and preset
candidates. Draft changes apply only after versioned save succeeds; a conflicting
save retains the draft and offers an explicit reload. See
[the V2 configuration contract](CHANNEL_MONITOR_V2.md).

On compact toolbars, secondary tools remain available in the user menu without
mounting duplicate locale/subscription controls. Escape closes the user menu from
both its trigger and its contents, restoring focus to the trigger. The mobile drawer traps focus,
locks background scrolling and makes the main content inert; Escape, backdrop
and route navigation close it (the drawer has no separate header row or close
button). It restores focus to the opener and
shares the dialog stack with other dialogs. Resizing to desktop closes the drawer.

Dialog keyboard loops include disclosure summaries. Collapsed disclosure content,
disabled controls, inert content and hidden surfaces cannot receive loop focus;
opening a disclosure makes its visible controls reachable.

## Usage lists

Plain selection controls, including request category and billing type filters,
use `Select.tsx` and the same teleported panel as searchable model/type controls.
`searchable: false` hides the search input while preserving the shared menu,
option highlights, selected checkmark, keyboard navigation and light/dark theme.
The option count affects automatic search visibility only, never the menu renderer.
Trigger appearance is shared in `frontend/src/style.css`; panel appearance is
owned by `SearchableSelect` in `frontend/src/components/common/Select.tsx`. Menus teleport to the document body to escape
card clipping and stacking contexts. Searchable, clearable and composite controls
retain their integrated interactions. Compact controls may vary in size, with
translated labels clear of the arrow. Direct native selects are not used.

Historical usage restores the independent columns and cell content from
`9c05b0c37ff05abc375b0a35fd8cffc1727837b0`. User order is API key, model,
reasoning effort, endpoint, IP, group, type, billing mode, tokens, cost, latency,
time, User-Agent (only User-Agent starts hidden). Admin defaults are user,
account, model, reasoning effort, service tier, endpoint, group, type, tokens,
cost, latency, time and User-Agent. API key, billing mode, request ID, session ID
and IP start hidden and remain available through column settings. Saved personal
column settings take precedence; reset restores these defaults. Wide tables
scroll within their card. Existing precision, permissions, billing and timing
definitions remain.

No table pins columns. Administrator history, error lists and every other
table scroll horizontally as a whole: headers and data share one scrollport,
and optional columns such as API key scroll with the rest instead of joining a
fixed prefix. Reordering or hiding columns never leaves a cell pinned or
covered.

Usage rows have no side panel, row detail selection, or detail request.
Old `record` query links return to the list while retaining other queries and
hash. Established usage detail APIs remain available to other clients. Admin
error records retain the established diagnostic modal. Shared detail workspaces
on other pages retain their existing responsive behavior.

History exports preserve exact numeric values and blanks for missing fields,
and CSV text cells are escaped against spreadsheet formula injection.
## Historical insertion boundary

`GET /usage` and `/admin/usage` accept optional `snapshot_max_id`: omit for existing
behavior, `new` to capture the maximum matching ID under the authenticated filters,
or a nonnegative integer to read only IDs at/below that boundary. Requested
boundaries are returned in `snapshot_max_id` and apply to list and count queries.
Sorting retains an ID tie breaker.

The UI holds the boundary for paging/export, resetting on filters or explicit
refresh. Polling reads a fresh boundary separately; reading old pages
shows an update notice instead of inserting rows. Exports retain initial filters.
No exact new-record count is inferred from offset pagination.

This is an insertion boundary, **not an MVCC snapshot**. Deletions, reconciliation
and transactions that reserved an older ID before committing can still change
an offset page. No long-lived DB transaction is kept for a browser. Query afresh
after cleanup.

## Refresh and motion

Initial loads use skeletons; background refresh preserves rows/charts.
Account refresh keeps the existing table and quotas visible while marking the
region busy and suppressing overlapping row actions. Initial cost reads remain
lazy and retain the selected aggregate-key scope.
Only the latest account-usage read for the current account and quota snapshot may
update the cell or its cache, report an error, or settle its busy state. Passive
reads and active probes share this ordering; switching accounts discards the
previous account's displayed quota and pending results.
An active probe also supersedes outstanding list-batch results for that account.
Settings use a save bar spanning the content column at the bottom of the form:
a neutral card-colored strip with a hint on the left and the primary save
action on the right, responsive placement and existing permissions;
the bar does not restore the removed TTFT setting.
`useAutoRefresh` coalesces pending work, pauses while hidden/offline, resumes once,
honors seconds/date `Retry-After`, and uses jittered exponential backoff capped
at 300 seconds. Callers must return the actual pending promise. Poll errors keep
old data and an inline stale indicator, without repeated error toasts.

| View | Default | Reads |
| --- | --- | --- |
| History | On, 30s; optional 15/30/60s | List only |
| Overview | 30s | Statistics; charts at least 60s apart unless explicitly requested |

Usage pages expose a switch, actual next-refresh countdown and manual refresh.
Only the interval persists. Off lasts for the current stay: browser reload,
route/tab reactivation and browser foreground return enable and fetch once.
Manual refresh while off reads once and remains off; a mere network reconnect
respects off. Hidden/offline periods pause scheduling, with server Retry-After
and budget/backoff still authoritative. Other pages retain their prior policy.
Existing visible rows update while reading; insertions wait behind a new-record
notice while scrolling, selecting text, focusing controls or expanding mobile
rows. Background reads retain row identity and expansion.

HTML revalidation includes the per-response CSP nonce in its ETag. Reloading
must return a fresh HTML body when the nonce changes, so the cached initialization
script always agrees with the response policy. Fingerprinted asset caching is unchanged.

Refresh icons spin only during I/O. Right overlays use a 200ms transform; figures
use tabular digits. Overview charts disable replay animation.
`prefers-reduced-motion` disables console transitions and animations.

Each HTTP request and audited Responses WS turn receives a server UUID. Failover
attempts keep the logical turn ID even if the proxy restarts turn numbering. Live
sideband is one session. Async endpoints observe submission, not background task
execution. Unauthenticated/basic-validation rejections are outside this stream;
existing task/error history covers other records.

`processing` indicates no finer stage was observed. HTTP handler return is
`finished`, not proof of successful protocol completion or billing. Existing
stream errors override HTTP 200; known WS terminal outcomes stay independent per
logical turn. No success rate, ETA, completion percentage or token estimate is
inferred.

The existing usage builders attach the final billing key (request ID, user and
API key) to the specific HTTP observation or WS turn through task context. This
does not change billing-key precedence or deduplication. Associations expire in
Redis; ambiguous multiple money events are not assigned a session fee. The read
service performs one bounded lookup (at most 200 keys) of persisted usage, with
batch group names. There are no browser per-row reads or statistics scans. Actual
cost, cache/media counts, inbound User-Agent/IP, timing and completion come from
those existing records. Missing records remain unlinked, never free. Partial
usage and tiny nonzero fees retain their actual values. User projection never
exposes account routing or admin cost/diagnostics; the existing user-error setting
also hides observed rejections and failures. Explicit stream failures cannot be
overwritten by a completed usage row.

One 250ms display clock uses server time and monotonic elapsed time. Interpolation
stops on pause, error or a 15s data gap, retaining the last displayed elapsed value.
Final measured forwarding duration remains separate. A retained active record
absent from a later snapshot becomes unknown. Support target/auth changes discard
old responses and remount the corresponding page.

## Overview definitions

Today usage records count persisted rows including partial/aborted rows, not all
admitted requests. Billed cost uses `actual_cost`; tiny nonzero amounts remain
visible. Available balance must not subtract frozen balance again. Quotas remain
separate. RPM/TPM are five-minute averages; user TPM excludes cache. Mean forwarding
duration is cumulative, not today's mean.

User dashboard queries honor browser `timezone`, falling back to server settings
for absent/invalid zones. `generated_at` is query start, not a consistent snapshot
across separate profile/quota/statistics/chart queries. Selected chart dates are
independent of today cards. [USAGE_TIMING](USAGE_TIMING.md) formulas remain unchanged.
## Global console appearance

In **System Settings → General → Appearance and background**, administrators can
set a shared accent color, card background transparency, background image and
independent light/dark canvas masks. These settings apply across both consoles;
each viewer keeps their own light/dark choice. The default modern palette uses
a soft neutral indigo-tinted light canvas (`#f4f5fb`), a WorkBuddy-style neutral
dark canvas (`#1f1f1f`) with `#242424` cards, the `#6366f1` indigo accent and
24/18/14/10/6 radius ladder.
Default transparency is 0% (the existing theme fills). Each color and
transparency control has its own restore-default action. Background reset clears
the image and restores the 30%/48% masks without resetting these other controls.

Accent colors use `#RRGGBB` and synchronize controls, input/select borders and
focus, hover, selected navigation/tabs and menus. Error/health, provider branding
and chart category colors retain their meaning. Transparency ranges from 0%
(opaque) to 100% (transparent) and affects card, control/button, table row,
expanded region, dropdown and popup backgrounds, including chart hover cards.
Text/icons, focus and 1px borders remain visible at every setting. QR quiet zones
and accent picker swatches remain opaque. Table records retain compact rounded
outlines with accent hover, fixed columns/headers clip content behind them, and
scrolling viewports retain rounded corners. Page zones and business cards keep
their 1px edge and soft shadow; transparent layout wrappers stay frameless.
Settings and usage navigation share the lightweight tab treatment; local
scrolling layouts continue to reserve the space needed by their controls.

Adjustments produce a local draft. Preview affects only that administrator and
ends when leaving General or the settings page. **Save appearance** publishes
this card independently from other general settings. Saving applies immediately
and survives refresh; other viewers receive the published setting on refresh.
Use CSS custom properties and build-time background bindings, never ancestor
`opacity`, extra container filters, or runtime stylesheet traversal. Only table
geometry needed to prevent transparent fixed-column overlap updates on scroll.

JPG/PNG/WebP input is limited to 10 MiB and 40 megapixels. The browser flattens
and compresses it to JPEG, at most 2560 pixels on its longest side and 2 MiB.
The server validates bytes, declared format, full decode, dimensions (at most
4096 per side and 16 megapixels), and re-encodes JPEG to strip metadata and
animation before atomically storing the image and public metadata in the
existing settings table. No extra filesystem volume or environment variable is
required. Do not commit user images. A failed validation or database write must
not replace the active appearance.

`GET/PUT /api/v1/admin/settings/appearance` use the existing admin authentication,
rate limiting, compliance guard, and operation audit. PUT accepts `light_mask`,
`dark_mask`, nullable `card_transparency`, optional `accent_color`, and optional
`background_image` (JPEG/PNG/WebP data URL; omitted/null keeps the current image,
empty string removes it). Percentages must be integers in 0–100; legacy null
transparency renders as 0%. Accent is a six-digit HEX color, stored lowercase;
omitted/null keeps the existing accent and empty string resets it to default.
Legacy or damaged stored accent fields fall back to default without discarding
an otherwise valid background or masks. Invalid updates do not write settings.
Responses, public settings and injected `__APP_CONFIG__` expose metadata only:
`background_url`, both masks, `card_transparency` and `accent_color`. The existing
settings JSON stores these values without a migration or environment bindings.
Image bytes are never embedded in these public payloads.

`GET /api/v1/settings/console-background/:revision` publicly serves the active
JPEG with a SHA-256 URL, ETag, `nosniff`, and immutable caching. A replaced or
cleared uncached URL returns 404 with `no-store`; already cached images may
remain in browser caches until expiry. Saving invalidates the HTML settings
cache and immediately updates the administrator's public-settings cache. Other
viewers get the published appearance on refresh. Failed image loads fall back
to the built-in flat canvas, and stale load completions must not replace a newer
image or a reset. Table bodies, sticky headers and fixed columns use the shared
theme fills with no backdrop filters. When those fills become transparent,
cell-level clipping preserves fixed-column and header readability, rounded
hover/selection boundaries, stacking and focus. Long document-scrolling usage
lists must remain fully painted after repeated vertical jumps.

Console surfaces use the shared tokens in `frontend/src/styles/console.css` and
`surfaces.css`. `surface-card` paints standalone cards, `surface-inset` paints
nested sections, `surface-control` paints buttons, and `surface-panel` owns
dropdown/custom-dialog paint. `surface-overlay` is a separate, lightly
dimmed full-screen scrim without a backdrop filter. Shared Select, date-range,
proxy, dialog and button styles use these same tokens. New controls must retain
their integrated search, checkbox, focus, error and disabled behavior.

The light theme's solid surface is `#ffffff` on the `#f4f5fb` canvas; inset
sections use `#f8f9fe`. Light outlines are deliberately darker so card frames,
table row dividers, field borders, badge rims and floating panels stay visible
on white surfaces and background images: `--surface-edge` is
`rgb(203 209 230)`, `--surface-edge-strong` and `--console-control-edge` are
`rgb(176 184 214)`, fields use `--surface-field-edge` (`rgb(188 196 222)`,
hover `rgb(148 158 194)`), gray badges add an inset rim and colored outlined
badges follow the label color at 50% in light mode. The dark theme uses WorkBuddy-style neutral surfaces:
`#242424` cards on the `#1f1f1f` canvas, `#292929` inset sections, `#2e2e2e`
hover, translucent white edges (`14%`, strong `22%`), `#ffffff` primary text
and `#a6a6a6` secondary text. The dark Tailwind `dark-*` scale mirrors these
neutral values. Without a configured background image the dark canvas is flat
`#1f1f1f`; a configured custom background image still renders in both themes,
masked by the active theme's canvas color.
Shared card, control, panel and table fills share the configured transparency
without relying on backdrop filters. Secondary text uses `#454a66` in light and
`#a6a6a6` in dark, with distinct primary, selected and danger colors. Do not dim ancestor opacity or filter containers
holding fixed menus. Preserve opaque switch thumbs, status/progress marks and
QR quiet zones (`surface-opaque`). Selected text uses the accent at 20% with
`accent-900` text in light; in dark it uses a 40% accent fill with `#ffffff`
text (including `-webkit-text-fill-color` so selected text stays legible).

The date-range menu retains its trigger alignment when it fits, and otherwise
stays at least 12px from the horizontal viewport edges. Opening, scrolling or
resizing the menu must not apply date changes; Apply retains that responsibility.

## Subscription adjustments

Administrator subscription adjustments send only the chosen expiry change or
edited quota reset times. Prefilled reset times are informational until edited;
omitting them preserves the stored anchors and their full timestamp precision,
even when an existing window's next reset falls after subscription expiry.
The date-time inputs use the browser timezone. Daily resets must land at midnight
in the configured **server** timezone, as enforced by the subscription API.
Client validation uses the public `server_timezone` IANA name and the selected
instant's timezone offset; when that setting or browser timezone support is
unavailable, the API validates midnight without a browser-local assumption.

## User and public presentation

User pages (including admin support views and embedded Model Plaza) use an explicit
`appearance="user"` on AppShell. The shared shell supplies the horizontal
inset of 8px below 768px and 10px from 768px to 1023px.
From 1024px the shared page occupies 94% of the main content viewport, capped at
100rem (1600px at the default root size), with equal automatic side margins.
This follows the centered content-width limit and adds proportional
desktop whitespace. Measure inside the main scroll viewport, excluding its
scrollbar; both expanded and collapsed sidebars follow this rule. Narrow-screen
safe-area reservations may increase the inset. Pages must not add a second
outside gutter or route-specific width limit. Title/filter/card-group/table/
pagination outer edges align.
Existing short forms, QR codes and payment results may retain an inner readable
width; custom HTML and iframes retain their own internal layout. User record
workspaces retain fixed controls and independently scrolling tables/cards on
desktop, including their server-side pagination. Ordinary user pages retain
natural main-content scrolling; the dashboard uses the fixed-toolbar workspace
described above. Natural-height inner surfaces
must allow vertical scroll chaining to the main viewport; a non-scrolling inner
surface must not trap the mouse wheel. Administrator workspaces retain their
existing fixed controls and independent table scroll.

User table headers and values align left and columns use content-based widths.
Headers, model names and group labels remain on one line. Composite values such
as token details or date/time may use separate lines; action buttons retain their
shared appearance and wrap within the operation column. User DataTable lists
never pin columns and use their existing record cards when the selected
columns cannot fit, keeping every selected field accessible without sideways
scrolling. Card fields use as many columns as their available width allows;
selection and actions span the card, while phone-width cards retain one column.
Empty, hover and selected rows paint their complete first/last cell
edges without a separate fixed-column mask.

Public, user and administrator screens share a neutral light/dark palette,
configured accent and quieter surface shadows. AppShell enables shared
presentation for both console modes; the distinct admin/user layout classes
continue to own their different geometry. Body-portalled controls inherit the
active palette, including when switching between administration and user views. Card transparency, visible control
edges, and semantic status colors still apply; configured background images
apply to both themes under the active theme's mask. The
authentication brand and footer sit on the canvas around one centered form
column; default, compact, and custom home modes keep their original precedence
and destinations.

## Account operations

After a quota-count query confirms that the credential owner was marked in
error, the frontend immediately patches that visible account to `status=error`
and `schedulable=false`, preserving the returned error message. They do not
wait for a list/detail reload or issue another scheduling write. Successful
quota updates likewise replace the matching row's snapshot locally.

Bulk OpenAI account edits can opt in to writing the passthrough model filter
independently. The model plaza copy action copies the clicked model's exact
ID. Manual token refresh uses a frequency hint in the account actions.

The admin usage errors tab uses the rolling `24h` API range for the default
Last 24 Hours preset, without explicit day boundaries. Selecting a custom
range (or routing explicit dates) sends those day boundaries instead; resetting
restores the rolling preset. Model, account and group filters are retained
when switching between usage and errors.
