import os
from functools import lru_cache


@lru_cache(maxsize=2)
def _load_model(model_id: str, revision: str, adapter_path: str, device: str):
    try:
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer
    except ImportError as error:
        raise RuntimeError(
            "The local model dependencies are missing. Install backend/requirements-open-weight.txt."
        ) from error

    resolved_device = device or ("cuda" if torch.cuda.is_available() else "cpu")
    dtype = torch.float16 if resolved_device.startswith("cuda") else torch.float32
    tokenizer = AutoTokenizer.from_pretrained(model_id, revision=revision or None)
    model = AutoModelForCausalLM.from_pretrained(
        model_id,
        revision=revision or None,
        dtype=dtype,
    )
    if adapter_path:
        try:
            from peft import PeftModel
        except ImportError as error:
            raise RuntimeError("PEFT is required to load the configured LAIT LoRA adapter.") from error
        model = PeftModel.from_pretrained(model, adapter_path)
    model.to(resolved_device)
    model.eval()
    model.generation_config.temperature = None
    model.generation_config.top_p = None
    model.generation_config.top_k = None
    return tokenizer, model, torch, resolved_device


def generate_local_response(
    prompt: str,
    model_id: str | None = None,
    revision: str | None = None,
    adapter_path: str | None = None,
    device: str | None = None,
    max_new_tokens: int | None = None,
) -> str:
    model_id = model_id or os.getenv("HF_MODEL_ID", "Qwen/Qwen3-0.6B")
    revision = revision if revision is not None else os.getenv("HF_MODEL_REVISION", "")
    adapter_path = adapter_path if adapter_path is not None else os.getenv("HF_ADAPTER_PATH", "")
    device = device if device is not None else os.getenv("HF_DEVICE", "")
    tokenizer, model, torch, resolved_device = _load_model(model_id, revision, adapter_path, device)
    messages = [{"role": "user", "content": prompt}]
    inputs = tokenizer.apply_chat_template(
        messages,
        add_generation_prompt=True,
        tokenize=True,
        return_dict=True,
        return_tensors="pt",
        enable_thinking=False,
    ).to(resolved_device)
    max_new_tokens = max_new_tokens or int(os.getenv("HF_MAX_NEW_TOKENS", "512"))
    with torch.inference_mode():
        output = model.generate(
            **inputs,
            max_new_tokens=max_new_tokens,
            do_sample=False,
            repetition_penalty=1.08,
            pad_token_id=tokenizer.eos_token_id,
        )
    generated = output[0][inputs["input_ids"].shape[-1]:]
    response = tokenizer.decode(generated, skip_special_tokens=True).strip()
    if not response:
        raise RuntimeError("The local model returned an empty response.")
    return response


def clear_local_model_cache() -> None:
    _load_model.cache_clear()
