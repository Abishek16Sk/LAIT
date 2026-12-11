from datetime import date, datetime, timezone

from sqlalchemy import Date, DateTime, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class LearnerProfile(Base):
    __tablename__ = "learner_profiles"

    user_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    display_name: Mapped[str] = mapped_column(String(100))
    strongest_subject: Mapped[str] = mapped_column(String(100))
    focus_subject: Mapped[str] = mapped_column(String(100))
    weekly_study_hours: Mapped[int] = mapped_column(Integer, default=5)
    preferred_learning_style: Mapped[str] = mapped_column(String(30), default="balanced")
    target_exam_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    selected_plan_scenario: Mapped[str] = mapped_column(String(20), default="balanced")
    selected_plan_hours: Mapped[int] = mapped_column(Integer, default=5)
    last_plan_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class StudySession(Base):
    __tablename__ = "study_sessions"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    learner_id: Mapped[str] = mapped_column(String(80), index=True)
    activity_type: Mapped[str] = mapped_column(String(40), default="tutor")
    subject: Mapped[str | None] = mapped_column(String(100), nullable=True)
    active_seconds: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)


class CheatSheet(Base):
    __tablename__ = "cheat_sheets"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    learner_id: Mapped[str] = mapped_column(String(80), index=True)
    subject: Mapped[str] = mapped_column(String(100), index=True)
    learner_tier: Mapped[str] = mapped_column(String(40))
    title: Mapped[str] = mapped_column(String(200))
    content_markdown: Mapped[str] = mapped_column(Text)
    sources: Mapped[list] = mapped_column(JSON, default=list)
    metadata_json: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)
