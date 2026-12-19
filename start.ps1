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
print('Seed complete.')
"@

    if (-not $env:JWT_SECRET) {
        $env:JWT_SECRET = [Convert]::ToBase64String((1..48 | ForEach-Object { Get-Random -Maximum 256 }))
        Write-Host "Generated a dev JWT_SECRET for this session (set JWT_SECRET in .env for stable sessions)."
    }
    Write-Host "Starting Campus360 API on http://localhost:8000 ..."
    Start-Process -FilePath $PythonExe -ArgumentList "-m","uvicorn","app.main:app","--host","0.0.0.0","--port","8000" -WorkingDirectory $BackendDir
    $FrontendDir = Join-Path $RepoRoot "frontend"
    Push-Location $FrontendDir
    try {
        if (-not (Test-Path "node_modules")) { npm install }
        Write-Host "Starting Campus360 frontend on http://localhost:5173 (Ctrl+C stops frontend; close backend window to stop API) ..."
        npm run dev
    } finally { Pop-Location }
}
finally {
    Pop-Location
}
