import os

from app.services import gemini


def active_provider() -> str:
    provider = os.getenv("LLM_PROVIDER", "gemini").strip().lower()
    if provider not in {"gemini", "huggingface"}:
        raise RuntimeError("LLM_PROVIDER must be gemini or huggingface.")
    return provider


def _generate(prompt: str) -> str:
    if active_provider() == "gemini":
        raise RuntimeError("Use the Gemini task-specific provider function.")
    from app.services.local_model import generate_local_response

    return generate_local_response(prompt)


def generate_tutor_response(
    message: str,
    subject: str | None = None,
    learner_context: str | None = None,
    retrieved_context: str | None = None,
    tutoring_decision: dict | None = None,
) -> str:
    if active_provider() == "gemini":
        return gemini.generate_tutor_response(
            message, subject, learner_context, retrieved_context, tutoring_decision
        )
    prompt = gemini.build_tutor_prompt(
        message, subject, learner_context, retrieved_context, tutoring_decision
    )
    return _generate(prompt)


def generate_reasoning_feedback(question: str, expected_explanation: str | None, reasoning: str, is_correct: bool) -> str:
    if active_provider() == "gemini":
        return gemini.generate_reasoning_feedback(question, expected_explanation, reasoning, is_correct)
    status = "The learner's selected answer matches the answer key." if is_correct else "The learner's selected answer does not match the answer key."
    prompt = (
        "Review the learner's reasoning as a supportive GATE DA tutor. The answer-key result is authoritative. "
        "Do not assign a numeric score. Point out a sound step, a misconception if present, and one useful next step.\n\n"
        f"Question: {question}\nAnswer-key result: {status}\nSource explanation: {expected_explanation or 'Not provided'}\n"
        f"Learner reasoning: {reasoning}"
    )
    return _generate(prompt)


def generate_question_explanation(question: str, question_type: str, options: list | None, answer: dict) -> str:
    if active_provider() == "gemini":
        return gemini.generate_question_explanation(question, question_type, options, answer)
    prompt = (
        "Explain this verified GATE DA answer step by step. Treat the answer key as authoritative and state any limitation.\n\n"
        f"Question type: {question_type}\nQuestion: {question}\nOptions: {options}\nVerified answer key: {answer}"
    )
    return _generate(prompt)
