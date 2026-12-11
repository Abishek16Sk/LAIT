from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.learner import LearnerProfile
from app.models.question import Attempt, Question
from app.services.learner_state import build_learner_state
from app.services.retrieval import retrieve_reference_context
from app.services.tutor_provider import generate_structured_content, last_latency_ms, last_used_provider

ARCHETYPE_GUIDANCE = {
    "foundation_builder": {
        "label": "Foundation Builder",
        "tone": (
            "Explain from first principles with intuitive analogies, clear step-by-step definitions, "
            "one small worked numerical micro-example, and gentle warnings about common beginner traps."
        ),
    },
    "balanced_consolidator": {
        "label": "Balanced Consolidator",
        "tone": (
            "Balance concise intuition with a clean formula quick-reference table, side-by-side method trade-offs, "
            "and targeted GATE DA problem-solving patterns."
        ),
    },
    "gate_sprinter": {
        "label": "GATE Sprinter",
        "tone": (
            "Optimize for rapid high-yield exam revision: dense key equations, edge cases, MSQ/NAT numerical pitfalls, "
            "complexity/assumption bounds, and 30-second exam shortcuts."
        ),
    },
}


def resolve_learner_tier(learner_state: dict, requested_tier: str | None) -> tuple[str, str]:
    if requested_tier and requested_tier in ARCHETYPE_GUIDANCE:
        return requested_tier, f"Selected {ARCHETYPE_GUIDANCE[requested_tier]['label']} style"
    readiness = learner_state.get("exam_readiness") or {}
    archetype = readiness.get("learner_archetype", "foundation_builder")
    if archetype not in ARCHETYPE_GUIDANCE:
        archetype = "foundation_builder"
    irt = learner_state.get("irt") or {}
    if irt.get("learner_status") == "ready" and irt.get("theta") is not None:
        reason = (
            f"Auto-selected {ARCHETYPE_GUIDANCE[archetype]['label']} from BKT mastery, "
            f"readiness {readiness.get('score', 0)}/100, and Rasch IRT theta={irt['theta']}."
        )
    else:
        reason = (
            f"Auto-selected {ARCHETYPE_GUIDANCE[archetype]['label']} from BKT mastery "
            f"and readiness {readiness.get('score', 0)}/100 (Rasch IRT collecting)."
        )
    return archetype, reason


def _missed_question_notes(db: Session, user_id: str, subject: str | None) -> tuple[list[str], list[dict]]:
    statement = (
        select(Question)
        .join(Attempt, Attempt.question_id == Question.id)
        .where(Attempt.learner_id == user_id, Attempt.is_correct.is_(False))
        .order_by(Attempt.created_at.desc(), Attempt.id.desc())
        .limit(8)
    )
    if subject and subject != "All Weak Topics":
        statement = statement.where(Question.subject == subject)
    rows = db.scalars(statement).all()
    seen_ids = set()
    notes = []
    sources = []
    for q in rows:
        if q.id in seen_ids:
            continue
        seen_ids.add(q.id)
        snippet = " ".join((q.question_text or "").split())[:220]
        expl = " ".join((q.explanation or "").split())[:220]
        notes.append(f"- [{q.subject} · {q.topic or 'General'}] {snippet} (Key takeaway: {expl or 'Review answer key'})")
        sources.append({"label": f"{q.subject} · Q{q.question_number} (missed)", "url": q.source_url})
        if len(notes) >= 4:
            break
    return notes, sources


