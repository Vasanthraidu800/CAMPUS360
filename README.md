# Campus360 (Team SPARTANS — HWA26-W5G2)

Smart campus assistant, indoor navigation, and academic operations platform.

## Prerequisites
- Docker & Docker Compose (for PostgreSQL + pgvector)
- Python 3.10+
- Node 20+ (for frontend)

## Quick Start (Docker Compose)
1. Copy environment template:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL + pgvector and the backend:
   ```bash
   docker compose up --build -d
   ```
3. Verify health:
   ```bash
   curl http://localhost:8000/health
   ```

## Local Backend Development (without Docker)
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

## Running Tests
```bash
cd backend
pytest -q
```
