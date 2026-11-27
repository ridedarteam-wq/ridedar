# RideDar — Design Handoff

**Project:** RideDar — Jeepney Trip Monitoring and Commuter Information Platform for Transport Cooperatives Operating at LCC Transport Terminal, Naga City
**Prototype (Figma):** https://www.figma.com/proto/VSQdFMtWs9dACCm7QbEXxq/Untitled?node-id=1-3&starting-point-node-id=1%3A2555&t=6aVWGv17AgUAqPMt-1
**Coded design:** this repository (`npm run dev` → http://localhost:5173). Screens marked `Figma 1:xxxx` in the code map to prototype frames.
**Screenshots:** [`docs/hci/screenshots/after/`](hci/screenshots/after/) (current), [`before/`](hci/screenshots/before/) (prior version).

This document is the single reference for how RideDar looks and behaves: design tokens, components and their states, screens per role, key flows and accessibility rules. Values here are the ones implemented in code.

---

## 1. Product summary

| | |
|---|---|
| Roles | **Commuter** (public sign-up, mobile), **Driver** (administrator-issued account, mobile), **LCC Terminal Administrator** (desktop web portal). **Trusted Contact**: no account, read-only shared trip link. |
| Corridors | San Fernando, Minalabac, Pamplona, Pasacao ↔ Naga City. **Outbound** = LCC Terminal → municipality; **Inbound** = municipality → LCC Terminal. |
| Out of scope | Seat availability, reservations, booking. "I'm Waiting" is a waiting-location notification, **not** a reservation or a guarantee of pickup. |
| Layouts | Commuter and Driver are mobile-first (full screen on phones; shown in a phone frame on laptops). Administrator is a responsive desktop portal with a sidebar. |

---

## 2. Design tokens

Defined in [`src/index.css`](../src/index.css) (`@theme`) and used through Tailwind classes.

### 2.1 Colour

| Token | Hex | Use |
|---|---|---|
| `brand` | **#0069D9** | Primary blue: headers, primary buttons, links, active nav, waiting bar |
| `brand-hover` | #0056B3 | Hover of primary |
| `brand-dark` | #004085 | Text on yellow (accent buttons, bar icon) — 8:1+ on #FFE600 |
| `brand-light` | #E6F0FB | Icon tiles, active nav pill, secondary buttons |
| `brand-subtle` | #F0F6FD | Info notices, hover backgrounds |
| `accent` | **#FFE600** | Main call to action ("Select Route", "I'm Waiting"), sidebar active marker |
| `paper` | **#F8F9FC** | App background |
| white | #FFFFFF | Cards, inputs, tables |
| `ink` | #1F2937 | Body text |
| `ink-2` | #4B5563 | Secondary text |
| `muted` | #6B7280 | Labels, hints, captions |
| `line` | #E5E7EB | Borders, dividers |
| Error | **#DC2626** border / **#FEF2F2** fill / #B91C1C text | Invalid inputs, error helper text, danger buttons |
| Success | **#16A34A** border / #166534 text | Valid confirmation ("Passwords match.") |

**Contrast rules (WCAG 2.2 AA):** body text ≥ 4.5:1; borders and icons ≥ 3:1. Text on blue is **solid white** (5.1:1). Never put brand-blue text on yellow (4.0:1, fails); use `brand-dark`. Status is never shown by colour alone (always icon and/or text).

### 2.2 Typography

Font: Inter (system fallback). Sizes in use:

| Role | Size / weight |
|---|---|
| Screen title (blue header) | 22 px / 800 |
| Admin page title | 18 px / 800 |
| Section heading | 16 px / 800 (admin), 11 px / 800 uppercase tracked (mobile section caption) |
| Body | 15 px inputs, 13–14 px text |
| Field label | 11 px / 700, uppercase, 0.6 px tracking, `muted` |
| Helper / error text | 12 px (error/success 600 weight) |
| Large figures (ETA, metrics) | 26–32 px / 800, tabular numbers |

### 2.3 Spacing, shape, elevation

- Page padding: 20 px mobile; 16–28 px admin.
- Radius: inputs 10 px; buttons 12 px (md) / 9 px (sm); cards 14 px; panels 16 px; dialogs 24 px; pills fully rounded.
- Elevation: cards `0 1px 4px rgba(0,0,0,.04)`; waiting bar `0 8px 20px -6px rgba(0,105,217,.65)`; dialogs `shadow-2xl` over a 55 % black, blurred backdrop.
- Touch targets: ≥ 44 px for primary controls (buttons 48 px md / 36 px sm; nav items 48 px; waiting bar 64 px).

---

## 3. Components and states

All in [`src/components/ui/index.tsx`](../src/components/ui/index.tsx) unless noted.

### 3.1 Text field (`Field`, `PasswordField`, `SelectField`)

| State | Border | Fill | Message below | ARIA |
|---|---|---|---|---|
| Neutral | 1 px #E5E7EB | white | optional hint (muted) | `aria-invalid="false"` |
| Focus | brand | white | — | 3 px focus ring (brand 15 %) |
| **Error** | **2 px #DC2626** | **#FEF2F2** | ⓘ icon + red message | `aria-invalid="true"`, message linked by `aria-describedby` |
| **Success** | 1 px **#16A34A** | white | ✓ icon + green message | `aria-describedby` |
| Disabled / read-only | #E5E7EB | slate-50 | hint explains why | `disabled` |

Height 50 px. Label above, always visible (never placeholder-only). "(optional)" is written in the label; required is the default. Live-validated fields announce message changes politely (`aria-live`).

### 3.2 Buttons

| Variant | Look | Use |
|---|---|---|
| Primary | Blue fill, white text | Main action of a form ("Log In", "Register jeepney") |
| Accent | Yellow fill, `brand-dark` text | The screen's key commuter action ("Select Route", "I'm Waiting") |
| Secondary | `brand-light` fill, blue text | Supporting actions ("Edit", "Authorise substitute") |
| Outline | White, grey border | Cancel / neutral |
| Danger | #DC2626 fill, white | Destructive confirmations ("Delete", "Deactivate account", "End authorisation") |
| Ghost | Text only | Low-emphasis ("Remove record") |

Loading state shows a spinner and disables the button. Primary action sits last (right) in dialog footers.

### 3.3 Feedback

- **Notice** (info / warn / error / success): inline box with optional bold title. Error notices are `role="alert"`.
- **Toast**: dark pill, 3.8 s, top of screen on phones / top-right on desktop. Never covers the bottom navigation or the waiting bar.
- **Pill**: status chips — green (available, live GPS, verified), blue (in transit), orange (approaching, stale, pending), red (GPS unavailable, rejected), purple (arrived/at LCC, substitute), grey (completed, not confirmed). Text label always present.
- **Empty state**: dashed card, icon, title, one line of guidance, optional action.
- **Connection banner**: amber bar "Connection lost. Reconnecting… Showing the last information received."

### 3.4 Dialog (`Modal`)

Bottom sheet on phones, centred card on desktop (md 448 / lg 576 / xl 672 px). Title + optional description, close button, scrollable body, sticky action bar. Focus moves into the dialog once on open, is trapped while open, returns to the trigger on close; Esc closes. Destructive or irreversible actions always ask first (Done Waiting, replace signal, end authorisation, delete record, deactivate driver, log out).

### 3.5 Navigation

- **Mobile bottom nav** (commuter: Home, Routes, Updates, Profile; driver equivalent): icon + label, active item blue with light pill, unread badge.
- **Blue header**: optional back button (44 px), eyebrow, title, optional direction strip ("Outbound → Naga City → San Fernando").
- **Admin sidebar** (264 px, drawer below 1024 px), grouped: Overview · Operations (Jeepneys, Active Trips, Routes, Drivers, Operators) · Records (Trip History, Violations, Reports, Search Records) · System (Notifications, Settings). Header shows breadcrumb, page title, record search box, date and live-connection pill.

### 3.6 Persistent "I'm Waiting" bar — [`WaitingBar.tsx`](../src/components/commuter/WaitingBar.tsx)

| | Active | Ended by the system |
|---|---|---|
| Look | Blue card, yellow jeepney tile with green live dot, chevron | White card, info icon, dismiss (×) |
| Text | **Waiting for J-014** / San Fernando · Outbound / **Signal Active — Tap to View** · expires in N min | Waiting signal for J-014 ended / San Fernando · Outbound · The trip was completed. |
| Action | Whole bar opens the waiting details | Text opens details; × dismisses |
| Position | Docked directly above the bottom navigation, on every commuter page except the waiting-details screen | same, for 3 minutes |
| Source of truth | Server (survives navigation, Back, reload, other devices) | |

Ended by the commuter with **Done Waiting** → the bar disappears without an "ended" notice (the record is in History). One active request per commuter; switching jeepneys requires confirmation ("Replace your waiting signal?").

### 3.7 Data tables (admin) — `TableWrap`

White rounded container, grey header row, 13 px text, row hover. Scrolls horizontally inside its frame (the page never scrolls sideways); the scroll region is keyboard-focusable and labelled. First column is the record link (bold blue); secondary detail on a second muted line.

---

## 4. Screens

### 4.1 Public and commuter (mobile)

| Route | Screen | Notes |
|---|---|---|
| `/` | Landing | No staff role picker |
| `/login` | Log In | Red-border error state (§5.1) |
| `/register` | Create Account | Live password match (§5.2) |
| `/app/home` | Home | Select Route CTA, routes, Trip Companion |
| `/app/routes` → `/app/routes/:route` → `/app/routes/:route/:direction` | Select route → direction → active jeepneys | Card: unit, plate, driver name (current authorised driver), cooperative, status, GPS freshness |
| `/app/track/:trip` | Track Trip | Map, ETA block, jeepney information, I'm Waiting, Trip Companion |
| `/app/track/:trip/wait` | Confirm Location | What is shared, location check, disclaimer, confirm / replace |
| `/app/tracking/:trip` | Waiting details | Map; jeepney trip status (driver-controlled) and waiting-signal status shown separately; **Done Waiting** (confirmation) |
| `/app/track/:trip/companion`, `/app/sharing` | Trip Companion | Share link for a trusted contact |
| `/app/notifications`, `/app/profile` | Updates, Profile | Profile has a **History** section (latest record + View History) |
| `/app/history` | History | One card per waiting signal with its linked trip (§5.7) |
| `/share/:token` | Trusted Contact view | No account; only the fields the commuter chose |

### 4.2 Driver (mobile)

| Route | Screen |
|---|---|
| `/driver/login` | Driver Sign In (red-border errors) |
| `/driver/dashboard` | Assignment card (Substitute badge when applicable), duty toggle, GPS status, current trip, today's legs/rounds |
| `/driver/trip/start` | Trip Activation: pre-trip checks, direction, location mode |
| `/driver/trip` | Live map with waiting pins, Start/End Trip |
| `/driver/history`, `/driver/summary`, `/driver/notifications`, `/driver/profile` | History, daily summary, updates, profile (primary jeepney vs currently authorised) |

### 4.3 Administrator (desktop)

| Route | Screen |
|---|---|
| `/admin/login` | Administrator sign in (red-border errors) |
| `/admin/dashboard` | **Incoming Jeepneys to LCC Terminal** (summary + table) → **Recently arrived** → metrics, cooperative summaries, chart, recent trips, notifications |
| `/admin/active-trips` | Incoming view + all active trips table (no map) |
| `/admin/jeepneys`, `/admin/jeepneys/:id` | Jeepney list (operator, current authorised driver) · Jeepney record (vehicle, operator, assigned/current driver, substitute history, supporting records, trips, violations) |
| `/admin/drivers`, `/admin/drivers/:id` | Driver list · Driver profile (personal, licence, jeepney + cooperative + operator + current assignment, substitutes, documents, trips, violations, account) |
| `/admin/operators`, `/admin/operators/:id` | Operators list · Operator record (units with drivers, violations) |
| `/admin/search?q=` | Search records (driver, plate, unit, operator, cooperative) |
| `/admin/routes`, `/admin/trip-history`, `/admin/violations`, `/admin/reports`, `/admin/notifications`, `/admin/settings` | Unchanged from the previous version |

---

## 5. Key interaction specifications

### 5.1 Incorrect sign-in (all roles)
1. Submit wrong login or password → banner "Sign-in failed — Incorrect login or password." (`role="alert"`, re-announced each attempt).
2. **Both** inputs → error state; one shared message under the password: "The {login label} or password is incorrect. Check both, re-enter your password and try again." Never say which field was wrong.
3. Password cleared, login kept, **focus not moved**.
4. Typing in either field → both return to neutral.
5. Lockout, deactivated account or network errors → banner only (fields stay neutral).

### 5.2 Password match (register, change password)
- Confirmation empty → neutral, no message.
- Different → error state, "Passwords do not match."
- Equal → success state, "Passwords match."
- Re-checked on every keystroke in **either** field; independent of the strength hint ("At least 8 characters with a letter and a number").

### 5.3 I'm Waiting (commuter ↔ driver)
Select route → direction → jeepney → **I'm Waiting** → allow location → review (area, accuracy, distance from route) → **Confirm** → waiting details; the driver of that trip only gets "Commuter Waiting Nearby" and a map pin. Navigate anywhere → bar (§3.6). Another jeepney → notice + "Replace your waiting signal?" dialog (Keep waiting / Replace). **Done Waiting** → confirmation → only the signal ends, the pin is removed and the driver is told; the trip continues (§5.7). Trip ends or signal expires → "ended" notice.

### 5.4 Incoming jeepneys to LCC (admin)
Row per **open inbound trip**: Jeepney + plate · current driver (+ Substitute tag) · cooperative + operator · origin + "Inbound → LCC Terminal" · status pill · ETA · latest GPS badge.
- ETA shown only with a **live** GPS fix: "**Arriving in N min**" + "≈ 5:14 PM · estimate".
- Otherwise "**ETA unavailable**" + reason: Not yet departed · GPS update is old · GPS unavailable · No GPS data received · At LCC — arrival not yet recorded.
- Sorted soonest first; no-estimate rows last.
- **Recently arrived** (past 6 h): "**Arrived N min ago**" (elapsed since the driver's End Trip on the inbound leg) and next departure "**Next departure not confirmed**" until the driver actually activates/starts another trip.

### 5.5 Register jeepney (admin)
Dialog, four sections: **Vehicle information** (unit J-###, plate, route, service, cooperative read-only from route, vehicle status) → **Registered operator** (Select a recorded operator / Add a new operator / Not yet recorded — explicit choice required; list limited to the route's cooperative) → **Assigned driver** (primary driver from drivers without a jeepney, effective date ≤ today; read-only "current authorised driver" and "assignment type") → **Supporting records** (optional rows: record type with examples, reference, expiry, verification status; files attached later on the jeepney record; none mandatory). Field-level validation; one save, one server transaction.

### 5.6 Substitute driver (admin)
From a jeepney record or driver profile → **Authorise substitute** dialog: jeepney, substitute (active drivers), read-only primary driver / cooperative / operator, start and end (default: now → end of today; max 31 days), reason → save. Result: substitute banner on the jeepney record, history row "Active now", *Substitute* tags in tables, notice on both drivers' dashboards. **End now** asks for confirmation and is refused while the substitute is on a trip.

---

### 5.7 Done Waiting and History (commuter)

The waiting signal and the jeepney trip have **separate lifecycles**:

| | Statuses | Who changes it |
|---|---|---|
| Waiting signal | Active → **Completed (Done waiting)** / Expired / Ended when the trip ended / Replaced by another signal | The commuter (Done Waiting), the time limit, or the trip ending |
| Jeepney trip | Not started (at origin) → **Active** → **Completed** (or Ended without completion if the driver cancels before departing) | The driver only |

1. Waiting details → **Done Waiting** (primary button, under the active-signal card: "Ends only your waiting signal. The jeepney's trip continues.").
2. Dialog **"Done waiting?"** — "Your waiting signal will be ended. The jeepney's trip will continue." — buttons **Continue Waiting** (outline) / **Done Waiting** (primary).
3. On confirm: toast, return to the selected route's jeepney list, the bar disappears. The driver's pin disappears live and the driver receives "Commuter finished waiting". The trip, its driver and the admin's Active Trips are unchanged.
4. **History card:** jeepney + plate, route and direction, date, driver of that trip, cooperative, waiting-signal status, signal sent/ended times, trip status, trip started/ended ("Still running" while active). Header note: "RideDar does not record whether you boarded." The word "Cancelled" is never used for Done Waiting.

Screenshots: `hci/screenshots/after/6a`–`6f`.

## 6. Content guidelines

- Use plain, specific wording; say what happened and what to do next ("Re-enter your password and try again").
- Estimates are labelled as estimates; past events use past tense with elapsed time; unknowns are said plainly ("not recorded", "not confirmed", "ETA unavailable"). Never invent a value.
- Repeat the waiting disclaimer where a signal is sent: not a reservation, no guarantee of pickup.
- Private data (licence, contact numbers, documents, operator details) never appears in commuter or driver screens.

## 7. Accessibility requirements (WCAG 2.2 AA)

Visible labels on every input; errors linked with `aria-describedby` and marked `aria-invalid`; status changes in live regions; 3 px visible focus outline; full keyboard operation (dialogs trap focus, Esc closes); colour never the only cue; text contrast ≥ 4.5:1; targets ≥ 44 px on mobile; the visible text of a control is part of its accessible name. Current audit: axe 0 violations on 19 states, Lighthouse accessibility 100 on 15 pages (see [`hci/HCI-REFINEMENTS-REPORT.md`](hci/HCI-REFINEMENTS-REPORT.md) §7). Screen-reader testing is still to be done.

## 8. Assets

| Asset | File |
|---|---|
| Logo | [`public/ridedar-logo.jpg`](../public/ridedar-logo.jpg) |
| Icons | Lucide (`lucide-react`), 16–24 px, stroke icons, decorative icons `aria-hidden` |
| Map | Mapbox GL JS (commuter tracking, driver map, admin route management only). Custom DOM markers in `src/index.css` (`.rd-marker-*`). Without a token a text panel replaces the map. |

## 9. Implementation map

| Area | Files |
|---|---|
| Tokens | `src/index.css` |
| Components | `src/components/ui/index.tsx`, `ui/toast.tsx`, `layout/MobileShell.tsx`, `commuter/WaitingBar.tsx`, `commuter/parts.tsx`, `map/MapView.tsx` |
| Commuter screens | `src/pages/commuter/*` |
| Driver screens | `src/pages/driver/*` |
| Admin screens | `src/pages/admin/*` |
| Routes (URL → screen) | `src/App.tsx` |
