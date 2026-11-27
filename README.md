# RideDar

**RideDar: Jeepney Trip Monitoring and Commuter Information Platform for Transport Cooperatives Operating at LCC Transport Terminal, Naga City**

A connected web system with three roles:

- **Commuters** register publicly. They find active jeepneys by route and direction, see each jeepney’s plate number and driver’s name, track a trip, send an “I’m Waiting” signal to one jeepney, and share a trip with a trusted contact.
- **Drivers** use accounts created by the administrator. They start and end trips and see waiting commuters on a live map.
- **The LCC Terminal Administrator** monitors trips and actual LCC arrivals, and manages complete driver records (license, assigned jeepney, private documents, trips, violations), jeepneys, routes, reports and settings.

**Scope.** RideDar does not track seat availability or passenger capacity, and has no reservations or bookings. “I’m Waiting” only tells one driver that a commuter is waiting; it does not guarantee pickup.

| Layer | Technology |
|---|---|
| Web app | React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Zustand, Recharts, Lucide |
| Maps | Mapbox GL JS (`VITE_MAPBOX_ACCESS_TOKEN`) |
| API | Node.js, Express 5, TypeScript (run with `tsx`) |
| Database | SQLite through Node’s built-in `node:sqlite`, so there are no native modules to compile |
| Real time | WebSocket (`ws`) |

---

## Submission documents

| Requirement | Where |
|---|---|
| Project files | This repository (`src/` web app, `server/` API + database, `e2e/` browser tests) |
| Documentation of the prompts used | [`docs/PROMPTS.md`](docs/PROMPTS.md) |
| Design handoff | [`docs/DESIGN-HANDOFF.md`](docs/DESIGN-HANDOFF.md) |
| HCI report, test evidence, accessibility audits | [`docs/hci/HCI-REFINEMENTS-REPORT.md`](docs/hci/HCI-REFINEMENTS-REPORT.md) |
| Before / after screenshots | [`docs/hci/screenshots/`](docs/hci/screenshots/) |
| Deployment configuration | [`render.yaml`](render.yaml) (Render) |

## HCI final refinements (Nov 2026)

Red-border sign-in errors, live password matching, a persistent "I'm Waiting" bar, arrival-focused LCC monitoring (incoming ETAs / recorded arrivals instead of the admin map), and jeepney operator, primary/substitute driver and supporting-record management. Details, test evidence, accessibility audits and before/after screenshots: [`docs/hci/HCI-REFINEMENTS-REPORT.md`](docs/hci/HCI-REFINEMENTS-REPORT.md).

## 1. Run it

Requirements: **Node.js 22.13 or newer** (tested on Node 24) and npm.

```bash
npm install
cp .env.example .env.local      # then paste your Mapbox public token into .env.local
npm run dev                     # web app + API + database → http://localhost:5173
```

`npm run dev` starts everything on one port: the web app, the Express API and the WebSocket server. On first start it creates `server/data/ridedar.sqlite`, the administrator account and the sample data. Data persists across restarts.

### The three entry points

| Who | Sign in at | Pages after sign-in | Sample account | Password |
|---|---|---|---|---|
| Commuter (public mobile app) | `/` → **Get Started** (`/register`) or **Log In** (`/login`) | `/app/home`, `/app/routes`, `/app/track/…`, `/app/profile` | `commuter@ridedar.demo`, or register a new one | `commuter123` |
| Driver (private mobile app) | `/driver/login` | `/driver/dashboard`, `/driver/trip`, `/driver/history`, `/driver/profile` | `DRV-014` (J-014, San Fernando). Also DRV-008, 015, 016, 017, 018, 021, 022, 023 | `driver123` |
| Administrator (web portal) | `/admin/login` | `/admin/dashboard`, `/admin/drivers`, `/admin/drivers/:id` (profile), `/admin/jeepneys/:id`, … | `admin` (from `RIDEDAR_ADMIN_USERNAME`) | `admin123` in development; set `RIDEDAR_ADMIN_PASSWORD` for anything else |

Older addresses (`/commuter/…`, `/staff/login`, `/driver/map`) redirect to the new ones.

- The public landing page is written for commuters and has **no driver or admin role picker**.
- Staff pages are reached by URL. Hiding the links is not the security mechanism: the server checks every request (see section 4).

