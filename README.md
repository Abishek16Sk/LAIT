# [LAIT · Learner-Adaptive AI Tutor](https://lait.onrender.com/#)

![React](https://img.shields.io/badge/React-TypeScript-3178C6?logo=react&logoColor=white) ![FastAPI](https://img.shields.io/badge/API-FastAPI-009688?logo=fastapi&logoColor=white) ![Supabase](https://img.shields.io/badge/Auth%20%26%20DB-Supabase-3FCF8E?logo=supabase&logoColor=white) ![LLM](https://img.shields.io/badge/LLM-Gemini%20%2B%20Qwen-4285F4) ![RAG](https://img.shields.io/badge/RAG-Grounded%20Retrieval-6F42C1) ![BKT](https://img.shields.io/badge/Learner%20Model-BKT-0A7EA4) ![IRT](https://img.shields.io/badge/Calibration-Rasch%20IRT-D97706)

**A GATE Data Science and AI study companion that uses practice evidence to decide what a learner may need next.** LAIT combines a React learning workspace, a FastAPI service, saved learner activity, grounded tutoring, deterministic exam scoring, and a Bayesian topic model.

**Live app:** [Open LAIT](https://lait.onrender.com/#)

## Why LAIT

Most question-answering chatbots give every learner the same explanation. LAIT uses saved practice attempts to estimate topic mastery, choose a teaching mode, and give the tutor a starting point for its next response. The learner model and scoring stay in the backend; the language model communicates the lesson.

## What it can do

- **Personal learning profile** — Save a learner's strongest and focus subjects, study target, and preferred learning style.
- **Tutor chat** — Ask a question, request a hint, practise, reflect on an error, or get encouragement. Conversations are saved to the signed-in learner's account.
- **Grounded answers** — Retrieve relevant question explanations, reference passages, and the learner's own recent chat context. LAIT shows the study references it used.
- **BKT learner adaptiveness** — Update topic-level mastery from correct and incorrect practice attempts. A possible gap can change the tutoring guidance and next recommendation.
- **Rasch IRT readiness** — Estimate overall starting ability only after the shared question bank has enough distinct first responses. Until calibration is supported by data, LAIT reports that it is collecting responses and continues to use BKT.
- **Practice and assessments** — Use answer-key scoring for MCQ, MSQ, and NAT. Objective marks are not assigned by the LLM.
- **Study plan and progress** — View saved accuracy, topic estimates, study time, recommendations, and weekly plan scenarios.
- **Voice** — Dictate questions and hear tutor responses using browser speech services.
- **Guided visual lesson** — Step through a curated binary-search example with an interactive array diagram. Visual lessons are topic-specific, not generated for every subject.
- **Open-weight tutor experiment** — Run Qwen3-0.6B locally, optionally load a LAIT LoRA adapter, and compare base and adapted answers using a blinded human review sheet.

## How a learning turn works

```mermaid
flowchart LR
    Learner --> UI[React learning workspace]
    UI --> API[FastAPI tutoring workflow]
    API --> Auth[Supabase Auth]
    API --> Data[(PostgreSQL: questions, attempts, chats)]
    Data --> BKT[BKT topic mastery]
    Data --> IRT[Rasch calibration when evidence is sufficient]
    BKT --> Policy[Adaptive tutoring policy]
    IRT --> Policy
    RAG[Relevant study references] --> Prompt[Grounded tutor prompt]
    Policy --> Prompt
    Prompt --> Model[Qwen local or Gemini provider]
    Model --> UI
    API --> Score[Deterministic answer-key scoring]
    Score --> Data
```

## Learner model

### Bayesian Knowledge Tracing

LAIT traces each tagged `(subject, topic)` from the learner's saved objective attempts. For each attempt, BKT first predicts the chance of a correct answer from the current mastery estimate: a learner who knows the topic can slip, and a learner who has not mastered it can still guess correctly. After observing the result, Bayes' rule revises the mastery probability. The model then allows for learning between attempts, so mastery can grow even after an incorrect response. In short: **predict → observe → update → allow learning**.

The current baseline parameters are **initial mastery 0.20, learning 0.10, guess 0.20, slip 0.10**. These are transparent starting values, not parameters fitted to LAIT outcomes. Automated tests check that correct evidence raises mastery, incorrect evidence lowers it, predictions stay in probability bounds, and a single wrong answer does not mark a topic as a gap.

The tutoring policy treats a topic as a possible gap only after at least three tagged attempts and an estimated mastery below 60%. One wrong answer alone does not label a learner as weak. The estimate is recomputed from the persistent `attempts` history, so no additional learner-state table or schema migration is required.

### IRT calibration

LAIT includes a Rasch 1PL calibration path using each learner's **first saved response per question**. Repeated tries do not inflate the calibration sample. Calibration waits for at least **100 first responses, 20 learners, 10 questions, five responses per question, and three per learner**, with both correct and incorrect outcomes. Until then, the API and dashboard show that IRT is still collecting evidence.

After calibration, the learner's Rasch ability estimate can set an initial explanation depth. BKT remains the topic-specific signal and takes precedence when it identifies a gap. IRT uses practice-answer history, not ordinary chat messages.

These are initial models for a prototype. Their predictive quality and their effect on learning outcomes still need evaluation with a larger, appropriately governed response dataset.

## Open-weight model and LoRA experiment

The provider interface supports **Gemini** and **Qwen3-0.6B** side by side. Gemini remains the default provider; setting `LLM_PROVIDER=huggingface` selects local Qwen without removing Gemini. The local Qwen provider reuses LAIT's tutoring prompt, learner evidence, and retrieved context; it does not add another RAG or learner model. Qwen model files are public and do not require a Hugging Face token. Model generation runs on the configured local device and can be slow on CPU.

The fine-tuning workflow uses Transformers, PEFT LoRA, and TRL SFT. Its small authored starter set is split by topic into 12 training, 3 validation, and 6 held-out evaluation examples. It contains no exported learner conversations and is only a pipeline smoke-test set; it is too small to establish a quality improvement. A one-step CPU training run and one-prompt base/adapter comparison were executed to verify the workflow. That short comparison returned the same answer for both models and is not evidence that the adapter improves tutoring. The comparison script produces base/adapter answers in randomized A/B order, a separate key, and a human scoring sheet for correctness, teaching quality, and adaptiveness. No LLM judge or automatic score is treated as proof that an adapter is better.

Adapters are stored separately from the base model and include a manifest with the base revision, dataset hashes, and training settings. Do not use raw learner chats for fine-tuning. Future learner examples require explicit consent, de-identification, and human quality review.

## Technology

| Area | Technology |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| API | Python, FastAPI, SQLAlchemy |
| Auth and database | Supabase Auth, PostgreSQL |
| Hosted model option | Gemini Developer API |
| Open-weight model option | Qwen3-0.6B through Transformers |
| Fine-tuning | PEFT LoRA, TRL SFT |
| Learner model | BKT topic tracing, gated Rasch 1PL calibration |
| Assessment | Deterministic MCQ, MSQ, and NAT answer-key scoring |
| Voice | Browser speech recognition and speech synthesis |

## Run locally on Windows

From the repository root, create and use the project virtual environment. LAIT's backend folder must be the working directory when Uvicorn loads `app.main`.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
```

Set the required database URL and Supabase values in `backend/.env`. Use the same Supabase project in the frontend, and put only the publishable or anon key in `frontend/.env`; never expose the service-role key in the browser. Gemini is optional when using the local Hugging Face provider.

In one terminal:

```powershell
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8001
```

In another terminal, set `VITE_API_BASE_URL=http://127.0.0.1:8001` and the Supabase URL/key in `frontend/.env`, then run:

```powershell
cd frontend
npm ci
npm run dev
```

Open the Vite URL shown in the terminal. Check API and database health at `http://127.0.0.1:8001/health`.

To use local Qwen, install `backend/requirements-open-weight.txt`, then set `LLM_PROVIDER=huggingface` in `backend/.env`. `HF_MODEL_ID` defaults to `Qwen/Qwen3-0.6B`; `HF_MODEL_REVISION`, `HF_ADAPTER_PATH`, `HF_DEVICE`, and `HF_MAX_NEW_TOKENS` are optional. The first model request downloads the base model if it is not cached.

## Train and compare a LoRA adapter

The starter data is authored for LAIT and checked for duplicate IDs, learner identifiers, and topic leakage across splits.

```powershell
cd backend
..\.venv\Scripts\python.exe -m pip install -r requirements-training.txt
..\.venv\Scripts\python.exe -m training.data_tools
..\.venv\Scripts\python.exe -m training.train_lora --output-dir training/adapters/qwen3-0.6b-lait-v1
..\.venv\Scripts\python.exe -m training.compare_models --adapter training/adapters/qwen3-0.6b-lait-v1
```

Review `training/runs/<run>/blind-review.csv` without opening `answer-key.json`, enter 1–5 ratings for correctness, teaching, and adaptiveness, then summarize:

```powershell
..\.venv\Scripts\python.exe -m training.compare_models --summarize-csv training/runs/<run>/blind-review.csv --answer-key training/runs/<run>/answer-key.json
```

Training is optional and is not part of the web-server install. Use free Colab or Kaggle GPU sessions when available; availability is not guaranteed. On CPU, even a small model can take a long time. The local 4 GB GTX 1650 is not assumed to be suitable for a full experiment. `--load-in-4bit` is for a compatible CUDA notebook with bitsandbytes installed.

## Verify

```powershell
cd backend
..\.venv\Scripts\python.exe -m unittest discover -s tests -v
..\.venv\Scripts\python.exe -m compileall app training tests
cd ..\frontend
npm run build
```

The automated checks cover objective scoring, persistence, BKT updates, IRT calibration gates, tutoring policy, and clean training-data splits. A full live acceptance run should also sign in, complete practice, confirm the attempt and dashboard update, test chat and voice, and verify the chosen model provider.

## Deployment note

Vercel can host the React frontend, but it does not make a laptop-only FastAPI service public. An online review needs a reachable backend, configured environment variables, and the deployed origin in Supabase Auth and backend CORS settings. Local Qwen inference also requires compute and model storage that a static Vercel frontend does not provide; choose a separately hosted provider for an online deployment.

## Design references

- [Bayesian Knowledge Tracing equations and individualized models](https://www.cs.cmu.edu/~ggordon/yudelson-koedinger-gordon-individualized-bayesian-knowledge-tracing.pdf)
- [Hugging Face TRL SFT Trainer](https://huggingface.co/docs/trl/v1.19.0/en/sft_trainer)
- [Hugging Face PEFT LoRA](https://huggingface.co/docs/peft/main/package_reference/lora)
- [Qwen3-0.6B model card](https://huggingface.co/Qwen/Qwen3-0.6B)
