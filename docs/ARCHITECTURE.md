# Campus360 Architecture

## System Overview

```mermaid
flowchart LR
  FE["Frontend (React + TS + Vite + Tailwind + i18next)"] -->|REST + JWT| API["FastAPI Backend"]
  API --> AUTH["Core: JWT + bcrypt + RBAC"]
  API --> NAV["Navigation Service (Graph / Accessible Routing)"]
  API --> RAG["AI Assistant (Grounded RAG + Citations)"]
  API --> OPS["Academic Ops (Attendance, Timetable, Notices)"]
  RAG --> DB[("PostgreSQL 16 + pgvector")]
  NAV --> DB
  OPS --> DB
  AUTH --> DB
```

## Module Map (`backend/app/`)
- `core/`: `config.py` (env settings), `db.py` (SQLAlchemy engine + healthcheck), future JWT/RBAC dependencies.
- `models/`: SQLAlchemy ORM models (users, buildings/nodes/edges, documents/chunks, attendance, timetable, notices, audit logs).
- `schemas/`: Pydantic request/response contracts matching `docs/API_CONTRACT.md`.
- `services/`: Business logic (graph shortest-path routing, RAG retrieval & citation grounding, academic operations).
- `routers/`: FastAPI route handlers (`auth`, `services`, `documents`, `assistant`, `navigation`, `attendance`, `timetable`, `notices`, `notifications`, `admin`).

## Batch Roadmap (B0–B7)
| Batch | Scope | Requirements | Mentor Connect |
|---|---|---|---|
| **B0** | Monorepo, Docker Compose, `/health`, API contract, Architecture | NFR | MC-1 (Fri 22:00) |
| **B1** | Auth, JWT + bcrypt, RBAC (`student`, `faculty`, `management`, `admin`), audit logs | R4 | MC-1 / MC-3 |
| **B2** | Indoor navigation graph, QR anchor lookup, accessible routing | R1 | MC-2 (Sat 11:00) |
| **B3** | Document ingestion, pgvector embeddings, grounded AI assistant + citations | R2 | MC-2 (Sat 11:00) |
| **B4** | Signature flow integration (AI -> cited answer -> navigate_to office) | R1, R2 | MC-2 (Sat 11:00) |
| **B5** | Attendance, timetable, notices, and notifications | R3 | MC-3 (Sat 21:00) |
| **B6** | Multilingual (Telugu/Hindi) + accessibility + frontend integration | R5 | MC-4 (Sun 11:00) |
| **B7** | End-to-end tests, performance tuning, one-command setup polish | NFR | MC-4 (Sun 11:00) |
