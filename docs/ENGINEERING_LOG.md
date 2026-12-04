# Engineering log

Real problems hit while building AURUM, and how each was fixed. Condensed from
the team's `development_anomalies_log.md`, `dev_archive/Bug_log.md` and
`dev_archive/Test_log.md` (hackathon repo, April 2026), plus issues found
while preparing this repository (December 2026).

## During the hackathon (April 2026)

| ID | Problem | Fix |
|---|---|---|
| ARCH-1 | The first backend was a single `backend/main.py` with no separation between the REST/WebSocket layer and the ML logic. | Split into `backend/api/` (Node/Express + Socket.io hub) and `backend/ml_engine/` (FastAPI: APEX + NEXUS). |
| ARCH-2 | No Postgres driver or ORM in the Python requirements, although the design called for PostgreSQL + PostGIS. | Added `psycopg2-binary` and `sqlalchemy`; schema lives in `backend/db/schema.sql`. |
| ARCH-3 | No way to start the database locally. | Added `docker-compose.yml` with a `postgis/postgis` service that loads `schema.sql` and `seed.sql` on first start. |
| BUG-001 | `server.js` crashed with `EADDRINUSE` on port 3001. | A zombie Node process was holding the port; it was killed. |
| BUG-002 | Four services had to be started by hand. | `run_aurum.bat` starts the DB, API, ML engine and frontend in separate windows. |
| BUG-003 | `docker-compose up` failed when Docker Desktop was not running. | Documented that Docker must be running first. |
| BUG-004 | Type errors in `main.py`: the ML models could be `None` when not yet trained. | Explicit `is None` checks before inference; the endpoint returns 503 "Models not loaded". |
| BUG-005 | `nexus.py` read `req.age`, which the `RouteRequest` model did not declare. | Added `age: Optional[int] = None` to `RouteRequest`. |

Many UI and simulation bugs (map routing, socket wiring in the Zustand store,
duplicate hospitals, JSX syntax) were patched with one-off `fix_*.js` /
`*.ps1` scripts that rewrote source files in place. The fixes are in the
code; the scripts themselves were not carried over to this repository.

## Found while preparing this repository (December 2026)

