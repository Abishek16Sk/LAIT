# LAIT

Learner-Adaptive AI Tutor for GATE Data Science and AI. The MVP connects the React dashboard to a FastAPI service, stores questions and attempts in Supabase PostgreSQL, uses answer-key-based objective scoring, and uses Gemini for tutoring and optional reasoning feedback.

## Local setup

1. Install Python 3.11 or newer and Node.js 22 or newer.
2. Copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL`, `SUPABASE_URL`, and `SUPABASE_ANON_KEY`. Add a Gemini API key to enable tutoring.
3. From `backend`, install dependencies, initialize the database, and start the API.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python create_tables.py
uvicorn app.main:app --reload
```

4. In a second terminal, install the frontend dependencies and start Vite.

```powershell
cd frontend
npm ci
npm run dev
```

Open the Vite URL shown in the terminal. The development proxy sends `/api` requests to `http://localhost:8000`.

For local email/password sign-in, copy `frontend/.env.example` to `frontend/.env` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the same Supabase project values. Use the publishable or anon key; never use a service-role key in the browser. In Supabase Auth URL Configuration, allow the local Vite URL for email confirmation redirects. Signup follows the project's email-confirmation setting.

## Question import

The importer reads the `pp-quiz-data` JSON embedded in PracticePaper subject pages. It validates MCQ, MSQ and NAT answer fields, options, ranges, and marks before opening the database transaction. It imports all configured pages and upserts questions using a source-page key plus the source question ID.

The six default subject groups use the current PracticePaper routes listed in `backend/.env.example`. Programming, data structures and algorithms are combined under one group; Machine Learning and Artificial Intelligence are combined under another. Override them with `QUESTION_SUBJECTS` as a JSON list of `{ "name": "...", "slug": "..." }` objects or `{ "name": "...", "slugs": ["...", "..."] }` objects. `QUESTION_MAX_PAGES` sets the per-slug pagination ceiling. Never use Gemini to infer or replace an official answer key.

```powershell
cd backend
python import_questions.py
```

Run imports only after reviewing the source rows and confirming `DATABASE_URL` points to the intended Supabase project. The import writes to that database.

## Scoring and learner data

MCQ, MSQ and NAT correctness is determined by the imported answer key. Correct answers earn the question's marks. Incorrect MCQ answers receive the question's stored negative marks (source value when available, otherwise one third of the question marks); incorrect MSQ and NAT answers receive zero. Attempts and optional response time are stored in the `attempts` table. Progress is aggregated by subject, and the recommendation selects an unanswered question from the learner's lowest-accuracy subject when possible.

Accounts use Supabase email/password Auth. LAIT stores each learner's onboarding preferences and selected plan by verified Supabase user ID. Attempts, progress, tutor context, conversations, and chat messages are scoped to that signed-in account. Conversation titles come from the first prompt, and recent conversations load from Supabase instead of placeholder rows.

On first sign-in, learners save a display name, strongest subject, first-focus subject, weekly study time, preferred learning style, and optional exam date. The Learning page graphs accuracy for all six subject groups, compares three weekly study scenarios, and builds sessions weighted toward weak or unpracticed subjects. The selected plan is saved with the learner profile and recalculated from saved attempts. Only answer attempts affect progress graphs; chat activity is retrieved for conversational continuity but is not scored as learning progress.

Practice Questions provides question-by-question feedback. Assessments provides a separate timed session with configurable subject, question count, and duration. Assessment answers are scored using the stored answer key and saved as attempts.

Tutor chat stores conversations and messages in the `conversations` and `chat_messages` tables. Current-thread messages and relevant messages from the learner's prior chats are retrieved as context alongside study references and question-bank content.

Gemini can explain a topic, answer tutor prompts using retrieved study context, and comment on submitted reasoning, but it does not determine objective correctness or numeric scores. The Gemini Developer API needs its own API key, available quota, and billing where required; a consumer Gemini subscription alone does not configure the API. Set `GEMINI_API_KEY` on the server. `GEMINI_MODEL` can select a model available to that API key.

## Tutoring policy and open-weight provider

