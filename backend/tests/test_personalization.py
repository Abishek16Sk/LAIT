import unittest

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.personalization import (
    PlanSelection,
    ProfileInput,
    get_learning_plan,
    save_profile,
    select_learning_plan,
)
from app.core.database import Base
from app.models.learner import LearnerProfile
from app.models.question import Attempt, Question


class LearnerPlanTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.factory = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.user = {"id": "10000000-0000-0000-0000-000000000001", "email": "learner@example.test"}
        with self.factory() as db:
            db.add_all([
                Question(
                    source_id=1,
                    subject="Linear Algebra",
                    question_number=1,
                    question_type="MCQ",
                    marks=1,
                    question_text="Choose one.",
                    options=["A", "B"],
                    correct_answer={"index": 0},
                ),
                Question(
                    source_id=2,
                    subject="Probability and Statistics",
                    question_number=1,
                    question_type="NAT",
                    marks=1,
                    question_text="Find the value.",
                    options=None,
                    correct_answer={"min": 1, "max": 1},
                ),
            ])
            db.commit()

    def tearDown(self):
        self.engine.dispose()

    def test_profile_is_saved_and_plan_adapts_to_accuracy(self):
        with self.factory() as db:
            saved = save_profile(
                ProfileInput(
                    display_name="Learner",
                    strongest_subject="Linear Algebra",
                    focus_subject="Probability and Statistics",
                    weekly_study_hours=5,
                    preferred_learning_style="practice",
                ),
                db,
                self.user,
            )
            self.assertEqual(saved["profile"]["focus_subject"], "Probability and Statistics")
            probability_question = db.query(Question).filter_by(subject="Probability and Statistics").one()
            db.add(Attempt(
                learner_id=self.user["id"],
                question_id=probability_question.id,
                submitted_answer={"value": 0},
                is_correct=False,
                score=0,
            ))
            db.commit()

            plan = get_learning_plan(db, self.user)
            self.assertEqual([item["id"] for item in plan["scenarios"]], ["light", "balanced", "intensive"])
            balanced = next(item for item in plan["scenarios"] if item["id"] == "balanced")
            self.assertGreater(
                balanced["subject_minutes"]["Probability and Statistics"],
                balanced["subject_minutes"]["Linear Algebra"],
            )
            profile = db.get(LearnerProfile, self.user["id"])
            self.assertEqual(profile.last_plan_json["selected_scenario"], "balanced")

            selected = select_learning_plan(PlanSelection(scenario="light"), db, self.user)
            self.assertEqual(selected["profile"]["selected_plan_scenario"], "light")
            self.assertEqual(selected["profile"]["weekly_study_hours"], 5)


if __name__ == "__main__":
    unittest.main()
