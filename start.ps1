$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RepoRoot "backend"
$VenvDir = Join-Path $BackendDir ".venv"
$PythonExe = Join-Path $VenvDir "Scripts\python.exe"
$PipExe = Join-Path $VenvDir "Scripts\pip.exe"

if (-not (Test-Path $PythonExe)) {
    Write-Host "Creating virtual environment in backend\.venv..."
    python -m venv $VenvDir
}

Write-Host "Installing dependencies from backend\requirements.txt..."
& $PipExe install -q -r (Join-Path $BackendDir "requirements.txt")

if (-not $env:DATABASE_URL) {
    $env:DATABASE_URL = "sqlite:///./campus360.db"
}
if (-not $env:SEED_DEMO_DATA) {
    $env:SEED_DEMO_DATA = "true"
}

Push-Location $BackendDir
try {
    Write-Host "Seeding database and FAISS index idempotently..."
    & $PythonExe -c @"
from app.core.db import SessionLocal, init_db
from app.services.faiss_store import faiss_store
from app.services.ingestion import ingest_all_documents
from app.services.seed import seed_demo_users
from app.services.seed_academics import seed_academics_data
from app.services.seed_campus import seed_campus_data

init_db()
db = SessionLocal()
try:
    seed_demo_users(db)
    seed_campus_data(db)
    seed_academics_data(db)
    faiss_store.load_or_rebuild(db)
    ingest_all_documents(db)
finally:
    db.close()
print('Seed complete.')
"@

    Write-Host "Starting Campus360 API on http://localhost:8000 ..."
    & $PythonExe -m uvicorn app.main:app --host 0.0.0.0 --port 8000
}
finally {
    Pop-Location
}
