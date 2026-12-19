# Campus360 (Team SPARTANS — HWA26-W5G2)

Campus360 is a smart campus platform: React + TypeScript frontend (`frontend/`) and FastAPI backend (`backend/`, SQLAlchemy, FAISS, `fastembed`) covering Student, Faculty, Management/Admin, Smart Document & Service Finder, AI Assistant, Indoor Navigation, Attendance/Academics, and Events/Circulars/Emergency domains.

## Architecture Summary

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full Mermaid diagram and component breakdown:
- **Hybrid RAG Assistant**: `fastembed` (`BAAI/bge-small-en-v1.5`) + local FAISS `IndexFlatIP` + `rank_bm25` fused with RRF (`k=60`), reranked by `Xenova/ms-marco-MiniLM-L-6-v2`, with confidence-threshold abstention and Gemini/Groq or offline extractive fallback.
- **Indoor Navigation**: `heapq` Dijkstra shortest-path routing across a 2-building (`Admin Block`, `Academic Block`), 36-node, 41-edge campus graph with 13 QR starting points (6 corridor junctions) and accessible (lift/ramp) routing.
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

Then start the frontend in a second terminal:
```bash
cd frontend
npm install
npm run dev
```
Open http://localhost:5173 and log in with a demo account below.

## Windows run (from extracted ZIP)
1. Extract the ZIP to e.g. `C:\Campus360` (avoid OneDrive-synced folders if possible).
2. Install Python 3.10+ and Node.js 20+.
3. Terminal 1 (backend): `cd C:\Campus360` then `.\start.ps1` — creates `backend\.venv`, installs deps, seeds SQLite demo data, serves http://localhost:8000 (first run downloads embedding models; needs internet once).
4. Terminal 2 (frontend): `cd C:\Campus360\frontend`, `npm install`, `npm run dev`.
5. Open http://localhost:5173. No `.env` edit is required for the demo (defaults: SQLite + seed data + offline extractive AI). Optional: copy `.env.example` to `.env` and set `GEMINI_API_KEY`/`GROQ_API_KEY` for generative answers.
6. Tests: backend `cd backend; .venv\Scripts\python -m pytest -q`; frontend `cd frontend; npm run build`.

## Quick Start (Docker Compose)
1. Copy environment template:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL and the backend:
   ```bash
   docker compose up --build -d
   ```
3. Verify health:
   ```bash
   curl http://localhost:8000/health
   ```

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
| **R1** Indoor Navigation | 2 buildings, 36 nodes, 41 edges, 13 QR points (6 corridor junctions), `heapq` Dijkstra, `accessible=true` lift/ramp filter, turn-by-turn steps | Complete (Backend) |
| **R2** Hybrid RAG Assistant | PDF/circular chunking, `fastembed` + FAISS + BM25 RRF, CrossEncoder rerank, citations, abstention, service `navigate_to` | Complete (Backend) |
| **R3** Academics & Notices | Mon–Sat timetable + change notifications, 60-student bulk attendance + 75% math/alerts, notices + read receipts, emergency alerts, assignments | Complete (Backend) |
| **R4** Auth & Admin | JWT auth, 4-role RBAC (`student`, `faculty`, `management`, `admin`), rate limiting, audit logs, admin stats/users | Complete (Backend) |
| **R5** Frontend / Multilingual | React UI, English/Telugu/Hindi i18n, TTS, 360px responsive, onboarding | Complete (frontend in `frontend/`) |
| **NFR** Quality & Hardening | >=60% test coverage, offline E2E signature flow test, p95 perf benchmarks, one-command start scripts, hygiene & docs | Complete |

