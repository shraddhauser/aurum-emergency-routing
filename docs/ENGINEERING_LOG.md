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
| REV-5 | `frontend` `npm run lint` crashes while loading the ESLint config. | Open; tracked for the CI phase. |
