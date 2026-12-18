# Campus360 — Realigned Master Execution (supersedes BATTLE_PLAN team split)
Fri 18 Dec 19:46 IST. Sources reconciled: actual project document (11 pp),
Phase-2 requirements (42 pts), setup checklist, friend's ChatGPT plan,
our battle plan + RAG spec.

## Source hierarchy (when docs conflict, higher wins)
1. Phase-2 Requirements — the graded contract (R1–R5 + NFR, MC schedule)
2. Project document — product vision, signature flow, feature set
3. Setup checklist — environment constraints
Conflicts resolved: TWO buildings (not one), FOUR roles incl. admin (not
three portals only), Telugu/Hindi mandatory (not roadmap), timetable
mandatory, 20+ RAG documents (not 10–15 services only — both: 15 services
AND 20 docs), 48 hours (not 24).

## Verdict on the two plans
ChatGPT plan — keep: API-contract freeze, mock-first frontend, branch
split, signature-flow priority, integration checklist, commit discipline.
ChatGPT plan — reject:
- "Backend complete in 2 hours" + 5 parallel frontend devs = integration
  explosion. MC-1 only checks understanding/design/plan; nothing needs
  to be finished by 10 PM.
- Escape-hatch language ("pgvector where available", "keyword fallback",
  "if configured") — Antigravity will take every exit and fake the rest.
- One giant 8-phase backend prompt — token burn, unverified sprawl, no
  stop gates, no proof per phase.
- Five frontend prompts with NO i18n/TTS/onboarding (R5 missing entirely),
  each inventing its own sidebar/design; shared shell assigned to
  Member 5 while others build against nothing. Merge hell guaranteed.
- Supabase/FCM/MapLibre cloud dependencies on venue Wi-Fi; SQLite
  "temporary" suggestion quietly kills pgvector.
- No seed-data content, no eval harness, no coverage/perf/docker prompts
  despite NFR being graded.
Our plan — fixed: RAG is full hybrid (see RAG_SPEC.md), no lowballing.
Our plan — changed: team model is now user + Muse (gatekeeper) driving
Antigravity for backend/core in small verified batches; teammates own
frontend design + pitch against a frozen contract.

## Operating model (proven on TetherFlow)
- Muse calls shots, writes ONE bounded Antigravity prompt at a time.
- Each batch: explicit scope, allowed files, acceptance tests, STOP and
  report. User pastes report back; Muse verifies claims; only then
  commit command + next batch. No batch starts on unverified work.
- Token-budgeted prompts; Antigravity never commits/pushes itself.
- Frontend teammates build against the frozen API contract + mock JSON;
  shared shell + i18n scaffolding lands FIRST, modules after.
- Every member commits before each Mentor Connect (rule).

## Architecture (frozen)
React+TS+Vite+Tailwind+i18next | FastAPI modular monolith |
PostgreSQL+pgvector (Docker, local — no Supabase dependency) |
sentence-transformers local embeddings + cross-encoder rerank |
Gemini/Groq generation w/ extractive offline fallback |
Graph Dijkstra + SVG floor maps (Leaflet outdoor layer only if time) |
In-app polling notifications (FCM = stretch after MC-3, never blocker) |
JWT+bcrypt, slowapi rate limit, audit log | pytest+coverage, Playwright
e2e, perf script, docker compose one-command.

## Batch sequence (backend/core lane)
- B0 Foundation: monorepo, docker compose (pgvector), FastAPI health,
  config/.env.example, API contract doc, seed-data skeleton. → MC-1 ready
- B1 Auth: users, 4 roles, JWT, bcrypt, 403 guards, audit, rate limit
- B2 Data: services/offices/documents models + seed (15 services, 20 docs)
- B3 RAG ingest: upload, chunk, embed, pgvector index, admin doc list
- B4 RAG ask: hybrid retrieval, RRF, rerank, grounded gen, citations,
  abstention, navigate_to, 30-Q eval harness → R2 done (MC-2)
- B5 Navigation: 2-building graph, Dijkstra, accessible, QR points,
  turn-by-turn → R1 done (MC-2)
- B6 Academics: timetable, class-change notify, attendance + calculators
  + bulk mark, notices + read receipts → R3/R4 done (MC-3)
- B7 Hardening: coverage ≥60%, e2e, perf script, README, architecture
  diagram, demo video support, tag phase2-final → R5/NFR (MC-4)
Frontend lane (teammates, parallel): shell+i18n → assistant/service
finder → navigation UI → student/faculty/management portals → R5 polish
(TTS, 360px, Lighthouse ≥90, onboarding) → integration checkpoints
before every MC.

## Clever-but-proven differentiators (demo moments)
1. Live-upload a notice → indexed in seconds → ask → cited answer.
2. Answer → "Navigate there" → cross-floor route, flip accessible.
3. Out-of-scope question → honest abstention + office redirect.
4. Attendance: "attend next 6" / "safe to skip 2" preventive math.
5. Wrong-role 403, rate-limit 429, audit log — live security demo.
6. Telugu switch + spoken alert on a 360px phone.
Nothing unproven, nothing that needs venue internet to survive.
