import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.questions import get_db
from app.api.conversations import conversation_title, get_owned_conversation, serialize_conversation
from app.core.auth import get_current_user
from app.models.conversation import ChatMessage, Conversation
from app.models.question import Attempt, Question
from app.services.chat_memory import retrieve_chat_memory
from app.services.learner_state import build_learner_state
from app.services.retrieval import retrieve_reference_context
from app.services.tutor_provider import (
    active_provider,
    generate_question_explanation,
    generate_reasoning_feedback,
    generate_tutor_response,
    last_latency_ms,
    last_used_provider,
    performance_summary,
)
from app.services.tutoring_policy import choose_tutoring_decision
from app.services.text_relevance import query_terms
from app.services.voice import extract_live_voice_parts

router = APIRouter(prefix="/api/tutor", tags=["Tutor"])


class TutorMessage(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    subject: str | None = Field(default=None, max_length=100)
    learner_context: str | None = Field(default=None, max_length=4000)
    visualization_context: str | None = Field(default=None, max_length=4000)
    conversation_id: int | None = Field(default=None, gt=0)
    user_message_id: int | None = Field(default=None, gt=0)
    live_voice: bool = False


class ReasoningFeedbackRequest(BaseModel):
    question_id: int = Field(gt=0)
    learner_id: str = Field(min_length=8, max_length=80)
    reasoning: str = Field(min_length=1, max_length=4000)


class QuestionExplanationRequest(BaseModel):
    question_id: int = Field(gt=0)
    learner_id: str = Field(min_length=8, max_length=80)


def retrieve_question_context(db: Session, message: str, subject: str | None) -> tuple[str | None, list[dict]]:
    terms = query_terms(message)[:8]
    filters = [Question.question_text.ilike(f"%{term}%") for term in terms]
    filters.extend(Question.topic.ilike(f"%{term}%") for term in terms)
    if not filters:
        return None, []
    statement = select(Question).where(or_(*filters))
    if subject and subject != "All subjects":
        statement = statement.where(Question.subject == subject)
    candidates = db.scalars(statement.limit(250)).all()
    ranked = []
    for question in candidates:
        searchable = " ".join((question.question_text, question.topic or "", question.explanation or "")).lower()
        score = sum(1 for term in terms if term in searchable)
        if score:
            ranked.append((score, question))
    ranked.sort(key=lambda item: (-item[0], item[1].id))
    selected = [question for score, question in ranked if score >= 2][:3]
    if not selected:
        return None, []
    sections = []
    sources = []
    for question in selected:
        answer = question.correct_answer
        sections.append(
            f"Subject: {question.subject}; topic: {question.topic or 'unspecified'}; "
            f"question {question.question_number} ({question.question_type})\n"
            f"Question: {question.question_text}\nVerified answer key: {answer}\n"
            f"Source explanation: {question.explanation or 'Not provided'}"
        )
        sources.append({
            "label": f"{question.subject} · Q{question.question_number}",
            "url": question.source_url,
        })
    return "\n\n".join(sections), sources


def gemini_error_detail(error: Exception) -> str:
    message = str(error).lower()
    if "402" in message or "prepayment credits" in message or "credits are depleted" in message:
        return "LAIT's tutor service has no API credits available. Check the model API account, then retry."
    if "resource_exhausted" in message or "429" in message or "quota" in message:
        return "LAIT's tutor is temporarily out of quota. Check the model API limits or retry later."
    if "503" in message or "unavailable" in message:
        return "LAIT's tutor is temporarily busy. Retry in a moment."
    if "api_key_invalid" in message or "invalid api key" in message:
        return "LAIT's tutor configuration needs an active model API key."
    return "LAIT could not complete this request. Check the tutor service configuration and quota."


@router.post("/chat")
def tutor_chat(
    request: TutorMessage,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if request.conversation_id is None:
        conversation = Conversation(
            user_id=current_user["id"],
            title=conversation_title(request.message),
        )
        db.add(conversation)
        db.commit()
        db.refresh(conversation)
    else:
        conversation = get_owned_conversation(db, request.conversation_id, current_user["id"])

    chat_context, chat_sources = retrieve_chat_memory(
        db,
        current_user["id"],
        conversation.id,
        request.message,
        request.user_message_id,
    )
    created_user_message: ChatMessage | None = None
    if request.user_message_id is not None:
        saved_user_message = db.scalar(
            select(ChatMessage).where(
                ChatMessage.id == request.user_message_id,
                ChatMessage.conversation_id == conversation.id,
                ChatMessage.user_id == current_user["id"],
                ChatMessage.role == "user",
                ChatMessage.content == request.message,
            )
        )
        if saved_user_message is None:
            raise HTTPException(status_code=422, detail="The saved chat message could not be verified.")
    else:
        saved_user_message = db.scalar(
            select(ChatMessage).where(
                ChatMessage.conversation_id == conversation.id,
                ChatMessage.user_id == current_user["id"],
                ChatMessage.role == "user",
                ChatMessage.content == request.message,
            ).order_by(ChatMessage.id.desc())
        )
        if saved_user_message is not None:
            raise HTTPException(status_code=409, detail="This message is already saved. Start a new message and retry.")
        created_user_message = ChatMessage(
            conversation_id=conversation.id,
            user_id=current_user["id"],
            role="user",
            content=request.message,
        )
        db.add(created_user_message)
    conversation.updated_at = datetime.now(timezone.utc)
    db.commit()

    rag_query = (
        f"{request.message}\n{request.visualization_context}"
        if request.visualization_context
        else request.message
    )
    reference_context, reference_sources = retrieve_reference_context(rag_query, subject=request.subject)
    question_context, question_sources = retrieve_question_context(db, rag_query, request.subject)
    contexts = [context for context in (reference_context, question_context, chat_context) if context]
    retrieved_context = "\n\n".join(contexts) or None
    sources = reference_sources + question_sources + chat_sources
    learner_state = build_learner_state(db, current_user["id"])
    teaching_decision = choose_tutoring_decision(request.message, learner_state)
    state_context = (
        "LAIT learner evidence summary (attempt-based, not a diagnosis or certainty): "
        f"{learner_state['attempt_count']} total attempts; "
        f"possible weak topics: {', '.join(item['topic'] for item in learner_state['weak_topics']) or 'not enough evidence yet'}."
    )
    viz_context = (
        f"Active visualization state (ground explanation in these live parameters): {request.visualization_context}"
        if request.visualization_context
        else None
    )
    learner_context = "\n".join(item for item in (request.learner_context, viz_context, state_context) if item)
    try:
        raw_response = generate_tutor_response(
            request.message,
            request.subject,
            learner_context,
            retrieved_context,
            teaching_decision,
            live_voice=request.live_voice,
        )
    except RuntimeError as error:
        if created_user_message is not None:
            db.delete(created_user_message)
            db.commit()
        raise HTTPException(status_code=503, detail=str(error)) from error
    except Exception as error:
        if created_user_message is not None:
            db.delete(created_user_message)
            db.commit()
        raise HTTPException(status_code=503, detail=gemini_error_detail(error)) from error

    spoken_response: str | None = None
    if request.live_voice:
        response, spoken_response = extract_live_voice_parts(raw_response)
    else:
        response = raw_response

    db.add(ChatMessage(
        conversation_id=conversation.id,
        user_id=current_user["id"],
        role="assistant",
        content=response,
        sources=sources,
    ))
    conversation.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(conversation)
    reason_parts = [f"Mode '{teaching_decision['mode']}' chosen from your prompt"]
    if teaching_decision.get("learner_evidence"):
        reason_parts.append("adapted to your BKT topic mastery gap")
    if teaching_decision.get("irt_evidence"):
        reason_parts.append("depth calibrated via Rasch IRT")
    if request.visualization_context:
        reason_parts.append("grounded in live visualization parameters")
    if sources:
        reason_parts.append(f"supported by {len(sources)} LAIT study reference(s)")
    payload = {
        "response": response,
        "provider": last_used_provider(),
        "latency_ms": last_latency_ms(),
        "teaching_mode": teaching_decision["mode"],
        "teaching_reason": "; ".join(reason_parts) + ".",
        "sources": sources,
        "retrieval": "reference_question_bank_and_chat_history",
        "conversation": serialize_conversation(conversation),
    }
    if spoken_response is not None:
        payload["spoken_response"] = spoken_response
    return payload


@router.post("/answer-feedback")
def answer_feedback(
    request: ReasoningFeedbackRequest,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if request.learner_id != current_user["id"]:
        raise HTTPException(status_code=403, detail="Learner identity does not match the signed-in user.")
    question = db.get(Question, request.question_id)
    if not question:
        raise HTTPException(status_code=404, detail="Question not found")
    attempt = db.scalar(
        select(Attempt)
        .where(Attempt.learner_id == request.learner_id, Attempt.question_id == question.id)
        .order_by(Attempt.created_at.desc())
    )
    if not attempt:
        raise HTTPException(status_code=409, detail="Submit an answer before requesting reasoning feedback")
    try:
        feedback = generate_reasoning_feedback(
            question.question_text,
            question.explanation,
            request.reasoning,
            attempt.is_correct,
        )
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(status_code=503, detail=gemini_error_detail(error)) from error
    return {"feedback": feedback, "provider": last_used_provider(), "is_correct": attempt.is_correct, "score": attempt.score}


@router.post("/question-explanation")
def question_explanation(
    request: QuestionExplanationRequest,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if request.learner_id != current_user["id"]:
        raise HTTPException(status_code=403, detail="Learner identity does not match the signed-in user.")
    question = db.get(Question, request.question_id)
    if not question:
        raise HTTPException(status_code=404, detail="Question not found")
    attempt = db.scalar(
        select(Attempt)
        .where(Attempt.learner_id == request.learner_id, Attempt.question_id == question.id)
        .order_by(Attempt.created_at.desc())
    )
    if not attempt:
        raise HTTPException(status_code=409, detail="Submit an answer before requesting an explanation")
    try:
        explanation = generate_question_explanation(
            question.question_text,
            question.question_type,
            question.options,
            question.correct_answer,
        )
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(status_code=503, detail=gemini_error_detail(error)) from error
    return {"explanation": explanation, "provider": last_used_provider()}


@router.get("/performance")
def tutor_performance(current_user: dict = Depends(get_current_user)):
    return {
        "configured_provider": active_provider(),
        "benchmarks": performance_summary(),
    }
