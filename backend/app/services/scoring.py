import math


def answer_payload(question_type: str, submission: dict, correct_answer: dict, option_count: int | None = None) -> tuple[dict, bool]:
    if question_type == "MCQ":
        if set(submission) != {"index"}:
            raise ValueError("Submit exactly one MCQ option")
        index = submission.get("index")
        if not isinstance(index, int) or isinstance(index, bool):
            raise ValueError("Select one option")
        if option_count is not None and not 0 <= index < option_count:
            raise ValueError("Selected option does not exist")
        expected = correct_answer.get("index")
        if not isinstance(expected, int):
            raise ValueError("Question answer key is invalid")
        if option_count is not None and not 0 <= expected < option_count:
            raise ValueError("Question answer key is outside its options")
        return {"index": index}, index == expected

    if question_type == "MSQ":
        if set(submission) != {"indices"}:
            raise ValueError("Submit only the selected MSQ options")
        indices = submission.get("indices")
        if not isinstance(indices, list) or not indices:
            raise ValueError("Select one or more options")
        if any(not isinstance(index, int) or isinstance(index, bool) for index in indices):
            raise ValueError("Selected options must be valid option numbers")
        if len(set(indices)) != len(indices):
            raise ValueError("An option can only be selected once")
        if option_count is not None and any(not 0 <= index < option_count for index in indices):
            raise ValueError("Selected option does not exist")
        expected = correct_answer.get("indices")
        if not isinstance(expected, list) or not expected:
            raise ValueError("Question answer key is invalid")
        if option_count is not None and any(not isinstance(index, int) or not 0 <= index < option_count for index in expected):
            raise ValueError("Question answer key is outside its options")
        return {"indices": sorted(indices)}, set(indices) == set(expected)

    if question_type == "NAT":
        if set(submission) != {"value"}:
            raise ValueError("Submit one numerical answer")
        value = submission.get("value")
        minimum = correct_answer.get("min")
        maximum = correct_answer.get("max")
        if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value):
            raise ValueError("Enter a valid numerical answer")
        if not isinstance(minimum, (int, float)) or not isinstance(maximum, (int, float)) or minimum > maximum:
            raise ValueError("Question answer range is invalid")
        return {"value": value}, minimum <= value <= maximum

    raise ValueError("Unsupported question type")


def awarded_score(question_type: str, marks: float, negative_marks: float, is_correct: bool) -> float:
    if is_correct:
        return float(marks)
    if question_type == "MCQ":
        return -float(negative_marks)
    return 0.0
