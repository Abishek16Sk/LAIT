from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.questions import get_db
from app.core.auth import get_current_user
from app.models.learner import StudySession
from app.models.question import Attempt, Question
from app.services.learner_state import build_learner_state

router = APIRouter(prefix="/api/learners", tags=["Learner progress"])


class StudyTimeInput(BaseModel):
    activity_type: str = Field(default="tutor", min_length=2, max_length=40)
    subject: str | None = Field(default=None, max_length=100)
    active_seconds: int = Field(ge=5, le=1800)


@router.post("/{learner_id}/study-time")
def record_study_time(
    learner_id: str,
    payload: StudyTimeInput,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if learner_id != current_user["id"]:
        raise HTTPException(status_code=403, detail="Learner identity does not match the signed-in user.")
    session_row = StudySession(
        learner_id=learner_id,
        activity_type=payload.activity_type,
        subject=payload.subject,
        active_seconds=payload.active_seconds,
    )
    db.add(session_row)
    db.commit()
    total_active = db.scalar(
        select(func.coalesce(func.sum(StudySession.active_seconds), 0))
        .where(StudySession.learner_id == learner_id)
    ) or 0
    return {"recorded": True, "active_study_seconds": int(total_active)}


@router.get("/{learner_id}/progress")
def learner_progress(
    learner_id: str,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if learner_id != current_user["id"]:
        raise HTTPException(status_code=403, detail="Learner identity does not match the signed-in user.")
    rows = db.execute(
        select(Attempt, Question)
        .join(Question, Attempt.question_id == Question.id)
        .where(Attempt.learner_id == learner_id)
        .order_by(Attempt.created_at.desc())
    ).all()
    learner_state = build_learner_state(db, learner_id)

    by_subject = defaultdict(lambda: {"attempts": 0, "correct": 0, "score": 0.0})
    attempted_questions = set()
    total_score = 0.0
    correct_count = 0
    attempt_seconds = 0.0
    for attempt, question in rows:
        stats = by_subject[question.subject]
        stats["attempts"] += 1
        stats["correct"] += int(attempt.is_correct)
        stats["score"] += attempt.score
        attempted_questions.add(question.id)
        total_score += attempt.score
        correct_count += int(attempt.is_correct)
        attempt_seconds += attempt.elapsed_seconds or 0

    active_session_seconds = db.scalar(
        select(func.coalesce(func.sum(StudySession.active_seconds), 0))
        .where(StudySession.learner_id == learner_id)
    ) or 0
    study_seconds = round(attempt_seconds + float(active_session_seconds))

    subjects = [
        {
            "subject": subject,
            "attempts": stats["attempts"],
            "correct": stats["correct"],
            "accuracy": round(stats["correct"] / stats["attempts"] * 100, 1),
            "score": round(stats["score"], 2),
        }
        for subject, stats in sorted(by_subject.items())
    ]

    recommendation_subject = None
    recommendation_reason = "Start a practice set to build your learner profile."
    if subjects:
        recommendation_subject = min(subjects, key=lambda item: (item["accuracy"], -item["attempts"]))["subject"]
        recommendation_reason = "Focus on your lowest-accuracy subject."
    if learner_state["weak_topics"]:
        weakest = learner_state["weak_topics"][0]
        recommendation_subject = weakest["subject"]
        recommendation_reason = f"Review {weakest['topic']}; BKT estimates {weakest['mastery_estimate']}% mastery from {weakest['attempts']} tagged attempts."

    recommendation_statement = select(Question)
    if recommendation_subject:
        recommendation_statement = recommendation_statement.where(Question.subject == recommendation_subject)
    unanswered = db.scalars(
        recommendation_statement.where(Question.id.not_in(attempted_questions or {-1}))
        .order_by(Question.question_number)
        .limit(1)
    ).first()
    if unanswered is None and recommendation_subject:
        unanswered = db.scalars(
            select(Question)
            .where(Question.subject == recommendation_subject)
            .order_by(Question.question_number)
            .limit(1)
        ).first()

    return {
        "learner_id": learner_id,
        "attempts": len(rows),
        "correct": correct_count,
        "accuracy": round(correct_count / len(rows) * 100, 1) if rows else 0,
        "score": round(total_score, 2),
        "study_seconds": study_seconds,
        "active_study_seconds": int(active_session_seconds),
        "subjects": subjects,
        "recommendation": {
            "subject": unanswered.subject if unanswered else recommendation_subject,
            "question": {
                "id": unanswered.id,
                "question_number": unanswered.question_number,
                "subject": unanswered.subject,
            } if unanswered else None,
            "reason": recommendation_reason,
        },
        "learner_model": {
            "knowledge_model": learner_state["knowledge_model"],
            "topics": learner_state["topics"],
            "irt": learner_state["irt"],
            "exam_readiness": learner_state["exam_readiness"],
        },
        "recent_attempts": [
            {
                "question_id": question.id,
                "question_number": question.question_number,
                "subject": question.subject,
                "is_correct": attempt.is_correct,
                "score": attempt.score,
                "created_at": attempt.created_at,
            }
            for attempt, question in rows[:20]
        ],
    }
