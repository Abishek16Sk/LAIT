import argparse
import csv
import json
import random
import statistics
import time
from datetime import datetime, timezone
from pathlib import Path

from app.services.gemini import build_tutor_prompt
from app.services.local_model import clear_local_model_cache, generate_local_response
from app.services.tutoring_policy import choose_tutoring_decision
from training.data_tools import DATA_DIRECTORY, read_jsonl, validate_splits


def parse_args():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-id", default="Qwen/Qwen3-0.6B")
    parser.add_argument("--revision", default="")
    parser.add_argument("--adapter", type=Path)
    parser.add_argument("--data-dir", type=Path, default=DATA_DIRECTORY)
    parser.add_argument("--output-dir", type=Path, default=None)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--max-new-tokens", type=int, default=256)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--summarize-csv", type=Path)
    parser.add_argument("--answer-key", type=Path)
    return parser.parse_args()


def build_evaluation_prompt(row: dict) -> str:
    decision = choose_tutoring_decision(row["prompt"], {"weak_topics": [], "attempt_count": 0})
    if decision["mode"] != row["teaching_mode"]:
        raise ValueError(f"Evaluation prompt {row['id']} selects {decision['mode']}, not its declared mode {row['teaching_mode']}.")
    return build_tutor_prompt(
        row["prompt"],
        row["subject"],
        row.get("learner_context"),
        None,
        decision,
    )


def summarize_review(review_path: Path, answer_key_path: Path) -> dict:
    answer_key = json.loads(answer_key_path.read_text(encoding="utf-8"))
    criteria = ("correctness", "teaching", "adaptivity")
    scores = {"base": {key: [] for key in criteria}, "adapter": {key: [] for key in criteria}}
    with review_path.open(encoding="utf-8", newline="") as source:
        for row in csv.DictReader(source):
            mapping = answer_key[row["id"]]
            for candidate in ("A", "B"):
                model = mapping[candidate]
                for criterion in criteria:
                    value = row.get(f"{candidate}_{criterion}", "").strip()
                    if value:
                        score = float(value)
                        if not 1 <= score <= 5:
                            raise ValueError(f"{candidate}_{criterion} scores must be between 1 and 5.")
                        scores[model][criterion].append(score)
    return {
        model: {
            criterion: round(statistics.mean(values), 2) if values else None
            for criterion, values in model_scores.items()
        }
        for model, model_scores in scores.items()
    }


def main():
    args = parse_args()
    if args.summarize_csv:
        if not args.answer_key:
            raise ValueError("--answer-key is required with --summarize-csv.")
        print(json.dumps(summarize_review(args.summarize_csv, args.answer_key), indent=2))
        return
    if not args.adapter:
        raise ValueError("Provide a trained LoRA adapter with --adapter.")
    validate_splits(args.data_dir)
    evaluation_rows = read_jsonl(args.data_dir / "evaluation.jsonl")
    if args.limit > 0:
        evaluation_rows = evaluation_rows[:args.limit]
    prompts = [(row, build_evaluation_prompt(row)) for row in evaluation_rows]
    results = {}
    for row, prompt in prompts:
        started = time.perf_counter()
        results[row["id"]] = {
            "base_response": generate_local_response(
                prompt,
                model_id=args.model_id,
                revision=args.revision,
                adapter_path="",
                max_new_tokens=args.max_new_tokens,
            ),
            "base_latency_seconds": round(time.perf_counter() - started, 3),
        }
    clear_local_model_cache()
    for row, prompt in prompts:
        started = time.perf_counter()
        results[row["id"]]["adapter_response"] = generate_local_response(
            prompt,
            model_id=args.model_id,
            revision=args.revision,
            adapter_path=str(args.adapter.resolve()),
            max_new_tokens=args.max_new_tokens,
        )
        results[row["id"]]["adapter_latency_seconds"] = round(time.perf_counter() - started, 3)
    clear_local_model_cache()

    output_dir = args.output_dir or Path("training/runs") / datetime.now(timezone.utc).strftime("comparison-%Y%m%dT%H%M%SZ")
    output_dir.mkdir(parents=True, exist_ok=True)
    rng = random.Random(args.seed)
    columns = [
        "id", "topic_id", "subject", "prompt", "teaching_mode", "rubric",
        "candidate_a", "candidate_b", "A_correctness", "A_teaching", "A_adaptivity",
        "B_correctness", "B_teaching", "B_adaptivity", "review_notes",
    ]
    answer_key = {}
    with (output_dir / "blind-review.csv").open("w", newline="", encoding="utf-8") as destination:
        writer = csv.DictWriter(destination, fieldnames=columns)
        writer.writeheader()
        for row in evaluation_rows:
            mapping = ["base", "adapter"]
            rng.shuffle(mapping)
            answer_key[row["id"]] = {"A": mapping[0], "B": mapping[1]}
            responses = {"base": results[row["id"]]["base_response"], "adapter": results[row["id"]]["adapter_response"]}
            writer.writerow({
                "id": row["id"],
                "topic_id": row["topic_id"],
                "subject": row["subject"],
                "prompt": row["prompt"],
                "teaching_mode": row["teaching_mode"],
                "rubric": " | ".join(row["rubric"]),
                "candidate_a": responses[mapping[0]],
                "candidate_b": responses[mapping[1]],
                "A_correctness": "",
                "A_teaching": "",
                "A_adaptivity": "",
                "B_correctness": "",
                "B_teaching": "",
                "B_adaptivity": "",
                "review_notes": "",
            })
    (output_dir / "answer-key.json").write_text(json.dumps(answer_key, indent=2), encoding="utf-8")
    (output_dir / "model-metrics.json").write_text(json.dumps({
        "base_model": args.model_id,
        "base_revision": args.revision or None,
        "adapter_path": str(args.adapter.resolve()),
        "results": results,
    }, indent=2), encoding="utf-8")
    print(json.dumps({"review_sheet": str(output_dir / "blind-review.csv"), "answer_key": str(output_dir / "answer-key.json"), "model_metrics": str(output_dir / "model-metrics.json")}, indent=2))


if __name__ == "__main__":
    main()
