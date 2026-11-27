# RideDar — HCI Final Refinements: Implementation and Evidence Report

**Project:** RideDar — Jeepney Trip Monitoring and Commuter Information Platform for Transport Cooperatives Operating at LCC Transport Terminal, Naga City
**Date of this work:** 27 November 2026
**Scope:** five refinements to the existing, working application. The overall layout and visual identity (#0069D9, #FFE600, #F8F9FC) were kept.

> **Honesty notes.** Everything under "Testing evidence" was actually run on this project. **No usability test with participants was conducted as part of this work**: section 6 is a protocol with an empty results sheet for the group to fill in. The design rationale names HCI principles; it does **not** claim that participants reported these problems. The Figma prototype and the professor's presentation template were not available to the implementer; this report follows the 11 rubric sections by title.

---

## 1. Project overview and UCD alignment

RideDar has three authenticated roles (Commuter, Driver, LCC Terminal Administrator) plus the account-less Trusted Contact. Four corridors: San Fernando, Minalabac, Pamplona and Pasacao ↔ Naga City (Outbound = LCC → municipality; Inbound = municipality → LCC). No seat availability, reservations or booking. "I'm Waiting" is a waiting-location notification, not a reservation or a guarantee of pickup.

The five refinements address one user group each:

| # | Refinement | Primary user | Task it supports |
|---|---|---|---|
| 1 | Red input borders for incorrect sign-in | All roles | Recover from a failed login |
| 2 | Live password-match indicator | Commuter (new) | Create an account without a failed submit |
| 3 | Persistent minimized "I'm Waiting" bar | Commuter | Keep track of / control an active waiting request while browsing |
| 4 | Arrival-focused admin monitoring (no large map) | LCC staff | Answer "is a jeepney coming to LCC, and when?" |
| 5 | Operator / cooperative / driver-assignment records | LCC staff | Identify the responsible driver and operator when an issue is reported |

## 2. Before design (observed in the running application before changes)

Screenshots: `docs/hci/screenshots/before/`.

| # | Before | Screenshot |
|---|---|---|
| 1 | Wrong credentials showed a banner and cleared the password, but the inputs looked normal. | `1-login-incorrect-credentials.png`, `1b-admin-login-incorrect-credentials.png` |
| 2 | Password and confirmation were compared only after **Create Account**; nothing while typing. | `2a-…differ-while-typing.png`, `2b-…match-while-typing.png` |
| 3 | After sending a signal, only the Home page showed a small card; Routes, Updates, Profile and other jeepney pages showed nothing. | `3a-…`, `3b-after-navigating-to-home.png`, `3c-after-navigating-to-routes.png` |
| 4 | Active Trips was dominated by a 420-px map (or, without a Mapbox token, a coordinate list); the dashboard had no "incoming to LCC" view. | `4a-admin-dashboard.png`, `4b-admin-active-trips.png` |
| 5 | Register Jeepney had unit, plate, route, service and status only; no operator, no driver, no records. No operator records, no substitutes, no record search. | `5a-register-jeepney-form.png`, `5b-driver-profile.png`, `5c-jeepney-record.png` |

## 3. What was implemented

### 3.1 Login: red borders for incorrect credentials (Commuter, Driver, Admin)
- On a server `auth` failure, **both** inputs get a 2-px #DC2626 border on #FEF2F2, `aria-invalid="true"`, and an error icon + message: *"The email address or password is incorrect…"*. The message does **not** say which field was wrong (the server sends the same text for an unknown login and a wrong password — verified by an API test).
- One shared helper message is referenced by both inputs through `aria-describedby`; the banner (`role="alert"`) is re-announced on every failed attempt.
- Focus is **not** moved. The wrong password is cleared; the login is kept. Editing either field clears the red state.
- Lockout (429), deactivated account and network errors show the banner only (not the fields' fault).
- Files: `src/components/auth/LoginForm.tsx`, `src/components/ui/index.tsx` (`Field` states).

### 3.2 Registration: live password match
- Confirm Password: empty → neutral; mismatch → red border, icon, *"Passwords do not match."*; match → #16A34A border, check icon, *"Passwords match."* (text in a darker green, 4.5:1+).
- Re-evaluated when **either** field changes. Kept separate from the strength rule. Changes announced via a polite live region. No remounting (functional state updates); focus stays in the field being typed.
- The same indicator was added to the Change Password form (driver first sign-in, profile).
- Files: `src/pages/commuter/CommuterAuth.tsx`, `src/components/auth/LoginForm.tsx`, `passwordMatchState` in `src/services/rules.ts`.

### 3.3 Persistent minimized "I'm Waiting" bar
- Mounted once in the commuter layout, docked above the bottom navigation (safe areas respected), on every commuter page except the waiting-details screen itself: *Waiting for J-014 · San Fernando · Outbound · Signal Active — Tap to View · expires in N min*, with a jeepney icon and live status dot.
- **State source:** the server. The signal is read from the shared store (role-scoped snapshot, refreshed over WebSocket), so it survives navigation, Back, reloads and other devices — verified by reloading in the e2e test.
- When the trip ends or the signal expires, the bar is replaced by a dismissible *"Waiting signal for J-014 ended — The trip was completed."* notice (3 min); when the commuter cancels it themselves it simply disappears.
- **One active request per commuter** (previously one per trip). Sending to another jeepney shows *"You are already waiting for J-014 … RideDar sends one waiting signal at a time"* and a confirmation dialog (*Keep waiting for J-014* / *Replace with J-021*). Replacement cancels the old signal and creates the new one **in one server transaction**; if the new one fails, nothing changes. Browsing other routes never cancels a request.
- The driver side is unchanged and still correct: the assigned driver receives the notification and sees the pin; after cancel/replace the pin disappears.
- Toasts on phones moved to the top so they never cover the bar.
- **Done Waiting (later correction, §3.6):** the commuter ends the request with **Done Waiting**, which completes only the waiting signal; the trip continues.
- Files: `src/components/commuter/WaitingBar.tsx`, `src/components/layout/MobileShell.tsx`, `src/pages/commuter/CommuterLayout.tsx`, `TripPages.tsx`, `RoutePages.tsx`, `createWaitingSignal` / `activeSignalForCommuter` in `rules.ts`, `server/app.ts`.

### 3.4 Admin: Incoming Jeepneys to LCC Terminal (replaces the large map)
- Dashboard now opens with **Incoming Jeepneys to LCC Terminal** (summary line + table): Jeepney ID, plate, current driver (with *Substitute* tag), cooperative, registered operator, origin municipality, direction, trip status, ETA to LCC, latest GPS update.
- **ETA policy:** shown only from a **live** GPS fix (not stale, not lost), as *"Arriving in N min (≈ time · estimate)"*. Otherwise *"ETA unavailable"* with the reason (not yet departed / GPS update is old / GPS unavailable / no GPS data / at LCC — arrival not yet recorded). No value is hard-coded.
- **Recently arrived at LCC Terminal**: jeepney, actual trip driver, cooperative, actual recorded arrival time, *"Arrived N min ago"*, last recorded update, next departure (*"Next departure not confirmed"* until the driver actually activates/starts another trip). An arrival is recorded by a defined event: the driver confirming **End Trip** on an inbound leg.
- Active Trips: the map was replaced by the same incoming view; the full table remains. Mapbox remains for commuters and drivers (and the Routes management page).
- Files: `src/lib/reports.ts` (`incomingToLcc`, extended `lccArrivals`), `src/pages/admin/AdminDashboard.tsx`, `AdminTrips.tsx`.

### 3.5 Operators, cooperatives, primary and substitute drivers
- **Separate records**, linked by ID (no copied names): cooperative · **operator** (`vehicle_operators`, no login) · driver · chairman (unchanged field on the cooperative). Operators have name, record/registration reference (optional, unique), authorised contact (private), e-mail, cooperative association, status.
- **Register Jeepney** form in four sections — *Vehicle information* (unit, plate, cooperative from route, route, service, vehicle status) · *Registered operator* (select / add new / not yet recorded — an explicit choice is required) · *Assigned driver* (primary driver, effective date, current authorised driver and assignment type shown) · *Supporting records* (optional rows: type, reference, expiry, verification status; scans attachable on the jeepney record). Saved in **one transaction**. No document is marked mandatory.
- **Substitute drivers** (`driver_authorizations`): jeepney, primary driver, temporary driver, cooperative and operator (snapshotted), reason, start/end, authorising admin, revocation. The substitute signs in with **their own account**; the primary driver is blocked from that unit during the period (with an explanation); overlaps, back-dating and authorising during an active trip are refused; it cannot be ended while the substitute is mid-trip. Every trip stores its actual driver (`assignmentType`, `authorizationId`), so history keeps the original driver.
- **Commuters see the current authorised driver** (the trip's actual driver).
- **Driver profile** adds assigned cooperative, associated operator, current assignment status and substitute history. **Jeepney record** adds operator, current authorised driver, substitute history, supporting records. New **Operators** pages and **Search Records** (header search + page; driver, plate, unit, operator, cooperative; ignores case, spaces and dashes).
- **Privacy, enforced on the server:** commuters, drivers and Trusted Contacts never receive operators, authorisations, vehicle records or the vehicle→operator link (`server/scope.ts`; verified by API test). All new endpoints are under `/api/admin` and require an admin session.
- Schema v6 migration keeps all existing data. Fictional sample operators are attached only to sample units with `DEMO-` plates.
- Files: `src/types/index.ts`, `src/data/seed.ts`, `src/data/migrations.ts`, `server/store.ts`, `server/scope.ts`, `server/app.ts`, `src/services/rules.ts`, `src/services/api.ts`, `src/pages/admin/AdminAssignments.tsx` (new), `AdminOperators.tsx` (new), `AdminFleet.tsx`, `AdminJeepneyRecord.tsx`, `AdminDriverProfile.tsx`, `AdminLayout.tsx`, `src/App.tsx`, `src/pages/driver/DriverPages.tsx`.

### 3.6 Correction: "Done Waiting", separate trip lifecycle, commuter History

- **Reported problem:** ending an "I'm Waiting" request seemed to cancel the jeepney's trip.
- **Root cause found:** the commuter's action only changed the signal. The trips were ended by the evaluation-mode sample-trip job, which "restarted" sample jeepneys after their typical duration by marking the trip *cancelled* and closing every waiting signal on it, and which could not tell its own sample trips from a trip a person started.
- **Fix:** the job now touches only trips it created (flagged, schema v7), never while a commuter is waiting for that trip, and records a finished sample trip as **Completed** (like the driver's End Trip), never cancelled.
- **Separate lifecycles:** waiting signal *Active → Completed (Done waiting) / Expired / Ended when the trip ended*; trip *Not started → Active → Completed*, changed by the driver only. "Done Waiting" (`POST /api/commuter/waiting/:id/done`) changes the signal only, removes the driver's pin and notifies the driver.
- **UI:** Done Waiting button + "Done waiting?" confirmation (Continue Waiting / Done Waiting); trip and signal statuses shown separately; Profile "Recent waiting signals" replaced by **History** and a History page that states RideDar does not record boarding.
- Files: `src/services/rules.ts`, `src/data/seed.ts`, `src/data/migrations.ts`, `src/types/index.ts`, `server/app.ts`, `src/services/api.ts`, `src/lib/history.ts` (new), `src/pages/commuter/{TripPages,AccountPages,HistoryPage}.tsx`, `src/App.tsx`.
- HCI principles: visibility of system status (two separate statuses), user control and freedom (Continue Waiting), match with the real world (finishing a wait is not cancelling a jeepney), error prevention (confirmation).

## 4. Testing evidence (actually run)

| Check | Result |
|---|---|
| `npm run typecheck` / `npm run build` | Pass |
| `npm test` (Vitest: rules, API on a real server + SQLite, scope scan) | **69 / 69 passed** (42 original + 27 new) |
| `npm run e2e` (Playwright, Chrome) | **18 / 18 passed** (11 original + 7 new in `e2e/refinements.spec.ts`, including the 24-step Done Waiting scenario) |
| v5 → v6 migration on a copy of the real `ridedar.sqlite` | Pass: 13 users, 58 trips kept; 9 sample units linked |

Mandatory tests from the brief → automated coverage:

| Test | Covered by | Verified |
|---|---|---|
| A Incorrect login | e2e A (commuter, driver, admin) + API | red border (#DC2626 computed), `aria-invalid`, shared message, focus stays, clears on edit, generic server message |
| B Password matching | e2e B + unit | empty/neutral, mismatch red, match green (#16A34A), re-check on original change, submit blocked until match |
| C Waiting bar | e2e C + unit + API | Home/Routes/Updates/Profile/other route, Back, reload, keyboard Enter reopens, replace only after confirmation, driver notified, cancel removes bar |
| D Incoming ETA | e2e D + unit | ETA from live GPS only, GPS lost → unavailable, stale → unavailable, arrivals as elapsed time, next departure not assumed, no map |
| E Registration | e2e E + unit + API | operator/cooperative/driver/record linked by ID, wrong-cooperative operator refused, failed registration changes nothing |
| F Driver profile | e2e F | jeepney, plate, cooperative, operator, current assignment |
| G Substitute | e2e G + unit + API | primary blocked, substitute runs trip on own account, commuter card shows substitute, admin sees "Substitute", history keeps driver |
| Done Waiting (24 steps) | e2e "Done Waiting" + unit + API | signal Completed, pin removed live, driver notified, trip stays Active (driver, commuter, admin), History shows Completed / Active, driver ends trip → History shows Completed, never "Cancelled" |
| H Regression / a11y | all 18 e2e + audits below | focus kept while typing during live updates, responsive widths, Mapbox fallback, trip start/end, privacy |

Re-run the evidence: `scripts/hci-screenshots.mjs`, `scripts/hci-a11y-audit.mjs`, `scripts/hci-lighthouse.mjs` (instructions in each file; they reset a throwaway database).

## 5. Accessibility checklist — POUR (target WCAG 2.2 AA)

| Principle | Criterion | Status | Evidence |
|---|---|---|---|
| Perceivable | 1.4.3 Contrast (text) | Pass (automated) | axe 0 violations; 15 contrast/label hits found and fixed (see §7) |
| Perceivable | 1.4.11 Non-text contrast (input borders) | Pass | #DC2626 and #16A34A borders ≥ 3:1 on their backgrounds |
| Perceivable | 1.4.1 Use of colour | Pass | errors/success carry icon + text, 2-px border for errors |
| Perceivable | 1.3.1 Info and relationships | Pass | labelled inputs, `aria-describedby` for errors/hints, `scope="col"` headers, grouped form sections |
| Operable | 2.1.1 Keyboard | Pass (tested) | login via Enter, bar opened via keyboard, dialogs keep focus inside, map fallback list focusable |
| Operable | 2.4.7 Focus visible | Pass | global 3-px focus outline; yellow outline on the blue bar |
| Operable | 2.5.3 Label in name | Pass (fixed) | waiting bar's name starts with its visible text |
| Operable | 2.5.8 Target size (minimum) | Pass (visual check) | bar ≥ 64 px tall; buttons ≥ 36–48 px |
| Understandable | 3.3.1 Error identification | Pass | field-level errors on login, register, jeepney, substitute forms |
| Understandable | 3.3.3 Error suggestion | Pass | messages say what to do (e.g. "re-enter your password", "Choose an operator of …") |
| Understandable | 3.3.4 Error prevention | Pass | replace-signal, end-authorisation and delete-record confirmations |
| Understandable | 3.2.4 Consistent identification | Pass | same Field states everywhere; same status pills |
| Robust | 4.1.2 Name, role, value | Pass (automated) | axe + Lighthouse 100 |
| Robust | 4.1.3 Status messages | Pass | live regions for match text, toasts, alerts, search result count |
| — | Screen reader (NVDA/TalkBack/VoiceOver) | **Not tested** | needs a manual session by the group |

## 6. Usability testing methodology (protocol — not yet conducted)

Participants: 5–8 (commuters who ride from LCC; ideally 1–2 LCC staff for tasks 6–8). Think-aloud, moderated, on a phone (commuter/driver) and a laptop (admin). Record completion without help, time, errors and comments. Do not prompt.

| # | Task | Success criterion |
|---|---|---|
| 1 | Log in with the password we give you (intentionally wrong first), then correct it. | Notices the error and signs in without help |
| 2 | Create an account. | Account created without a failed "passwords do not match" submit |
| 3 | Tell the driver of J-014 that you are waiting (San Fernando, Outbound). | Signal sent |
| 4 | Look at other routes, then show me your waiting request again. | Opens it from the bar |
| 5 | You no longer need the jeepney. End your waiting request, then find it in your history. | Uses Done Waiting, can say the jeepney's trip continues, finds the record in History |
| 6 | (Staff) A commuter asks whether a jeepney is coming from San Fernando. Answer. | Correct jeepney and ETA (or "unavailable") within 60 s |
| 7 | (Staff) A complaint names plate DEMO-016. Find its operator and current driver. | Both correct |
| 8 | (Staff) Driver of J-015 is sick today. Let Noel Rivera drive it. | Authorisation created with reason and period |

Task success rate = completed without help ÷ attempted × 100.

| Task | P1 | P2 | P3 | P4 | P5 | P6 | P7 | P8 | Success rate |
|---|---|---|---|---|---|---|---|---|---|
| 1–8 | | | | | | | | | *(to be filled with observed results)* |

## 7. Accessibility evaluation — Lighthouse and axe (actually run)

**axe-core 4 (WCAG 2.0/2.1/2.2 A + AA rules)** on 21 interactive states (19 + the Done Waiting dialog and the History page added later) (error states, live match, waiting bar, admin dialogs) — `docs/hci/accessibility/axe-results.json`:

| Run | Violations |
|---|---|
| First run | 15 rule hits on 11 states: colour contrast (white 85 % text on blue headers — pre-existing; brand-blue text on the yellow button — pre-existing; red-500 danger button — pre-existing; direction strip; new bar secondary text), label-in-name on the new bar, a non-focusable scrollable list in the map's text fallback |
| After fixes | **0 violations on all 21 states** |

Fixes kept the palette: solid white on #0069D9 (5.1:1), #004085 text on #FFE600, danger #DC2626, a darker overlay for the direction strip.

**Lighthouse 13 (accessibility + best practices)**, signed in as each role, commuter with an active waiting bar — `docs/hci/accessibility/lighthouse/` (HTML + JSON per page):

| Page | A11y | Best practices |
|---|---|---|
| Commuter login, register, home + bar, routes + bar, route list | 100 each | 100 each |
| Driver login, driver dashboard | 100 each | 100 each |
| Admin login, dashboard, active trips, jeepneys, jeepney record, driver profile, operators, search | 100 each | 100 each |

Limits: run on the development server; automated tools detect only part of WCAG issues. WAVE was not run (browser extension not available here). Remaining manual checks: screen reader, 200 % zoom/reflow on the admin tables.

## 8. Before-and-after comparison

Pairs in `docs/hci/screenshots/before/` and `after/` (same file names, same flows, captured by the same script). After-only: `6a`–`6f` (Done Waiting button, confirmation, return to the route list, Profile History, History while the trip is still active, History after the driver ended the trip), `5a2` (form lower sections), `5d` operators, `5e` search by plate, `5f` substitute dialog, `5g` jeepney record with active substitute.

## 9. Final coded design / working prototype

Run `npm run dev` → http://localhost:5173. Sample accounts: `commuter@ridedar.demo` / `commuter123`; `DRV-014` / `driver123`; `admin` / `admin123`. On a freshly reset database the relief driver `DRV-060` (Noel Rivera, no primary jeepney) is available for the substitute demo.

## 10. Design rationale and UCD reflection

| Refinement | Usability issue | Principles |
|---|---|---|
| Red login borders | The error was announced only in a banner, away from the inputs to fix | Visibility of errors; error identification and recovery (Nielsen #9; WCAG 3.3.1/3.3.3); not colour alone |
| Live password match | Mismatch discovered only after submitting | Immediate feedback; error prevention (Nielsen #1, #5) |
| Persistent waiting bar | An active request looked "gone" after navigating | Visibility of system status; user control and freedom (Nielsen #1, #3); explicit confirmation before replacing |
| Arrival-focused dashboard | Staff had to interpret a map to answer a text question | Recognition rather than recall; reduced complexity; task-focused presentation; honest uncertainty ("ETA unavailable") |
| Operator/cooperative links | No record of who owns or currently drives a unit | Clear information architecture; consistency; efficient record retrieval; accountability (history never rewritten) |

These issues were identified from the brief and a heuristic review of the running app, **not** from participant data.

## 11. Appendix — changed and new files, remaining issues

**New:** `src/components/commuter/WaitingBar.tsx`, `src/pages/commuter/HistoryPage.tsx`, `src/lib/history.ts`, `src/pages/admin/AdminAssignments.tsx`, `src/pages/admin/AdminOperators.tsx`, `src/services/refinements.test.ts`, `server/refinements.api.test.ts`, `e2e/refinements.spec.ts`, `scripts/hci-screenshots.mjs`, `scripts/hci-a11y-audit.mjs`, `scripts/hci-lighthouse.mjs`, `docs/hci/**`.

**Changed:** `src/types/index.ts`, `src/data/seed.ts`, `src/data/migrations.ts`, `src/services/rules.ts`, `src/services/api.ts`, `src/store/useStore.ts`, `src/lib/reports.ts`, `src/lib/records.ts`, `server/app.ts`, `server/scope.ts`, `server/store.ts`, `src/App.tsx`, `src/components/ui/index.tsx`, `src/components/ui/toast.tsx`, `src/components/auth/LoginForm.tsx`, `src/components/layout/MobileShell.tsx`, `src/components/commuter/parts.tsx`, `src/components/map/MapView.tsx`, `src/pages/commuter/{CommuterAuth,CommuterLayout,RoutePages,TripPages}.tsx`, `src/pages/driver/DriverPages.tsx`, `src/pages/admin/{AdminDashboard,AdminTrips,AdminFleet,AdminJeepneyRecord,AdminDriverProfile,AdminLayout}.tsx`, `src/pages/SharedTripPage.tsx`, `src/pages/General.tsx`, `e2e/admin-forms.spec.ts`, `e2e/ridedar.spec.ts` (wording/button updates only).

**Remaining issues / not done:**
1. ETAs are distance ÷ typical route speed on the **schematic** (unverified) route lines, only from live GPS. No routing service (e.g. Mapbox Directions) was integrated; accuracy is unvalidated.
2. Usability testing with participants and screen-reader testing were not performed.
3. Admin tables scroll horizontally below ~1400 px width (no data is hidden).
4. Scanned copies of vehicle records can be attached only from the jeepney record (metadata at registration).
5. Which vehicle documents are legally required was not verified; none is marked mandatory.
6. Drivers learn about a substitute authorisation via their in-app Updates and dashboard notice only (no SMS/push).
7. Lighthouse ran against the development server; performance was not measured. The History page and Done Waiting dialog were added later and were checked with axe only (0 violations), not Lighthouse.
