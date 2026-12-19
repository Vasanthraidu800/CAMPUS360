from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from app.core.config import settings
from app.core.db import SessionLocal, check_db_health, init_db
from app.core.rate_limit import limiter
from app.routers import academics, admin, assistant, auth, certificates, documents, navigation, notes, pdf_import, services
from app.services.faiss_store import faiss_store
from app.services.ingestion import ingest_all_documents
from app.services.seed import seed_demo_users
from app.services.seed_academics import seed_academics_data
from app.services.seed_campus import seed_campus_data, seed_campus_locations
from app.services.seed_certificates import seed_certificate_demo_data


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    if settings.seed_demo_data:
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
    yield


app = FastAPI(title="Campus360 API", version="0.1.0", lifespan=lifespan)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Return structured JSON error without leaking stack traces."""
    return JSONResponse(
        status_code=500,
        content={"error": {"code": "internal_error", "message": "An unexpected error occurred."}},
    )


@app.get("/health")
def health() -> dict[str, str]:
    db_ok = check_db_health()
    return {"status": "ok", "db": "ok" if db_ok else "down"}


app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(admin.management_router)
app.include_router(services.router)
app.include_router(documents.router)
app.include_router(assistant.router)
app.include_router(navigation.router)
app.include_router(navigation.public_router)
app.include_router(academics.router)
app.include_router(notes.router)
app.include_router(pdf_import.router)
app.include_router(certificates.router)
