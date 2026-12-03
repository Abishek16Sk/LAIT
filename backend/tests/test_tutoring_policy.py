import unittest

from app.services.learner_state import build_learner_state
from app.services.tutoring_policy import choose_tutoring_decision
from app.core.database import Base
from app.models.question import Attempt, Question
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


class TutoringPolicyTests(unittest.TestCase):
    def test_modes_follow_current_prompt(self):
        state = {"weak_topics": [], "attempt_count": 0}
        self.assertEqual(choose_tutoring_decision("Explain eigenvectors simply", state)["mode"], "explain")
        self.assertEqual(choose_tutoring_decision("Give me another practice question", state)["mode"], "practice")
        self.assertEqual(choose_tutoring_decision("I am stuck solving this equation", state)["mode"], "guide")
        self.assertEqual(choose_tutoring_decision("Review my wrong answer", state)["mode"], "reflect")
        self.assertEqual(choose_tutoring_decision("I scored poorly and feel hopeless", state)["mode"], "encourage")

    def test_bkt_gap_and_calibrated_irt_shape_tutor_guidance(self):
        state = {
            "weak_topics": [{"subject": "Linear Algebra", "topic": "Eigenvalues", "attempts": 4, "mastery_estimate": 42}],
            "irt": {"status": "calibrated", "ability_band": "intermediate"},
        }
        decision = choose_tutoring_decision("Explain eigenvalues", state)
        self.assertIn("starting level", decision["instruction"])
        self.assertIn("Eigenvalues", decision["learner_evidence"])

    def test_one_wrong_attempt_does_not_create_weak_topic(self):
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(bind=engine)
        factory = sessionmaker(bind=engine)
        with factory() as db:
            question = Question(
                source_id=1, source_key="eigen-test", subject="Linear Algebra", topic="Eigenvalues",
                question_number=1, question_type="MCQ", marks=1, question_text="Find the eigenvalue.",
                options=["1", "2"], correct_answer={"index": 0},
            )
            db.add(question)
            db.flush()
            db.add(Attempt(learner_id="learner-state-001", question_id=question.id, submitted_answer={"index": 1}, is_correct=False, score=0))
            db.commit()
            state = build_learner_state(db, "learner-state-001")
        engine.dispose()
        self.assertEqual(state["attempt_count"], 1)
        self.assertEqual(state["weak_topics"], [])
        self.assertEqual(state["topics"][0]["evidence_level"], "emerging")


if __name__ == "__main__":
    unittest.main()
