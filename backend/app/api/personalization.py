from collections import defaultdict
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.questions import get_db
from app.core.auth import get_current_user
from app.models.conversation import ChatMessage, Conversation
from app.models.learner import CheatSheet, LearnerProfile, StudySession
from app.models.question import Attempt, Question
from app.services.bayesian_knowledge_tracing import trace_mastery

router = APIRouter(prefix="/api/personalization", tags=["Learner personalization"])


class ProfileInput(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)
    strongest_subject: str = Field(min_length=1, max_length=100)
    focus_subject: str = Field(min_length=1, max_length=100)
    weekly_study_hours: int = Field(ge=2, le=30)
    preferred_learning_style: Literal["balanced", "concepts", "practice"] = "balanced"
    target_exam_date: date | None = None


class PlanSelection(BaseModel):
    scenario: Literal["light", "balanced", "intensive"]


def serialize_profile(profile: LearnerProfile | None) -> dict | None:
    if not profile:
        return None
    return {
        "user_id": profile.user_id,
        "email": profile.email,
        "display_name": profile.display_name,
        "strongest_subject": profile.strongest_subject,
        "focus_subject": profile.focus_subject,
        "weekly_study_hours": profile.weekly_study_hours,
        "preferred_learning_style": profile.preferred_learning_style,
        "target_exam_date": profile.target_exam_date.isoformat() if profile.target_exam_date else None,
        "selected_plan_scenario": profile.selected_plan_scenario,
        "selected_plan_hours": profile.selected_plan_hours,
    }


def learner_subject_stats(db: Session, user_id: str) -> list[dict]:
    subjects = db.scalars(select(Question.subject).distinct().order_by(Question.subject)).all()
    totals = defaultdict(lambda: {"attempts": 0, "correct": 0, "score": 0.0})
    topic_responses = defaultdict(list)
    rows = db.execute(
        select(Question.subject, Question.topic, Attempt.is_correct, Attempt.score)
        .join(Attempt, Attempt.question_id == Question.id)
        .where(Attempt.learner_id == user_id)
        .order_by(Attempt.created_at.asc(), Attempt.id.asc())
    ).all()
    for subject, topic, is_correct, score in rows:
        totals[subject]["attempts"] += 1
        totals[subject]["correct"] += int(is_correct)
        totals[subject]["score"] += score
        if topic:
            topic_responses[(subject, topic)].append(bool(is_correct))
    topic_mastery = defaultdict(list)
    for (subject, _), responses in topic_responses.items():
        topic_mastery[subject].append(trace_mastery(responses))
    return [
        {
            "subject": subject,
            "attempts": totals[subject]["attempts"],
            "correct": totals[subject]["correct"],
            "accuracy": round(totals[subject]["correct"] / totals[subject]["attempts"] * 100, 1)
            if totals[subject]["attempts"] else None,
            "score": round(totals[subject]["score"], 2),
            "bkt_mastery": round(sum(topic_mastery[subject]) / len(topic_mastery[subject]) * 100, 1)
            if topic_mastery[subject] else None,
        }
        for subject in subjects
    ]


def build_plan_scenarios(profile: LearnerProfile, stats: list[dict]) -> list[dict]:
    base_hours = max(2, min(profile.weekly_study_hours, 30))
    hours_by_scenario = {
        "light": max(2, round(base_hours * 0.6)),
        "balanced": base_hours,
        "intensive": min(30, max(base_hours + 2, round(base_hours * 1.5))),
    }
    subjects = []
    for item in stats:
        bkt_mastery = item.get("bkt_mastery")
        accuracy = item["accuracy"] if item["accuracy"] is not None else 45
        priority = max(8, 100 - bkt_mastery if bkt_mastery is not None else 100 - accuracy)
        if item["attempts"] == 0:
            priority += 12
        if item["subject"] == profile.focus_subject:
            priority += 18
        if item["subject"] == profile.strongest_subject:
            priority = max(8, priority - 10)
        subjects.append({**item, "priority": priority})
    subjects.sort(key=lambda item: (-item["priority"], item["subject"]))
    if not subjects:
        return []
    day_names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    if profile.preferred_learning_style == "concepts":
        activity = "Review concepts, worked examples, and your notes"
    elif profile.preferred_learning_style == "practice":
        activity = "Solve a timed MCQ, MSQ, and NAT set, then review mistakes"
    else:
        activity = "Study one concept, solve practice questions, and note takeaways"
    scenarios = []
    for name, weekly_hours in hours_by_scenario.items():
        session_count = max(2, round(weekly_hours * 60 / 45))
        allocations = {item["subject"]: 0 for item in subjects}
        sessions = []
        for index in range(session_count):
            subject = min(
                subjects,
                key=lambda item: (allocations[item["subject"]] / item["priority"], -item["priority"], item["subject"]),
            )
            allocations[subject["subject"]] += 1
            sessions.append({
                "day": day_names[index % len(day_names)],
                "subject": subject["subject"],
                "duration_minutes": 45,
                "activity": activity,
                "why": "Build consistency in this subject" if subject["attempts"] == 0 else (
                    f"BKT topic mastery average: {subject['bkt_mastery']}%" if subject.get("bkt_mastery") is not None
                    else f"Current accuracy: {subject['accuracy']}%"
                ),
            })
        scenarios.append({
            "id": name,
            "title": {"light": "Light", "balanced": "Balanced", "intensive": "Intensive"}[name],
            "weekly_hours": weekly_hours,
            "sessions": sessions,
            "subject_minutes": {
                subject: count * 45
                for subject, count in allocations.items()
                if count
            },
        })
    return scenarios


