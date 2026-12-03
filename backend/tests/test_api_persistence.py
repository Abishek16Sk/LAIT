import unittest

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.progress import learner_progress
from app.api.questions import AnswerSubmission, get_questions
from app.core.database import Base
from app.api.questions import submit_answer_by_id
from app.models.question import Question


class QuestionApiPersistenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=cls.engine)
        cls.session_factory = sessionmaker(bind=cls.engine, expire_on_commit=False)

        with cls.session_factory() as session:
            session.add_all([
                Question(
                    source_id=101,
                    subject="Linear Algebra",
                    topic="Matrices",
                    question_number=1,
                    question_type="MCQ",
                    marks=2,
                    negative_marks=2 / 3,
                    question_text="Choose the correct option.",
                    options=["A", "B"],
                    correct_answer={"index": 0},
                    explanation="The first option is correct.",
                ),
                Question(
                    source_id=101,
                    subject="Machine Learning and Artificial Intelligence",
                    topic="Regression",
                    question_number=1,
                    question_type="NAT",
                    marks=1,
                    negative_marks=0,
                    question_text="Enter the value.",
                    options=None,
                    correct_answer={"min": 2.4, "max": 2.5},
                    explanation="The value lies in the answer range.",
                ),
            ])
            session.commit()

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()

    def test_subject_filter_and_id_answer_submission_persist_attempt(self):
        with self.session_factory() as session:
            response = get_questions("Linear Algebra", 500, 0, session)
            self.assertEqual(response["total"], 1)
            question_id = response["questions"][0]["id"]
            current_user = {"id": "learner-test-0001"}
            answer = submit_answer_by_id(
                question_id,
                AnswerSubmission(learner_id="learner-test-0001", index=1),
                session,
                current_user,
            )
            self.assertFalse(answer["is_correct"])
            self.assertAlmostEqual(answer["score"], -2 / 3)
            self.assertIsNotNone(answer["attempt_id"])

    def test_duplicate_question_numbers_across_subjects_and_progress(self):
        with self.session_factory() as session:
            questions = get_questions("Machine Learning and Artificial Intelligence", 500, 0, session)
            question_id = questions["questions"][0]["id"]
            current_user = {"id": "learner-test-0002"}
            answer = submit_answer_by_id(
                question_id,
                AnswerSubmission(learner_id="learner-test-0002", value=2.45),
                session,
                current_user,
            )
            self.assertTrue(answer["is_correct"])
            progress = learner_progress("learner-test-0002", session, current_user)
            self.assertEqual(progress["attempts"], 1)
            self.assertEqual(progress["accuracy"], 100)
            self.assertEqual(progress["subjects"][0]["subject"], "Machine Learning and Artificial Intelligence")
            self.assertEqual(progress["recommendation"]["subject"], "Machine Learning and Artificial Intelligence")
            self.assertEqual(progress["learner_model"]["knowledge_model"]["name"], "Bayesian Knowledge Tracing")
            self.assertEqual(progress["learner_model"]["irt"]["status"], "collecting")


if __name__ == "__main__":
    unittest.main()
