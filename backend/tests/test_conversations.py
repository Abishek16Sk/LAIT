import unittest
from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.conversations import ConversationInput, create_conversation, get_conversation_messages, list_conversations
from app.api.tutor import TutorMessage, tutor_chat
from app.core.database import Base
from app.models.conversation import ChatMessage, Conversation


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


if __name__ == "__main__":
    unittest.main()
