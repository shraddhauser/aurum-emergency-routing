<p align="center"><img src="docs/images/banner.svg" alt="AURUM: real-time ambulance routing and hospital coordination" width="100%"></p>

[![CI](https://github.com/shraddhauser/aurum-emergency-routing/actions/workflows/ci.yml/badge.svg)](https://github.com/shraddhauser/aurum-emergency-routing/actions/workflows/ci.yml)
![Node 20](https://img.shields.io/badge/node-20-339933)
![Python 3.11](https://img.shields.io/badge/python-3.11-3776AB)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

AURUM connects an ambulance crew, a patient monitor and a hospital emergency
desk in real time. Vitals stream from the monitor, an ML service suggests the
hospital that can treat the patient, and every screen updates at once through
a Socket.io hub. It is a **hackathon prototype** from team Rapid Grid (Google
Solution Challenge 2026; Ignisia Hackathon finalist), built for Pune with
**simulated** city data and an APEX model trained on **synthetic** patients,
so it makes no clinical claims. All 159 automated tests (77 Node, 72 Python,
10 frontend) pass in CI ([results](#results)).

## Demo

![Sim_01 in the three apps: dispatch, transit, reroute to the Cath Lab hospital, arrival](docs/images/demo.gif)

Sim_01 (severe heart attack) in the hospital, ambulance and patient-monitor
apps side by side, captured headlessly from the running stack and sped up
2.5×. At T+25 s the driver is rerouted to the hospital with a Cath Lab. Map
tiles are off in this capture (no tile key in the recording environment);
with a Stadia key the markers sit on a street map.

TODO(Shraddha): link the 60–90 s demo video (unlisted YouTube) here.

| Hospital ERC | Ambulance driver | Patient monitor |
|---|---|---|
| ![Hospital ERC dashboard](docs/images/screenshot-hospital-erc.png) | ![Ambulance driver app](docs/images/screenshot-ambulance-driver.png) | ![Patient monitor](docs/images/screenshot-patient-monitor.png) |

## The problem

When an ambulance picks up a critical patient, the crew has to decide quickly
which hospital can actually treat them: a free ICU bed, a ventilator, the
right specialist, a Cath Lab. That information usually sits with each
hospital, and it changes while the ambulance is on the road. If the patient
deteriorates, or the first choice loses capacity, the crew and the hospitals
need to learn about it at the same moment.

## What I built / my role

Team Rapid Grid had four members, led by Shreyas Mudholkar; full credits
are in [CONTRIBUTORS.md](CONTRIBUTORS.md).

- **In the hackathon** I wrote endpoints for the team's first FastAPI
  backend (hospital, resource-update, patient, vitals, ambulance and
  single-route endpoints, with pydantic request models and the haversine
  distance used for ranking), and the three-app frontend structure, including
  a hook that simulated the Socket.io event contract before the hub existed.
- **In this repository** I rebuilt the project for production-style
  engineering: made the Node API testable by injecting its database pool,
  added zod validation, wrote the Jest, pytest and Vitest suites and CI,
  containerised all four services, and fixed the bugs the work exposed,
  among them a train/serve skew in APEX, mass-casualty routing broken by a
  dependency upgrade, and a deleted socket listener that hid the demo's
  reroute ([engineering log](docs/ENGINEERING_LOG.md)).

## Architecture

```mermaid
flowchart LR
  subgraph Browser["React apps"]
    H[Hospital ERC]
    A[Ambulance driver]
    M[Patient monitor]
  end
  HUB(("Node API +<br/>Socket.io hub"))
  ML["FastAPI ML<br/>APEX + NEXUS"]
  DB[("Postgres +<br/>PostGIS")]
  H & A & M <--> HUB
  A -- predict / route --> ML
  ML -- broadcast --> HUB
  HUB <--> DB
```

1. The patient monitor posts vitals to the Node API, which stores them and
   broadcasts `vitals:update` to every app.
2. The ambulance app asks the ML engine for a prediction (**APEX**: ICU,
   ventilator and specialist needs) and a destination (**NEXUS**: hard
   filters, then a weighted score).
3. The ML engine asks the hub to broadcast the decision as `routing:decision`.
4. Hospitals update beds and equipment over REST, broadcast as
   `hospital:status_update`.
5. The Sim_01 engine replays a scripted heart-attack case over the same
   events for the demo.

More in [ARCHITECTURE.md](docs/ARCHITECTURE.md), [EVENTS.md](docs/EVENTS.md)
and [API.md](docs/API.md).

## Tech stack

| Layer | Technology | Why chosen |
|---|---|---|
| Frontend | React 18, Vite, Tailwind, Zustand | One build serves three apps through React Router; one Zustand store receives every socket event |
| Maps | MapLibre GL via react-map-gl, Stadia tiles | Vector maps in the browser; works with a free tile key |
| Real-time | Socket.io | Broadcasts each change to all three apps at once ([ADR-001](docs/DECISIONS.md#adr-001-socketio-for-real-time-updates-instead-of-polling)) |
| API | Node 20, Express, zod | REST writes trigger the broadcasts; zod rejects bad bodies with 400 ([ADR-006](docs/DECISIONS.md#adr-006-validate-request-bodies-with-zod)) |
| ML | FastAPI, XGBoost, SHAP | Tree models on tabular vitals, with per-feature explanations from SHAP's TreeExplainer ([ADR-002](docs/DECISIONS.md#adr-002-ml-as-a-separate-fastapi-service)) |
| Optimisation | PuLP (CBC) | Integer program assigning many patients to hospitals under capacity limits |
| Database | Postgres 15, PostGIS | Relational data with geographic points ([ADR-003](docs/DECISIONS.md#adr-003-postgres-with-postgis)) |
| Ops | Docker Compose, GitHub Actions | One command starts all four services; CI runs every test suite |

## Key features

- Three synchronised apps: hospital ERC dashboard, ambulance driver tablet
  app, patient-monitor display.
- Live vitals streaming and ambulance tracking over Socket.io.
- APEX prediction of ICU, ventilator and specialist needs, with SHAP
  explanations (trained on synthetic data).
- NEXUS single-patient routing with hard constraints (beds, ventilators,
  specialists, Cath Lab) and a weighted score.
- Mass-casualty batch routing as an integer linear program with capacity and
  load-balancing limits.
- Roadblocks that add a detour penalty and change routing decisions.
- Sim_01: a scripted heart-attack scenario with dispatch, pickup, a reroute
  to a Cath Lab hospital, and arrival.
- Mock fallback data when the database is down.
- Hardening: token-protected service-to-service broadcasts, validated REST
  and socket input, configured CORS origins, `{ error, code }` errors with no
  internal details, structured logs, and `/health` on both services.
- ORACLE capacity forecasting **(planned)**: UI label only.
- HELIX learning from outcomes **(planned)**: UI label only.
- Scene-photo severity (`/api/analyze-scene`) **(mock)**: decided by file name
  and size.

## Results

There are no clinical or real-world performance results: the data is
synthetic and the city is simulated. What is measured:

| Metric | Value | Source | Reproduce |
|---|---|---|---|
| Node API tests | 77 passed | `backend/api/tests/` | `cd backend/api && npm test` |
| ML engine tests | 72 passed | `backend/ml_engine/tests/` | `cd backend/ml_engine && pytest` |
| Frontend smoke tests | 10 passed | `frontend/src/test/` | `cd frontend && npm test` |
| Node API statement coverage | 96.7% | [docs/TESTING.md](docs/TESTING.md) | `cd backend/api && npm run test:coverage` |
| ML engine statement coverage | 92% | [docs/TESTING.md](docs/TESTING.md) | `cd backend/ml_engine && pytest --cov` |

**Limitations of these results:**
- APEX is trained and evaluated on data from
  `generate_training_data.py`, whose labels are rules over the same features,
  so its accuracy there (printed by `train_apex.py`) says nothing about real
  patients and is not reported here.
- Transit times are a straight-line estimate (1.5 min/km), not road routing.
- `survivability_score` and `predicted_severity` are fixed formulas, and SpO2
  barely moves them.
- In Sim_01 the reroute is scripted, not computed by NEXUS.

## Quick start

You need Docker. For running services outside Docker you also need Node 20+
and Python 3.11+.

1. Copy the env file and fill in a Postgres password, an
   `INTERNAL_API_TOKEN` (any long random string, e.g. `openssl rand -hex 32`)
   and a free [Stadia Maps](https://client.stadiamaps.com/) key (map tiles).

   Linux/macOS:
   ```bash
   cp .env.example .env
   ```
   Windows (PowerShell):
   ```powershell
   Copy-Item .env.example .env
   ```

2. Start everything:
   ```bash
   docker compose up --build
   ```

3. Open <http://localhost:5173>. Open the hospital, ambulance and monitor
   apps in three windows, then start **Sim_01** from the landing page. The
   API runs on :3001 (Swagger UI at `/docs`) and the ML engine on :8000
   (`/docs`).

**For development with hot reload** (database in Docker, services local):
install once with
`(cd backend/api && npm ci) && (cd frontend && npm ci) && pip install -r backend/ml_engine/requirements.txt`,
then run `./run_aurum.sh` (Linux/macOS) or `run_aurum.bat` (Windows). On
Windows, first train APEX once inside `backend/ml_engine`:
`python generate_training_data.py` then `python train_apex.py`.

## Running tests

```bash
cd backend/api && npm ci && npm test
```

```bash
cd backend/ml_engine && pip install -r requirements-dev.txt && pytest
```

```bash
cd frontend && npm ci && npm test
```

Expected: `Tests: 77 passed`, `72 passed`, and `Tests 10 passed`. Every suite
runs offline in seconds: the Node tests use a fake database pool, the Python
tests train a small APEX model on synthetic data in a temp folder, and the
frontend test stubs the map. Together they cover the REST routes and their
validation, error responses, broadcast authentication, CORS, SQL injection,
socket relaying and validation, the Sim_01 timeline (including stop), NEXUS
constraints and roadblocks, mass-casualty capacity limits, the APEX API and
its text encoding, the MCE payload the UI sends, and every frontend route. Details in
[docs/TESTING.md](docs/TESTING.md).

## Project structure

```
backend/
  api/          Node/Express REST API + Socket.io hub (app.js, server.js, simEngine.js, validation.js, tests/)
  ml_engine/    FastAPI: APEX (XGBoost + SHAP) and NEXUS (scoring + PuLP), training scripts, tests/
  db/           PostGIS schema and seed (10 simulated Pune hospitals)
frontend/       React apps: hospital-erc, ambulance-driver, patient-monitor (src/apps)
data/           pune_hospitals_corrected.csv, used by scripts/plot_hospitals.py
scripts/        plot_hospitals.py: map of the Pune hospital dataset
docs/           ARCHITECTURE, EVENTS, API, DECISIONS, TESTING, ENGINEERING_LOG, BASELINE
                architecture.html: the original design diagram (includes unbuilt parts)
```

## Engineering decisions and trade-offs

- **One Socket.io hub broadcasting to everyone.** Simple and instant for three
  apps, but there are no rooms, and state lives in one Node process.
  ([ADR-001](docs/DECISIONS.md#adr-001-socketio-for-real-time-updates-instead-of-polling))
- **ML as its own FastAPI service** that reaches clients only through the
  hub's internal broadcast route.
  ([ADR-002](docs/DECISIONS.md#adr-002-ml-as-a-separate-fastapi-service))
- **PostGIS is set up but not yet queried**; distances are computed in
  Python.
  ([ADR-003](docs/DECISIONS.md#adr-003-postgres-with-postgis))
- **A scripted simulation** drives the demo over the real event names.
  ([ADR-004](docs/DECISIONS.md#adr-004-a-scripted-simulation-engine-for-the-demo))
- **An injectable DB pool** makes the API testable without a database.
  ([ADR-005](docs/DECISIONS.md#adr-005-inject-the-database-pool-into-the-express-app))

## Limitations and future work

- No user authentication or roles: anyone who can reach the apps can use
  them, and the driver "PIN" is a demo. Socket clients are not authenticated
  either; only the service-to-service broadcast route is.
- Hospital equipment toggles (trauma centre, Cath Lab) change only the
  screen: the API has no field for them yet.
- `routing:decision` has two payload shapes (ML vs Sim_01).
- Real road routing (OSRM or similar) instead of straight-line estimates.
- Use PostGIS for nearest-hospital queries.
- ORACLE forecasting and HELIX feedback learning are not built.

## Credits, licence, contact

- Team Rapid Grid; see [CONTRIBUTORS.md](CONTRIBUTORS.md).
- Licence: [MIT](LICENSE).
- Contact: [@shraddhauser](https://github.com/shraddhauser).
