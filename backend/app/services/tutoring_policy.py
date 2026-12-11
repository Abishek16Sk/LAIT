import re


MODES = {"explain", "guide", "practice", "reflect", "encourage"}


def choose_tutoring_decision(message: str, learner_state: dict) -> dict:
    text = message.lower()
    words = set(re.findall(r"[a-z]+", text))
    if any(phrase in text for phrase in ("scored", "failed", "hopeless", "discouraged", "frustrated", "demotivated", "can't crack", "cannot crack")):
        mode = "encourage"
    elif any(phrase in text for phrase in ("my mistake", "my answer", "where did i go wrong", "review my", "analyse my", "analyze my", "reflect on")):
        mode = "reflect"
    elif words & {"practice", "quiz", "test", "question", "questions", "exercise"} and words & {"give", "ask", "start", "more", "me", "another", "take", "want", "create"}:
        mode = "practice"
    elif words & {"solve", "solving", "hint", "guide", "stuck", "help"}:
        mode = "guide"
    else:
        mode = "explain"

    weak_topics = learner_state.get("weak_topics", [])
    topic_guidance = ""
    mentioned_weak_topics = [
        item for item in weak_topics
        if any(term in words for term in re.findall(r"[a-z]+", item["topic"].lower()))
    ]
    if mentioned_weak_topics:
        weakest = mentioned_weak_topics[0]
        topic_guidance = (
            f"The learner has a possible practice-based gap in the requested topic {weakest['topic']} "
            f"({weakest['subject']}, based on {weakest['attempts']} attempts; estimated mastery {weakest['mastery_estimate']}%). "
            "Start with the prerequisite idea, explain the gap gently, and verify understanding. Treat this as an estimate, not a label."
        )

    irt = learner_state.get("irt", {})
    ability_guidance = ""
    if irt.get("status") == "calibrated" and irt.get("ability_band"):
        ability_guidance = (
            f"A calibrated Rasch IRT model suggests a {irt['ability_band']} starting level across the question bank. "
            "Use this only to choose an initial explanation depth; let topic-specific BKT evidence and the learner's current request take precedence, and adjust from their response."
        )

    readiness = learner_state.get("exam_readiness") or {}
    readiness_guidance = ""
    if readiness.get("band") and readiness.get("score"):
        readiness_guidance = (
            f"Overall exam readiness: {readiness['band']} ({readiness['score']}/100, profile: {readiness.get('archetype_label', 'Learner')})."
        )

    instructions = {
        "explain": "Teach the requested concept at an appropriate level, starting with an intuition and then the key formal idea. Finish with one brief check-for-understanding question when useful.",
        "guide": "Help the learner work through the current problem with one progressive hint or a short guiding question before showing a full solution. If they explicitly ask for the solution, provide it.",
        "practice": "Provide a single relevant practice question first and wait for the learner's attempt. Do not reveal its answer in the same response unless requested.",
        "reflect": "Review the learner's stated attempt, identify the likely reasoning gap without judging them, and suggest one concrete correction or next step.",
        "encourage": "Acknowledge the learner's feeling, offer realistic encouragement without guarantees, then suggest one small academic next step. Do not diagnose mental-health conditions.",
    }
    if ability_guidance:
        instructions[mode] = f"{instructions[mode]} {ability_guidance}"
    return {
        "mode": mode,
        "instruction": instructions[mode],
        "learner_evidence": topic_guidance,
        "irt_evidence": ability_guidance,
        "readiness_evidence": readiness_guidance,
        "mastery_source": "deterministic_attempt_summary",
    }
