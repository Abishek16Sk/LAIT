from sqlalchemy import inspect, text

from app.core.database import Base, engine
from app.models.question import Attempt, Question
from app.models.learner import LearnerProfile
from app.models.conversation import ChatMessage, Conversation


def initialize_database():
    Base.metadata.create_all(bind=engine)
    migrations = [
        "ALTER TABLE questions ADD COLUMN IF NOT EXISTS topic VARCHAR(160)",
        "ALTER TABLE questions ADD COLUMN IF NOT EXISTS negative_marks DOUBLE PRECISION NOT NULL DEFAULT 0",
        "ALTER TABLE questions ADD COLUMN IF NOT EXISTS source_url TEXT",
        "ALTER TABLE questions ADD COLUMN IF NOT EXISTS year INTEGER",
        "ALTER TABLE questions ADD COLUMN IF NOT EXISTS difficulty VARCHAR(30)",
        "ALTER TABLE questions ADD COLUMN IF NOT EXISTS source_key VARCHAR(180)",
    ]
    inspector = inspect(engine)
    unique_constraints = inspector.get_unique_constraints("questions")
    indexes = inspector.get_indexes("questions")
    with engine.begin() as connection:
        for constraint in unique_constraints:
            if constraint.get("column_names") == ["source_id"] and constraint.get("name"):
                name = constraint["name"].replace('"', '""')
                connection.execute(text(f'ALTER TABLE questions DROP CONSTRAINT IF EXISTS "{name}"'))
        for index in indexes:
            if index.get("unique") and index.get("column_names") == ["source_id"] and index.get("name"):
                name = index["name"].replace('"', '""')
                connection.execute(text(f'DROP INDEX IF EXISTS "{name}"'))
        for statement in migrations:
            connection.execute(text(statement))
        connection.execute(text(
            "UPDATE questions SET source_key = subject || ':' || source_id::text WHERE source_key IS NULL"
        ))
        connection.execute(text(
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_questions_source_key ON questions (source_key)"
        ))
    Base.metadata.create_all(bind=engine)


if __name__ == "__main__":
    initialize_database()
    print("LAIT database tables are ready")
