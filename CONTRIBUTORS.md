# Contributors

AURUM was built by team **Rapid Grid** for the Google Solution Challenge 2026
and the Ignisia Hackathon (finalist), on 3 and 4 April 2026, in the original
repository `github.com/shraddhauser/AURUM`.

| Member | GitHub | Role | Main areas (from the original repository's history) |
|---|---|---|---|
| Shreyas Mudholkar | [@Shreyas-cpu](https://github.com/Shreyas-cpu) | Team lead | Architecture diagram and ideation document, research notes, first backend prototype and frontend scaffold; merged both pull requests. Most of the final-day backend commits (Node API and Socket.io hub, Sim_01 engine, ML engine, MCE batch routing) are linked to this account. |
| Shraddha Pardeshi | [@shraddhauser](https://github.com/shraddhauser) | Team member | Prototype backend endpoints and the three-app frontend; see below |
| Manish Patil | n/a | Team member | Ten commits carry the git author name "ManishPatil2005" (GitHub links them to the @Shreyas-cpu account, so they were likely made on a shared machine): Node API and Socket.io hub, Sim_01 engine, ML engine, MCE batch routing, patient-monitor UI |
| Pratik Tayde | [@prati](https://github.com/prati) | Team member | Emergency triage intake and routing UI in `App.jsx` |

Hackathon teams often commit from one laptop, so the history is not a complete
record of who built what.

## Shraddha Pardeshi

### Hackathon (3 April 2026)

In the team's first, single-file FastAPI backend (`backend/main.py`, commit
`6998a63`), later replaced by `backend/api` and `backend/ml_engine`:

- REST endpoints: `GET /api/hospitals/{id}`, `PUT /api/hospitals/{id}/resources`,
  `GET /api/patients/{id}`, `POST /api/patients/{id}/vitals`,
  `GET /api/ambulances`, `POST /api/route/single` and the root status route
- pydantic request models `VitalsReading` and `ResourceUpdate` (partial
  updates: only the fields sent are changed)
- the `haversine` great-circle distance used to rank hospitals by distance
  from the patient

In the frontend (commits `bb7dc90` and `6998a63`):

- the three-app structure: hospital ERC, ambulance driver and patient-monitor
  apps under `frontend/src/apps`, with shared components (map, SHAP panel,
  severity badge, survivability score)
- `useSocket.js`, which simulated the Socket.io event contract
  (`vitals:update`, `routing:decision`, `hospital:status_update`, …) so the UI
  could be built before the real hub existed, and the first Zustand store
- the original light theme, landing and login pages

### This repository (December 2026)

Rebuilt the project as a clean, tested repository from the team's snapshot:

- **API refactor:** split `server.js` into `app.js` (`createApp({ pool })`,
  `createSocketServer()`) and `server.js`, so the database pool is injected
  and the API is testable without Postgres
- **Validation:** zod schemas for resources, vitals and location bodies
  (400 with field details instead of 500s); 404 for unknown hospitals
- **Tests and CI:** 102 tests across Jest + Supertest + socket.io-client,
  pytest + TestClient, and Vitest, all offline; GitHub Actions on every push
- **Docker:** Compose for Postgres/PostGIS, API, ML and frontend, with
  healthchecks and the ML image training APEX at build time
- **Security clean-up:** removed the committed API key and passwords (fresh
  history), `.env.example`, no build debris in git
- **Bug fixes**, each with a regression test or a browser check (see
  [docs/ENGINEERING_LOG.md](docs/ENGINEERING_LOG.md)): the hospital lookup
  query with no `$1`; the `/api/dispatch` NameError; Sim_01 stop not stopping;
  MCE routing broken by PuLP 4; APEX text features encoded with `hash()`
  (train/serve skew); the missing `routing:reroute` listener; the MCE button
  always getting 422
- **Docs:** architecture, Socket.io event catalogue, API reference, decision
  records, testing guide
