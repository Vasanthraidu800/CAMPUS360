# Campus360 (Team SPARTANS — HWA26-W5G2)

Campus360 is a smart campus platform: React + TypeScript frontend (`frontend/`) and FastAPI backend (`backend/`, SQLAlchemy, FAISS, `fastembed`) covering Student, Faculty, Management/Admin, Smart Document & Service Finder, AI Assistant, Indoor Navigation, Attendance/Academics, and Events/Circulars/Emergency domains.

## Architecture Summary

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full Mermaid diagram and component breakdown:
- **Hybrid RAG Assistant**: `fastembed` (`BAAI/bge-small-en-v1.5`) + local FAISS `IndexFlatIP` + `rank_bm25` fused with RRF (`k=60`), reranked by `Xenova/ms-marco-MiniLM-L-6-v2`, with confidence-threshold abstention and Gemini/Groq or offline extractive fallback.
- **Indoor Navigation**: `heapq` Dijkstra shortest-path routing across a 2-building (`Admin Block`, `Academic Block`), 36-node, 41-edge campus graph with 13 QR starting points (6 at corridor junctions, see docs/qr-codes/QR_CODES.md) and accessible (lift/ramp) routing.
- **Academics & Operations**: JWT auth with 4 RBAC roles, campus services directory, Mon–Sat timetable with instant change notifications, bulk 60-student attendance marking with 75% math (`classes_needed_to_75`, `safe_to_skip`), targeted notices with read receipts, and assignments.

## Prerequisites
- Python 3.10+ (for native setup)
- Optional: Docker & Docker Compose (for PostgreSQL container)

## Quick Start (Native — Recommended)

From the repository root:

**Windows (PowerShell):**
```powershell
.\start.ps1
```

**Linux / macOS:**
```bash
chmod +x start.sh
./start.sh
```

Both scripts create `backend/.venv` if missing, install `backend/requirements.txt`, default `DATABASE_URL` to local SQLite (`sqlite:///./campus360.db`), idempotently seed demo users/services/documents/academics and the FAISS index, and start `uvicorn app.main:app --port 8000`.

Verify health:
```bash
curl http://localhost:8000/health
```

One command starts **both** backend (http://localhost:8000) and frontend (http://localhost:5173). Open http://localhost:5173 and log in with a demo account below.

## Windows run (from extracted ZIP)
1. Extract the ZIP to e.g. `C:\Campus360` (avoid OneDrive-synced folders if possible).
2. Install Python 3.10+ and Node.js 20+.
3. One command: `cd C:\Campus360` then `.\start.ps1` — creates `backend\.venv`, installs deps, seeds SQLite demo data, starts backend http://localhost:8000 **and** frontend http://localhost:5173 (first run downloads embedding models; needs internet once).
5. Open http://localhost:5173. No `.env` edit is required for the demo (defaults: SQLite + seed data + offline extractive AI). Optional: copy `.env.example` to `.env` and set `GEMINI_API_KEY`/`GROQ_API_KEY` for generative answers.
6. Tests: backend `cd backend; .venv\Scripts\python -m pytest -q`; frontend `cd frontend; npm test; npm run build`.

## Quick Start (Docker Compose)
1. Copy environment template:
   ```bash
   cp .env.example .env
   ```
2. Set a real `JWT_SECRET` in `.env` (compose refuses the old default), then start PostgreSQL + backend + frontend with one command:
   ```bash
   docker compose up --build -d
   ```
3. Open http://localhost:5173 (frontend) and verify health: `curl http://localhost:8000/health`

## Demo Seed Accounts (Synthetic)
When `SEED_DEMO_DATA=true` (default), these synthetic accounts are seeded on startup:
| Role | Email | Password |
|---|---|---|
| `student` | `student@campus360.edu` | `Student@123` |
| `faculty` | `faculty@campus360.edu` | `Faculty@123` |
| `management` | `management@campus360.edu` | `Management@123` |
| `admin` | `admin@campus360.edu` | `Admin@123` |

(Additional synthetic accounts: `student2@campus360.edu`, `student3@campus360.edu`, `faculty2@campus360.edu`, plus 58 synthetic `CSE-3A` roster students `cse3a.03@campus360.edu`–`cse3a.60@campus360.edu`.)

## Running Tests, Coverage, Eval, and Performance Checks

From `backend/` using the virtual environment:

```bash
# Run full test suite
.venv/Scripts/python -m pytest -q

# Run tests with coverage report
.venv/Scripts/python -m pytest --cov=app --cov-report=term-missing -q

# Run 30-question RAG evaluation (writes docs/EVAL_REPORT.json)
.venv/Scripts/python scripts/eval_rag.py

# Run endpoint latency benchmark (writes docs/perf.txt)
.venv/Scripts/python scripts/perf_check.py
```

*(On Linux/macOS replace `.venv/Scripts/python` with `.venv/bin/python`.)*

## Feature Status Mapped to Requirements

| Requirement | Scope | Status |
|---|---|---|
| **R1** Indoor Navigation | 2 buildings, 36 nodes, 41 edges, 13 QR points (6 corridor), `heapq` Dijkstra, `accessible=true` lift/ramp filter, turn-by-turn steps | Complete (Backend) |
| **R2** Hybrid RAG Assistant | PDF/circular chunking, `fastembed` + FAISS + BM25 RRF, CrossEncoder rerank, citations, abstention, service `navigate_to` | Complete (Backend) |
| **R3** Academics & Notices | Mon–Sat timetable + change notifications, 60-student bulk attendance + 75% math/alerts, notices + read receipts, emergency alerts, assignments | Complete (Backend) |
| **R4** Auth & Admin | JWT auth, 4-role RBAC (`student`, `faculty`, `management`, `admin`), rate limiting on login/assistant + main write endpoints (attendance, notices, timetable, assignments, documents, events, tests; 429, env `WRITE_RATE_LIMIT`), audit logs, admin stats/users | Complete (Backend) |
| **R5** Frontend / Multilingual | React UI, English/Telugu/Hindi i18n, TTS, 360px responsive, onboarding | Complete (frontend in `frontend/`) |
| **NFR** Quality & Hardening | >=60% test coverage, offline E2E signature flow test, p95 perf benchmarks, one-command start scripts, hygiene & docs | Complete |

## Known Limits
- **Synthetic Data Only**: Offices, services, circulars, students, timetables, and attendance history are synthetic seed data.
- **Local FAISS Index**: Vector search uses a file-backed FAISS `IndexFlatIP` (`backend/data/faiss.index`) rather than `pgvector` SQL queries.
- **Offline Extractive Fallback**: Without `GEMINI_API_KEY`, `GROQ_API_KEY`, or `LLM_API_KEY`, `/api/assistant/ask` uses deterministic extractive sentence synthesis with citations rather than a generative LLM.

- **Notifications**: in-app, polled every 15s (meets the <1 minute requirement); no FCM/push.
- **Accessibility evidence**: see `docs/LIGHTHOUSE.md`; one-page architecture: `docs/ARCHITECTURE_ONEPAGE.svg`; demo video script: `docs/DEMO_VIDEO_SCRIPT.md`.
