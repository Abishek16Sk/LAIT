import json
from pathlib import Path

from app.services.tutoring_policy import choose_tutoring_decision


DATA_DIRECTORY = Path(__file__).resolve().parent / "data"
SPLIT_FILES = {
    "train": "train.jsonl",
    "validation": "validation.jsonl",
    "evaluation": "evaluation.jsonl",
}


def read_jsonl(path: Path) -> list[dict]:
    rows = []
    with path.open(encoding="utf-8") as source:
        for line_number, line in enumerate(source, start=1):
            if not line.strip():
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError as error:
                raise ValueError(f"Invalid JSON in {path.name}:{line_number}") from error
    return rows


def validate_splits(data_directory: Path = DATA_DIRECTORY) -> dict[str, int]:
    splits = {name: read_jsonl(data_directory / file_name) for name, file_name in SPLIT_FILES.items()}
    ids = set()
    topic_sets = {name: set() for name in splits}
    private_fields = {"user_id", "email", "conversation_id", "chat_message_id", "learner_id"}

    for split_name, rows in splits.items():
        if not rows:
            raise ValueError(f"The {split_name} split is empty.")
        for index, row in enumerate(rows, start=1):
            example_id = row.get("id")
            topic_id = row.get("topic_id")
            if not isinstance(example_id, str) or not example_id.strip():
                raise ValueError(f"{split_name} row {index} needs a non-empty id.")
            if example_id in ids:
                raise ValueError(f"Duplicate example id: {example_id}")
            ids.add(example_id)
            if not isinstance(topic_id, str) or not topic_id.strip():
                raise ValueError(f"{split_name} row {index} needs a topic_id.")
            topic_sets[split_name].add(topic_id)
            if private_fields.intersection(row):
                raise ValueError(f"{split_name} row {index} contains learner-identifying fields.")

            if split_name in {"train", "validation"}:
                messages = row.get("messages")
                if not isinstance(messages, list) or len(messages) != 2:
                    raise ValueError(f"{split_name} row {index} needs one user and one assistant message.")
                if [message.get("role") for message in messages] != ["user", "assistant"]:
                    raise ValueError(f"{split_name} row {index} must contain a user message followed by an assistant message.")
                if any(not isinstance(message.get("content"), str) or not message["content"].strip() for message in messages):
                    raise ValueError(f"{split_name} row {index} contains an empty message.")
            else:
                if not all(isinstance(row.get(field), str) and row[field].strip() for field in ("subject", "prompt", "teaching_mode")):
                    raise ValueError(f"Evaluation row {index} needs subject, prompt, and teaching_mode.")
                if not isinstance(row.get("rubric"), list) or not row["rubric"]:
                    raise ValueError(f"Evaluation row {index} needs a review rubric.")
                decision = choose_tutoring_decision(row["prompt"], {"weak_topics": [], "attempt_count": 0})
                if decision["mode"] != row["teaching_mode"]:
                    raise ValueError(f"Evaluation row {index} declares {row['teaching_mode']} but the tutoring policy selects {decision['mode']}.")

    for left, right in (("train", "validation"), ("train", "evaluation"), ("validation", "evaluation")):
        overlap = topic_sets[left] & topic_sets[right]
        if overlap:
            raise ValueError(f"Topic leakage between {left} and {right}: {', '.join(sorted(overlap))}")
    return {name: len(rows) for name, rows in splits.items()}


if __name__ == "__main__":
    print(json.dumps(validate_splits(), indent=2))
