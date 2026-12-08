from collections import defaultdict
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.models.question import Attempt, Question
from app.services.learner_state import build_learner_state

DIFFICULTY_LEVELS = ("easy", "medium", "hard")


def effective_difficulty(question: Question, pass_rate: float | None = None) -> str:
    """Return 'easy', 'medium', or 'hard' from explicit metadata, empirical pass rate, or GATE structure."""
    if question.difficulty:
        normalized = question.difficulty.strip().lower()
        if normalized in DIFFICULTY_LEVELS:
            return normalized
    if pass_rate is not None:
        if pass_rate >= 0.70:
            return "easy"
        if pass_rate >= 0.40:
            return "medium"
        return "hard"
    if question.marks <= 1 and question.question_type == "MCQ":
        return "easy"
    if question.marks >= 2 and question.question_type in {"MSQ", "NAT"}:
        return "hard"
    return "medium"


def question_pass_rates(db: Session, min_attempts: int = 3) -> dict[int, float]:
    """Compute empirical pass rates for questions with enough recorded attempts."""
    rows = db.execute(
        select(
            Attempt.question_id,
            func.count(Attempt.id),
            func.sum(case((Attempt.is_correct.is_(True), 1), else_=0)),
        ).group_by(Attempt.question_id)
    ).all()
    rates: dict[int, float] = {}
    for question_id, total, correct in rows:
        if total and total >= min_attempts:
            rates[question_id] = float(correct or 0) / float(total)
    return rates


def recommend_difficulty_for_learner(
    db: Session,
    learner_id: str,
    subject: str | None = None,
) -> dict:
    """Choose adaptive quiz difficulty from recent performance and BKT topic mastery."""
    statement = (
        select(Attempt.is_correct, Question.subject, Question.topic)
        .join(Question, Attempt.question_id == Question.id)
        .where(Attempt.learner_id == learner_id)
        .order_by(Attempt.created_at.desc(), Attempt.id.desc())
        .limit(12)
    )
    all_recent = db.execute(statement).all()
    scoped_recent = [row for row in all_recent if subject and row[1] == subject]
    recent = scoped_recent if len(scoped_recent) >= 2 else all_recent

    learner_state = build_learner_state(db, learner_id)
    weak_topics = [
        item for item in learner_state["weak_topics"]
        if not subject or item["subject"] == subject
    ]

    if not recent:
        return {
            "difficulty": "medium",
            "recent_accuracy": None,
            "weak_topics": [item["topic"] for item in weak_topics],
            "reason": "Starting at Medium difficulty while collecting your first responses.",
        }

    recent_accuracy = round(sum(1 for row in recent if row[0]) / len(recent) * 100, 1)
    if recent_accuracy < 55 or (weak_topics and recent_accuracy < 70):
        topic_note = f" (focusing on {weak_topics[0]['topic']})" if weak_topics else ""
        return {
            "difficulty": "easy",
            "recent_accuracy": recent_accuracy,
            "weak_topics": [item["topic"] for item in weak_topics],
            "reason": (
                f"Adapted to Easy{topic_note} based on {recent_accuracy}% recent accuracy "
                "to rebuild confidence and core concepts."
            ),
        }
    if recent_accuracy >= 75 and len(recent) >= 3 and not weak_topics:
        return {
            "difficulty": "hard",
            "recent_accuracy": recent_accuracy,
            "weak_topics": [],
            "reason": (
                f"Stepped up to Hard based on {recent_accuracy}% recent accuracy "
                "to keep challenging your mastery."
            ),
        }
    return {
        "difficulty": "medium",
        "recent_accuracy": recent_accuracy,
        "weak_topics": [item["topic"] for item in weak_topics],
        "reason": f"Selected Medium difficulty based on {recent_accuracy}% recent accuracy.",
    }


def select_adaptive_questions(
    db: Session,
    learner_id: str,
    subject: str | None = None,
    target_difficulty: str = "auto",
    count: int = 10,
    focus_weak: bool = False,
) -> dict:
    """Select an ordered set of questions matched to target or adaptive difficulty."""
    normalized_subject = subject if subject and subject != "All subjects" else None
    recommendation = recommend_difficulty_for_learner(db, learner_id, normalized_subject)
    chosen = (
        recommendation["difficulty"]
        if target_difficulty == "auto" or target_difficulty not in DIFFICULTY_LEVELS
        else target_difficulty
    )
    reason = (
        recommendation["reason"]
        if target_difficulty == "auto" or target_difficulty not in DIFFICULTY_LEVELS
        else f"Manual difficulty selected: {chosen.title()}."
    )

    query = select(Question)
    if normalized_subject:
        query = query.where(Question.subject == normalized_subject)
    pool = db.scalars(query.order_by(Question.subject, Question.question_number)).all()

    rates = question_pass_rates(db)
    attempted_rows = db.execute(
        select(Attempt.question_id, Attempt.is_correct)
        .where(Attempt.learner_id == learner_id)
    ).all()
    attempted_stats: dict[int, list[bool]] = defaultdict(list)
    for qid, is_correct in attempted_rows:
        attempted_stats[qid].append(bool(is_correct))

    weak_topic_set = set(recommendation["weak_topics"])
    difficulty_order = {
        "easy": {"easy": 0, "medium": 1, "hard": 2},
        "medium": {"medium": 0, "easy": 1, "hard": 2},
        "hard": {"hard": 0, "medium": 1, "easy": 2},
    }[chosen]

    ranked = []
    for q in pool:
        eff = effective_difficulty(q, rates.get(q.id))
        attempts_for_q = attempted_stats.get(q.id, [])
        unattempted_rank = 0 if not attempts_for_q else (1 if not all(attempts_for_q) else 2)
        weak_rank = 0 if (focus_weak and q.topic and q.topic in weak_topic_set) else 1
        ranked.append((
            difficulty_order[eff],
            unattempted_rank,
            weak_rank,
            q.question_number,
            q.id,
            eff,
            q,
        ))
    ranked.sort(key=lambda item: item[:5])
    selected = ranked[:count]
    return {
        "recommended_difficulty": recommendation["difficulty"],
        "selected_difficulty": chosen,
        "recent_accuracy": recommendation["recent_accuracy"],
        "weak_topics": recommendation["weak_topics"],
        "adaptation_reason": reason,
        "questions": [(item[6], item[5]) for item in selected],
    }