def _fallback_cheat_sheet(
    subject: str,
    tier_label: str,
    tier_reason: str,
    focus_topics: list[dict],
    missed_notes: list[str],
    rag_context: str | None,
) -> str:
    topic_lines = (
        "\n".join(
            f"- **{t['topic']}** ({t['subject']}): BKT mastery `{t['mastery_estimate']}%` ({t['attempts']} attempts)"
            for t in focus_topics
        )
        or f"- **{subject}**: Core concepts, formulas, and exam fundamentals."
    )
    table_rows = (
        "\n".join(
            f"| **{t['topic']}** | Mastery `{t['mastery_estimate']}%` | Review core definitions & boundary conditions | Verify units & edge cases before answering |"
            for t in focus_topics[:5]
        )
        or f"| **{subject}** | Baseline | Core axioms & standard identities | Watch negative marking on MCQs |"
    )
    missed_block = "\n".join(missed_notes) if missed_notes else "- Complete tagged practice questions in this subject to populate personalized mistake-recovery alerts."
    ref_block = rag_context[:1200] if rag_context else "Anchor every problem in first-principles definitions, domain bounds, and dimension checks."
    return (
        f"## 1. PERSONAL TRAP & BUG-FIX CHECKLIST (READ FIRST)\n"
        f"1. **Tier Calibration ({tier_label}):** {tier_reason}\n"
        "2. **NEVER guess blindly on MCQ:** Subtract negative marks mentally before locking uncertain choices (`-1/3` or `-2/3`).\n"
        "3. **Watch boundary values:** Check `$n=0$`, `$p \\in \\{0, 1\\}$`, singular/non-invertible matrices, and log-base conventions (`$\\ln$` vs `$\\log_2$`).\n"
        "4. **MSQ Precision Rule:** An MSQ awards zero partial credit—verify EVERY option independently.\n\n"
        f"## 2. WEAK-TOPIC ROADMAP & MEMORY TRICK\n"
        f"> **MEMORY TRICK (S-C-V-E):** **S**cope the unknown (`X` vs `y` or target variable) -> **C**heck assumptions & domains -> **V**erify edge cases -> **E**xecute calculation.\n\n"
        f"{topic_lines}\n\n"
        f"## 3. HIGH-YIELD COMPARISON & REFERENCE MATRIX\n"
        "| Priority Area | Current Signal | Key Focus | Exam Trap to Avoid |\n"
        "| --- | --- | --- | --- |\n"
        f"{table_rows}\n\n"
        f"## 4. GROUNDED STUDY HIGHLIGHTS & SOLVING SKELETON\n"
        f"{ref_block}\n\n"
        f"## 5. RECENT MISTAKE RECOVERY & EDGE-CASE ALERTS\n"
        f"{missed_block}\n\n"
        "## 6. RAPID-FIRE SELF-CHECK Q&A (TEST YOURSELF)\n"
        "- **Q1.** What is the very first check before applying a standard formula? **Answer:** Verify domain/assumptions (independence, convexity, invertibility, or normalization).\n"
        "- **Q2.** When should you skip an uncertain GATE DA MCQ vs attempt NAT/MSQ? **Answer:** Skip wild guesses on MCQ due to negative marking; NAT has zero negative marking so always verify rounding.\n"
        "- **Q3.** How do you catch sign or scaling errors fast? **Answer:** Plug in a tiny boundary case (e.g., `$n=1$`, identity matrix, or uniform distribution) to sanity-check output range.\n"
    )


