# API reference

Two HTTP services. Interactive docs run with each service:

- Node API (`backend/api`, port 3001): Swagger UI at `/docs` (or `/swagger`), spec at `/openapi.json`.
- ML engine (`backend/ml_engine`, port 8000): FastAPI docs at `/docs`, spec at `/openapi.json`.

**Node errors** always look like `{ "error": "<message>", "code": "<CODE>" }`
(validation errors add `details: [{ field, message }]`). Internal details such
as database driver messages are logged, never returned.

| Status | `code` | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Body fails its schema |
| 400 | `INVALID_JSON` | Body is not valid JSON |
| 400 | `INVALID_ID` | Id the database cannot parse (e.g. not a UUID) |
| 400 | `EVENT_NOT_ALLOWED` | Internal broadcast of an event outside the allow-list |
| 401 | `UNAUTHORIZED` | Missing or wrong `X-Internal-Token` |
| 404 | `NOT_FOUND` | Unknown id or route |
| 500 | `INTERNAL_ERROR` | Anything unexpected |
| 503 | `DB_UNAVAILABLE` | Database unreachable |
| 503 | `NOT_CONFIGURED` | `INTERNAL_API_TOKEN` not set |

**ML engine errors** are FastAPI's: 422 `{ "detail": [...] }` for invalid
bodies, `{ "detail": "<message>" }` otherwise.

**CORS:** both services accept browser requests only from `CORS_ORIGINS`
(default `http://localhost:5173,http://127.0.0.1:5173`).

## Node API: `http://localhost:3001`

Without a database, the read routes return built-in mock data
(`MOCK_HOSPITALS`, `MOCK_AMBULANCE` in `simEngine.js`); the write routes
answer 500.

### System

| Method and path | Response |
|---|---|
| `GET /` | `{ status, service, db_connected, timestamp }` |
| `GET /health` | `{ status: "ok", uptime, db_connected }` (200 even without a DB: the API then serves mock data) |

### Hospitals

| Method and path | Body | Responses | Broadcast |
|---|---|---|---|
| `GET /api/hospitals` | | 200: array of active hospitals (mock list without a DB) | |
| `GET /api/hospitals/:id` | | 200: one hospital; 404 `{ error: "Hospital not found" }` | |
| `PUT /api/hospitals/:id/resources` | `{ avail_icu_beds, avail_gen_beds, avail_ventilators }` (integers ≥ 0), `current_load_pct` (0 to 100), all required | 200: updated row; 400 invalid body; 404 unknown id | `hospital:status_update` |
| `PUT /api/hospitals/:id/specialists` | any | 200 `{ message }`. **Stub:** stores nothing. | |

### Patients

| Method and path | Body | Responses | Broadcast |
|---|---|---|---|
| `POST /api/patients` | `chief_complaint` (required, 1 to 500 chars); optional `age` (integer 0 to 120), `sex` (`male`, `female`, `unknown`), `ambulance_id` (UUID or null), `mechanism_of_injury` | 201: new row with a generated `session_code`; 400 invalid body | |
| `POST /api/patients/:id/vitals` | `heart_rate` (0 to 300), `systolic_bp` (0 to 300), `diastolic_bp` (0 to 250), `spo2` (0 to 100), `respiratory_rate` (0 to 100), `temperature` (20 to 45), `gcs_score` (integer 3 to 15), all required; `source` optional | 201: inserted row; 400 invalid body | `vitals:update` |
| `POST /api/patients/:id/route` | any | 200 `{ message }`. **Stub:** does not call the ML engine. | |

### Ambulances

| Method and path | Body | Responses | Broadcast |
|---|---|---|---|
| `GET /api/ambulances` | | 200: array (mock ambulance without a DB) | |
| `PUT /api/ambulances/:id/location` | `{ lat, lng }`: numbers, lat −90 to 90, lng −180 to 180 | 200: updated row; 400 invalid body | `ambulance:location_broadcast` |

### Simulation and internal

