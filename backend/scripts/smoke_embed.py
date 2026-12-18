import numpy as np

from app.services.embeddings import embed_texts

sentences = [
    "How do I apply for a bonafide certificate at the Academic Office?",
    "Bonafide certificate issuance guidelines at the Academic Office.",
]
vecs = embed_texts(sentences)
cosine_sim = float(np.dot(vecs[0], vecs[1]))
print(f"Embedding shape: {vecs.shape}")
print(f"Cosine similarity: {cosine_sim:.4f}")
