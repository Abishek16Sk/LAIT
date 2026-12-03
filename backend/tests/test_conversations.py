import unittest
from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.conversations import ConversationInput, create_conversation, get_conversation_messages, list_conversations
from app.api.tutor import TutorMessage, retrieve_question_context, tutor_chat
from app.core.database import Base
from app.models.conversation import ChatMessage, Conversation
from app.models.question import Question


class ConversationWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.session_factory = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.session = self.session_factory()
        self.user = {"id": "learner-test-chat-001"}

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def test_conversation_title_messages_and_chat_retrieval_persist(self):
        first_message = "Explain eigenvalues in PCA"
        created = create_conversation(ConversationInput(first_message=first_message), self.session, self.user)
        conversation_id = created["conversation"]["id"]

        with patch("app.api.tutor.retrieve_reference_context", return_value=(None, [])), patch(
            "app.api.tutor.retrieve_question_context", return_value=(None, [])
        ), patch("app.api.tutor.generate_tutor_response", side_effect=["Eigenvalues show variance.", "They rank the principal components."]) as generate:
            first = tutor_chat(
                TutorMessage(
                    message=first_message,
                    conversation_id=conversation_id,
                    user_message_id=created["user_message_id"],
                ),
                self.session,
                self.user,
            )
            second = tutor_chat(
                TutorMessage(message="How are they used to rank components?", conversation_id=conversation_id),
                self.session,
                self.user,
            )

        self.assertEqual(first["conversation"]["title"], first_message)
        self.assertEqual(second["conversation"]["id"], conversation_id)
        self.assertIn(first_message, generate.call_args_list[1].args[3])
        self.assertEqual(generate.call_args_list[0].args[4]["mode"], "explain")
        saved = get_conversation_messages(conversation_id, self.session, self.user)
        self.assertEqual([item["role"] for item in saved["messages"]], ["user", "assistant", "user", "assistant"])
        self.assertEqual(saved["messages"][0]["content"], first_message)
        self.assertEqual(len(list_conversations(self.session, self.user)["conversations"]), 1)

    def test_chat_history_is_scoped_to_the_signed_in_user(self):
        created = create_conversation(ConversationInput(first_message="A private learner question"), self.session, self.user)
        with self.assertRaises(HTTPException) as error:
            get_conversation_messages(created["conversation"]["id"], self.session, {"id": "different-learner"})
        self.assertEqual(error.exception.status_code, 404)
        self.assertEqual(self.session.query(Conversation).count(), 1)
        self.assertEqual(self.session.query(ChatMessage).count(), 1)

    def test_subject_profile_does_not_inject_unrelated_question_context(self):
        self.session.add_all([
            Question(
                source_id=1, source_key="prob-question", subject="Probability and Statistics", topic="Binomial distribution",
                question_number=1, question_type="MCQ", marks=1, negative_marks=0.25,
                question_text="A binomial random variable has success probability p. Find its mean.",
                options=["np", "n/p"], correct_answer={"index": 0}, explanation="The mean is np.",
            ),
            Question(
                source_id=1, source_key="linear-question", subject="Linear Algebra", topic="Eigenvalues",
                question_number=2, question_type="MCQ", marks=1, negative_marks=0.25,
                question_text="Find the eigenvalues of a diagonal matrix.", options=["diagonal entries"],
                correct_answer={"index": 0}, explanation="They are the diagonal entries.",
            ),
        ])
        self.session.commit()
        context, sources = retrieve_question_context(self.session, "Explain PCA", "Probability and Statistics")
        self.assertIsNone(context)
        self.assertEqual(sources, [])

    def test_duplicate_first_user_message_is_not_saved_twice(self):
        created = create_conversation(ConversationInput(first_message="Explain PCA"), self.session, self.user)
        with patch("app.api.tutor.retrieve_reference_context", return_value=(None, [])), patch(
            "app.api.tutor.retrieve_question_context", return_value=(None, [])
        ), patch("app.api.tutor.generate_tutor_response", return_value="PCA finds high-variance directions."):
            with self.assertRaises(HTTPException) as error:
                tutor_chat(TutorMessage(message="Explain PCA", conversation_id=created["conversation"]["id"]), self.session, self.user)
        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(self.session.query(ChatMessage).count(), 1)


if __name__ == "__main__":
    unittest.main()