| Method and path | Body | Responses |
|---|---|---|
| `POST /api/sim/01/start` | | 200; starts the scripted Sim_01 timeline ([EVENTS.md](EVENTS.md#sim_01-timeline)). A second start while it runs is ignored. |
| `POST /api/sim/01/stop` | | 200; cancels every pending Sim_01 event |
| `POST /api/internal/broadcast` | Header `X-Internal-Token: <INTERNAL_API_TOKEN>`; body `{ event, payload }` where `event` is one of `routing:decision`, `roadblock:added`, `mce:triggered`, `message` and `payload` is an object | 200 `{ success, relayed }`; 400 malformed body or event not allowed; 401 missing or wrong token; 503 token not configured. Used only by the ML engine. |

## ML engine: `http://localhost:8000`

APEX is trained on **synthetic** data; see [ARCHITECTURE.md](ARCHITECTURE.md#the-four-engines-what-is-implemented).

| Method and path | Body | Response |
|---|---|---|
| `GET /health` | | 200 `{ status: "ok", models_loaded: true }`; 503 `{ status: "degraded", models_loaded: false }` until APEX is trained |
| `POST /ml/predict` | `PatientVitals`: `patient_id`, `heart_rate`, `systolic_bp`, `diastolic_bp`, `spo2`, `respiratory_rate`, `temperature`, `gcs_score`, `age`, `sex`, `chief_complaint`, `mechanism_of_injury` (all required) | 200 `{ needs_icu, needs_ventilator, specialist_required, predicted_severity (1 to 5), survivability_score (0 to 1), shap_values }`; 422 invalid; 503 models not trained |
| `POST /ml/route` | `RouteRequest`: `patient_id`, `patient_lat`, `patient_lng`, `age?`, `apex_output` (fields of the `/ml/predict` response), `hospitals_list` (array of `Hospital`) | 200 `{ status, recommended_hospital: { hospital_id, hospital_name, transit_time_min, score, breakdown }, all_scored }` or `{ status: "failed", reason }`. Broadcasts `routing:decision`. |
| `POST /ml/mce-route` | `{ "req": { event_id, patients: [MCEPatient] }, "global_hospitals": [Hospital] }`; an `MCEPatient` is a `RouteRequest` without `hospitals_list` | 200 `{ status, assignments: [{ patient_id, hospital_id, hospital_name, transit_min }] }` or `{ status: "failed", reason }`. Broadcasts `mce:triggered`. |
| `POST /api/dispatch` | `{ vitals: { heart_rate? (0 to 300), systolic_bp? (0 to 300), spo2? (0 to 100), respiratory_rate? (0 to 100), gcs? (3 to 15) }, lat, lng, scene_severity? }`; omitted vitals get defaults; 422 if out of range | 200 `{ status, routed_to, hospital_id, transit_min }`. Runs APEX, fetches hospitals from the Node API, routes with NEXUS, broadcasts `message`. With `scene_severity: "SEVERE"` only trauma centres are considered. Errors are returned as 200 `{ status: "error", message }`. |
| `POST /api/analyze-scene` | multipart form, field `image` | 200 `{ scene_severity, confidence, message }`. **Mock:** decided by file name (`crash`, `severe`, `minor`) and size, not by looking at the image; `confidence` is random. |
| `POST /api/roadblock` | `{ lat, lng, radius_km = 2.0 }` with 0 < `radius_km` ≤ 50 | 200; adds +15 min to routes whose midpoint is inside the circle. Broadcasts `roadblock:added`. |
| `POST /api/clear-roadblocks` | | 200 `{ status: "success" }` |

`Hospital` fields: `id`, `name`, `lat`, `lng`, `avail_icu_beds`,
`avail_gen_beds`, `avail_ventilators`, `current_load_pct`,
`has_trauma_centre`, `has_neurosurgery`, `has_cardiac_surgery`,
`has_cath_lab`, `has_burn_unit`, `has_paediatrics` (all required).

## Known mismatches with the frontend

- The hospital Resources page's equipment toggles (`has_trauma_centre`,
  `has_cath_lab`, …) are not part of `PUT /api/hospitals/:id/resources`, so
  they change only the screen.
- `pages/Monitor.jsx` (not routed) still targets `localhost:8000` and a
  `/ws/dispatch` WebSocket that no longer exists.
