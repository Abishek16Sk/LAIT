import unittest
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.cheat_sheets import CheatSheetRequest, create_cheat_sheet, download_cheat_sheet_pdf, list_cheat_sheets
from app.api.conversations import ConversationInput, create_conversation, delete_conversation, list_conversations
from app.api.personalization import ClearHistoryRequest, clear_learner_history, export_learner_data
from app.api.progress import StudyTimeInput, learner_progress, record_study_time
from app.core.database import Base
from app.models.question import Attempt, Question
from app.services.bayesian_knowledge_tracing import mastery_band, trace_mastery_continuous
from app.services.irt_rasch import item_information


class CheatSheetsAndEngineTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session_factory = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.session = self.session_factory()
        self.user = {"id": "learner-cs-test-001", "email": "test@example.com"}

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def test_continuous_bkt_and_rasch_information(self):
        low = trace_mastery_continuous([(False, "easy", None), (False, "medium", 1.0)])
        high = trace_mastery_continuous([(True, "hard", None), (True, "hard", 1.0)])
        self.assertLess(low, high)
        self.assertEqual(mastery_band(low), "foundational")
        self.assertEqual(mastery_band(0.82), "proficient")
        self.assertAlmostEqual(item_information(0.0, 0.0), 0.25)
        self.assertLess(item_information(2.5, 0.0), 0.15)

    def test_personalized_cheat_sheet_and_reportlab_pdf(self):
        q = Question(
            source_id=1, source_key="cs-prob-1", subject="Probability and Statistics", topic="Normal Distribution",
            question_number=1, question_type="MCQ", marks=1, negative_marks=0.33,
            question_text="What does standard deviation control in a normal curve?",
            options=["Spread", "Mean"], correct_answer={"index": 0}, explanation="Sigma controls spread.",
        )
        self.session.add(q)
        self.session.flush()
        for _ in range(3):
            self.session.add(Attempt(learner_id=self.user["id"], question_id=q.id, submitted_answer={"index": 1}, is_correct=False, score=-0.33))
        self.session.commit()

        fake_md = (
            "## 1. Personalized Focus & Readiness Strategy\n"
            "Focus on **Normal Distribution** ($\\mu$, $\\sigma$).\n\n"
            "| Parameter | Role |\n| --- | --- |\n| Mean $\\mu$ | Center |\n| Std $\\sigma$ | Spread |\n\n"
            "## 2. Quick Checklist\n- Check variance $\\sigma^2$ vs $\\sigma$."
        )
        with patch("app.services.cheat_sheet.generate_structured_content", return_value=fake_md):
            res = create_cheat_sheet(
                CheatSheetRequest(subject="Probability and Statistics", learner_tier="auto"),
                self.session,
                self.user,
            )
        sheet = res["cheat_sheet"]
        self.assertEqual(sheet["learner_tier"], "foundation_builder")
        self.assertIn("Normal Distribution", sheet["content_markdown"])
        self.assertEqual(len(list_cheat_sheets(self.session, self.user)["cheat_sheets"]), 1)

        pdf_resp = download_cheat_sheet_pdf(sheet["id"], self.session, self.user)
        self.assertEqual(pdf_resp.media_type, "application/pdf")
        self.assertTrue(pdf_resp.body.startswith(b"%PDF"))

    def test_study_time_tracking_and_privacy_controls(self):
        record_study_time(
            self.user["id"],
            StudyTimeInput(activity_type="visual_lab", subject="Calculus and Optimization", active_seconds=120),
            self.session,
            self.user,
        )
        prog = learner_progress(self.user["id"], self.session, self.user)
        self.assertEqual(prog["active_study_seconds"], 120)
        self.assertGreaterEqual(prog["study_seconds"], 120)
        self.assertIn("exam_readiness", prog["learner_model"])

        conv = create_conversation(ConversationInput(first_message="Delete me test"), self.session, self.user)
        cid = conv["conversation"]["id"]
        delete_conversation(cid, self.session, self.user)
        self.assertEqual(list_conversations(self.session, self.user)["conversations"], [])

        exported = export_learner_data(self.session, self.user)
        self.assertEqual(exported["records"]["active_study_seconds"], 120)
        clear_learner_history(ClearHistoryRequest(scope="study_sessions"), self.session, self.user)
        exported_after = export_learner_data(self.session, self.user)
        self.assertEqual(exported_after["records"]["active_study_seconds"], 0)


if __name__ == "__main__":
    unittest.main()