def generate_personalized_cheat_sheet(
    db: Session,
    user_id: str,
    subject: str | None = None,
    requested_tier: str | None = None,
    focus_note: str | None = None,
) -> dict:
    learner_state = build_learner_state(db, user_id)
    profile = db.get(LearnerProfile, user_id)
    tier_key, tier_reason = resolve_learner_tier(learner_state, requested_tier)
    tier_meta = ARCHETYPE_GUIDANCE[tier_key]

    scoped_subject = subject.strip() if subject and subject.strip() else "All Weak Topics"
    all_topics = learner_state.get("topics", [])
    if scoped_subject != "All Weak Topics":
        relevant_topics = [t for t in all_topics if t["subject"] == scoped_subject]
    else:
        relevant_topics = list(all_topics)
    relevant_topics.sort(key=lambda t: (t["mastery_estimate"], -t["attempts"]))
    focus_topics = relevant_topics[:5]

    weak_topic_names = ", ".join(f"{t['topic']} ({t['mastery_estimate']}%)" for t in focus_topics) or scoped_subject
    query_seed = f"{scoped_subject} {weak_topic_names} {focus_note or ''}".strip()
    rag_subject = None if scoped_subject == "All Weak Topics" else scoped_subject
    rag_context, rag_sources = retrieve_reference_context(query_seed, limit=5, subject=rag_subject, min_overlap=1)
    missed_notes, missed_sources = _missed_question_notes(db, user_id, scoped_subject)

    irt = learner_state.get("irt") or {}
    readiness = learner_state.get("exam_readiness") or {}
    irt_line = (
        f"Rasch IRT calibrated: ability theta={irt['theta']} ({irt['ability_band']})"
        if irt.get("learner_status") == "ready"
        else f"Rasch IRT status: collecting ({irt.get('responses', 0)} responses so far); relying on BKT topic mastery."
    )

    prompt = (
        "Create an ultra-scannable, exam-survival personalized GATE Data Science & AI cheat sheet in structured Markdown.\n"
        f"Target Subject: {scoped_subject}\n"
        f"Learner Archetype: {tier_meta['label']} — {tier_meta['tone']}\n"
        f"Exam Readiness: {readiness.get('band', 'Getting Started')} ({readiness.get('score', 0)}/100)\n"
        f"{irt_line}\n"
        f"BKT Priority Topics (lowest mastery first): {weak_topic_names}\n"
        f"Learner Profile Focus: {profile.focus_subject if profile else scoped_subject}; "
        f"Preferred Style: {profile.preferred_learning_style if profile else 'balanced'}\n"
        f"Extra Student Request: {focus_note or 'None'}\n\n"
        "Recent Missed Question Patterns:\n"
        f"{chr(10).join(missed_notes) if missed_notes else 'No missed questions logged yet.'}\n\n"
        "Grounded Study References:\n"
        f"{rag_context or 'Use standard GATE DA syllabus definitions and formulas.'}\n\n"
        "Formatting Rules (STRICT — follow these exact 6 section headings so our UI renders color-coded interactive boxes and tables):\n"
        "1. ## 1. PERSONAL TRAP & BUG-FIX CHECKLIST (READ FIRST)\n"
        "   - Write 5-7 numbered items (`1. **Short Trap Title:** crisp rule highlighting `wrong_pattern` vs `right_pattern`).\n"
        "2. ## 2. WEAK-TOPIC ROADMAP & MEMORY TRICK\n"
        "   - Start with ONE blockquote starting with `> **MEMORY TRICK (...):** ...` summarizing a 4-6 step mnemonic or decision rule tailored to this student tier.\n"
        "   - Follow with bullet points targeting their BKT weakest topics.\n"
        "3. ## 3. HIGH-YIELD FORMULA & COMPARISON MATRIX\n"
        "   - Include a crisp 4-column Markdown comparison table (`| Concept / Method | Exact Formula / Syntax | When to Use | Exam Trap / Condition |`) covering 4-6 core syllabus concepts.\n"
        "   - CRITICAL FOR TABLES: NEVER put raw `|` inside `$...$` inside a table cell (use `\\lvert ... \\rvert` for absolute value and `\\mid` for conditional probability) so table columns never split.\n"
        "4. ## 4. UNIVERSAL SOLVING BLUEPRINT & WORKED SKELETON\n"
        "   - Give a reusable step-by-step recipe (or concise commented Python/math skeleton block if algorithmic/ML) + one tiny concrete numerical sanity-check adapted to their archetype.\n"
        "5. ## 5. GATE DA TRAPS, EDGE CASES & RECENT MISTAKE SAVERS\n"
        "   - Highlight 4-5 sharp boundary-case traps (`NEVER`, scaling rules, matrix singularity, Independence vs Uncorrelated, MCQ vs MSQ/NAT pitfalls).\n"
        "6. ## 6. RAPID-FIRE SELF-CHECK Q&A (TEST YOURSELF)\n"
        "   - Write 4-5 flashcard lines in this EXACT format:\n"
        "     `- **Q1.** Concise conceptual or viva question? **Answer:** Crisp 1-2 line exam-ready explanation.`\n"
        "LaTeX Rules: Wrap inline math in `$...$` and display math in `$$...$$`. ALWAYS brace subscripts/superscripts (`h_{\\boldsymbol{\\theta}}`, NEVER `h_\\boldsymbol{\\theta}`), and NEVER use `\\bm`."
    )

    provider_used = "deterministic-fallback"
    latency_ms = 0.0
    try:
        content = generate_structured_content(prompt)
        provider_used = last_used_provider()
        latency_ms = last_latency_ms()
    except Exception:
        content = _fallback_cheat_sheet(
            scoped_subject,
            tier_meta["label"],
            tier_reason,
            focus_topics,
            missed_notes,
            rag_context,
        )

    sources = rag_sources + missed_sources
    title = f"{scoped_subject} · {tier_meta['label']} Cheat Sheet"
    metadata = {
        "tier_key": tier_key,
        "tier_label": tier_meta["label"],
        "tier_reason": tier_reason,
        "readiness": readiness,
        "irt_status": irt.get("learner_status", "collecting"),
        "irt_theta": irt.get("theta"),
        "focus_topics": focus_topics,
        "provider": provider_used,
        "latency_ms": latency_ms,
    }
    return {
        "title": title,
        "subject": scoped_subject,
        "learner_tier": tier_key,
        "content_markdown": content,
        "sources": sources,
        "metadata_json": metadata,
    }
