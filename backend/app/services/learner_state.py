from collections import defaultdict
import threading
import time

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.question import Attempt, Question
from app.services.bayesian_knowledge_tracing import (
    DEFAULT_BKT_PARAMETERS,
    predict_correct_probability,
    trace_mastery,
)
from app.services.irt_rasch import MIN_RESPONSES, estimate_learner_ability, fit_rasch_model

_irt_cache_lock = threading.Lock()
_irt_snapshot: dict | None = None


def _irt_summary(db: Session, user_id: str) -> dict:
    global _irt_snapshot
    # Fast check: avoid scanning the full attempts table until enough responses exist for Rasch calibration.
    total_attempts, max_attempt_id = db.execute(
        select(func.count(Attempt.id), func.max(Attempt.id))
    ).one()
    total_attempts = int(total_attempts or 0)
    if total_attempts < MIN_RESPONSES:
        return {
            "status": "collecting",
            "learner_status": "collecting",
            "theta": None,
            "ability_band": None,
            "responses": total_attempts,
            "eligible_responses": total_attempts,
            "learners": 0,
            "items": 0,
            "minimums": {"responses": MIN_RESPONSES},
            "fast_fallback": "BKT active (fast path)",
        }

    now = time.monotonic()
    with _irt_cache_lock:
        if (
            _irt_snapshot is not None
            and _irt_snapshot["key"] == (total_attempts, max_attempt_id)
            and _irt_snapshot["expires_at"] > now
        ):
            model = _irt_snapshot["model"]
        else:
            model = None

    if model is None:
        rows = db.execute(
            select(Attempt.learner_id, Attempt.question_id, Attempt.is_correct)
            .order_by(Attempt.created_at.asc(), Attempt.id.asc())
        ).all()
        model = fit_rasch_model([(learner_id, question_id, is_correct) for learner_id, question_id, is_correct in rows])
        with _irt_cache_lock:
            _irt_snapshot = {
                "key": (total_attempts, max_attempt_id),
                "expires_at": now + 30.0,
                "model": model,
            }

    theta = estimate_learner_ability(user_id, model)
    if theta is None:
        return {
            "status": model["status"],
            "learner_status": "collecting",
            "theta": None,
            "ability_band": None,
            "responses": model["responses"],
            "eligible_responses": model["eligible_responses"],
            "learners": model["learners"],
            "items": model["items"],
            "minimums": model["minimums"],
            "fast_fallback": "BKT active",
        }
    return {
        "status": "calibrated",
        "learner_status": "ready",
        "theta": theta,
        "ability_band": "foundational" if theta < -1 else "advanced" if theta > 1 else "intermediate",
        "responses": model["responses"],
        "eligible_responses": model["eligible_responses"],
        "learners": model["learners"],
        "items": model["items"],
        "minimums": model["minimums"],
        "fast_fallback": "Cached IRT + BKT",
    }


def build_learner_state(db: Session, user_id: str) -> dict:
    rows = db.execute(
        select(Attempt, Question)
        .join(Question, Attempt.question_id == Question.id)
        .where(Attempt.learner_id == user_id)
        .order_by(Attempt.created_at.asc(), Attempt.id.asc())
    ).all()
    subjects = defaultdict(lambda: {"attempts": 0, "correct": 0, "score": 0.0})
    topics = defaultdict(lambda: {"attempts": 0, "correct": 0, "responses": [], "wrong_questions": defaultdict(int)})
    for attempt, question in rows:
        subject = subjects[question.subject]
        subject["attempts"] += 1
        subject["correct"] += int(attempt.is_correct)
        subject["score"] += attempt.score
        if question.topic:
            topic = topics[(question.subject, question.topic)]
            topic["attempts"] += 1
            topic["correct"] += int(attempt.is_correct)
            topic["responses"].append(bool(attempt.is_correct))
            if not attempt.is_correct:
                topic["wrong_questions"][question.id] += 1

    subject_state = [
        {
            "subject": name,
            "attempts": values["attempts"],
            "correct": values["correct"],
            "accuracy": round(values["correct"] / values["attempts"] * 100, 1),
            "score": round(values["score"], 2),
        }
        for name, values in sorted(subjects.items())
    ]
    topic_state = []
    for (subject, name), values in sorted(topics.items()):
        attempts = values["attempts"]
        mastery_probability = trace_mastery(values["responses"])
        predicted_correct_probability = predict_correct_probability(mastery_probability)
        topic_state.append({
            "subject": subject,
            "topic": name,
            "attempts": attempts,
            "accuracy": round(values["correct"] / attempts * 100, 1),
            "mastery_probability": round(mastery_probability, 4),
            "mastery_estimate": round(mastery_probability * 100, 1),
            "predicted_correct_probability": round(predicted_correct_probability, 4),
            "evidence_level": "emerging" if attempts < 3 else "developing" if attempts < 7 else "established",
            "repeated_error": any(count >= 2 for count in values["wrong_questions"].values()),
        })
    weak_topics = [item for item in topic_state if item["attempts"] >= 3 and item["mastery_estimate"] < 60]
    weak_topics.sort(key=lambda item: (item["mastery_estimate"], -item["attempts"], item["subject"], item["topic"]))
    return {
        "subjects": subject_state,
        "topics": topic_state,
        "weak_topics": weak_topics[:5],
        "attempt_count": len(rows),
        "knowledge_model": {
            "name": "Bayesian Knowledge Tracing",
            "parameters": {
                "initial_mastery": DEFAULT_BKT_PARAMETERS.initial_mastery,
                "learning": DEFAULT_BKT_PARAMETERS.learning,
                "guess": DEFAULT_BKT_PARAMETERS.guess,
                "slip": DEFAULT_BKT_PARAMETERS.slip,
                "source": "initial baseline priors; not yet fitted to LAIT response data",
            },
        },
        "irt": _irt_summary(db, user_id),
    }
