import unittest
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.conversations import ConversationInput, create_conversation
from app.api.tutor import TutorMessage, retrieve_question_context, tutor_chat
from app.core.database import Base
from app.models.conversation import ChatMessage
from app.models.question import Attempt, Question
from app.services.adaptive_quiz import effective_difficulty, select_adaptive_questions
from app.services.retrieval import retrieve_reference_context
from app.services import gemini, tutor_provider


class AdaptiveAndRagTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session_factory = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.session = self.session_factory()
        self.user = {"id": "learner-adaptive-001"}

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def test_probability_and_calculus_knowledge_chunks_are_retrieved(self):
        prob_ctx, prob_sources = retrieve_reference_context(
            "normal distribution mean standard deviation variance interval",
            subject="Probability and Statistics",
        )
        self.assertIsNotNone(prob_ctx)
        self.assertIn("Normal (Gaussian) Distribution", prob_ctx)
        self.assertTrue(any(src["label"] == "Probability And Statistics" for src in prob_sources))

        calc_ctx, calc_sources = retrieve_reference_context(
            "gradient descent learning rate alpha convergence curvature",
            subject="Calculus and Optimization",
        )
        self.assertIsNotNone(calc_ctx)
        self.assertIn("Gradient Descent", calc_ctx)
        self.assertTrue(any(src["label"] == "Calculus And Optimization" for src in calc_sources))

    def test_single_newline_knowledge_file_splits_into_granular_chunks(self):
        ml_ctx, _ = retrieve_reference_context("supervised learning labeled dataset regression")
        self.assertIsNotNone(ml_ctx)
        # Ensure we didn't dump the entire 5KB file as one single chunk
        self.assertLess(len(ml_ctx), 2500)

    def test_question_context_filters_by_subject_and_llm_failure_allows_retry(self):
        self.session.add_all([
            Question(
                source_id=1, source_key="prob-norm", subject="Probability and Statistics", topic="Normal distribution",
                question_number=1, question_type="MCQ", marks=1, negative_marks=0.25,
                question_text="For a normal distribution, what happens as standard deviation increases?",
                options=["Curve flattens", "Curve narrows"], correct_answer={"index": 0}, explanation="Spread increases.",
            ),
            Question(
                source_id=2, source_key="calc-norm", subject="Calculus and Optimization", topic="Gradient descent",
                question_number=1, question_type="MCQ", marks=1, negative_marks=0.25,
                question_text="What does a large learning rate cause in gradient descent?",
                options=["Overshoot", "Zero step"], correct_answer={"index": 0}, explanation="Can diverge.",
            ),
        ])
        self.session.commit()

        ctx, sources = retrieve_question_context(
            self.session,
            "normal distribution standard deviation",
            "Probability and Statistics",
        )
        self.assertIsNotNone(ctx)
        self.assertEqual(len(sources), 1)
        self.assertIn("Probability and Statistics", sources[0]["label"])

        created = create_conversation(ConversationInput(first_message="Explain normal curve"), self.session, self.user)
        cid = created["conversation"]["id"]

        # New follow-up message fails on first LLM attempt -> should clean up orphan user message so retry doesn't 409
        with patch("app.api.tutor.generate_tutor_response", side_effect=RuntimeError("Temporary outage")):
            with self.assertRaises(Exception):
                tutor_chat(
                    TutorMessage(
                        message="Explain normal standard deviation",
                        subject="Probability and Statistics",
                        visualization_context="Normal(mu=0, sigma=1.5)",
                        conversation_id=cid,
                    ),
                    self.session,
                    self.user,
                )

        # Retry the exact same message when LLM recovers -> succeeds and passes subject + viz context
        with patch("app.api.tutor.generate_tutor_response", return_value="Larger sigma widens the bell curve.") as gen:
            res = tutor_chat(
                TutorMessage(
                    message="Explain normal standard deviation",
                    subject="Probability and Statistics",
                    visualization_context="Normal(mu=0, sigma=1.5)",
                    conversation_id=cid,
                ),
                self.session,
                self.user,
            )
        self.assertEqual(res["response"], "Larger sigma widens the bell curve.")
        self.assertEqual(gen.call_args.args[1], "Probability and Statistics")
        self.assertIn("Normal(mu=0, sigma=1.5)", gen.call_args.args[2])
        self.assertIn("teaching_reason", res)
        self.assertEqual(self.session.query(ChatMessage).filter(ChatMessage.conversation_id == cid).count(), 3)

    def test_adaptive_quiz_steps_down_on_low_score_and_up_on_high_score(self):
        q_easy = Question(
            source_id=10, source_key="q-easy", subject="Probability and Statistics", topic="Basics",
            question_number=1, question_type="MCQ", marks=1, negative_marks=0.33,
            question_text="Easy MCQ", options=["A", "B"], correct_answer={"index": 0},
        )
        q_med = Question(
            source_id=11, source_key="q-med", subject="Probability and Statistics", topic="Basics",
            question_number=2, question_type="MCQ", marks=2, negative_marks=0.66,
            question_text="Medium MCQ", options=["A", "B"], correct_answer={"index": 0},
        )
        q_hard = Question(
            source_id=12, source_key="q-hard", subject="Probability and Statistics", topic="Basics",
            question_number=3, question_type="NAT", marks=2, negative_marks=0,
            question_text="Hard NAT", options=None, correct_answer={"min": 1, "max": 1},
        )
        self.session.add_all([q_easy, q_med, q_hard])
        self.session.flush()

        self.assertEqual(effective_difficulty(q_easy), "easy")
        self.assertEqual(effective_difficulty(q_med), "medium")
        self.assertEqual(effective_difficulty(q_hard), "hard")

        # Simulate 3 incorrect attempts -> adaptive selection should step down to easy
        for q in (q_med, q_hard, q_easy):
            self.session.add(Attempt(learner_id="low-scorer", question_id=q.id, submitted_answer={"index": 1}, is_correct=False, score=0))
        # Simulate 3 correct attempts -> adaptive selection should step up to hard
        for q in (q_easy, q_med, q_hard):
            self.session.add(Attempt(learner_id="high-scorer", question_id=q.id, submitted_answer={"index": 0}, is_correct=True, score=1))
        self.session.commit()

        low_set = select_adaptive_questions(self.session, "low-scorer", subject="Probability and Statistics")
        self.assertEqual(low_set["recommended_difficulty"], "easy")
        self.assertEqual(low_set["questions"][0][1], "easy")

        high_set = select_adaptive_questions(self.session, "high-scorer", subject="Probability and Statistics")
        self.assertEqual(high_set["recommended_difficulty"], "hard")
        self.assertEqual(high_set["questions"][0][1], "hard")

    def test_gemini_fallback_chain_and_huggingface_backup_power(self):
        import os
        from types import SimpleNamespace

        calls = []

        def fake_generate_content(model, contents, config=None):
            calls.append(model)
            if model == "gemini-3.5-flash-lite":
                raise RuntimeError("503 primary slow/unavailable")
            return SimpleNamespace(text=f"Fast answer from {model}")

        fake_client = SimpleNamespace(models=SimpleNamespace(generate_content=fake_generate_content))
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key", "GEMINI_MODEL": "gemini-3.5-flash-lite"}), patch(
            "app.services.gemini._client", return_value=fake_client
        ):
            ans = gemini.generate_tutor_response("Explain variance")
        self.assertEqual(ans, "Fast answer from gemini-3-flash-preview")
        self.assertEqual(calls, ["gemini-3.5-flash-lite", "gemini-3-flash-preview"])

        # When all Gemini attempts fail, tutor_provider falls back to Hugging Face open-weight
        with patch.dict(os.environ, {"LLM_PROVIDER": "gemini"}), patch(
            "app.services.gemini.generate_tutor_response", side_effect=RuntimeError("All Gemini timed out")
        ), patch("app.services.tutor_provider._hf_available", return_value=True), patch(
            "app.services.local_model.generate_local_response", return_value="HF backup answer"
        ):
            backup = tutor_provider.generate_tutor_response("Explain variance")
        self.assertEqual(backup, "HF backup answer")
        self.assertEqual(tutor_provider.last_used_provider(), "huggingface:fallback")


if __name__ == "__main__":
    unittest.main()
