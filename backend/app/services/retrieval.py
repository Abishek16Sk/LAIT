import re
from functools import lru_cache
from pathlib import Path

from app.services.text_relevance import query_terms

KNOWLEDGE_DIRECTORY = Path(__file__).resolve().parents[2] / "knowledge"
_SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+")


def _chunk_text(content: str, max_chars: int = 750) -> list[str]:
    """Split a knowledge file into granular chunks even when only single newlines are used."""
    chunks: list[str] = []
    paragraphs = re.split(r"\n\s*\n", content.strip())
    for paragraph in paragraphs:
        lines = [line.strip() for line in paragraph.splitlines() if line.strip()]
        if not lines:
            continue
        # If a block has multiple lines (like single-newline separated documents), treat lines or groups of sentences as chunks
        units: list[str] = []
        for line in lines:
            if len(line) <= max_chars:
                units.append(line)
            else:
                # Split oversized single lines on sentence boundaries while keeping context cohesive
                current = ""
                for sentence in _SENTENCE_SPLIT.split(line):
                    sentence = sentence.strip()
                    if not sentence:
                        continue
                    if current and len(current) + 1 + len(sentence) > max_chars:
                        units.append(current)
                        current = sentence
                    else:
                        current = f"{current} {sentence}".strip() if current else sentence
                if current:
                    units.append(current)
        for unit in units:
            normalized = " ".join(unit.split())
            if normalized:
                chunks.append(normalized)
    return chunks


@lru_cache(maxsize=32)
def _load_file_chunks(path_str: str, mtime_ns: int) -> tuple[str, tuple[tuple[str, tuple[str, ...], frozenset[str]], ...]]:
    path = Path(path_str)
    title = path.stem.replace("_", " ").title()
    content = path.read_text(encoding="utf-8", errors="replace")
    indexed = []
    for chunk in _chunk_text(content):
        terms = tuple(query_terms(chunk))
        if terms:
            indexed.append((chunk, terms, frozenset(terms)))
    return title, tuple(indexed)


def retrieve_reference_context(
    query: str,
    limit: int = 3,
    subject: str | None = None,
) -> tuple[str | None, list[dict]]:
    query_words = set(query_terms(query))
    if not query_words or not KNOWLEDGE_DIRECTORY.exists():
        return None, []
    subject_words = set(query_terms(subject)) if subject else set()
    matches = []
    for path in sorted(KNOWLEDGE_DIRECTORY.glob("*.txt")):
        stat = path.stat()
        title, indexed_chunks = _load_file_chunks(str(path), stat.st_mtime_ns)
        title_words = set(query_terms(title))
        subject_match = bool(subject_words and (subject_words & title_words))
        for normalized, terms, present in indexed_chunks:
            overlap = query_words & present
            if len(overlap) >= 2:
                score = sum(1 + min(terms.count(term), 3) * 0.2 for term in overlap) / max(len(terms) ** 0.35, 1)
                if subject_match:
                    score *= 1.25
                matches.append((score, title, normalized))
    matches.sort(key=lambda match: (-match[0], match[1]))
    selected = matches[:limit]
    if not selected:
        return None, []
    context = "\n\n".join(f"Reference: {title}\n{content}" for _, title, content in selected)
    sources = [{"label": title, "url": None} for _, title, _ in selected]
    return context, sources
