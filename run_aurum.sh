#!/usr/bin/env bash
# Linux/macOS counterpart of run_aurum.bat: Postgres in Docker, the other three
# services as local processes. Ctrl+C stops them all.
# For everything in Docker instead, use: docker compose up --build
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f .env ]; then
  echo "Missing .env - run: cp .env.example .env  (then fill in the placeholders)"
  exit 1
fi

cleanup() {
  trap - EXIT INT TERM
  echo
  echo "Stopping AURUM services..."
  # Signal the whole process group so npm/node/uvicorn children stop too
  kill 0 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "1. Starting PostgreSQL database (Docker, db service only)..."
docker compose up -d --wait db

echo "2. Starting Node.js API hub (port 3001)..."
(cd backend/api && npm start) &

echo "3. Starting Python ML engine (port 8000)..."
if [ ! -f backend/ml_engine/models/apex_icu.pkl ]; then
  echo "   APEX models not found - generating synthetic data and training (a few seconds)..."
  (cd backend/ml_engine && python generate_training_data.py && python train_apex.py)
fi
(cd backend/ml_engine && uvicorn main:app --reload --host 0.0.0.0 --port 8000) &

echo "4. Starting React frontend (Vite)..."
(cd frontend && npm run dev) &

echo "AURUM is starting. Frontend: http://localhost:5173  (Ctrl+C to stop)"
wait
