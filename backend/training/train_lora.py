import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

from training.data_tools import DATA_DIRECTORY, read_jsonl, validate_splits


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def parse_args():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-id", default="Qwen/Qwen3-0.6B")
    parser.add_argument("--revision", default="")
    parser.add_argument("--data-dir", type=Path, default=DATA_DIRECTORY)
    parser.add_argument("--output-dir", type=Path, default=Path("training/adapters/qwen3-0.6b-lait-lora"))
    parser.add_argument("--epochs", type=float, default=3)
    parser.add_argument("--max-steps", type=int, default=-1)
    parser.add_argument("--max-length", type=int, default=512)
    parser.add_argument("--rank", type=int, default=8)
    parser.add_argument("--alpha", type=int, default=16)
    parser.add_argument("--learning-rate", type=float, default=0.0002)
    parser.add_argument("--load-in-4bit", action="store_true")
    parser.add_argument("--skip-validation", action="store_true")
    return parser.parse_args()


def main():
    args = parse_args()
    split_counts = validate_splits(args.data_dir)
    if args.load_in_4bit:
        try:
            import bitsandbytes
            import torch
        except ImportError as error:
            raise RuntimeError("4-bit training needs CUDA, bitsandbytes, and a compatible Linux notebook runtime.") from error
        if not torch.cuda.is_available():
            raise RuntimeError("4-bit training was requested, but CUDA is not available.")

    import torch
    from datasets import Dataset
    from peft import LoraConfig, prepare_model_for_kbit_training
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig
    from trl import SFTConfig, SFTTrainer

    train_rows = read_jsonl(args.data_dir / "train.jsonl")
    validation_rows = read_jsonl(args.data_dir / "validation.jsonl")
    train_dataset = Dataset.from_list([{"messages": row["messages"]} for row in train_rows])
    validation_dataset = Dataset.from_list([{"messages": row["messages"]} for row in validation_rows])
    has_cuda = torch.cuda.is_available()
    dtype = torch.float16 if has_cuda else torch.float32
    model_options = {"revision": args.revision or None, "dtype": dtype}
    if args.load_in_4bit:
        model_options["quantization_config"] = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_compute_dtype=torch.float16,
            bnb_4bit_quant_type="nf4",
            bnb_4bit_use_double_quant=True,
        )
        model_options["device_map"] = {"": torch.cuda.current_device()}

    tokenizer = AutoTokenizer.from_pretrained(args.model_id, revision=args.revision or None)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    model = AutoModelForCausalLM.from_pretrained(args.model_id, **model_options)
    if args.load_in_4bit:
        model = prepare_model_for_kbit_training(model)
    model.config.use_cache = False

    peft_config = LoraConfig(
        task_type="CAUSAL_LM",
        r=args.rank,
        lora_alpha=args.alpha,
        lora_dropout=0.05,
        target_modules=["q_proj", "v_proj"],
        bias="none",
    )
    training_args = SFTConfig(
        output_dir=str(args.output_dir),
        learning_rate=args.learning_rate,
        num_train_epochs=args.epochs,
        max_steps=args.max_steps,
        max_length=args.max_length,
        per_device_train_batch_size=1,
        per_device_eval_batch_size=1,
        gradient_accumulation_steps=4,
        gradient_checkpointing=True,
        eval_strategy="no" if args.skip_validation else "epoch",
        save_strategy="epoch",
        save_total_limit=2,
        logging_steps=1,
        report_to="none",
        assistant_only_loss=True,
        fp16=has_cuda,
        bf16=False,
        seed=42,
    )
    trainer = SFTTrainer(
        model=model,
        args=training_args,
        train_dataset=train_dataset,
        eval_dataset=None if args.skip_validation else validation_dataset,
        processing_class=tokenizer,
        peft_config=peft_config,
    )
    training_result = trainer.train()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    trainer.save_model(str(args.output_dir))
    tokenizer.save_pretrained(args.output_dir)
    manifest = {
        "base_model_id": args.model_id,
        "base_model_revision": model.config._commit_hash or args.revision or None,
        "adapter_revision": "local-experiment-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ"),
        "method": "LoRA supervised fine-tuning",
        "dataset_counts": split_counts,
        "dataset_sha256": {
            name: sha256_file(args.data_dir / filename)
            for name, filename in (("train", "train.jsonl"), ("validation", "validation.jsonl"), ("evaluation", "evaluation.jsonl"))
        },
        "lora": {"rank": args.rank, "alpha": args.alpha, "dropout": 0.05, "target_modules": ["q_proj", "v_proj"]},
        "training": {
            "epochs": args.epochs,
            "max_steps": args.max_steps,
            "max_length": args.max_length,
            "learning_rate": args.learning_rate,
            "load_in_4bit": args.load_in_4bit,
            "validation_skipped": args.skip_validation,
            "metrics": training_result.metrics,
        },
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    (args.output_dir / "lait_adapter_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(json.dumps({"adapter_dir": str(args.output_dir), "base_model_id": args.model_id, "manifest": str(args.output_dir / "lait_adapter_manifest.json")}, indent=2))


if __name__ == "__main__":
    main()