| ID | Problem | Fix |
|---|---|---|
| REV-1 | The Stadia Maps API key was hard-coded in `MapEmbed.jsx` and committed in `.env`; the Postgres password was hard-coded in `docker-compose.yml` and as a fallback in `server.js`. | Key read from `VITE_STADIA_MAPS_API_KEY`; password only from `.env`; `.env` is git-ignored and `.env.example` holds placeholders. This repo started with fresh history so the old key is not in it; the old key still has to be rotated in the Stadia dashboard. |
| REV-2 | `GET /api/hospitals/:id` sent `SELECT * FROM hospitals WHERE id = ` with no `$1` placeholder, so it failed against a real database and only ever returned mock data. | Restored `$1`. |
| REV-3 | `/api/dispatch` used `ApexOutput` without importing it, so every call returned `name 'ApexOutput' is not defined`. | Added the import. |
| REV-4 | On a clean install the ML engine failed to start: `/api/analyze-scene` takes a file upload, which needs `python-multipart`, and that was not in `requirements.txt`. | Added `python-multipart`. |
| REV-5 | `frontend` `npm run lint` crashed while loading the ESLint config: it used `reactHooks.configs.flat`, which only exists in plugin v6, and the project pins v5. | Use v5's `configs['recommended-latest']`. Lint now runs. |
| REV-6 | `POST /api/sim/01/stop` did not stop the demo: `stopSim01()` cleared a timer key that was never set, so the scripted decision, reroute and arrival still fired, and ambulance animations kept emitting. Found while writing `sim.test.js`. | Track the scripted timeouts and clear them along with the animation intervals. |
| REV-7 | Mass-casualty routing failed on every fresh install: `requirements.txt` did not pin PuLP, and PuLP 4.x removed `LpVariable.dicts`. Found by `test_mce.py`. | Pin `pulp<4`. |
| REV-8 | APEX saw different inputs after every restart: `main.py` encoded `chief_complaint` and `mechanism_of_injury` as `abs(hash(text)) % 5`. Python randomises string hashes per process, `% 5` folded 6 categories onto 5, and training had used `LabelEncoder` codes anyway (train/serve skew). | Training saves both encoders; `main.py` uses them (unseen text gets `-1`); older model folders rebuild the same encoders from the generator's category lists. |
| REV-9 | Sim_01's reroute never reached the screen. Hackathon commit `28ce1ab` (final day, alongside a batch of `fix_*.js` patch scripts) deleted `socket.on('routing:reroute')` from `useStore.js`, while the same commit added the driver's "ROUTE CHANGED" modal, which waits for the notification that handler creates. Found while writing `docs/EVENTS.md`. | Handler restored. Checked in a browser: the modal appears at T+27 s with the fix and not without it. |
| REV-10 | `pages/Control.jsx` had a "City Grid Lockdown" card claiming to "restrict civilian traffic light patterns to establish green corridors"; the toggle only flipped local state. This is likely the source of the "traffic signal control" claim. | Card removed. (The page is not routed, so no screen changed.) |
| REV-11 | The driver app's MCE button always got 422: `BatchRouteRequest` reused `RouteRequest`, which requires a per-patient `hospitals_list`, but a batch is routed over `global_hospitals` and the UI sends none. The screen also read `data.allocations` (the API returns `assignments`) and put patients without coordinates in Mumbai, 170 min from the Pune hospitals. | New `MCEPatient` model for batch patients; the screen reads `assignments`, reports failures and falls back to central Pune. Checked in a browser against the full stack, plus a regression test with the UI's exact payload. |
| REV-12 | Security review: `POST /api/internal/broadcast` let anyone make every screen show any event (e.g. a fake reroute); the hub re-broadcast unvalidated `ambulance:location`; CORS was `*` on both services; error responses included raw driver messages (`invalid input syntax for type uuid: …`). | Shared `X-Internal-Token` with an event allow-list; socket validation; `CORS_ORIGINS`; a central `{ error, code }` handler. Each has tests; the injection attempt was also run against the real database. |
| REV-13 | Lint: ESLint reported 33 errors, 2 of them false positives (components used only as JSX), the rest dead code; Ruff found unused imports, a bare `except`, and 500 responses returning internal exception text. | `react/jsx-uses-vars`, dead code removed, `ruff.toml`; both now run in CI and pre-commit. |
| REV-14 | The hospital Resources page crashed ('Cannot read properties of undefined (reading map)') whenever the real database was connected: DB rows have no `specialists_on_duty` and DECIMAL `lat`/`lng` arrive as strings. It had only ever been seen with mock data. Its Save button also reported success without checking the API's answer, and more free beds than the total produced a negative load that the API rejects. | `fetchHospitals` normalises DB rows; updates return whether the API accepted them and the button shows Saved or Not saved; load clamped to 0–100. Checked in a browser with the API up and down. |
| REV-15 | On a fresh volume the Postgres healthcheck (socket) reported ready about 2 s before TCP connections were accepted (measured), so the API could connect too early and stay on mock data. | `pg_isready -h 127.0.0.1`. |
| REV-16 | APEX prediction, MCE routing and the dispatch form called `http://localhost:8000` directly, ignoring `VITE_ML_API_BASE_URL`. | `src/config.js`; a build with a custom URL contains no `localhost:8000`. |
| REV-17 | Mock patient text showed `Polytrauma ??? …` (an encoding-mangled dash) and the landing page said "Region: Mumbai Metro" for Pune data. | Text fixed. |

## Open

| ID | Problem |
|---|---|
| OPEN-8 | Hospital equipment toggles (trauma centre, Cath Lab) are not sent to the API (it has no field for them). |
| OPEN-6 | No user authentication or roles; socket clients are not authenticated. |
| OPEN-7 | `routing:decision` has two payload shapes (ML vs Sim_01); `ambulance:status` and `message` have no listener. |