## Known Limits
- **Synthetic Data Only**: Offices, services, circulars, students, timetables, and attendance history are synthetic seed data.
- **Local FAISS Index**: Vector search uses a file-backed FAISS `IndexFlatIP` (`backend/data/faiss.index`) rather than `pgvector` SQL queries.
- **Offline Extractive Fallback**: Without `GEMINI_API_KEY`, `GROQ_API_KEY`, or `LLM_API_KEY`, `/api/assistant/ask` uses deterministic extractive sentence synthesis with citations rather than a generative LLM.
- **Google Maps Credentials & Coordinates**: Real campus GPS coordinates and Google Maps API keys are not committed or fabricated; outdoor tiles and live walking directions activate once you configure the environment variables below and enter verified coordinates.

## Google Maps Outdoor & Hybrid Navigation Setup

CAMPUS360 integrates the official Google Maps Platform (**Maps JavaScript API**, **Routes API v2**, **Places API (New)**, and **Geocoding API**) alongside the existing indoor Dijkstra graph (`data/seed/campus_graph.json`) for hybrid navigation:

`College Gate / Current GPS -> Google Maps Outdoor Walking Route -> Building Entrance -> CAMPUS360 Indoor Floor Plan -> Exact Room / Lab / Office`

See [docs/GOOGLE_MAPS_INTEGRATION.md](docs/GOOGLE_MAPS_INTEGRATION.md) for hybrid architecture, Cloud API activation, key restrictions, and endpoint documentation, and [OUTDOOR_NAVIGATION_VERIFICATION.md](OUTDOOR_NAVIGATION_VERIFICATION.md) for the live turn-by-turn outdoor navigation verification report and physical-device HTTPS GPS testing guide.

### 1. Required Google Cloud APIs & Billing
1. Create or select a Google Cloud project and **enable billing** (required by Google Maps Platform).
2. Enable these four APIs:
   - **Maps JavaScript API** (browser interactive map, markers, Satellite/Standard views)
   - **Routes API** (backend outdoor walking routes & alternatives)
   - **Places API (New)** (optional external place search biased around campus)
   - **Geocoding API** (address <-> coordinate lookup for management location setup)
3. Create **two separate restricted API keys**:
   - **Browser key** (`VITE_GOOGLE_MAPS_BROWSER_API_KEY` / `GOOGLE_MAPS_BROWSER_API_KEY`): restrict by **HTTP referrers** (e.g., `http://localhost:5173/*`, your production domain) and API restriction **Maps JavaScript API** only.
   - **Server key** (`GOOGLE_MAPS_SERVER_API_KEY`): keep strictly backend-only (never placed in `frontend/` or `VITE_*`), restrict by **server IP** and API restrictions **Routes API**, **Places API (New)**, and **Geocoding API**.

### 2. Environment Variables
Copy `.env.example` (root) and `frontend/.env.example` to `.env` and fill in:
- **Frontend (`frontend/.env`):** `VITE_GOOGLE_MAPS_BROWSER_API_KEY=`, optional `VITE_GOOGLE_MAPS_MAP_ID=`
- **Backend (`.env` / environment):** `GOOGLE_MAPS_SERVER_API_KEY=`, optional `GOOGLE_MAPS_BROWSER_API_KEY=`, optional `CAMPUS_CENTER_LAT=`, `CAMPUS_CENTER_LNG=`, `CAMPUS_BOUNDARY_JSON=`

### 3. Entering Real Campus Coordinates
No building coordinates are fabricated. Sign in as `management` or `admin`, open **Campus Map** -> **Manage Locations**, and add verified latitude/longitude for **Main Gate**, **Admin Block**, **Academic Block**, and other campus landmarks (or use the Geocoding Lookup helper once `GOOGLE_MAPS_SERVER_API_KEY` is configured).

### 4. Visitor Access
Unauthenticated visitors can open `/visitor/navigation` (linked from `/login`) to search public facilities and navigate from the Main Gate to public campus destinations without accessing restricted areas or admin endpoints.

## Real QR-Based AI Certificate Verification System (Demo & Live Modes)

