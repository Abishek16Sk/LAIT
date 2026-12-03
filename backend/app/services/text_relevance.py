import re


STOP_WORDS = {
    "about", "after", "again", "also", "because", "could", "does", "explain", "focus", "from", "have",
    "help", "into", "just", "like", "more", "most", "please", "show", "small", "some", "that", "them",
    "then", "there", "these", "they", "this", "what", "when", "where", "which", "while", "with", "would",
    "worked", "your", "example", "examples", "question", "questions", "give", "using", "used", "want", "need",
    "time", "complexity",
}

NEGATED_PHRASE = re.compile(
    r"\b(?:not|no|without|avoid|exclude|excluding|don't|dont|do not|doesn't|doesnt)\s+"
    r"(?:discuss|mention|include|focus on|talk about|use|cover)?\s*([^,.!?;]+)",
    re.IGNORECASE,
)


def query_terms(value: str) -> list[str]:
    normalized = value.lower()
    excluded = " ".join(match.group(1) for match in NEGATED_PHRASE.finditer(normalized))
    normalized = NEGATED_PHRASE.sub(" ", normalized)
    excluded_terms = set(re.findall(r"[a-zA-Z0-9]{3,}", excluded))
    return list(dict.fromkeys(
        term
        for term in re.findall(r"[a-zA-Z0-9]{3,}", normalized)
        if term not in STOP_WORDS and term not in excluded_terms
    ))
