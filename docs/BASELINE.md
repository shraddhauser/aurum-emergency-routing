# Baseline: how the app ran before the revamp

Recorded on 2026-12-01 from the team snapshot (`AURUM-master`, latest commit
by ManishPatil2005), before any change in this repository. Every later phase
must keep this behaviour working.

## How it was started

- Windows only: `run_aurum.bat` ran `docker-compose up -d` (Postgres/PostGIS
  only), then opened three windows: `npm start` in `backend/api`, `uvicorn
  main:app --reload --port 8000` in `backend/ml_engine`, and `npm run dev` in
  `frontend`.
- No tests existed.

## What was observed (Linux, Node 22, Python 3.13, no database)

| Check | Result |
|---|---|
| `backend/api`: `npm install` then `node --env-file=../../.env server.js` | Starts on :3001, logs "PostgreSQL unavailable … fallback mode with mock data". |
| `GET /health`, `GET /api/hospitals`, `GET /api/hospitals/H-01` | 200; mock hospitals returned. |
| `POST /api/sim/01/start` | 200; `routing:decision` emitted, then the scripted Sim_01 events. |
| `backend/ml_engine`: `pip install -r requirements.txt` then `uvicorn main:app` | **Fails to start**: `Form data requires "python-multipart"`. Works after installing it. |
| `python generate_training_data.py && python train_apex.py` | Generates 10,000 synthetic rows and trains the three APEX models in a few seconds. |
| `POST /ml/predict` with valid vitals | 200 with `needs_icu`, `needs_ventilator`, `specialist_required`, `predicted_severity`, `survivability_score`, `shap_values`. Missing fields give 422. |
| `POST /api/dispatch` | 200 but always `{"status":"error","message":"name 'ApexOutput' is not defined"}`. |
| `GET /health` on the ML engine | 404 (no such route). |
| `frontend`: `npm install && npm run build` | Builds (chunk-size warning only). |
| `frontend`: `npm run lint` | Crashes while loading the ESLint config. |
| `GET /api/hospitals/:id` against a real DB (code review) | Query has no `$1` placeholder, so it can only fail. |

The fixes for the three bugs above are in `docs/ENGINEERING_LOG.md`
(REV-2 to REV-4).
