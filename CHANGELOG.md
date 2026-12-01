# Changelog

All notable changes to this project. Format:
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-01

First release of the cleaned-up repository, built from team Rapid Grid's
hackathon snapshot (April 2026). Details of each bug are in
[docs/ENGINEERING_LOG.md](docs/ENGINEERING_LOG.md).

### Security
- Removed the hard-coded Stadia Maps key and Postgres passwords; secrets come
  from `.env` (git-ignored), and `.env.example` lists every variable. The
  repository starts with fresh history, so the old key is not in it.
- `POST /api/internal/broadcast` requires `X-Internal-Token` and only relays
  the four events the ML engine sends.
- The socket hub validates `ambulance:location` before re-broadcasting it.
- CORS is limited to the origins in `CORS_ORIGINS` (default: the local
  frontend) in Node, Socket.io and FastAPI.
- Error responses no longer include database driver messages or internal
  exception text.

### Added
- Demo GIF and screenshots captured from the running stack.
- Request validation for every write route (zod in Node, pydantic models in
  FastAPI).
- Central error handling with `{ error, code }` responses.
- `GET /health` on both services, used by the Docker healthchecks.
- Docker Compose for Postgres/PostGIS, the API, the ML engine and the
  frontend; `run_aurum.sh` for Linux/macOS.
- Test suites: Jest + Supertest + socket.io-client (Node), pytest (ML),
  Vitest (frontend); CI with lint and tests; pre-commit hooks; Dependabot.
- Structured logging (pino in Node, `logging` in Python).
- Documentation: architecture, Socket.io events, API reference, decision
  records, testing, engineering log; MIT licence; contributors.

### Changed
- `server.js` split into `app.js` (app factory with an injectable DB pool)
  and `server.js`.
- Python dependencies pinned to exact versions.
- Training scripts and the models folder accept paths (defaults unchanged).

### Fixed
- `GET /api/hospitals/:id` query had no `$1` placeholder.
- `/api/dispatch` always failed with `NameError: ApexOutput`.
- The ML engine did not start on a clean install (missing
  `python-multipart`).
- `POST /api/sim/01/stop` did not stop the simulation.
- Mass-casualty routing failed with PuLP 4.x.
- APEX encoded text features with `hash()`, which changed on every restart and
  did not match training.
- Sim_01's reroute never reached the driver screen (deleted socket listener).
- The driver app's MCE button always got 422.
- The frontend ESLint config crashed on load.
- The hospital Resources page crashed with real database data, and its Save
  reported success without checking the API.
- The Postgres healthcheck could pass before TCP connections were accepted.
- Frontend calls to the ML engine ignored `VITE_ML_API_BASE_URL`.

### Removed
- Committed `node_modules`, `__pycache__`, one-off `fix_*` patch scripts,
  `server_copy.js`, `test_osrm*.js`, AI build-prompt files and duplicate data.
- The "City Grid Lockdown" traffic-light card (traffic signal control was
  never implemented).
