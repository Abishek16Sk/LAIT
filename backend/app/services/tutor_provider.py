import os
import threading

from app.services import gemini

_provider_state = threading.local()


def active_provider() -> str:
    provider = os.getenv("LLM_PROVIDER", "gemini").strip().lower()
    if provider not in {"gemini", "huggingface"}:
        raise RuntimeError("LLM_PROVIDER must be gemini or huggingface.")
    return provider


def last_used_provider() -> str:
    return getattr(_provider_state, "provider", active_provider())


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


def generate_tutor_response(
    message: str,
    subject: str | None = None,
    learner_context: str | None = None,
    retrieved_context: str | None = None,
    tutoring_decision: dict | None = None,
) -> str:
    primary = active_provider()
    prompt = gemini.build_tutor_prompt(
        message, subject, learner_context, retrieved_context, tutoring_decision
    )
    if primary == "gemini":
        try:
            reply = gemini.generate_tutor_response(
                message, subject, learner_context, retrieved_context, tutoring_decision
            )
            _provider_state.provider = f"gemini:{gemini.last_used_gemini_model()}"
            return reply
        except Exception:
            if _hf_available():
                reply = _generate_hf(prompt)
                _provider_state.provider = "huggingface:fallback"
                return reply
            raise
    try:
        reply = _generate_hf(prompt)
        _provider_state.provider = "huggingface"
        return reply
    except Exception:
        if os.getenv("GEMINI_API_KEY"):
            reply = gemini.generate_tutor_response(
                message, subject, learner_context, retrieved_context, tutoring_decision
            )
            _provider_state.provider = f"gemini:{gemini.last_used_gemini_model()}:fallback"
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
    if primary == "gemini":
        try:
            reply = gemini.generate_reasoning_feedback(question, expected_explanation, reasoning, is_correct)
            _provider_state.provider = f"gemini:{gemini.last_used_gemini_model()}"
            return reply
        except Exception:
            if _hf_available():
                reply = _generate_hf(prompt)
                _provider_state.provider = "huggingface:fallback"
                return reply
            raise
    try:
        reply = _generate_hf(prompt)
        _provider_state.provider = "huggingface"
        return reply
    except Exception:
        if os.getenv("GEMINI_API_KEY"):
            reply = gemini.generate_reasoning_feedback(question, expected_explanation, reasoning, is_correct)
            _provider_state.provider = f"gemini:{gemini.last_used_gemini_model()}:fallback"
            return reply
        raise


def generate_question_explanation(question: str, question_type: str, options: list | None, answer: dict) -> str:
    primary = active_provider()
    prompt = (
        "Explain this verified GATE DA answer step by step. Treat the answer key as authoritative and state any limitation.\n\n"
        f"Question type: {question_type}\nQuestion: {question}\nOptions: {options}\nVerified answer key: {answer}"
    )
    if primary == "gemini":
        try:
            reply = gemini.generate_question_explanation(question, question_type, options, answer)
            _provider_state.provider = f"gemini:{gemini.last_used_gemini_model()}"
            return reply
        except Exception:
            if _hf_available():
                reply = _generate_hf(prompt)
                _provider_state.provider = "huggingface:fallback"
                return reply
            raise
    try:
        reply = _generate_hf(prompt)
        _provider_state.provider = "huggingface"
        return reply
    except Exception:
        if os.getenv("GEMINI_API_KEY"):
            reply = gemini.generate_question_explanation(question, question_type, options, answer)
            _provider_state.provider = f"gemini:{gemini.last_used_gemini_model()}:fallback"
            return reply
        raise