**Tip for a live demo.** Each role has its own session, so a commuter, a driver and the administrator can be signed in at the same time in three tabs of one browser. One browser holds one *driver* session at a time; use another browser or a private window for a second driver.

### Other commands

```bash
npm test           # 69 unit + API + scope tests (Vitest; real HTTP server + SQLite file)
npm run e2e        # 18 end-to-end browser tests in Google Chrome (Playwright; separate test database)
npm run build      # type-check (web + server) and build dist/
npm start          # production server: serves dist/ + API (requires RIDEDAR_ADMIN_PASSWORD)
npm run db:reset   # delete all records and recreate the initial database (stop the server first)
```

---

## 2. Evaluation walkthrough

1. **Commuter.**
   - On the landing page, **Get Started** → register.
   - **Select Route** → *San Fernando ↔ Naga City* → **Outbound**. Only outbound jeepneys appear, each with plate number, driver’s name and cooperative.
   - **Track Trip** on J-014 shows the **Jeepney information** (ID, plate, driver, cooperative, route, direction, status) and **Copy trip details**.
   - **I’m Waiting** → **Allow location & continue** → **Confirm**.
   - If you are not near the route, use **Use simulated location (evaluation)**. The driver sees it marked as simulated.
   - Move to other pages: the **Waiting for J-014** bar stays above the navigation; tap it to return.
   - When you no longer need the jeepney, press **Done Waiting** and confirm. Only your waiting signal ends; the jeepney's trip continues until its driver ends it.
   - **Profile → History** shows the waiting signal and the jeepney's trip, each with its own status.
2. **Driver** (second tab, `/driver/login`, DRV-014).
   - The yellow **Commuter Waiting Nearby** alert shows the area and the time. **View on Map** opens the waiting pin.
   - **End Trip** closes the waiting signals, saves the trip to history and updates today’s legs and rounds.
   - DRV-016 never receives J-014’s signals.
3. **Administrator** (third tab, `/admin/login`).
   - **Jeepneys** → register a unit. **Drivers** → create an account, assign the unit and note the one-time temporary password.
   - Sign in as that driver: they must choose a new password, then **Start Trip**.
   - **Active Trips** shows the trip live. **Trip History**, **Reports** (filters, cooperative report, CSV, print) and the Dashboard’s **LCC arrivals** update when the trip ends.
   - Ending an inbound trip records the *actual* arrival time. Next departure shows *Not confirmed* until the jeepney actually starts another trip.
   - **Drivers** → select a name to open the **complete driver profile**: personal information, license (status from the expiry date), assigned jeepney and assignment history, documents (upload, view, verify, delete), trip records (legs, matched full rounds), violations and account management (edit, change jeepney, reset credentials, deactivate).
   - **Jeepneys** → select a unit number to open its record: plate, assigned driver, cooperative, route, assignment history, current trip, recorded trips and violations.
   - **Settings → Driver document types** sets which documents are required. None is marked required by default; follow the terminal’s verified policy.
4. **Security.** While signed in as a commuter, open `/admin` or `/driver`: you are sent to that area’s sign-in page, and the API answers `401`.

**Sample trips** (J-014, J-016, J-021, J-023, J-017) move along the route with **clearly labelled simulated GPS**.

- They restart automatically after reaching the end of the route.
- An administrator can restart them in **Settings → Evaluation tools**.
- J-023 deliberately shows **GPS Unavailable** with a last known position.

---

## 3. Configuration

All settings are environment variables; see [`.env.example`](.env.example).

- In development, Vite reads `.env` and `.env.local`.
- In production, `npm start` reads `.env` and `.env.local` (real environment variables win).

| Variable | Purpose | Default |
|---|---|---|
| `VITE_MAPBOX_ACCESS_TOKEN` | Mapbox **public** token (`pk.…`). Without it, maps show a “Mapbox token not configured” panel with a text summary instead of going blank. | — |
| `RIDEDAR_ADMIN_USERNAME` / `RIDEDAR_ADMIN_PASSWORD` | Administrator account created when the database is first set up. **Production refuses to start without a password of 12+ characters.** | `admin` / `admin123` (development only) |
| `RIDEDAR_DATABASE_PATH` | SQLite file | `server/data/ridedar.sqlite` |
| `RIDEDAR_SAMPLE_DATA` | Seed fictional sample drivers, jeepneys, commuters and trips | on in dev, off in production |
| `RIDEDAR_EVALUATION_MODE` | Labelled simulated GPS, simulated commuter location and the sample-trip tool | on in dev, off in production |
| `RIDEDAR_SECURE_COOKIES` | `Secure` cookie flag (needs HTTPS) | on in production |
| `RIDEDAR_TRUST_PROXY` | Trust `X-Forwarded-For` behind a reverse proxy | off |
| `PORT` | Port for `npm start` | `8080` |

