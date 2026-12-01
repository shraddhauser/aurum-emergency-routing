# Testing

Three suites, all offline: no database, no network, no GPU, no API keys and no
committed model files. Each finishes in a few seconds on a laptop CPU.

| Suite | Framework | Run it | Tests |
|---|---|---|---|
| Node API + Socket.io hub | Jest, Supertest, socket.io-client | `cd backend/api && npm ci && npm test` | 36 |
| ML engine (APEX + NEXUS) | pytest, FastAPI `TestClient` | `cd backend/ml_engine && pip install -r requirements-dev.txt && pytest` | 56 |
| Frontend | Vitest, Testing Library, jsdom | `cd frontend && npm ci && npm test` | 10 |

CI (`.github/workflows/ci.yml`) runs all three on every push and pull request,
on Node 20 and Python 3.11.

## How the suites stay offline

- **Node:** `createApp({ pool })` takes the Postgres pool as a parameter, so
  tests pass a fake pool whose `query()` returns canned rows, and a fake `io`
  that records every `emit`. `socket.test.js` is the exception: it starts a real
  Socket.io server on a random local port and connects real clients.
- **ML:** `tests/conftest.py` generates 1,500 rows with the **synthetic**
  generator and trains the APEX models once per session into a temp folder
  (`APEX_MODELS_DIR`). The real `models/` folder is never touched. Calls from
  `main.py` to the Node API go to a fake `requests` object that records the
  broadcasts.
- **Frontend:** MapLibre needs WebGL, which jsdom lacks, so `react-map-gl` is
  stubbed; `socket.io-client` and `fetch` are stubbed too.

## What each file covers

### `backend/api/tests/`

| File | Covers | Why it matters |
|---|---|---|
| `hospitals.test.js` | `GET /api/hospitals` (DB rows, mock fallback when the DB is down or a query throws); `GET /api/hospitals/:id` (uses a `$1` placeholder, 404 for unknown id); `PUT /api/hospitals/:id/resources` (400 for missing, wrongly typed or out-of-range fields with no DB or socket side effects, 404 for unknown id, 200 plus a `hospital:status_update` broadcast for a valid body, values passed as parameters). | Hospital capacity drives every routing decision; a bad update must not reach the DB or other screens. |
| `patients.test.js` | `POST /api/patients/:id/vitals`: stored with parameterised SQL and broadcast as `vitals:update` with the `patient_id`; missing or out-of-range vitals give 400. | Vitals streaming is what triggers the Sim_01 reroute. |
| `ambulances.test.js` | `PUT /api/ambulances/:id/location`: broadcast as `ambulance:location_broadcast` with lat/lng; non-numeric, string or out-of-range coordinates give 400. `GET /api/ambulances` with and without a DB. | Bad coordinates would put ambulances in the wrong place on every map. |
| `socket.test.js` | A client connects; `ambulance:location` from one client reaches another as `ambulance:location_broadcast`; a disconnect is handled and the hub keeps serving the rest. | The hub is the only link between the three apps. |
| `sim.test.js` | With Jest fake timers: `routing:decision` at exactly T+2 s, `routing:reroute` (to the Cath Lab hospital) at exactly T+25 s, arrival at T+36 s; `POST /api/sim/01/stop` halts every emission and leaves no timers; no double timeline on a second start; restart after stop. | The demo depends on this timeline. These tests caught the stop bug fixed in `fix(sim)`: on the old `simEngine.js` the stop and restart tests fail. |

### `backend/ml_engine/tests/`

| File | Covers | Why it matters |
|---|---|---|
| `test_nexus.py` | `calculate_transit_time_min`: 1-minute minimum for the same point, symmetric, never faster when farther, +15 min for a roadblock on the route and none for one off the route. `route_single_patient`: picks the closer of two equal hospitals; sends a cardiac patient to the Cath Lab hospital even when another is closer; skips hospitals with no ICU bed or ventilator; fails cleanly when none qualifies; a roadblock on the best route changes the choice and `clear_roadblocks()` restores it. | These are NEXUS's hard constraints: breaking one sends a patient to a hospital that cannot treat them. |
| `test_mce.py` | `route_mce_batch` (PuLP integer program): more ICU patients than the nearest hospital holds are spread across hospitals with no hospital over its ICU or general-bed capacity; the 40% per-hospital load cap; an impossible batch fails cleanly. | Mass-casualty routing must never overload a hospital. This suite found that PuLP 4.x had broken MCE routing (fixed by pinning `pulp<4`). |
| `test_encoding.py` | `chief_complaint` and `mechanism_of_injury` get the same integer codes at prediction time as the `LabelEncoder`s fitted in training; case and surrounding spaces are ignored; unseen text gets a fixed `-1`; codes are identical in separate processes with different `PYTHONHASHSEED`s; model folders saved before the encoders were stored still get the training codes. | Before the fix, `main.py` used `abs(hash(text)) % 5`, so the model saw different inputs after every restart. On the old `main.py` 15 of these 17 tests fail. |
| `test_api.py` | `/ml/predict`: 200 with the full response schema, survivability in [0, 1], severity in 1 to 5; 422 for missing, wrongly typed or empty input; SpO2 50 and low GCS score as more critical than normal vitals; 503 when models are not loaded. `/ml/route` returns the recommendation and broadcasts `routing:decision`. `/ml/mce-route` with the exact payload the driver app sends (no `hospitals_list`) routes every patient and broadcasts `mce:triggered`. Roadblock add/clear and broadcast; `/api/dispatch` end to end; the mock `/api/analyze-scene`. | Bad input must give 4xx, not 500, and the ML-to-Node broadcast is what updates the dashboards. |

### `frontend/src/test/`

| File | Covers | Why it matters |
|---|---|---|
| `routes.smoke.test.jsx` | Each of the 10 routes renders without crashing and is not redirected to `/`. Checked by making one page throw on purpose: its route test fails. | Catches broken imports and render-time crashes in any app. |

## Coverage

Measured on 2026-12-01 with the commands below. These are the real numbers,
not a target.

| Suite | Command | Statements | Lines |
|---|---|---|---|
| Node API (`app.js`, `simEngine.js`, `validation.js`) | `npm run test:coverage` | 86.8% | 88.0% |
| ML engine (`*.py`, tests excluded) | `pytest --cov` | 93% | n/a |

Per file: `app.js` 74% (not covered: `GET /` and `/health`,
`POST /api/patients`, the stub routes `PUT /api/hospitals/:id/specialists`
and `POST /api/patients/:id/route`, `POST /api/internal/broadcast`, and the
500 error branches); `simEngine.js` 99%; `main.py` 85%; `nexus.py` 97%.

## Known limits (findings, not fixed here)

- `/ml/predict`'s `survivability_score` is a fixed formula that works out to
  `0.4 + 0.14·GCS/15 + 0.06·SpO2/100`. SpO2 therefore barely moves it, and
  `predicted_severity` ignores SpO2 whenever GCS is 15 and systolic BP > 100.
  The SpO2-50 test passes on a small margin for this reason.
- The APEX models are trained and tested on synthetic data only; the tests
  check behaviour and shapes, not clinical accuracy.
