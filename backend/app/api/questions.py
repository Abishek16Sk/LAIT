from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.database import SessionLocal
from app.models.question import Attempt, Question
from app.services.adaptive_quiz import effective_difficulty, question_pass_rates, select_adaptive_questions
from app.services.scoring import answer_payload, awarded_score

router = APIRouter(prefix="/api/questions", tags=["Questions"])


class AnswerSubmission(BaseModel):
    learner_id: str = Field(min_length=8, max_length=80)
    index: int | None = None
    indices: list[int] | None = None
    value: float | None = None
    elapsed_seconds: float | None = Field(default=None, ge=0, le=86400)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def question_response(q: Question, eff_difficulty: str | None = None):
    return {
        "id": q.id,
        "source_id": q.source_id,
        "question_number": q.question_number,
        "subject": q.subject,
        "topic": q.topic,
        "year": q.year,
        "difficulty": q.difficulty,
        "effective_difficulty": eff_difficulty or effective_difficulty(q),
        "question_type": q.question_type,
        "marks": q.marks,
        "question_text": q.question_text,
        "options": q.options,
        "source_url": q.source_url,
    }


@router.get("/subjects")
def get_subjects(db: Session = Depends(get_db), current_user: dict = Depends(get_current_user)):
    return {"subjects": db.scalars(select(Question.subject).distinct().order_by(Question.subject)).all()}


@router.get("/adaptive")
def get_adaptive_questions(
    subject: str | None = Query(default=None, max_length=100),
    difficulty: str = Query(default="auto", pattern="^(auto|easy|medium|hard)$"),
    count: int = Query(default=10, ge=1, le=50),
    focus_weak: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    selection = select_adaptive_questions(
        db,
        current_user["id"],
        subject=subject,
        target_difficulty=difficulty,
        count=count,
        focus_weak=focus_weak,
    )
    return {
        "recommended_difficulty": selection["recommended_difficulty"],
        "selected_difficulty": selection["selected_difficulty"],
        "recent_accuracy": selection["recent_accuracy"],
        "weak_topics": selection["weak_topics"],
        "adaptation_reason": selection["adaptation_reason"],
        "questions": [question_response(q, eff) for q, eff in selection["questions"]],
    }


@router.get("")
def get_questions(
    subject: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    statement = select(Question)
    count_statement = select(func.count()).select_from(Question)
    if subject:
        statement = statement.where(Question.subject == subject)
        count_statement = count_statement.where(Question.subject == subject)
    questions = db.scalars(
        statement.order_by(Question.subject, Question.question_number).offset(offset).limit(limit)
    ).all()
    rates = question_pass_rates(db)
    total = db.scalar(count_statement) or 0
    return {
        "total": total,
        "questions": [question_response(q, effective_difficulty(q, rates.get(q.id))) for q in questions],
    }


@router.get("/{number}")
def get_question(number: int, db: Session = Depends(get_db), current_user: dict = Depends(get_current_user)):
    q = db.scalar(select(Question).where(Question.question_number == number))
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    return question_response(q)


@router.get("/id/{question_id}")
def get_question_by_id(question_id: int, db: Session = Depends(get_db), current_user: dict = Depends(get_current_user)):
    q = db.get(Question, question_id)
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    return question_response(q)


def evaluate_answer(q: Question, submission: AnswerSubmission, db: Session):
    submitted = submission.model_dump(exclude={"learner_id", "elapsed_seconds"}, exclude_none=True)
    try:
        normalized, is_correct = answer_payload(
            q.question_type,
            submitted,
            q.correct_answer,
            len(q.options) if q.options is not None else None,
        )
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    score = awarded_score(q.question_type, q.marks, q.negative_marks or 0, is_correct)
    attempt = Attempt(
        learner_id=submission.learner_id,
        question_id=q.id,
        submitted_answer=normalized,
        is_correct=is_correct,
        score=score,
        elapsed_seconds=submission.elapsed_seconds,
    )
    db.add(attempt)
    db.commit()
    db.refresh(attempt)
    return {
        "attempt_id": attempt.id,
        "question_id": q.id,
        "question_number": q.question_number,
        "subject": q.subject,
        "question_type": q.question_type,
        "is_correct": is_correct,
        "score": score,
        "marks": q.marks,
        "negative_marks": q.negative_marks,
        "correct_answer": q.correct_answer,
        "explanation": q.explanation,
    }


@router.post("/{number}/answer")
def submit_answer(
    number: int,
    submission: AnswerSubmission,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    q = db.scalar(select(Question).where(Question.question_number == number))
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    if submission.learner_id != current_user["id"]:
        raise HTTPException(status_code=403, detail="Learner identity does not match the signed-in user.")

    return evaluate_answer(q, submission, db)


@router.post("/id/{question_id}/answer")
def submit_answer_by_id(
    question_id: int,
    submission: AnswerSubmission,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    q = db.get(Question, question_id)
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    if submission.learner_id != current_user["id"]:
        raise HTTPException(status_code=403, detail="Learner identity does not match the signed-in user.")
    return evaluate_answer(q, submission, db)
