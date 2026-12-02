import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.conversation import ChatMessage, Conversation

STOP_WORDS = {
    "about", "after", "again", "also", "because", "could", "does", "explain", "from", "have", "into",
    "just", "like", "more", "most", "please", "show", "some", "that", "them", "then", "there", "these",
    "they", "this", "what", "when", "where", "which", "while", "with", "would", "your",
}


def _query_terms(query: str) -> set[str]:
    return {
        term.lower()
        for term in re.findall(r"[a-zA-Z0-9]{3,}", query)
        if term.lower() not in STOP_WORDS
    }


def retrieve_chat_memory(
    db: Session,
    user_id: str,
    conversation_id: int,
    query: str,
    exclude_message_id: int | None = None,
) -> tuple[str | None, list[dict]]:
    terms = _query_terms(query)
    recent_rows = db.scalars(
        select(ChatMessage)
        .where(
            ChatMessage.user_id == user_id,
            ChatMessage.conversation_id == conversation_id,
            ChatMessage.id != exclude_message_id if exclude_message_id is not None else True,
        )
        .order_by(ChatMessage.created_at.desc(), ChatMessage.id.desc())
        .limit(10)
    ).all()
    recent_rows = list(reversed(recent_rows))
    history_rows = db.execute(
        select(ChatMessage, Conversation.title)
        .join(Conversation, Conversation.id == ChatMessage.conversation_id)
        .where(
            ChatMessage.user_id == user_id,
            Conversation.user_id == user_id,
            ChatMessage.conversation_id != conversation_id,
        )
        .order_by(ChatMessage.created_at.desc(), ChatMessage.id.desc())
        .limit(400)
    ).all()
    ranked = []
    for item, title in history_rows:
        text = f"{title} {item.content}".lower()
        score = sum(text.count(term) for term in terms)
        if score:
            ranked.append((score, item.created_at, item, title))
    ranked.sort(key=lambda row: (-row[0], -row[1].timestamp()))
    relevant = [row for row in ranked if row[0] >= 2][:4]
    if not recent_rows and not relevant:
        return None, []

    sections = []
    sources = []
    if recent_rows:
        lines = ["Recent messages in this conversation:"]
        for item in recent_rows:
            role = "Learner" if item.role == "user" else "LAIT"
            lines.append(f"{role}: {item.content[:1600]}")
        sections.append("\n".join(lines))
        conversation = db.get(Conversation, conversation_id)
        if conversation:
            sources.append({"label": f"Current chat · {conversation.title}", "url": None})
    if relevant:
        lines = ["Relevant messages from the learner's saved chat history:"]
        seen_titles = set()
        for _, _, item, title in relevant:
            role = "Learner" if item.role == "user" else "LAIT"
            lines.append(f"Conversation: {title}\n{role}: {item.content[:1600]}")
            if title not in seen_titles:
                sources.append({"label": f"Chat history · {title}", "url": None})
                seen_titles.add(title)
        sections.append("\n".join(lines))
    return "\n\n".join(sections)[:10000], sources
