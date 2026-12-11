from collections import defaultdict
import threading
import time

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.question import Attempt, Question
from app.services.bayesian_knowledge_tracing import (
    DEFAULT_BKT_PARAMETERS,
    mastery_band,
    predict_correct_probability,
    trace_mastery_continuous,
)
from app.services.irt_rasch import MIN_RESPONSES, estimate_learner_ability, fit_rasch_model, irt_ability_band

_irt_cache_lock = threading.Lock()
_irt_snapshot: dict | None = None


def _irt_summary(db: Session, user_id: str) -> dict:
    global _irt_snapshot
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
        "ability_band": irt_ability_band(theta),
        "responses": model["responses"],
        "eligible_responses": model["eligible_responses"],
        "learners": model["learners"],
        "items": model["items"],
        "minimums": model["minimums"],
        "fast_fallback": "Cached IRT + BKT",
    }


def _compute_exam_readiness(rows: list, topic_state: list[dict], irt: dict) -> dict:
    if not rows:
        return {
            "score": 0,
            "band": "Getting Started",
            "learner_archetype": "foundation_builder",
            "archetype_label": "Foundation Builder",
        }
    accuracy = sum(1 for attempt, _ in rows if attempt.is_correct) / len(rows) * 100.0
    avg_mastery = (
        sum(item["mastery_estimate"] for item in topic_state) / len(topic_state)
        if topic_state
        else accuracy
    )
    coverage_bonus = min(15.0, len(rows) * 0.75)
    base_score = 0.45 * accuracy + 0.40 * avg_mastery + coverage_bonus
    if irt.get("learner_status") == "ready" and irt.get("theta") is not None:
        irt_scaled = max(0.0, min(100.0, 50.0 + float(irt["theta"]) * 18.0))
        readiness_score = round(0.70 * base_score + 0.30 * irt_scaled, 1)
    else:
        readiness_score = round(min(100.0, base_score), 1)

    if readiness_score < 52 or avg_mastery < 52:
        band = "Foundation Building"
        archetype = "foundation_builder"
        archetype_label = "Foundation Builder"
    elif readiness_score < 76:
        band = "Exam Progressing"
        archetype = "balanced_consolidator"
        archetype_label = "Balanced Consolidator"
    else:
        band = "GATE Ready"
        archetype = "gate_sprinter"
        archetype_label = "GATE Sprinter"

    return {
        "score": readiness_score,
        "band": band,
        "learner_archetype": archetype,
        "archetype_label": archetype_label,
    }


def build_learner_state(db: Session, user_id: str) -> dict:
    rows = db.execute(
        select(Attempt, Question)
        .join(Question, Attempt.question_id == Question.id)
        .where(Attempt.learner_id == user_id)
        .order_by(Attempt.created_at.asc(), Attempt.id.asc())
    ).all()
    subjects = defaultdict(lambda: {"attempts": 0, "correct": 0, "score": 0.0})
    topics = defaultdict(lambda: {"attempts": 0, "correct": 0, "events": [], "last_ts": None, "wrong_questions": defaultdict(int)})
    for attempt, question in rows:
        subject = subjects[question.subject]
        subject["attempts"] += 1
        subject["correct"] += int(attempt.is_correct)
        subject["score"] += attempt.score
        if question.topic:
            topic = topics[(question.subject, question.topic)]
            topic["attempts"] += 1
            topic["correct"] += int(attempt.is_correct)
            gap_days = None
            if topic["last_ts"] is not None and attempt.created_at is not None:
                try:
                    gap_days = max(0.0, (attempt.created_at - topic["last_ts"]).total_seconds() / 86400.0)
                except Exception:
                    gap_days = None
            topic["last_ts"] = attempt.created_at
            eff_diff = question.difficulty or ("easy" if question.marks <= 1 and question.question_type == "MCQ" else "hard" if question.marks >= 2 and question.question_type in {"MSQ", "NAT"} else "medium")
            topic["events"].append((bool(attempt.is_correct), eff_diff, gap_days))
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
        mastery_probability = trace_mastery_continuous(values["events"])
        predicted_correct_probability = predict_correct_probability(mastery_probability)
        topic_state.append({
            "subject": subject,
            "topic": name,
            "attempts": attempts,
            "accuracy": round(values["correct"] / attempts * 100, 1),
            "mastery_probability": round(mastery_probability, 4),
            "mastery_estimate": round(mastery_probability * 100, 1),
            "mastery_band": mastery_band(mastery_probability),
            "predicted_correct_probability": round(predicted_correct_probability, 4),
            "evidence_level": "emerging" if attempts < 3 else "developing" if attempts < 7 else "established",
            "repeated_error": any(count >= 2 for count in values["wrong_questions"].values()),
        })
    weak_topics = [item for item in topic_state if item["attempts"] >= 3 and item["mastery_estimate"] < 60]
    weak_topics.sort(key=lambda item: (item["mastery_estimate"], -item["attempts"], item["subject"], item["topic"]))
    irt = _irt_summary(db, user_id)
    exam_readiness = _compute_exam_readiness(rows, topic_state, irt)
    return {
        "subjects": subject_state,
        "topics": topic_state,
        "weak_topics": weak_topics[:5],
        "attempt_count": len(rows),
        "exam_readiness": exam_readiness,
        "knowledge_model": {
            "name": "Bayesian Knowledge Tracing",
            "parameters": {
                "initial_mastery": DEFAULT_BKT_PARAMETERS.initial_mastery,
                "learning": DEFAULT_BKT_PARAMETERS.learning,
                "guess": DEFAULT_BKT_PARAMETERS.guess,
                "slip": DEFAULT_BKT_PARAMETERS.slip,
                "source": "difficulty-weighted continuous BKT with retention awareness",
            },
        },
        "irt": irt,
    }