**Production.**

1. `npm run build`.
2. Set `RIDEDAR_ADMIN_PASSWORD` in `.env` and turn evaluation mode off.
3. Run `npm start` behind HTTPS.
4. Restrict the Mapbox token to your domain.

Browser geolocation (commuter location and driver device GPS) works only on `https://` or `localhost`. To test GPS on a phone, serve the app over HTTPS, for example through a tunnel.

---

## 4. Security, privacy and accountability

**Implemented and tested:**

- **Passwords.**
  - Hashed with **scrypt** and a per-password random salt. Hashes never leave the server.
  - Password policy: 8–128 characters with a letter and a number.
  - Changing a password signs out the user’s other devices.
- **Sessions.**
  - A random 256-bit token is sent in an `HttpOnly`, `SameSite=Strict` cookie; only its SHA-256 hash is stored.
  - **Commuter, driver and admin sessions are separate cookies**, each limited to its own API path (`/api/commuter`, `/api/driver`, `/api/admin`).
  - Sessions have absolute and idle expiry. Admin: 8 h, or 60 min idle.
- **Authorization on the server.**
  - Every request re-checks the session *and* the account’s role and status in the database.
  - URLs, `localStorage` and `sessionStorage` grant nothing. Tests forge an admin cookie from a commuter token and tamper with browser storage; both are rejected.
- **Driver accounts.** Created only by the administrator, with a **temporary password that must be changed** at first sign-in; the server blocks all driver actions until then. Deactivation or a password reset signs the driver out immediately.
- **Administrator account.** Provisioned from server environment variables, never through public registration.
- **Rate limiting.**
  - Sign-in: 5 failures per account and 30 per IP in 15 minutes, then temporarily locked.
  - Registration: per IP.
  - Waiting signals: a 60 s minimum gap plus 10 per 10 minutes per commuter.
  - Share links: per IP. Overall API: per IP.
- **Input validation** on every endpoint. Business rules run on the server (`src/services/rules.ts`).
- **CSRF defence.**
  - `SameSite=Strict` cookies.
  - A required `X-RideDar-Client` header on state-changing requests.
  - `Origin` checks, including for WebSocket upgrades.
- **Security headers:** `nosniff`, `Referrer-Policy: no-referrer` (keeps share tokens out of referrers), `X-Frame-Options: DENY`, `Cache-Control: no-store` on the API.
- **Driver documents.**
  - Uploaded as PDF, PNG or JPEG (max 5 MB). The server checks the file’s actual content, not just its name.
  - Stored under random names in a private folder next to the database (`<database>-uploads/`), never in a web-served folder.
  - Served only through `GET /api/admin/documents/:id/file` with an administrator session; every view, upload, review and deletion is audited.
- **Driver identification for commuters.** Commuters (and trusted contacts, when the commuter shares trip details) see the jeepney’s plate number and the driver’s name, cooperative and route. License details, contact numbers, e-mail and documents are never sent to them.
- **Privacy by role.**
  - The server sends each browser only what its role may see. A commuter gets only their own signals, shares and notifications.
  - A driver sees waiting pins **only for their own trip**, with no commuter identity.
  - The administrator sees waiting-signal **counts only**, never locations.
  - The administrator never receives commuters’ personal records.
- **Trusted Contact links.**
  - 128-bit random tokens, read-only.
  - They expire, end with the trip, can be stopped at any time, and show only the fields the commuter chose.
  - Opens are logged.
- **Audit log** (Admin → Settings):
  - staff sign-ins and failed sign-ins;
  - driver and jeepney changes, password resets, activations and deactivations;
  - violations, route services, cooperatives, settings and sample-trip restarts.

**Not claimed.** No system is unhackable. Also not implemented:

- multi-factor authentication;
- self-service password-reset email (drivers ask the administrator);
- rate-limit state survives restarts (it is kept in memory);
- verifying that a device-reported location is genuine. Location permission reduces misuse; it cannot prove authenticity.

