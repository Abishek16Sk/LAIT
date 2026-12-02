import json
import html
import os
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from sqlalchemy import select

from app.core.database import SessionLocal
from app.models.question import Question

DEFAULT_SUBJECTS = [
    {"name": "Probability and Statistics", "slug": "probability-and-statistics"},
    {"name": "Linear Algebra", "slug": "linear-algebra"},
    {"name": "Calculus and Optimization", "slug": "calculus-and-optimization"},
    {"name": "Programming, Data Structures and Algorithms", "slugs": ["programming-in-python", "data-structures", "algorithms"]},
    {"name": "Database Management and Warehousing", "slug": "database-management-and-warehousing"},
    {"name": "Machine Learning and Artificial Intelligence", "slugs": ["machine-learning", "artificial-intelligence"]},
]
BASE_URL = os.getenv("QUESTION_SOURCE_BASE_URL", "https://practicepaper.in/gate-da").rstrip("/")
HEADERS = {"User-Agent": "LAIT/1.0 (educational question-bank importer)"}


def subject_configs():
    configured = os.getenv("QUESTION_SUBJECTS")
    if not configured:
        return DEFAULT_SUBJECTS
    subjects = json.loads(configured)
    if not isinstance(subjects, list) or not subjects:
        raise ValueError("QUESTION_SUBJECTS must be a non-empty JSON list of subject and slug objects")
    for subject in subjects:
        if not isinstance(subject, dict) or not subject.get("name") or not (subject.get("slug") or subject.get("slugs")):
            raise ValueError("Each QUESTION_SUBJECTS item requires name and slug or slugs")
    return subjects


def fetch_page(subject_slug: str, page_number: int) -> str:
    query = urlencode({"page_no": page_number})
    url = f"{BASE_URL}/{subject_slug}?{query}"
    request = Request(url, headers=HEADERS)
    with urlopen(request, timeout=30) as response:
        return response.read().decode("utf-8", errors="replace")


def extract_questions(html: str) -> list[dict]:
    match = re.search(
        r"<script\b[^>]*\bid=['\"]pp-quiz-data['\"][^>]*>(.*?)</script\s*>",
        html,
        re.IGNORECASE | re.DOTALL,
    )
    if not match:
        return []
    data = json.loads(match.group(1).strip())
    questions = data.get("questions") if isinstance(data, dict) else None
    if not isinstance(questions, list):
        raise ValueError("Question JSON must contain a questions list")
    return questions


def _number(value, field: str) -> float:
    try:
        result = float(value)
    except (TypeError, ValueError) as error:
        raise ValueError(f"{field} must be numeric") from error
    if result != result or result in (float("inf"), float("-inf")):
        raise ValueError(f"{field} must be finite")
    return result


def clean_explanation(value) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    explanation = html.unescape(value)
    explanation = re.sub(r"(?i)<\s*br\s*/?\s*>", "\n", explanation)
    explanation = re.sub(r"(?i)</\s*(p|div|li|h[1-6])\s*>", "\n", explanation)
    explanation = re.sub(r"<[^>]*>", " ", explanation)
    explanation = re.sub(r"[ \t]+\n", "\n", explanation)
    explanation = re.sub(r"\n{3,}", "\n\n", explanation)
    return explanation.strip()


