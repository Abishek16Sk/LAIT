import tempfile
import unittest
from pathlib import Path

from training.data_tools import DATA_DIRECTORY, validate_splits


class TrainingDataTests(unittest.TestCase):
    def test_authored_splits_are_separate_and_well_formed(self):
        counts = validate_splits(DATA_DIRECTORY)
        self.assertGreater(counts["train"], 0)
        self.assertGreater(counts["validation"], 0)
        self.assertGreater(counts["evaluation"], 0)

    def test_learner_identifiers_are_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            (path / "train.jsonl").write_text(
                '{"id":"a","topic_id":"a","user_id":"private","messages":[{"role":"user","content":"x"},{"role":"assistant","content":"y"}]}\n',
                encoding="utf-8",
            )
            (path / "validation.jsonl").write_text(
                '{"id":"b","topic_id":"b","messages":[{"role":"user","content":"x"},{"role":"assistant","content":"y"}]}\n',
                encoding="utf-8",
            )
            (path / "evaluation.jsonl").write_text(
                '{"id":"c","topic_id":"c","subject":"Math","prompt":"x","teaching_mode":"explain","rubric":["correct"]}\n',
                encoding="utf-8",
            )
            with self.assertRaisesRegex(ValueError, "learner-identifying"):
                validate_splits(path)


if __name__ == "__main__":
    unittest.main()
