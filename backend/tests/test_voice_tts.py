import os
import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from app.api.voice import VoiceSpeakRequest, read_voice_status, speak_with_lait_voice
from app.services.gemini import build_tutor_prompt
from app.services.voice import (
    DEFAULT_ELEVENLABS_VOICE_ID,
    clean_speech_text,
    extract_live_voice_parts,
    synthesize_lait_voice,
)


class VoiceTtsTests(unittest.TestCase):
    def test_clean_speech_text_formats_math_and_markdown(self):
        text = "The hypothesis is $h_{\\boldsymbol{\\theta}}(x) = \\frac{a}{b}$.\n```python\nx=1\n```\nSee [notes](https://example.com)."
        cleaned = clean_speech_text(text)
        self.assertIn("a over b", cleaned)
        self.assertIn("Code example shown on screen.", cleaned)
        self.assertIn("See notes.", cleaned)
        self.assertNotIn("```", cleaned)
        self.assertNotIn("$", cleaned)

    def test_extract_live_voice_parts_separates_spoken_summary_and_screen_derivation(self):
        raw = (
            "Think of variance as how spread out your test marks are from the class average. "
            "If two classes average 70 but one has scores 40 and 100, that class has bigger spread.\n"
            "---SCREEN_NOTES---\n"
            "### Formula at the End\n"
            "$$\\sigma^2 = \\frac{1}{n}\\sum_{i=1}^{n}(x_i - \\mu)^2$$"
        )
        display_md, spoken = extract_live_voice_parts(raw)
        self.assertIn("$$\\sigma^2", display_md)
        self.assertNotIn("---SCREEN_NOTES---", display_md)
        self.assertIn("bigger spread", spoken)
        self.assertNotIn("\\sigma^2", spoken)

        long_unmarked = "First simple sentence. Second simple example here. Third key intuition here. Fourth detailed equation sentence $x^2 + y^2 = r^2$."
        _, capped_spoken = extract_live_voice_parts(long_unmarked)
        self.assertNotIn("Fourth detailed", capped_spoken)

    def test_live_voice_prompt_keeps_chat_history_and_example_first_flow(self):
        live_prompt = build_tutor_prompt("Why divide by n-1?", retrieved_context="Recent messages in this conversation:\nLearner: Explain variance", live_voice=True)
        normal_prompt = build_tutor_prompt("Why divide by n-1?", retrieved_context="Recent messages in this conversation:\nLearner: Explain variance", live_voice=False)
        self.assertIn("LIVE VOICE CONVERSATION RULES", live_prompt)
        self.assertIn("---SCREEN_NOTES---", live_prompt)
        self.assertIn("resolve the learner's follow-up doubt seamlessly", live_prompt)
        self.assertNotIn("LIVE VOICE CONVERSATION RULES", normal_prompt)

    def test_synthesize_and_endpoint_use_lait_voice_only(self):
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.content = b"ID3-FAKE-MP3-DATA"

        with patch.dict(os.environ, {"ELEVENLABS_API_KEY": "sk_test_dummy", "ELEVENLABS_VOICE_ID": "MTfJdRa2j6DeEE9PybZU"}, clear=False):
            with patch("app.services.voice.httpx.post", return_value=mock_response) as post_mock:
                resp = speak_with_lait_voice(VoiceSpeakRequest(text="Hello learner, welcome to LAIT."), {"id": "u-1"})
                self.assertEqual(resp.media_type, "audio/mpeg")
                self.assertEqual(resp.body, b"ID3-FAKE-MP3-DATA")
                self.assertEqual(resp.headers.get("X-LAIT-Voice-ID"), DEFAULT_ELEVENLABS_VOICE_ID)
                called_url = post_mock.call_args.args[0]
                self.assertTrue(called_url.endswith(f"/{DEFAULT_ELEVENLABS_VOICE_ID}"))
                self.assertEqual(post_mock.call_args.kwargs["headers"]["xi-api-key"], "sk_test_dummy")

    def test_missing_api_key_raises_503_instead_of_silently_falling_back(self):
        with patch.dict(os.environ, {"ELEVENLABS_API_KEY": ""}, clear=False):
            status = read_voice_status({"id": "u-1"})
            self.assertFalse(status["configured"])
            self.assertEqual(status["voice_id"], DEFAULT_ELEVENLABS_VOICE_ID)
            with self.assertRaises(HTTPException) as ctx:
                speak_with_lait_voice(VoiceSpeakRequest(text="Test"), {"id": "u-1"})
            self.assertEqual(ctx.exception.status_code, 503)
