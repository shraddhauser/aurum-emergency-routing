# Architecture decision records

One entry per decision that was actually made. ADR-001 to ADR-004 were made by
the team during the hackathon: what was chosen is read from the code, and the
reasons are being confirmed with the team (marked `TODO(Shraddha)` until then).
ADR-005 onward were made while preparing this repository.

## ADR-001: Socket.io for real-time updates instead of polling

- Context: Three apps (hospital, ambulance, patient monitor) must see the same
  vitals, ambulance positions and routing decisions within seconds of each
  other.
- Options considered: clients polling REST endpoints; Server-Sent Events;
  raw WebSockets; Socket.io.
- Decision: A Socket.io hub inside the Node API (`backend/api/app.js`) that
  broadcasts every change to all clients (`io.emit`). REST writes trigger the
  broadcasts.
- Why: TODO(Shraddha)
- Trade-off accepted: Every client receives every event (no rooms or
  per-hospital channels), and the hub's state lives in one Node process, so it
  does not scale horizontally without an adapter such as Redis.

## ADR-002: ML as a separate FastAPI service

- Context: APEX (XGBoost + SHAP) and NEXUS (PuLP) are Python libraries; the
  real-time hub is Node.
- Options considered: one Node service calling Python scripts; one Python
  service that also runs the socket hub; two services.
- Decision: Two services. The FastAPI engine (`backend/ml_engine`) is
  stateless apart from loaded models and roadblocks, and it reaches clients
  only through the Node hub's `POST /api/internal/broadcast`.
- Why: TODO(Shraddha)
- Trade-off accepted: An extra network hop and two deployables; the
  service-to-service broadcast route needs authentication (not yet added).

## ADR-003: Postgres with PostGIS

- Context: Hospitals and ambulances have coordinates, and routing depends on
  distance.
- Options considered: plain Postgres with lat/lng columns; PostGIS; a
  document store.
- Decision: Postgres 15 with PostGIS (`postgis/postgis:15-3.3`). `schema.sql`
  enables the extension and defines a `GEOGRAPHY(POINT, 4326)` column, which
  `seed.sql` fills.
- Why: TODO(Shraddha)
- Trade-off accepted: No runtime query uses a spatial function yet; NEXUS
  computes straight-line distance in Python. PostGIS is in place for
  nearest-hospital queries but not used.

## ADR-004: A scripted simulation engine for the demo

- Context: The demo needed an ambulance, a deteriorating patient and a
  reroute without real devices, GPS or hospitals.
- Options considered: manual clicking through each app; recorded data;
  a scripted timeline on the server.
- Decision: `simEngine.js` replays a fixed Sim_01 timeline (decision T+2 s,
  pickup T+15 s, reroute T+25 s, arrival T+36 s) over the same Socket.io
  events the real flow uses.
- Why: TODO(Shraddha)
- Trade-off accepted: The reroute is scripted, not produced by NEXUS, and
  uses mock hospital ids (H-01 to H-03) that do not exist in the database.

## ADR-005: Inject the database pool into the Express app

- Context: There were no tests, and `server.js` created its pool, app, socket
  server and listener at import time, so nothing could be tested without a
  live Postgres.
- Options considered: mock the `pg` module; run tests against a Postgres
  container; pass the pool in.
- Decision: `createApp({ pool })` and `createSocketServer(httpServer, app)` in
  `app.js`; `server.js` only wires and listens.
- Why: Tests pass a fake pool and a fake `io`, so the suite runs in under a
  second with no database or network, and the routes stay unchanged.
- Trade-off accepted: Tests check the SQL and parameters sent, not the
  queries' behaviour against a real schema.

## ADR-006: Validate request bodies with zod

- Context: Bad bodies reached Postgres and came back as 500s; a wrong
  `lat` was broadcast to every map.
- Options considered: hand-written checks; `express-validator`; `zod`.
- Decision: `zod` schemas in `backend/api/validation.js`, applied by a small
  `validateBody()` middleware; 400 with the offending fields.
- Why: One declarative schema per body, with the types and ranges readable in
  one place.
- Trade-off accepted: One more dependency; the ranges are plausibility checks,
  not clinical limits.

## ADR-007: Train APEX at build time instead of committing model files

- Context: The models are generated from synthetic data in a few seconds;
  committed `.pkl` files go stale and bloat the repository.
- Options considered: commit the pickles; download them from a release;
  generate and train on build.
- Decision: The ML Docker image runs `generate_training_data.py` and
  `train_apex.py`; `run_aurum.sh` trains if the models are missing; tests
  train a small set in a temp folder.
- Why: Reproducible from source; no binary files in git.
- Trade-off accepted: Each image build retrains. The data is deterministic
  (seed 42), but `train_test_split` is not seeded, so models can differ
  slightly between builds.

## ADR-008: A shared token for service-to-service broadcasts

- Context: The ML engine reaches clients only by asking the Node hub to
  broadcast (`POST /api/internal/broadcast`), and that route accepted anyone.
- Options considered: network isolation only (Docker network); a shared
  secret header; mutual TLS; signed JWTs between services.
- Decision: A shared `INTERNAL_API_TOKEN` sent as `X-Internal-Token`,
  compared in constant time, plus an allow-list of the four events the ML
  engine sends. Without the token configured the route refuses everything.
- Why: Two services owned by one team; a header is simple to rotate through
  `.env` and works in Docker and local runs alike. The allow-list limits the
  damage if the token leaks.
- Trade-off accepted: One static secret shared by both services; no expiry or
  per-caller identity.