---

## 5. Data and assumptions to review

- **Route lines are schematic.** They are straight segments between approximate town centres, drawn dashed and labelled “demonstration route”, **not verified jeepney alignments**. Replace `geometry.coordinates` in `src/data/seed.ts` with verified GeoJSON (`[longitude, latitude]`) and set `verified: true`.
- **Stop and terminal coordinates are approximate.**
- **No departure times are invented.** Schedules read “Schedule to be confirmed by the cooperative” until the administrator records confirmed times in Routes.
- **Chairman names are blank** (“Not yet recorded”) until officially provided.
- **Sample people, plates and licence numbers are fictional.**
- **Rural variants need confirmation.** Tukad, Salinggogon and Bagolatao, and their operating days, came from the earlier prototype (`legacy/`).
- **Typical trip durations are estimates.** They are used only for simulated movement and ETAs.

---

## 6. API

All responses are JSON `{ ok, value | error, code }`. Successful changes also return the caller’s refreshed role-scoped data. After any change, signed-in browsers get a WebSocket `changed` message on `/api/<role>/ws` and re-fetch.

| Area | Endpoints |
|---|---|
| Public | `GET /api/public/config`, `GET /api/public/overview`, `GET /api/public/share/:token` |
| Every role (`commuter`, `driver`, `admin`) | `POST /auth/login`, `POST /auth/logout`, `GET /auth/status`, `GET /session`, `GET /state`, `POST /auth/password`, WS `/ws` |
| Commuter | `POST /auth/register`, `PATCH /profile`, `POST /waiting`, `POST /waiting/:id/done` (Done Waiting; `/cancel` is an older alias), `POST /shares`, `POST /shares/:id/stop`, `POST /shares/:id/location`, `POST /notifications/read` |
| Driver | `POST /duty`, `POST /trips` (activate, or activate + start), `POST /trips/:id/start`, `POST /trips/:id/cancel`, `POST /trips/:id/end`, `POST /trips/:id/location`, `POST /trips/:id/gps-mode`, `POST /notifications/read` |
| Administrator | `POST /vehicles` (unit + operator + primary driver + records in one transaction), `POST /operators`, `PUT /operators/:id`, `POST /authorizations`, `POST /authorizations/:id/revoke`, `POST /vehicles/:id/records`, `PATCH`/`DELETE /vehicle-records/:id`, `GET /vehicle-records/:id/file`, `POST /drivers`, `PATCH /drivers/:id`, `POST /drivers/:id/status`, `POST /drivers/:id/documents`, `GET /documents/:id/file`, `PATCH /documents/:id`, `DELETE /documents/:id`, `PUT /document-types`, `POST /vehicles`, `PUT /vehicles/:id`, `PUT /routes/:routeId/variants`, `POST /violations`, `PATCH /cooperatives/:id`, `PUT /settings`, `POST /notifications/read`, `GET /audit`, `POST /evaluation/refresh-sample-trips` |

Role endpoints are prefixed `/api/commuter`, `/api/driver` or `/api/admin`. Implementation: [`server/app.ts`](server/app.ts).

---

## 7. Project structure

```
server/
  app.ts         Express routes, session checks, rate limits, WebSocket push, background expiry
  store.ts       SQLite persistence (a table per collection, sessions, audit_log), transactional writes
  scope.ts       Role-scoped data (what each role's browser may receive)
  security.ts    scrypt hashing, session tokens, cookies, rate limiter
  config.ts      Environment configuration    main.ts  production server    reset.ts  db:reset
  api.test.ts    API integration tests
src/
  types/         Domain models (User, Driver, Vehicle, Cooperative, Route, Trip, WaitingSignal, TripShare, …)
  services/      rules.ts (business rules, run by the server) + unit tests; api.ts (typed API client)
  store/         Client state: role session, role-scoped snapshot, WebSocket live updates, reconnect
  data/          Initial database + sample data, simulated commuter location (evaluation mode)
  lib/           Geo math, time, trip status/ETA, legs vs. matched rounds, LCC arrivals, CSV, server clock
  components/    UI kit, phone-frame shell, guards, Mapbox map, auth forms
  pages/         Landing, commuter/, driver/, admin/, Trusted Contact page
e2e/             Playwright scenarios A–F
legacy/          The earlier vanilla-JS prototype (reference only)
```

