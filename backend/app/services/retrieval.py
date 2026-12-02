import re
from pathlib import Path


KNOWLEDGE_DIRECTORY = Path(__file__).resolve().parents[2] / "knowledge"
STOP_WORDS = {"about", "after", "also", "and", "are", "can", "could", "does", "for", "from", "have", "help", "how", "into", "its", "that", "the", "their", "then", "this", "what", "when", "where", "which", "with", "would", "your"}


def _terms(value: str) -> list[str]:
    return [term for term in re.findall(r"[a-zA-Z0-9]{2,}", value.lower()) if term not in STOP_WORDS]


def retrieve_reference_context(query: str, limit: int = 3) -> tuple[str | None, list[dict]]:
    query_terms = set(_terms(query))
    if not query_terms or not KNOWLEDGE_DIRECTORY.exists():
        return None, []
    matches = []
    for path in KNOWLEDGE_DIRECTORY.glob("*.txt"):
        content = path.read_text(encoding="utf-8", errors="replace")
        for paragraph in re.split(r"\n\s*\n", content):
            normalized = " ".join(paragraph.split())
            if not normalized:
                continue
            terms = _terms(normalized)
            present = set(terms)
            overlap = query_terms & present
            if overlap:
                score = sum(1 + min(terms.count(term), 3) * 0.2 for term in overlap) / max(len(terms) ** 0.35, 1)
                matches.append((score, path.stem.replace("_", " ").title(), normalized))
    matches.sort(key=lambda match: (-match[0], match[1]))
    selected = matches[:limit]
    if not selected:
        return None, []
    context = "\n\n".join(f"Reference: {title}\n{content}" for _, title, content in selected)
    sources = [{"label": title, "url": None} for _, title, _ in selected]
    return context, sources
