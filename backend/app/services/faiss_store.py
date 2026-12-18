import json
from pathlib import Path

import faiss
import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.campus import DocumentChunk
from app.services.embeddings import EMBEDDING_DIM, embed_texts

DATA_DIR = Path(__file__).resolve().parents[2] / "data"
INDEX_PATH = DATA_DIR / "faiss.index"
MAPPING_PATH = DATA_DIR / "faiss_mapping.json"


class FaissStore:
    def __init__(self, index_path: Path = INDEX_PATH, mapping_path: Path = MAPPING_PATH) -> None:
        self.index_path = index_path
        self.mapping_path = mapping_path
        self.index: faiss.IndexFlatIP = faiss.IndexFlatIP(EMBEDDING_DIM)
        self.chunk_ids: list[str] = []

    @property
    def total(self) -> int:
        return self.index.ntotal

    def save(self) -> None:
        self.index_path.parent.mkdir(parents=True, exist_ok=True)
        faiss.write_index(self.index, str(self.index_path))
        self.mapping_path.write_text(json.dumps(self.chunk_ids), encoding="utf-8")

    def load(self) -> bool:
        if not self.index_path.exists() or not self.mapping_path.exists():
            return False
        try:
            loaded_index = faiss.read_index(str(self.index_path))
            loaded_ids = json.loads(self.mapping_path.read_text(encoding="utf-8"))
            if not isinstance(loaded_ids, list) or loaded_index.ntotal != len(loaded_ids):
                return False
            self.index = loaded_index
            self.chunk_ids = loaded_ids
            return True
        except Exception:
            return False

    def add(self, chunk_ids: list[str], vectors: np.ndarray, persist: bool = True) -> list[int]:
        if not chunk_ids:
            return []
        start_id = self.index.ntotal
        self.index.add(vectors.astype(np.float32))
        self.chunk_ids.extend(chunk_ids)
        if persist:
            self.save()
        return list(range(start_id, start_id + len(chunk_ids)))

    def search(self, query_vector: np.ndarray, top_k: int = 5) -> list[tuple[str, float]]:
        if self.index.ntotal == 0:
            return []
        k = min(top_k, self.index.ntotal)
        q = np.asarray(query_vector, dtype=np.float32).reshape(1, -1)
        scores, indices = self.index.search(q, k)
        results: list[tuple[str, float]] = []
        for idx, score in zip(indices[0], scores[0]):
            if 0 <= idx < len(self.chunk_ids):
                results.append((self.chunk_ids[idx], float(score)))
        return results

    def rebuild_from_db(self, db: Session) -> int:
        self.index = faiss.IndexFlatIP(EMBEDDING_DIM)
        self.chunk_ids = []
        chunks = db.scalars(select(DocumentChunk).order_by(DocumentChunk.document_id, DocumentChunk.chunk_index)).all()
        if chunks:
            texts = [f"{c.heading}\n{c.content}" if c.heading else c.content for c in chunks]
            vecs = embed_texts(texts)
            row_ids = self.add([c.id for c in chunks], vecs, persist=False)
            for chunk, row_id in zip(chunks, row_ids):
                chunk.embedding_id = row_id
            db.commit()
        self.save()
        return self.index.ntotal

    def load_or_rebuild(self, db: Session) -> int:
        if self.load():
            return self.index.ntotal
        return self.rebuild_from_db(db)


faiss_store = FaissStore()
