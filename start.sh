#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$REPO_ROOT/backend"
VENV_DIR="$BACKEND_DIR/.venv"

if [ ! -d "$VENV_DIR" ]; then
  echo "Creating virtual environment in backend/.venv..."
  python3 -m venv "$VENV_DIR"
fi

PYTHON_EXE="$VENV_DIR/bin/python"
PIP_EXE="$VENV_DIR/bin/pip"

echo "Installing dependencies from backend/requirements.txt..."
"$PIP_EXE" install -q -r "$BACKEND_DIR/requirements.txt"

export DATABASE_URL="${DATABASE_URL:-sqlite:///./campus360.db}"
export SEED_DEMO_DATA="${SEED_DEMO_DATA:-true}"

cd "$BACKEND_DIR"

echo "Seeding database and FAISS index idempotently..."
"$PYTHON_EXE" - <<'PY'
from app.core.db import SessionLocal, init_db
from app.services.faiss_store import faiss_store
from app.services.ingestion import ingest_all_documents
from app.services.seed import seed_demo_users
from app.services.seed_academics import seed_academics_data
from app.services.seed_campus import seed_campus_data, seed_campus_locations
from app.services.seed_certificates import seed_certificate_demo_data

init_db()
db = SessionLocal()
try:
    seed_demo_users(db)
    seed_campus_data(db)
    seed_campus_locations(db)
    seed_academics_data(db)
    seed_certificate_demo_data(db)
    faiss_store.load_or_rebuild(db)
    ingest_all_documents(db)
finally:
    db.close()
print("Seed complete.")
PY

export JWT_SECRET="${JWT_SECRET:-$(python3 -c 'import secrets;print(secrets.token_urlsafe(48))')}"
echo "Starting Campus360 API on http://localhost:8000 ..."
"$PYTHON_EXE" -m uvicorn app.main:app --host 0.0.0.0 --port 8000 &
BACKEND_PID=$!
trap 'kill $BACKEND_PID' EXIT INT TERM
cd "$REPO_ROOT/frontend"
[ -d node_modules ] || npm install
echo "Starting Campus360 frontend on http://localhost:5173 ..."
exec npm run dev
