from collections import defaultdict
import os
import threading
import time

from app.services import gemini

_provider_state = threading.local()
_perf_lock = threading.Lock()
_perf_stats: dict[str, dict] = defaultdict(lambda: {"calls": 0, "total_ms": 0.0, "last_ms": 0.0})


def active_provider() -> str:
    provider = os.getenv("LLM_PROVIDER", "gemini").strip().lower()
    if provider not in {"gemini", "huggingface"}:
        raise RuntimeError("LLM_PROVIDER must be gemini or huggingface.")
    return provider


def last_used_provider() -> str:
    return getattr(_provider_state, "provider", active_provider())


def last_latency_ms() -> float:
    return round(float(getattr(_provider_state, "latency_ms", 0.0)), 1)


def _record_perf(provider_label: str, elapsed_ms: float) -> None:
    _provider_state.provider = provider_label
    _provider_state.latency_ms = elapsed_ms
    with _perf_lock:
        bucket = _perf_stats[provider_label]
        bucket["calls"] += 1
        bucket["total_ms"] += elapsed_ms
        bucket["last_ms"] = round(elapsed_ms, 1)


def performance_summary() -> list[dict]:
    with _perf_lock:
        return [
            {
                "provider": key,
                "calls": val["calls"],
                "avg_latency_ms": round(val["total_ms"] / val["calls"], 1) if val["calls"] else 0.0,
                "last_latency_ms": round(val["last_ms"], 1),
            }
            for key, val in sorted(_perf_stats.items(), key=lambda item: -item[1]["calls"])
        ]


def _generate_hf(prompt: str) -> str:
    from app.services.local_model import generate_local_response

    return generate_local_response(prompt)


def _hf_available() -> bool:
    if os.getenv("HF_FALLBACK_DISABLED", "").strip() == "1":
        return False
    try:
        import importlib.util

        return importlib.util.find_spec("torch") is not None and importlib.util.find_spec("transformers") is not None
    except Exception:
        return False


def generate_structured_content(prompt: str) -> str:
    """Generate structured content (e.g., cheat sheets) using primary + backup provider."""
    primary = active_provider()
    t0 = time.perf_counter()
    if primary == "gemini":
        try:
            reply = gemini.generate_raw_prompt(prompt)
            _record_perf(f"gemini:{gemini.last_used_gemini_model()}", (time.perf_counter() - t0) * 1000)
            return reply
        except Exception:
            if _hf_available():
                reply = _generate_hf(prompt)
                _record_perf("huggingface:fallback", (time.perf_counter() - t0) * 1000)
                return reply
            raise
    try:
        reply = _generate_hf(prompt)
        _record_perf("huggingface", (time.perf_counter() - t0) * 1000)
        return reply
    except Exception:
        if os.getenv("GEMINI_API_KEY"):
            reply = gemini.generate_raw_prompt(prompt)
            _record_perf(f"gemini:{gemini.last_used_gemini_model()}:fallback", (time.perf_counter() - t0) * 1000)
            return reply
        raise


def generate_tutor_response(
    message: str,
    subject: str | None = None,
    learner_context: str | None = None,
    retrieved_context: str | None = None,
    tutoring_decision: dict | None = None,
    live_voice: bool = False,
) -> str:
    primary = active_provider()
    prompt = gemini.build_tutor_prompt(
        message, subject, learner_context, retrieved_context, tutoring_decision, live_voice=live_voice
    )
    t0 = time.perf_counter()
    if primary == "gemini":
        try:
            reply = gemini.generate_tutor_response(
                message, subject, learner_context, retrieved_context, tutoring_decision, live_voice=live_voice
            )
            _record_perf(f"gemini:{gemini.last_used_gemini_model()}", (time.perf_counter() - t0) * 1000)
            return reply
        except Exception:
            if _hf_available():
                reply = _generate_hf(prompt)
                _record_perf("huggingface:fallback", (time.perf_counter() - t0) * 1000)
                return reply
            raise
    try:
        reply = _generate_hf(prompt)
        _record_perf("huggingface", (time.perf_counter() - t0) * 1000)
        return reply
    except Exception:
        if os.getenv("GEMINI_API_KEY"):
            reply = gemini.generate_tutor_response(
                message, subject, learner_context, retrieved_context, tutoring_decision, live_voice=live_voice
            )
            _record_perf(f"gemini:{gemini.last_used_gemini_model()}:fallback", (time.perf_counter() - t0) * 1000)
            return reply
        raise


def generate_reasoning_feedback(question: str, expected_explanation: str | None, reasoning: str, is_correct: bool) -> str:
    primary = active_provider()
    status = "The learner's selected answer matches the answer key." if is_correct else "The learner's selected answer does not match the answer key."
    prompt = (
        "Review the learner's reasoning as a supportive GATE DA tutor. The answer-key result is authoritative. "
        "Do not assign a numeric score. Point out a sound step, a misconception if present, and one useful next step.\n\n"
        f"Question: {question}\nAnswer-key result: {status}\nSource explanation: {expected_explanation or 'Not provided'}\n"
        f"Learner reasoning: {reasoning}"
    )
    t0 = time.perf_counter()
    if primary == "gemini":
        try:
            reply = gemini.generate_reasoning_feedback(question, expected_explanation, reasoning, is_correct)
            _record_perf(f"gemini:{gemini.last_used_gemini_model()}", (time.perf_counter() - t0) * 1000)
            return reply
        except Exception:
            if _hf_available():
                reply = _generate_hf(prompt)
                _record_perf("huggingface:fallback", (time.perf_counter() - t0) * 1000)
                return reply
            raise
    try:
        reply = _generate_hf(prompt)
        _record_perf("huggingface", (time.perf_counter() - t0) * 1000)
        return reply
    except Exception:
        if os.getenv("GEMINI_API_KEY"):
            reply = gemini.generate_reasoning_feedback(question, expected_explanation, reasoning, is_correct)
            _record_perf(f"gemini:{gemini.last_used_gemini_model()}:fallback", (time.perf_counter() - t0) * 1000)
            return reply
        raise


def generate_question_explanation(question: str, question_type: str, options: list | None, answer: dict) -> str:
    primary = active_provider()
    prompt = (
        "Explain this verified GATE DA answer step by step. Treat the answer key as authoritative and state any limitation.\n\n"
        f"Question type: {question_type}\nQuestion: {question}\nOptions: {options}\nVerified answer key: {answer}"
    )
    t0 = time.perf_counter()
    if primary == "gemini":
        try:
            reply = gemini.generate_question_explanation(question, question_type, options, answer)
            _record_perf(f"gemini:{gemini.last_used_gemini_model()}", (time.perf_counter() - t0) * 1000)
            return reply
        except Exception:
            if _hf_available():
                reply = _generate_hf(prompt)
                _record_perf("huggingface:fallback", (time.perf_counter() - t0) * 1000)
                return reply
            raise
    try:
        reply = _generate_hf(prompt)
        _record_perf("huggingface", (time.perf_counter() - t0) * 1000)
        return reply
    except Exception:
        if os.getenv("GEMINI_API_KEY"):
            reply = gemini.generate_question_explanation(question, question_type, options, answer)
            _record_perf(f"gemini:{gemini.last_used_gemini_model()}:fallback", (time.perf_counter() - t0) * 1000)
            return reply
        raise