@router.get("/profile")
def get_profile(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    profile = db.get(LearnerProfile, current_user["id"])
    return {"profile": serialize_profile(profile)}


@router.put("/profile")
def save_profile(
    request: ProfileInput,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    available_subjects = set(db.scalars(select(Question.subject).distinct()).all())
    if request.strongest_subject not in available_subjects or request.focus_subject not in available_subjects:
        raise HTTPException(status_code=422, detail="Choose subjects from the available GATE DA question bank.")
    profile = db.get(LearnerProfile, current_user["id"])
    if profile is None:
        profile = LearnerProfile(user_id=current_user["id"], email=current_user.get("email"))
        db.add(profile)
    profile.email = current_user.get("email")
    profile.display_name = request.display_name.strip()
    profile.strongest_subject = request.strongest_subject
    profile.focus_subject = request.focus_subject
    profile.weekly_study_hours = request.weekly_study_hours
    profile.preferred_learning_style = request.preferred_learning_style
    profile.target_exam_date = request.target_exam_date
    profile.selected_plan_scenario = "balanced"
    profile.selected_plan_hours = request.weekly_study_hours
    profile.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(profile)
    return {"profile": serialize_profile(profile)}


@router.get("/plan")
def get_learning_plan(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    profile = db.get(LearnerProfile, current_user["id"])
    if profile is None:
        raise HTTPException(status_code=409, detail="Complete learner onboarding to generate your plan.")
    stats = learner_subject_stats(db, current_user["id"])
    scenarios = build_plan_scenarios(profile, stats)
    plan = {
        "profile": serialize_profile(profile),
        "subjects": stats,
        "scenarios": scenarios,
        "selected_scenario": profile.selected_plan_scenario,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
    profile.last_plan_json = plan
    profile.updated_at = datetime.now(timezone.utc)
    db.commit()
    return plan


@router.post("/plan/select")
def select_learning_plan(
    request: PlanSelection,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    profile = db.get(LearnerProfile, current_user["id"])
    if profile is None:
        raise HTTPException(status_code=409, detail="Complete learner onboarding to choose a plan.")
    scenarios = build_plan_scenarios(profile, learner_subject_stats(db, current_user["id"]))
    selected = next((scenario for scenario in scenarios if scenario["id"] == request.scenario), None)
    if selected is None:
        raise HTTPException(status_code=422, detail="This plan is not available yet.")
    profile.selected_plan_scenario = selected["id"]
    profile.selected_plan_hours = selected["weekly_hours"]
    profile.updated_at = datetime.now(timezone.utc)
    db.commit()
    return {"profile": serialize_profile(profile), "selected_plan": selected}


class ClearHistoryRequest(BaseModel):
    scope: Literal["chats", "cheat_sheets", "study_sessions"] = "chats"


@router.get("/privacy/export")
def export_learner_data(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["id"]
    profile = db.get(LearnerProfile, uid)
    attempts_count = db.scalar(select(func.count(Attempt.id)).where(Attempt.learner_id == uid)) or 0
    conversations_count = db.scalar(select(func.count(Conversation.id)).where(Conversation.user_id == uid)) or 0
    sheets_count = db.scalar(select(func.count(CheatSheet.id)).where(CheatSheet.learner_id == uid)) or 0
    study_seconds = db.scalar(select(func.coalesce(func.sum(StudySession.active_seconds), 0)).where(StudySession.learner_id == uid)) or 0
    return {
        "user_id": uid,
        "profile": serialize_profile(profile),
        "records": {
            "attempts": int(attempts_count),
            "conversations": int(conversations_count),
            "cheat_sheets": int(sheets_count),
            "active_study_seconds": int(study_seconds),
        },
        "exported_at": datetime.now(timezone.utc).isoformat(),
    }


@router.post("/privacy/clear-history")
def clear_learner_history(
    request: ClearHistoryRequest,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["id"]
    if request.scope == "chats":
        db.execute(delete(ChatMessage).where(ChatMessage.user_id == uid))
        db.execute(delete(Conversation).where(Conversation.user_id == uid))
    elif request.scope == "cheat_sheets":
        db.execute(delete(CheatSheet).where(CheatSheet.learner_id == uid))
    else:
        db.execute(delete(StudySession).where(StudySession.learner_id == uid))
    db.commit()
    return {"cleared": request.scope}
