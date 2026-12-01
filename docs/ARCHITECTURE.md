# Architecture

AURUM is four processes: three browser apps served by one React build, a
Node.js API that doubles as the Socket.io hub, a FastAPI ML service, and
Postgres with PostGIS.

```mermaid
flowchart LR
  subgraph Browser["React + Vite (one build, three apps)"]
    H["Hospital ERC<br/>/app/hospital"]
    A["Ambulance driver<br/>/app/ambulance"]
    M["Patient monitor<br/>/app/monitor"]
  end

  subgraph Node["Node.js :3001 (backend/api)"]
    REST["Express REST API"]
    HUB(("Socket.io hub"))
    SIM["Sim_01 engine<br/>simEngine.js (scripted)"]
  end

  subgraph ML["FastAPI :8000 (backend/ml_engine)"]
    APEX["APEX<br/>XGBoost + SHAP"]
    NEXUS["NEXUS<br/>scoring + PuLP ILP"]
  end

  DB[("Postgres + PostGIS<br/>backend/db")]

  H & A & M <-- "socket events" --> HUB
  M -- "POST vitals" --> REST
  A -- "PUT location / socket" --> REST
  H -- "PUT resources" --> REST
  A -- "POST /ml/predict, /ml/route, /ml/mce-route" --> ML
  REST <--> DB
  REST --> HUB
  SIM --> HUB
  ML -- "GET /api/hospitals" --> REST
  ML -- "POST /api/internal/broadcast<br/>(X-Internal-Token)" --> HUB
```

## Walkthrough

1. The **patient monitor** posts vitals to the Node API every 3 s while a session is active. The API
   stores them in `vitals_stream` and broadcasts `vitals:update` to every app.
2. The **ambulance app** (dispatch screen) calls the ML engine: **APEX** predicts ICU,
   ventilator and specialist needs, and **NEXUS** scores the hospitals.
3. The ML engine posts the decision to the Node API's internal broadcast
   route, which relays it to all apps as `routing:decision`. For a dispatch it
   first fetches the hospital list from the Node API.
4. Hospitals update their beds through `PUT /api/hospitals/:id/resources`,
   broadcast as `hospital:status_update`.
5. The **Sim_01 engine** in Node replays a fixed heart-attack timeline over the
   same events, so the demo runs without real devices.
6. Without a database the Node API falls back to built-in mock hospitals and
   ambulances, so the apps still load.

All events are listed in [EVENTS.md](EVENTS.md), and every endpoint in
[API.md](API.md).

## The four engines: what is implemented

The hackathon design (`docs/architecture.html`) has four engines. Two are
implemented in code; two exist only as labels in the UI.

| Engine | Purpose in the design | Status | Where |
|---|---|---|---|
| **APEX** | Predict what a patient needs from their vitals | **Implemented.** Three XGBoost classifiers (ICU, ventilator, specialist) and a SHAP explainer, trained on **synthetic** rule-labelled data. `predicted_severity` and `survivability_score` are fixed formulas, not model outputs. | `ml_engine/generate_training_data.py`, `train_apex.py`, `main.py` (`/ml/predict`) |
| **NEXUS** | Choose the best hospital | **Implemented.** Single patient: hard filters (ICU bed, ventilator, specialist), then a weighted score (40% transit, 30% survivability, 20% load, 10% resources). Mass-casualty: an integer linear program in PuLP/CBC with capacity and 40%-per-hospital limits. Transit time is a **simulated** straight-line estimate (1.5 min/km, +15 min per roadblock), not road routing. | `ml_engine/nexus.py`, `main.py` (`/ml/route`, `/ml/mce-route`) |
| **ORACLE** | Forecast hospital capacity 30 minutes ahead | **Concept only.** The hospital dashboard shows an "ORACLE 30-min projection" label; there is no forecasting code. | `frontend/src/apps/hospital-erc/HospitalOverview.jsx` |
| **HELIX** | Learn from outcomes (federated learning) | **Concept only.** The analytics page is titled "HELIX"; it shows charts of static mock data. There is no learning loop. | `frontend/src/apps/hospital-erc/HospitalAnalytics.jsx` |

Other parts of the design diagram that are **not built**: voice input
(Whisper), Redis, hospital EMR webhooks, Cloud Run deployment, and
differential privacy. `/api/analyze-scene` is a **mock**: it classifies a
scene photo by its file name and size.

## Data

- **Database** (`backend/db/schema.sql`): `hospitals`, `specialists_on_duty`,
  `ambulances`, `patients`, `vitals_stream`, `routing_events`, `mce_events`.
  `seed.sql` loads 10 simulated Pune hospitals and fills their PostGIS
  `location` column.
- **PostGIS** is enabled and populated, but no runtime query uses a spatial
  function yet: NEXUS computes distances in Python.
- **Hospital dataset** (`data/pune_hospitals_corrected.csv`): a larger Pune
  hospital list used only by `scripts/plot_hospitals.py`; the app does not
  read it.
