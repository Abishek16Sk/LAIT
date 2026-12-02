from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.questions import get_db
from app.models.question import Attempt, Question
from app.services.gemini import generate_question_explanation, generate_reasoning_feedback, generate_tutor_response

router = APIRouter(prefix="/api/tutor", tags=["Tutor"])


class TutorMessage(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    subject: str | None = Field(default=None, max_length=100)
    learner_context: str | None = Field(default=None, max_length=4000)


class ReasoningFeedbackRequest(BaseModel):
    question_id: int = Field(gt=0)
    learner_id: str = Field(min_length=8, max_length=80)
    reasoning: str = Field(min_length=1, max_length=4000)


class QuestionExplanationRequest(BaseModel):
    question_id: int = Field(gt=0)
    learner_id: str = Field(min_length=8, max_length=80)


@router.post("/chat")
def tutor_chat(request: TutorMessage):
    try:
        response = generate_tutor_response(request.message, request.subject, request.learner_context)
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(status_code=502, detail="Gemini could not complete this request.") from error
    return {"response": response, "provider": "gemini"}


@router.post("/answer-feedback")
def answer_feedback(request: ReasoningFeedbackRequest, db: Session = Depends(get_db)):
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
        raise HTTPException(status_code=502, detail="Gemini could not complete this request.") from error
    return {"feedback": feedback, "provider": "gemini", "is_correct": attempt.is_correct, "score": attempt.score}


@router.post("/question-explanation")
def question_explanation(request: QuestionExplanationRequest, db: Session = Depends(get_db)):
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
        raise HTTPException(status_code=502, detail="Gemini could not complete this request.") from error
    return {"explanation": explanation, "provider": "gemini"}
