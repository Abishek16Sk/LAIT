from dataclasses import dataclass


@dataclass(frozen=True)
class BKTParameters:
    initial_mastery: float = 0.2
    learning: float = 0.1
    guess: float = 0.2
    slip: float = 0.1

    def __post_init__(self):
        probabilities = (self.initial_mastery, self.learning, self.guess, self.slip)
        if any(not 0 <= probability <= 1 for probability in probabilities):
            raise ValueError("BKT parameters must be probabilities between 0 and 1.")
        if self.guess + self.slip >= 1:
            raise ValueError("BKT guess plus slip must be less than 1.")


DEFAULT_BKT_PARAMETERS = BKTParameters()

_DIFFICULTY_PARAMETERS = {
    "easy": BKTParameters(initial_mastery=0.2, learning=0.09, guess=0.28, slip=0.07),
    "medium": DEFAULT_BKT_PARAMETERS,
    "hard": BKTParameters(initial_mastery=0.2, learning=0.13, guess=0.12, slip=0.14),
}


def predict_correct_probability(mastery_probability: float, parameters: BKTParameters = DEFAULT_BKT_PARAMETERS) -> float:
    return mastery_probability * (1 - parameters.slip) + (1 - mastery_probability) * parameters.guess


def update_mastery(mastery_probability: float, is_correct: bool, parameters: BKTParameters = DEFAULT_BKT_PARAMETERS) -> float:
    if not 0 <= mastery_probability <= 1:
        raise ValueError("Mastery probability must be between 0 and 1.")
    if is_correct:
        numerator = mastery_probability * (1 - parameters.slip)
        denominator = numerator + (1 - mastery_probability) * parameters.guess
    else:
        numerator = mastery_probability * parameters.slip
        denominator = numerator + (1 - mastery_probability) * (1 - parameters.guess)
    posterior = numerator / denominator if denominator else mastery_probability
    return posterior + (1 - posterior) * parameters.learning


def trace_mastery(responses: list[bool], parameters: BKTParameters = DEFAULT_BKT_PARAMETERS) -> float:
    mastery_probability = parameters.initial_mastery
    for is_correct in responses:
        mastery_probability = update_mastery(mastery_probability, is_correct, parameters)
    return mastery_probability


def trace_mastery_continuous(
    events: list[tuple[bool, str | None, float | None]],
    parameters: BKTParameters = DEFAULT_BKT_PARAMETERS,
) -> float:
    """Continuous BKT estimate weighting item difficulty and gentle retention decay across long gaps."""
    mastery_probability = parameters.initial_mastery
    for is_correct, difficulty, days_since_prev in events:
        if days_since_prev is not None and days_since_prev > 7.0:
            # Gentle forgetting toward initial prior over multi-week inactivity
            decay = min(0.25, (days_since_prev - 7.0) * 0.008)
            mastery_probability = mastery_probability * (1 - decay) + parameters.initial_mastery * decay
        step_params = _DIFFICULTY_PARAMETERS.get((difficulty or "").lower(), parameters)
        mastery_probability = update_mastery(mastery_probability, bool(is_correct), step_params)
    return max(0.0, min(1.0, mastery_probability))


def mastery_band(mastery_probability: float) -> str:
    if mastery_probability < 0.50:
        return "foundational"
    if mastery_probability < 0.75:
        return "developing"
    return "proficient"
