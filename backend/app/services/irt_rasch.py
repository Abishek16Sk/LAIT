from collections import Counter, defaultdict
from functools import lru_cache
from math import exp


MIN_RESPONSES = 100
MIN_LEARNERS = 20
MIN_ITEMS = 10
MIN_RESPONSES_PER_ITEM = 5
MIN_RESPONSES_PER_LEARNER = 3
MAX_ITERATIONS = 300


def _probability(theta: float, difficulty: float) -> float:
    value = max(-30.0, min(30.0, theta - difficulty))
    return 1 / (1 + exp(-value))


def item_information(theta: float, difficulty: float) -> float:
    """Fisher information I(theta) = p(1 - p) for Rasch 1PL item selection."""
    p = _probability(theta, difficulty)
    return round(p * (1.0 - p), 4)


def irt_ability_band(theta: float | None) -> str | None:
    if theta is None:
        return None
    if theta < -1.0:
        return "foundational"
    if theta > 1.0:
        return "advanced"
    return "intermediate"


def _first_responses(rows: tuple[tuple[str, int, bool], ...]) -> tuple[tuple[str, int, bool], ...]:
    seen = set()
    unique = []
    for learner_id, item_id, is_correct in rows:
        key = (learner_id, item_id)
        if key in seen:
            continue
        seen.add(key)
        unique.append((learner_id, item_id, bool(is_correct)))
    return tuple(unique)


@lru_cache(maxsize=1)
def _fit_cached(rows: tuple[tuple[str, int, bool], ...]) -> dict:
    responses = _first_responses(rows)
    total_responses = len(responses)
    total_learners = len({learner_id for learner_id, _, _ in responses})
    total_items = len({item_id for _, item_id, _ in responses})
    while responses:
        learner_counts = Counter(learner_id for learner_id, _, _ in responses)
        item_counts = Counter(item_id for _, item_id, _ in responses)
        usable_learners = {key for key, count in learner_counts.items() if count >= MIN_RESPONSES_PER_LEARNER}
        usable_items = {key for key, count in item_counts.items() if count >= MIN_RESPONSES_PER_ITEM}
        filtered = tuple(row for row in responses if row[0] in usable_learners and row[1] in usable_items)
        if len(filtered) == len(responses):
            break
        responses = filtered
    learner_ids = sorted({learner_id for learner_id, _, _ in responses})
    item_ids = sorted({item_id for _, item_id, _ in responses})
    counts = {
        "responses": total_responses,
        "learners": total_learners,
        "items": total_items,
        "eligible_responses": len(responses),
        "minimums": {
            "responses": MIN_RESPONSES,
            "learners": MIN_LEARNERS,
            "items": MIN_ITEMS,
            "responses_per_item": MIN_RESPONSES_PER_ITEM,
            "responses_per_learner": MIN_RESPONSES_PER_LEARNER,
        },
    }
    if (
        total_responses < MIN_RESPONSES
        or total_learners < MIN_LEARNERS
        or total_items < MIN_ITEMS
        or len(responses) < MIN_RESPONSES
        or len(learner_ids) < MIN_LEARNERS
        or len(item_ids) < MIN_ITEMS
        or not any(correct for _, _, correct in responses)
        or all(correct for _, _, correct in responses)
    ):
        return {"status": "collecting", **counts, "theta_by_learner": {}, "difficulty_by_item": {}}

    learner_rows = defaultdict(list)
    item_rows = defaultdict(list)
    for learner_id, item_id, is_correct in responses:
        learner_rows[learner_id].append((item_id, is_correct))
        item_rows[item_id].append((learner_id, is_correct))

    theta = {learner_id: 0.0 for learner_id in learner_ids}
    difficulty = {item_id: 0.0 for item_id in item_ids}
    ridge = 0.15
    iterations = 0
    for iterations in range(1, MAX_ITERATIONS + 1):
        max_delta = 0.0
        for learner_id in learner_ids:
            gradient = -ridge * theta[learner_id]
            information = ridge
            for item_id, outcome in learner_rows[learner_id]:
                probability = _probability(theta[learner_id], difficulty[item_id])
                gradient += int(outcome) - probability
                information += probability * (1 - probability)
            delta = gradient / information
            updated = max(-4.0, min(4.0, theta[learner_id] + delta))
            max_delta = max(max_delta, abs(updated - theta[learner_id]))
            theta[learner_id] = updated

        for item_id in item_ids:
            gradient = -ridge * difficulty[item_id]
            information = ridge
            for learner_id, outcome in item_rows[item_id]:
                probability = _probability(theta[learner_id], difficulty[item_id])
                gradient += probability - int(outcome)
                information += probability * (1 - probability)
            delta = gradient / information
            updated = max(-4.0, min(4.0, difficulty[item_id] + delta))
            max_delta = max(max_delta, abs(updated - difficulty[item_id]))
            difficulty[item_id] = updated

        center = sum(difficulty.values()) / len(difficulty)
        if center:
            difficulty = {item_id: value - center for item_id, value in difficulty.items()}
            theta = {learner_id: value - center for learner_id, value in theta.items()}
        if max_delta < 1e-4:
            break

    return {
        "status": "calibrated",
        **counts,
        "iterations": iterations,
        "theta_by_learner": theta,
        "difficulty_by_item": difficulty,
    }


def fit_rasch_model(rows: list[tuple[str, int, bool]]) -> dict:
    normalized = tuple((str(learner_id), int(item_id), bool(is_correct)) for learner_id, item_id, is_correct in rows)
    return _fit_cached(normalized)


def estimate_learner_ability(learner_id: str, model: dict) -> float | None:
    if model.get("status") != "calibrated":
        return None
    theta = model.get("theta_by_learner", {}).get(str(learner_id))
    return round(float(theta), 3) if theta is not None else None