CAMPUS360 includes an explainable, QR-first **AI Certificate Verification System** inside both the Student Portal (**My Certificates**, `/student/certificates`) and Faculty Portal (**AI Certificate Verification**, `/faculty/certificates`).

- **QR Extraction & OCR Pipeline:** Renders PDF pages via `pypdfium2` and decodes printed QR codes using OpenCV `QRCodeDetector` (with optional `pyzbar` auto-detection when native `libzbar` is installed). Extracts selectable text with `pypdf`, and calls the optional Gemini API (`GEMINI_API_KEY`) strictly for sparse-field extraction or neutral mismatch phrasing — **never** to decide authenticity independently.
- **4-Outcome Deterministic Decision Engine:**
  - `VERIFIED`: `OFFICIALLY VERIFIED — Certificate details match the issuer's records.` (only when a trusted official source confirms the record AND critical normalized fields match).
  - `SUSPECTED_FRAUD`: `WARNING — Certificate information does not match official issuer records. Suspected fraudulent or altered certificate. Faculty investigation required.` (only on confirmed record mismatch or explicit revoked/invalid response — never from an unreachable URL, missing QR, or AI guess).
  - `MANUAL_REVIEW`: `MANUAL REVIEW REQUIRED — Official authenticity could not be established automatically.` (no QR/URL, login/CAPTCHA wall, unreachable site, untrusted domain, or inconclusive evidence).
  - `PENDING`: `PENDING VERIFICATION — Analysis has not finished.`
- **Backend Modules:** `app/services/qr_extraction.py`, `app/services/certificate_ocr.py`, `app/services/issuer_verification.py`, `app/services/certificate_comparison.py`, and `app/services/verification_engine.py`.
- **Issuer Adapters:** `live` mode uses an HTTPS-only SSRF-safe `GenericPublicWebIssuerAdapter` (validating every redirect hop, rejecting HTTP/localhost/private IPs/credentials, detecting login/CAPTCHA) plus `register_issuer_adapter()` for institution-specific API integrations. `CERTIFICATE_VERIFICATION_MODE=mock` (default) uses a separate `MockIssuerAdapter` labeled **`DEMO MODE — SIMULATED ISSUER DATA`**.
- **Seeded QR Demo PDFs:** 7 synthetic issuers (`.example` domains — zero real institutions impersonated) and 16 synthetic PDFs with **real scannable QR codes** covering valid QR + match (`VERIFIED`), valid QR + name mismatch (`SUSPECTED_FRAUD`), revoked (`SUSPECTED_FRAUD`), missing QR (`MANUAL_REVIEW`), CAPTCHA/login (`MANUAL_REVIEW`), unreachable URL (`MANUAL_REVIEW`), and 1 `PENDING` cert for live batch verification.
- **Key Endpoints:**
  - Student: `POST /api/certificates/upload`, `GET /api/certificates/my`, `GET /api/certificates/{id}/verification`, `POST /api/certificates/{id}/resubmit`, `GET /api/certificates/{id}/file`, `DELETE /api/certificates/{id}`
  - Faculty/Admin: `GET /api/faculty/certificates`, `GET /api/faculty/certificates/{id}/verification`, `GET /api/faculty/certificates/statistics`, `POST /api/faculty/certificates/{id}/verify`, `POST /api/faculty/certificates/batch-verify`, `POST /api/faculty/certificates/{id}/approve`, `POST /api/faculty/certificates/{id}/reject`, `POST /api/faculty/certificates/{id}/request-information`, `POST /api/faculty/certificates/{id}/manual-review`, `GET /api/faculty/certificates/{id}/audit`, `POST /api/admin/certificates/reset-demo`
- **Security:** Strict PDF/JPG/PNG magic-byte checks, 10 MB cap, SHA-256 duplicate prevention, private authenticated previews (`X-Content-Type-Options: nosniff`), path-traversal protection, HTTPS redirect-hop SSRF guards, rate limiting, and audit logs.
