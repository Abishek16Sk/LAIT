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