---

## 8. Test results

**Latest run (27 Nov 2026, Windows 11, Node 24, Chrome): `npm test` 69/69 passed · `npm run e2e` 18/18 passed · `npm run build` OK.** The new tests (HCI refinements, Done Waiting, substitutes, operators) are described in [`docs/hci/HCI-REFINEMENTS-REPORT.md`](docs/hci/HCI-REFINEMENTS-REPORT.md) §4. The list below describes the original test suites (first run on macOS 12, Node 24, Chrome).

### Original test suites

- **`npm test` (original suites): 42 tests.**
  - 28 business-rule tests: inbound/outbound separation, authentication, waiting-signal targeting, duplicates, rate limits, eligibility and expiry, the trip lifecycle, legs vs. rounds, stale GPS, LCC arrival timing, share links, CSV escaping, the simulated-location gate, password changes, settings bounds, sample-trip refresh and the v4 → v5 schema migration.
  - 13 API tests against a real server and SQLite file: registration hashing, the commuter denied on driver/admin APIs (including a forged cookie), CSRF header, login lockout, logout, privacy scoping (commuters get the driver’s name only, never license/contact/e-mail), an admin-created driver’s forced password change → trip → admin record, deactivation ending the session, share links, private document storage (content check, admin-only access, no storage names exposed), jeepney assignment history and double-assignment refusal, and persistence across a restart.
  - 1 scope test (Test H): scans the source for seat, capacity, vacancy, booking and reservation features. Only “not a reservation” statements are allowed.
- **`npm run e2e` (original suites): 11 tests** in Chrome against the real server:
  - **Admin forms** (`e2e/admin-forms.spec.ts`):
    - typing in Register Jeepney and Create Driver keeps focus and every character while live updates arrive every 250 ms;
    - register/edit jeepney with validation; create/edit driver, password reset, deactivate/reactivate;
    - record/edit violation; add a route service with time validation; edit a cooperative; settings bounds and persistence.
  - **Records** (`e2e/records.spec.ts`):
    - **D. Driver profile:** open from Drivers → license number and status, assigned jeepney with plate, cooperative and route, matched trip legs/rounds, upload a license (expiry required) → view the private file → verify → checklist updates, record a violation, edit and save details (persist after reload), and the server refusing a jeepney change during an active trip.
    - **E. Jeepney record:** plate, assigned driver, cooperative, route, current trip and recorded trips; driver ↔ jeepney links agree in both directions.
    - **F. Privacy:** a commuter’s data contains no license numbers, contact details or documents; the document file and admin APIs answer 401; admin record pages redirect to the admin sign-in.
  - **A.** Commuter: register → log out/in → route → direction → jeepney card with plate and driver name → Jeepney information → location → I’m Waiting → duplicate refused → cancel.
  - **B.** Driver: alert → View on Map → live count update → other driver not notified → End Trip → history.
  - **C.** Admin: register jeepney → create driver → forced password change → start trip → live Active Trips → history → report CSV → audit log.
  - **D.** Commuter blocked from `/admin` and `/driver` pages and APIs; storage tampering; no staff role picker on the public page.
  - **E.** Phone widths 360/390/412 fill the screen; the desktop phone frame; admin at 1440/1024/768 with no horizontal overflow.
  - **F.** Denied location, stale GPS, empty route, missing Mapbox token, unknown route, offline → reconnect banner, Trusted Contact link on another device (shows plate and driver name, never license details) and its revocation.
- **Production server:** `npm run build && npm start` checked manually.
  - It refuses to start without `RIDEDAR_ADMIN_PASSWORD`.
  - It serves the app and API, rejects the development password, and accepts the configured one.

---

## 9. Remaining dependencies

- **Verified route alignments and stop coordinates** from the cooperatives or the LGU (see section 5).
- **Confirmed departure schedules and chairman details.** The administrator can enter them in the app.
- **Real-device GPS** needs the app served over HTTPS on the driver’s phone. It was not tested on a physical phone here.
- **Document requirements.** Which driver documents are legally required was not verified; none is marked required until the administrator sets it from the terminal’s policy.
- **Hosting.** For more than one server instance or heavy load, move from SQLite to PostgreSQL. The store layer (`server/store.ts`) is the only file that talks to the database.
