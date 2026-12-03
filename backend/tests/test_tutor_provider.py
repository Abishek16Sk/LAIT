import os
import unittest
from unittest.mock import patch

from app.services import tutor_provider


class TutorProviderTests(unittest.TestCase):
    def test_gemini_remains_default_provider(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(tutor_provider.active_provider(), "gemini")

    def test_huggingface_provider_reuses_tutor_context(self):
        with patch.dict(os.environ, {"LLM_PROVIDER": "huggingface"}), patch(
            "app.services.gemini.build_tutor_prompt", return_value="same tutor prompt"
        ), patch("app.services.local_model.generate_local_response", return_value="Local model response") as generate:
            response = tutor_provider.generate_tutor_response(
                "Explain eigenvalues", None, "Learner evidence", "RAG context", {"mode": "explain"}
            )
        self.assertEqual(response, "Local model response")
        generate.assert_called_once_with("same tutor prompt")

    def test_invalid_provider_is_rejected(self):
        with patch.dict(os.environ, {"LLM_PROVIDER": "unknown"}):
            with self.assertRaisesRegex(RuntimeError, "LLM_PROVIDER"):
                tutor_provider.active_provider()


if __name__ == "__main__":
    unittest.main()