The tutor orchestration selects one teaching mode (`explain`, `guide`, `practice`, `reflect`, or `encourage`) from the learner's current prompt. It builds a conservative learner evidence summary from existing objective attempts, grouped by the question bank's subject and topic. Topic mastery uses a smoothed estimate and a topic is only surfaced as a possible gap after at least three attempts; one wrong answer is not treated as proof of not understanding. Objective answer keys and scoring remain deterministic in `services/scoring.py`.

`LLM_PROVIDER=gemini` preserves the current default. To try the optional local Hugging Face provider, install `backend/requirements-open-weight.txt` in a local or free notebook environment, then set `LLM_PROVIDER=huggingface`. `HF_MODEL_ID` defaults to `Qwen/Qwen3-0.6B`; `HF_MODEL_REVISION` can pin an immutable model revision; `HF_ADAPTER_PATH` optionally loads a PEFT/LoRA adapter; `HF_DEVICE` can select `cpu` or `cuda`; `HF_MAX_NEW_TOKENS` limits generation. Model packages are deliberately not added to the production requirements. The local provider loads lazily on first generation and requires enough local RAM/VRAM; no hosted inference API is used. A consumer laptop's 4 GB GTX 1650 is not treated as training infrastructure.

The current Qwen3-0.6B model card states Apache-2.0 and 32,768 context tokens. This is a candidate to benchmark, not a quality guarantee. Evaluate it against a frozen GATE DA tutoring set before making it the default. The separate `backend/requirements-training.txt` lists Transformers/PEFT/TRL/datasets for future experiments; it does not imply that training scripts or a reviewed dataset already exist.

Existing `chat_messages` do not have training consent, quality-review labels, de-identification status, prompt/model version or stable snapshots of retrieved evidence. Do not export raw learner chats for fine-tuning. Start with authored and reviewed examples; only use learner interactions after explicit consent, de-identification and human review. Keep train/validation/test splits separate by topic/source and check near duplicates before training. Store LoRA adapters separately from the pinned base model, with dataset and code revisions recorded alongside each experiment.

This is an initial tutoring-policy and objective-attempt adaptation layer, not yet a complete adaptive learning system. Topic-level free-response diagnosis and updates, consent-controlled training-data operations, structured syllabus/resource metadata, verified video recommendations, learner-aware vector retrieval, and fixed-versus-adaptive outcome studies remain future work. Existing RAG currently uses lexical passage/question/chat matching, and the learner estimate uses saved question attempts; neither is replaced by the LLM.

## Database setup and schema

Run `python create_tables.py` after configuring the Supabase connection. The command creates question, attempt, learner profile, conversation, and chat-message tables and applies additive question metadata/index changes. LAIT verifies each API access token with the Supabase Auth user endpoint. Keep the Supabase `DATABASE_URL` private and use a server-side database credential. Do not expose it to Vite or commit `.env` files.

For deployment, provide `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `GEMINI_API_KEY` as Render environment variables. The Docker build uses the public Supabase URL and anon key to configure the React bundle, and the backend uses them to verify sessions. The single Docker web service serves the React build and FastAPI on the same host. Add the deployed app URL to Supabase Auth's allowed redirect URLs, then run `python create_tables.py` once in the service shell before importing questions. The `/health` endpoint checks database connectivity.

## Verification

```powershell
cd backend
python -m unittest discover -s tests -v
python -m compileall app import_questions.py create_tables.py tests
```

```powershell
cd frontend
npm ci
npm run build
```

For a live end-to-end check, initialize the schema, start the backend and frontend, confirm `/health`, load a subject, submit one MCQ, MSQ and NAT answer, confirm the saved attempts and progress, then test Gemini chat and reasoning feedback with a configured API key.

## Tutor retrieval and voice

Tutor chat retrieves relevant passages from the adapted Machine Learning and Python reference material in `backend/knowledge`, imported question/explanation rows, and relevant messages from the learner's own saved conversations before calling Gemini. Retrieval is lightweight lexical ranking, not the sibling prototype's Chroma vector database. The chat displays retrieved source labels. Browser speech recognition supports dictation and a two-way voice mode with a pulsing voice indicator; speech synthesis prefers an available English voice with a feminine-sounding name, then falls back to English India or the browser default. Voice quality depends on installed browser voices and microphone permission.
