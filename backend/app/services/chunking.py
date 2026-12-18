from dataclasses import dataclass
import re

MAX_CHARS = 2000  # ~500 tokens
OVERLAP_CHARS = 320  # ~80 tokens
_HEADING_RE = re.compile(r"^(#{1,4})\s+(.+)$")


@dataclass(frozen=True)
class TextChunk:
    chunk_index: int
    heading: str
    content: str


def _split_block(text: str, max_chars: int = MAX_CHARS, overlap_chars: int = OVERLAP_CHARS) -> list[str]:
    text = text.strip()
    if not text:
        return []
    if len(text) <= max_chars:
        return [text]

    chunks: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + max_chars, len(text))
        if end < len(text):
            split_at = text.rfind("\n", start, end)
            if split_at <= start:
                split_at = text.rfind(" ", start, end)
            if split_at > start:
                end = split_at
        piece = text[start:end].strip()
        if piece:
            chunks.append(piece)
        if end >= len(text):
            break
        start = max(end - overlap_chars, start + 1)
    return chunks


def chunk_document(
    title: str,
    text: str,
    max_chars: int = MAX_CHARS,
    overlap_chars: int = OVERLAP_CHARS,
) -> list[TextChunk]:
    """Heading-aware recursive chunker preserving title and heading path."""
    sections: list[tuple[str, list[str]]] = []
    heading_stack: list[str] = []
    current_lines: list[str] = []

    for line in text.splitlines():
        m = _HEADING_RE.match(line.strip())
        if m:
            if current_lines:
                path = " > ".join([title, *heading_stack]) if heading_stack else title
                sections.append((path, current_lines))
                current_lines = []
            level = len(m.group(1))
            heading_text = m.group(2).strip()
            heading_stack = heading_stack[: level - 1] + [heading_text]
        else:
            current_lines.append(line)

    if current_lines or not sections:
        path = " > ".join([title, *heading_stack]) if heading_stack else title
        sections.append((path, current_lines))

    result: list[TextChunk] = []
    idx = 0
    for heading_path, lines in sections:
        body = "\n".join(lines).strip()
        for piece in _split_block(body, max_chars=max_chars, overlap_chars=overlap_chars):
            result.append(TextChunk(chunk_index=idx, heading=heading_path, content=piece))
            idx += 1
    return result
