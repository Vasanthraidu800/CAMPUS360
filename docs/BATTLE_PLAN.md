# Campus360 — 48-Hour Battle Plan
Team SPARTANS · HWA26-W5G2 · Team 18 · Seat 18 · Hall 2.1
HackWithAditya 2026, 18–20 Dec. Written Fri 18 Dec ~19:30 IST.

## Verdict
Scope is wide, not deep. Every requirement is checklist-shaped engineering,
no research problem. 6 locked-in people + AI tooling can clear all 42 points
IF we build to the Phase-2 "Done when" checks and cut everything else.
The enemy is integration debt and polish creep, not difficulty.

## The graded target (42 pts) — build ONLY this
- R1 Navigation + indoor routing — 10 pts — checked MC-2 (Sat 11 AM)
- R2 AI assistant grounded on official docs — 9 pts — checked MC-2
- R3 Timetable, attendance alerts, notices — 7 pts — checked MC-3 (Sat 9 PM)
- R4 Role-based access + record protection — 7 pts — checked MC-3
- R5 Telugu/Hindi + accessible web app — 5 pts — checked MC-4 (Sun 11 AM)
- NFR Performance, tests, one-command setup — 4 pts — checked MC-4

Mentor connects: MC-1 Fri 10 PM (understanding/design/plan),
MC-2 Sat 11 AM (R1+R2), MC-3 Sat 9 PM (R3+R4, R1/R2 complete),
MC-4 Sun 11 AM (final demo). Submission Sun 4:00–4:55 PM.
Rule: at least one commit per member before EACH mentor connect.

## Architecture — deliberately boring
- Frontend: React + TypeScript + Vite + Tailwind. i18next from hour 0.
- Backend: FastAPI + SQLAlchemy. PostgreSQL via Docker Compose;
  SQLite fallback via env var so any laptop runs it offline.
- Auth: JWT + bcrypt. Roles: student, faculty, management, admin (FOUR —
  the pitch says three portals; the requirements demand admin too).
- AI: FULL hybrid RAG, no lowballing. Ingestion pipeline (upload PDF/TXT/MD
  → parse → heading-aware chunking ~500 tokens/80 overlap → metadata:
  title, source, date, category, office) → local sentence-transformers
  embeddings (all-MiniLM-L6-v2) stored in PostgreSQL + pgvector (HNSW index)
  → hybrid retrieval: dense cosine + BM25 sparse, fused with Reciprocal
  Rank Fusion → cross-encoder rerank (ms-marco-MiniLM) top-20 → top-5 →
  Gemini/Groq grounded generation ONLY from retrieved chunks, inline
  citations (doc + date), structured output (answer, citations, confidence,
  office redirect, navigate target). Calibrated abstention threshold:
  below it, "I don't know" + office redirect, never a guess. Admin can
  upload a new notice live, watch it chunk/embed/index, and ask about it
  seconds later — that's the demo moment. Eval harness: 30-question set
  measuring recall@5, answer correctness, citation accuracy, latency.
  Offline fallback only as insurance: BM25 + extractive answer if the
  LLM API is unreachable. Download/cache both models NOW, before venue
  Wi-Fi becomes the bottleneck; bake them into the Docker image/volume.
- Navigation: hand-built graph JSON (2 buildings: rooms, corridors, stairs,
  lifts, ramps) + Dijkstra. Accessible mode = drop stair edges.
  SVG floor schematics drawn by us. No MapLibre tiles (offline risk).
  QR codes encode `?start=<node_id>` URLs for 5 corridor points.
- Notifications: in-app polling/SSE (5 s), NOT Firebase FCM. Requirement
  says "notification within 1 minute" — in-app satisfies it, FCM is setup hell.
- One command: `docker compose up`. Tests: pytest + coverage, 1 Playwright e2e.

## Cut list (roadmap slide only, do not build)
3D campus, AI notes assistant, complaints, lost-and-found, real college
data integration, FCM push, MapLibre tiles. Synthetic data only
(rules: no real personal data).

## Team split (6 parallel lanes, contract first)
1. Frontend lead — app shell, routing, design system, i18n scaffolding (R5 base)
2. Frontend — navigation UI, SVG floor maps, QR start flow (R1 UI)
3. Backend — auth, roles, validation, rate limit, audit log (R4)
4. Backend/AI — RAG pipeline, doc seeding, 30-Q test harness (R2)
5. Backend — timetable, attendance, notices + read receipts (R3) + graph/routing API (R1 logic)
6. Integrator/QA — seed data, Docker, tests, README, demo video, pitch, commit police

First 45 min together: freeze API contract (endpoints + response shapes),
DB schema, seed-data formats, branch rules. Then split. Nobody waits on
anybody: frontend builds against mock JSON matching the contract.

## Timeline
### Fri night → MC-1 (10 PM): plan points
- Repo + monorepo scaffold, docker compose skeleton, CI-less but runnable
- Architecture one-pager, task board mapped to R1–R5/NFR, this plan
- Seed data drafted: 20+ docs, 2-building graph, users, timetable, notices
- Auth skeleton + frontend shell with language switch
- EVERY member commits something real before 10 PM

### Fri night → MC-2 (Sat 11 AM): R1 + R2 (19 pts)
- Graph routing API (<1 s), accessible route, turn-by-turn steps
- SVG floor maps, QR start points (generate + print/show 5 QRs)
- RAG: ingest 20 docs, citations with doc+date, "I don't know" path,
  out-of-scope redirect to office with contact
- 30-question test set + report (target ≥85% correct, rest IDK)
- Sleep in rotation: 2 down at a time, never all 6

### Sat → MC-3 (9 PM): R3 + R4 (14 pts), R1/R2 frozen
- Personal timetable, class-change notification <1 min (polling)
- Attendance <75% alert, faculty bulk-mark 60 students <2 min
- Notices by role (HOD/faculty/admin) with % read receipts
- 403 on wrong role, 429 rate limit, hashed passwords, .env secrets,
  audit log viewable by admin
- Demo rehearsal #1 Sat evening

### Sat night → MC-4 (Sun 11 AM): R5 + NFR (9 pts) + submission
- Full EN/TE/HI pass (no hard-coded English), TTS te-IN/hi-IN on key alert
- 360 px layout, Lighthouse a11y ≥90, onboarding ≤5 steps, replayable
- Perf script (route <1 s, assistant <5 s), coverage ≥60%, e2e test
- README, architecture diagram, 3-min demo video, tag `phase2-final`
- FEATURE FREEZE Sun 8 AM. After that: bugs, rehearsal, submission only.

## Demo script (3 min, matches requirement "Show in demo" lines)
1. Scan corridor QR → route to lab on another floor → flip accessible route
2. Ask exam-date + fee-deadline questions → citations → show 30-Q report
3. Change a class → notification lands → publish notice → attendance alert
4. Login as student vs admin → 403 → trigger 429 → audit log entry
5. Switch to Telugu → main flow speaks → phone-width view → onboarding replay
6. Run perf script + test suite live; `docker compose up` from clean state

## Risks and counters
- Venue Wi-Fi dies → everything runs local; LLM has offline extractive mode;
  hotspot backup; no tile servers, no model downloads at venue.
- i18n retrofitted late = death → dictionary from the first component.
- One hero laptop holds the only working copy → push every 1–2 hours,
  second laptop pulls and runs it before each mentor connect.
- AI hallucinates in demo → retrieval threshold; below it, "I don't know"
  + office redirect. Rehearse only tested questions.
- Scope creep from the pitch doc → Phase-2 sheet is the contract; pitch
  extras are roadmap slides.