def normalize_question(raw: dict, subject: str, source_url: str | None = None, source_slug: str | None = None) -> dict:
    if not isinstance(raw, dict):
        raise ValueError("Each question must be an object")
    try:
        source_id = int(raw["id"])
        question_number = int(raw["number"])
        question_type = str(raw["type"]).upper()
        marks_value = _number(raw["marks"], "marks")
        if not marks_value.is_integer():
            raise ValueError("marks must be a whole number")
        marks = int(marks_value)
        question_text = str(raw["text"]).strip()
    except (KeyError, TypeError, ValueError) as error:
        raise ValueError(f"Question has missing or invalid required fields: {error}") from error

    if source_id <= 0 or question_number <= 0 or marks <= 0 or not question_text:
        raise ValueError("Question id, number, marks, and text must be valid")
    options = raw.get("options")
    if question_type in {"MCQ", "MSQ"} and (not isinstance(options, list) or not options):
        raise ValueError(f"{question_type} questions require a non-empty options list")

    if question_type == "MCQ":
        correct_index = raw.get("correct")
        if not isinstance(correct_index, int) or isinstance(correct_index, bool):
            raise ValueError("MCQ correct answer must be an option index")
        if not 0 <= correct_index < len(options):
            raise ValueError("MCQ answer index is outside its options")
        answer = {"index": correct_index}
        negative_marks = _number(raw.get("negativeMarks", marks / 3), "negativeMarks")
    elif question_type == "MSQ":
        correct_indices = raw.get("correctSet")
        if not isinstance(correct_indices, list) or not correct_indices:
            raise ValueError("MSQ correctSet must be a non-empty list")
        if any(not isinstance(index, int) or isinstance(index, bool) for index in correct_indices):
            raise ValueError("MSQ answers must be option indices")
        if len(set(correct_indices)) != len(correct_indices) or any(not 0 <= index < len(options) for index in correct_indices):
            raise ValueError("MSQ answer indices are duplicated or outside the options")
        answer = {"indices": sorted(correct_indices)}
        negative_marks = _number(raw.get("negativeMarks", 0), "negativeMarks")
    elif question_type == "NAT":
        minimum = _number(raw.get("ansMin"), "ansMin")
        maximum = _number(raw.get("ansMax"), "ansMax")
        if minimum > maximum:
            raise ValueError("NAT answer minimum must not exceed maximum")
        answer = {"min": minimum, "max": maximum}
        negative_marks = _number(raw.get("negativeMarks", 0), "negativeMarks")
        options = None
    else:
        raise ValueError(f"Unsupported question type: {question_type}")

    if negative_marks < 0:
        raise ValueError("negativeMarks cannot be negative")

    return {
        "source_id": source_id,
        "source_key": f"{source_slug or subject}:{source_id}",
        "subject": subject,
        "topic": raw.get("topic"),
        "question_number": question_number,
        "question_type": question_type,
        "marks": marks,
        "negative_marks": negative_marks,
        "question_text": question_text,
        "options": options,
        "correct_answer": answer,
        "explanation": clean_explanation(raw.get("solution") or raw.get("explanation")),
        "source_url": raw.get("url") or source_url,
        "year": raw.get("year"),
        "difficulty": raw.get("difficulty"),
    }


def collect_subject_questions(config: dict, max_pages: int) -> list[dict]:
    imported = {}
    page_count = 0
    slugs = config.get("slugs") or [config["slug"]]
    for slug in slugs:
        for page_number in range(1, max_pages + 2):
            try:
                html = fetch_page(slug, page_number)
            except HTTPError as error:
                if error.code == 404 and page_number > 1:
                    break
                raise
            except URLError as error:
                raise RuntimeError(f"Could not fetch {config['name']} page {page_number}: {error.reason}") from error

            raw_questions = extract_questions(html)
            if not raw_questions:
                if page_number == 1:
                    raise ValueError(f"No questions found for {config['name']} at slug '{slug}'")
                break
            if page_number > max_pages:
                raise ValueError(f"Page limit {max_pages} reached for {config['name']}; increase QUESTION_MAX_PAGES")
            page_count += 1
            page_url = f"{BASE_URL}/{slug}?{urlencode({'page_no': page_number})}"
            for raw in raw_questions:
                record = normalize_question(raw, config["name"], page_url, slug)
                existing = imported.get(record["source_key"])
                if existing and existing != record:
                    raise ValueError(f"Conflicting duplicate question id {record['source_id']} for {config['name']}")
                imported[record["source_key"]] = record

    if page_count == 0:
        raise ValueError(f"No pages were imported for {config['name']}")
    return list(imported.values())


def import_questions():
    max_pages = int(os.getenv("QUESTION_MAX_PAGES", "100"))
    if not 1 <= max_pages <= 500:
        raise ValueError("QUESTION_MAX_PAGES must be between 1 and 500")

    subjects = subject_configs()
    records = []
    for config in subjects:
        subject_records = collect_subject_questions(config, max_pages)
        records.extend(subject_records)
        print(f"Validated {len(subject_records)} questions for {config['name']}")

    from create_tables import initialize_database

    initialize_database()
    inserted = 0
    updated = 0
    with SessionLocal() as session:
        for data in records:
            existing = session.scalar(select(Question).where(Question.source_key == data["source_key"]))
            if existing is None:
                old_source_key = f"{data['subject']}:{data['source_id']}"
                existing = session.scalar(select(Question).where(
                    Question.source_id == data["source_id"],
                    Question.subject == data["subject"],
                    Question.source_key == old_source_key,
                ))
            if existing:
                for key, value in data.items():
                    setattr(existing, key, value)
                updated += 1
            else:
                session.add(Question(**data))
                inserted += 1
        session.commit()

    print(f"Import complete: {inserted} inserted, {updated} updated, {len(records)} total across {len(subjects)} subjects")


if __name__ == "__main__":
    import_questions()
