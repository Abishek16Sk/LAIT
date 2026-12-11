import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.questions import get_db
from app.core.auth import get_current_user
from app.models.conversation import ChatMessage, Conversation

router = APIRouter(prefix="/api/conversations", tags=["Chat history"])


class ConversationInput(BaseModel):
    first_message: str = Field(min_length=1, max_length=8000)


def conversation_title(message: str) -> str:
    normalized = re.sub(r"\s+", " ", message).strip()
    if len(normalized) <= 72:
        return normalized or "New conversation"
    trimmed = normalized[:69].rsplit(" ", 1)[0].strip()
    return f"{trimmed or normalized[:69]}…"


def serialize_conversation(conversation: Conversation) -> dict:
    return {
        "id": conversation.id,
        "user_id": conversation.user_id,
        "title": conversation.title,
        "created_at": conversation.created_at.isoformat(),
        "updated_at": conversation.updated_at.isoformat(),
    }


@router.get("")
def list_conversations(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    conversations = db.scalars(
        select(Conversation)
        .where(Conversation.user_id == current_user["id"])
        .order_by(Conversation.updated_at.desc(), Conversation.id.desc())
        .limit(100)
    ).all()
    return {"conversations": [serialize_conversation(item) for item in conversations]}


@router.post("")
def create_conversation(
    request: ConversationInput,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    conversation = Conversation(
        user_id=current_user["id"],
        title=conversation_title(request.first_message),
    )
    db.add(conversation)
    db.flush()
    user_message = ChatMessage(
        conversation_id=conversation.id,
        user_id=current_user["id"],
        role="user",
        content=request.first_message,
    )
    db.add(user_message)
    db.commit()
    db.refresh(conversation)
    db.refresh(user_message)
    return {"conversation": serialize_conversation(conversation), "user_message_id": user_message.id}


@router.get("/{conversation_id}/messages")
def get_conversation_messages(
    conversation_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    conversation = db.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user["id"],
        )
    )
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    messages = db.scalars(
        select(ChatMessage)
        .where(
            ChatMessage.conversation_id == conversation_id,
            ChatMessage.user_id == current_user["id"],
        )
        .order_by(ChatMessage.created_at, ChatMessage.id)
    ).all()
    return {
        "conversation": serialize_conversation(conversation),
        "messages": [
            {
                "id": item.id,
                "role": item.role,
                "content": item.content,
                "sources": item.sources or [],
                "created_at": item.created_at.isoformat(),
            }
            for item in messages
        ],
    }


def get_owned_conversation(db: Session, conversation_id: int, user_id: str) -> Conversation:
    conversation = db.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.user_id == user_id,
        )
    )
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return conversation


@router.delete("/{conversation_id}")
def delete_conversation(
    conversation_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    conversation = get_owned_conversation(db, conversation_id, current_user["id"])
    db.execute(
        delete(ChatMessage).where(
            ChatMessage.conversation_id == conversation.id,
            ChatMessage.user_id == current_user["id"],
        )
    )
    db.delete(conversation)
    db.commit()
    return {"deleted": True, "id": conversation_id}
