# Campus360 Architecture

```mermaid
flowchart TD
    Client["Frontend / API Consumer (HTTP + Bearer JWT)"] --> API["FastAPI Application (app/main.py)"]

    subgraph Routers["API Routers (app/routers)"]
        RAuth["auth & admin"]
        RServices["services & documents"]
        RAssist["assistant"]
        RNav["navigation"]
        RAcad["academics (timetable, attendance, notices, notifications, assignments)"]
    end

    API --> Routers

    RAuth --> DB["SQLite (native) / PostgreSQL (Docker) via SQLAlchemy"]
    RServices --> DB
    RAcad --> DB

    RServices --> Ingest["Chunking & Ingestion (app/services/ingestion.py)"]
    Ingest --> Embed["fastembed (BAAI/bge-small-en-v1.5, 384-d)"]
    Ingest --> FAISS["FAISS IndexFlatIP (backend/data/faiss.index)"]

    RAssist --> Retrieval["Hybrid Retrieval: FAISS + BM25 -> RRF (k=60)"]
    Retrieval --> Embed
    Retrieval --> FAISS
    Retrieval --> DB
    Retrieval --> Rerank["fastembed CrossEncoder (Xenova/ms-marco-MiniLM-L-6-v2)"]
    Rerank --> Gen["Answer Generation (app/services/generation.py)"]
    Gen -->|"GEMINI_API_KEY / GROQ_API_KEY set"| LLM["Gemini 2.0 Flash / Groq Llama-3.1-8B"]
    Gen -->|"No API key (offline default)"| Fallback["Extractive Fallback + Citations"]

    RNav --> NavEngine["Dijkstra Router (heapq) + Turn-by-Turn Engine"]
    NavEngine --> Graph["Campus Graph JSON (data/seed/campus_graph.json)"]
```

## Components

- **FastAPI Application & Routers (`backend/app/main.py`, `backend/app/routers/`)**: Exposes REST endpoints protected by JWT authentication (`PyJWT` + `bcrypt`) and role-based access control (`student`, `faculty`, `management`, `admin`), with `slowapi` rate limiting on login and assistant queries.
- **Relational Store (`SQLAlchemy` on SQLite or PostgreSQL)**: Persists users, audit logs, offices, services, documents, document chunks, courses, timetable entries, attendance records, notices, notice read receipts, notifications, and assignments. Native mode defaults to SQLite (`campus360.db`); Docker Compose provisions PostgreSQL (`pgvector/pgvector:pg16`).
- **Vector Store & Hybrid Retrieval (`app/services/faiss_store.py`, `app/services/retrieval.py`)**: Chunks circulars and PDFs into overlapping segments, embeds them locally with `fastembed` (`BAAI/bge-small-en-v1.5`), indexes normalized vectors in a local FAISS `IndexFlatIP` (`backend/data/faiss.index` + `faiss_mapping.json`), fuses dense FAISS hits with `rank_bm25` sparse scores via Reciprocal Rank Fusion (`k=60`), and reranks top candidates using `Xenova/ms-marco-MiniLM-L-6-v2`.
- **Grounded Generation (`app/services/generation.py`)**: Enforces score-threshold abstention (`RAG_ABSTAIN_THRESHOLD`, default `-4.0`), calls Gemini (`gemini-2.0-flash`) or Groq (`llama-3.1-8b-instant`) when an API key is configured, and falls back deterministically to extractive citation-backed answers offline. Also matches campus services to attach office details and `navigate_to` IDs.
- **Indoor Navigation Engine (`app/services/navigation.py`, `data/seed/campus_graph.json`)**: Loads the 2-building (`Admin Block`, `Academic Block`), 36-node, 41-edge graph with 13 QR anchor codes (6 corridor junctions) and computes shortest paths via `heapq` Dijkstra, filtering out non-accessible (`stairs`) edges when `accessible=true` and merging consecutive same-floor corridor segments into student-friendly instructions.
- **Academics & Notifications (`app/services/academics.py`, `app/routers/academics.py`)**: Manages `CSE-3A` timetables, 60-student bulk attendance marking in single transactions, 75% attendance alerts (`classes_needed_to_75` and `safe_to_skip`), targeted notices with read receipts, assignments, and polling-based notifications for timetable changes, low attendance, and emergency notices.
