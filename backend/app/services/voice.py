import os
from pathlib import Path
import re

from dotenv import load_dotenv
import httpx

load_dotenv(Path(__file__).resolve().parents[2] / ".env")

DEFAULT_ELEVENLABS_VOICE_ID = "MTfJdRa2j6DeEE9PybZU"
DEFAULT_ELEVENLABS_MODEL_ID = "eleven_flash_v2_5"
FALLBACK_ELEVENLABS_MODEL_ID = "eleven_multilingual_v2"
ELEVENLABS_TTS_BASE = "https://api.elevenlabs.io/v1/text-to-speech"


class VoiceServiceError(Exception):
    def __init__(self, detail: str, status_code: int = 502):
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


def voice_config() -> dict:
    api_key = (os.getenv("ELEVENLABS_API_KEY") or "").strip()
    voice_id = (os.getenv("ELEVENLABS_VOICE_ID") or DEFAULT_ELEVENLABS_VOICE_ID).strip() or DEFAULT_ELEVENLABS_VOICE_ID
    model_id = (os.getenv("ELEVENLABS_MODEL_ID") or DEFAULT_ELEVENLABS_MODEL_ID).strip() or DEFAULT_ELEVENLABS_MODEL_ID
    return {
        "configured": bool(api_key),
        "voice_name": "LAIT",
        "voice_id": voice_id,
        "model_id": model_id,
    }


def clean_speech_text(text: str, max_chars: int = 2400) -> str:
    cleaned = re.sub(r"```[\s\S]*?```", " Code example shown on screen. ", text)
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", cleaned)
    cleaned = re.sub(r"\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}", r"\1 over \2", cleaned)
    cleaned = re.sub(r"\\(?:boldsymbol|mathbf|mathrm|mathit|mathbb|text)\s*\{([^{}]+)\}", r"\1", cleaned)
    cleaned = cleaned.replace("\\theta", "theta").replace("\\mu", "mu").replace("\\sigma", "sigma")
    cleaned = cleaned.replace("\\lambda", "lambda").replace("\\alpha", "alpha").replace("\\beta", "beta")
    cleaned = cleaned.replace("\\le", " less than or equal to ").replace("\\leq", " less than or equal to ")
    cleaned = cleaned.replace("\\ge", " greater than or equal to ").replace("\\geq", " greater than or equal to ")
    cleaned = cleaned.replace("\\approx", " approximately ").replace("\\neq", " not equal to ")
    cleaned = re.sub(r"\$\$?([\s\S]*?)\$\$?", r"\1", cleaned)
    cleaned = re.sub(r"[`*_#>|{}\\^]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if len(cleaned) > max_chars:
        cutoff = cleaned[:max_chars].rsplit(" ", 1)[0].strip()
        cleaned = f"{cutoff}." if cutoff else cleaned[:max_chars]
    return cleaned


def _trim_to_concise_sentences(spoken_text: str, max_sentences: int = 3, max_words: int = 75) -> str:
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", spoken_text.strip()) if s.strip()]
    chosen: list[str] = []
    word_total = 0
    for sentence in sentences:
        words = sentence.split()
        if chosen and (len(chosen) >= max_sentences or word_total + len(words) > max_words):
            break
        chosen.append(sentence)
        word_total += len(words)
        if word_total >= max_words:
            break
    summary = " ".join(chosen).strip() if chosen else spoken_text.strip()
    if len(summary.split()) > max_words:
        summary = " ".join(summary.split()[:max_words]).rstrip(",;:") + "."
    return summary


def extract_live_voice_parts(raw_response: str) -> tuple[str, str]:
    marker = "---SCREEN_NOTES---"
    if marker in raw_response:
        spoken_raw, screen_raw = raw_response.split(marker, 1)
        spoken_clean = _trim_to_concise_sentences(clean_speech_text(spoken_raw), max_sentences=3, max_words=75)
        spoken_display = spoken_raw.strip()
        screen_display = screen_raw.strip()
        if spoken_display and screen_display:
            display_markdown = f"{spoken_display}\n\n{screen_display}"
        else:
            display_markdown = spoken_display or screen_display or raw_response.strip()
        return display_markdown, spoken_clean

    display_markdown = raw_response.strip()
    spoken_clean = _trim_to_concise_sentences(clean_speech_text(display_markdown), max_sentences=3, max_words=75)
    return display_markdown, spoken_clean


def synthesize_lait_voice(text: str) -> tuple[bytes, str, str]:
    api_key = (os.getenv("ELEVENLABS_API_KEY") or "").strip()
    if not api_key:
        raise VoiceServiceError("LAIT voice service is not configured.", status_code=503)

    spoken = clean_speech_text(text)
    if not spoken:
        raise VoiceServiceError("No speakable text provided.", status_code=400)

    cfg = voice_config()
    voice_id = cfg["voice_id"]
    primary_model = cfg["model_id"]
    models_to_try = [primary_model]
    if FALLBACK_ELEVENLABS_MODEL_ID not in models_to_try:
        models_to_try.append(FALLBACK_ELEVENLABS_MODEL_ID)

    url = f"{ELEVENLABS_TTS_BASE}/{voice_id}"
    headers = {
        "xi-api-key": api_key,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }

    last_error: VoiceServiceError | None = None
    for model_id in models_to_try:
        payload = {
            "text": spoken,
            "model_id": model_id,
            "voice_settings": {
                "stability": 0.45,
                "similarity_boost": 0.80,
                "style": 0.15,
                "use_speaker_boost": True,
            },
        }
        try:
            response = httpx.post(
                url,
                params={"output_format": "mp3_44100_128"},
                headers=headers,
                json=payload,
                timeout=20.0,
            )
        except httpx.HTTPError:
            last_error = VoiceServiceError("LAIT voice service is temporarily unreachable.", status_code=502)
            continue

        if response.status_code == 200 and response.content:
            return response.content, voice_id, model_id

        if response.status_code in (401, 403):
            raise VoiceServiceError("LAIT voice configuration needs an active API key.", status_code=502)
        if response.status_code in (402, 429):
            raise VoiceServiceError("LAIT voice quota or rate limit was reached.", status_code=429)

        last_error = VoiceServiceError(
            f"LAIT voice synthesis failed ({response.status_code}).",
            status_code=502,
        )

    raise last_error or VoiceServiceError("LAIT voice synthesis failed.", status_code=502)
