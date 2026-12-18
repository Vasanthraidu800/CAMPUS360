from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.campus import Document, DocumentChunk
from app.services.chunking import chunk_document
from app.services.embeddings import embed_texts
from app.services.faiss_store import FaissStore, faiss_store


def ingest_document(db: Session, doc: Document, store: FaissStore = faiss_store) -> int:
    """Chunk, embed, store, and index a document idempotently."""
    existing_count = db.scalar(
        select(func.count(DocumentChunk.id)).where(DocumentChunk.document_id == doc.id)
    )
    if existing_count and existing_count > 0:
        return int(existing_count)

    pieces = chunk_document(doc.title, doc.content_text)
    if not pieces:
        return 0

    texts = [f"{p.heading}\n{p.content}" if p.heading else p.content for p in pieces]
    vectors = embed_texts(texts)

    start_row = store.total
    db_chunks: list[DocumentChunk] = []
    for offset, piece in enumerate(pieces):
        chunk = DocumentChunk(
            document_id=doc.id,
            chunk_index=piece.chunk_index,
            heading=piece.heading,
            content=piece.content,
            embedding_id=start_row + offset,
        )
        db.add(chunk)
        db_chunks.append(chunk)
    db.flush()

    store.add([c.id for c in db_chunks], vectors, persist=True)
    db.commit()
    return len(db_chunks)


def ingest_all_documents(db: Session, store: FaissStore = faiss_store) -> int:
    """Ingest all documents not yet chunked."""
    docs = db.scalars(select(Document)).all()
    total_new = 0
    for doc in docs:
        existing = db.scalar(
            select(func.count(DocumentChunk.id)).where(DocumentChunk.document_id == doc.id)
        )
        if not existing:
            total_new += ingest_document(db, doc, store=store)
    return total_new
