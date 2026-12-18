from pathlib import Path
from typing import Callable

from fastembed import TextEmbedding
import numpy as np

EMBEDDING_DIM = 384
MODEL_NAME = "BAAI/bge-small-en-v1.5"
MODEL_CACHE_DIR = Path(__file__).resolve().parents[2] / ".model_cache"

_model: TextEmbedding | None = None
_custom_embedder: Callable[[list[str]], np.ndarray] | None = None


def set_embedder(fn: Callable[[list[str]], np.ndarray] | None) -> None:
    """Override embedder (used in tests with deterministic fake embedder)."""
    global _custom_embedder
    _custom_embedder = fn


def _get_model() -> TextEmbedding:
    global _model
    if _model is None:
        MODEL_CACHE_DIR.mkdir(parents=True, exist_ok=True)
        _model = TextEmbedding(model_name=MODEL_NAME, cache_dir=str(MODEL_CACHE_DIR))
    return _model


def _l2_normalize(arr: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(arr, axis=1, keepdims=True)
    norms = np.where(norms == 0, 1.0, norms)
    return (arr / norms).astype(np.float32)


def embed_texts(texts: list[str]) -> np.ndarray:
    """Embed texts into L2-normalized float32 vectors of shape (N, 384)."""
    if not texts:
        return np.zeros((0, EMBEDDING_DIM), dtype=np.float32)
    if _custom_embedder is not None:
        return _l2_normalize(np.asarray(_custom_embedder(texts), dtype=np.float32))
    model = _get_model()
    vecs = np.asarray(list(model.embed(texts)), dtype=np.float32)
    return _l2_normalize(vecs)
