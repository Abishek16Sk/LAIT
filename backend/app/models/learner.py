from datetime import date, datetime, timezone

from sqlalchemy import Date, DateTime, Integer, JSON, String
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
