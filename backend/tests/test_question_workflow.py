import unittest

from app.services.scoring import answer_payload, awarded_score
from import_questions import extract_questions, normalize_question


class QuestionNormalizationTests(unittest.TestCase):
    def test_mcq_fields_and_default_negative_mark(self):
        question = normalize_question({
            "id": 1,
            "number": 4,
            "type": "MCQ",
            "marks": 2,
            "text": "Find $x$.",
            "options": ["1", "2"],
            "correct": 1,
            "solution": "Substitute the value.",
        }, "Linear Algebra", "https://example.test/page")
        self.assertEqual(question["correct_answer"], {"index": 1})
        self.assertAlmostEqual(question["negative_marks"], 2 / 3)
        self.assertEqual(question["explanation"], "Substitute the value.")
        self.assertEqual(question["source_url"], "https://example.test/page")
        self.assertEqual(question["source_key"], "Linear Algebra:1")

    def test_embedded_question_json_is_extracted(self):
        html = '<script type="application/json" id="pp-quiz-data">{"questions":[{"id":1}]}</script>'
        self.assertEqual(extract_questions(html), [{"id": 1}])
        self.assertEqual(extract_questions("<html></html>"), [])

    def test_msq_mapping_and_validation(self):
        question = normalize_question({
            "id": 2,
            "number": 5,
            "type": "MSQ",
            "marks": 1,
            "text": "Choose all.",
            "options": ["A", "B", "C"],
            "correctSet": [2, 0],
        }, "Probability and Statistics")
        self.assertEqual(question["correct_answer"], {"indices": [0, 2]})
        self.assertEqual(question["negative_marks"], 0)
        with self.assertRaisesRegex(ValueError, "outside the options"):
            normalize_question({
                "id": 3,
                "number": 6,
                "type": "MSQ",
                "marks": 1,
                "text": "Choose all.",
                "options": ["A", "B"],
                "correctSet": [2],
            }, "Probability and Statistics")

    def test_nat_mapping_and_invalid_range(self):
        question = normalize_question({
            "id": 4,
            "number": 7,
            "type": "NAT",
            "marks": 1,
            "text": "Calculate the value.",
            "ansMin": 2.25,
            "ansMax": 2.3,
        }, "Calculus and Optimization")
        self.assertEqual(question["correct_answer"], {"min": 2.25, "max": 2.3})
        with self.assertRaisesRegex(ValueError, "must not exceed"):
            normalize_question({
                "id": 5,
                "number": 8,
                "type": "NAT",
                "marks": 1,
                "text": "Calculate the value.",
                "ansMin": 4,
                "ansMax": 3,
            }, "Calculus and Optimization")


class AnswerScoringTests(unittest.TestCase):
    def test_mcq_exact_match_and_negative_mark(self):
        normalized, correct = answer_payload("MCQ", {"index": 1}, {"index": 1}, 4)
        self.assertEqual(normalized, {"index": 1})
        self.assertTrue(correct)
        self.assertEqual(awarded_score("MCQ", 2, 2 / 3, False), -2 / 3)

    def test_msq_requires_exact_set_and_no_negative_score(self):
        _, correct = answer_payload("MSQ", {"indices": [2, 0]}, {"indices": [0, 2]}, 3)
        _, partial = answer_payload("MSQ", {"indices": [0]}, {"indices": [0, 2]}, 3)
        self.assertTrue(correct)
        self.assertFalse(partial)
        self.assertEqual(awarded_score("MSQ", 2, 0, False), 0)

    def test_nat_inclusive_range_and_nonfinite_rejection(self):
        _, lower = answer_payload("NAT", {"value": 2.25}, {"min": 2.25, "max": 2.3})
        _, upper = answer_payload("NAT", {"value": 2.31}, {"min": 2.25, "max": 2.3})
        self.assertTrue(lower)
        self.assertFalse(upper)
        with self.assertRaisesRegex(ValueError, "valid numerical"):
            answer_payload("NAT", {"value": float("nan")}, {"min": 0, "max": 1})

    def test_invalid_or_duplicate_indices_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "does not exist"):
            answer_payload("MCQ", {"index": 3}, {"index": 0}, 2)
        with self.assertRaisesRegex(ValueError, "only be selected once"):
            answer_payload("MSQ", {"indices": [0, 0]}, {"indices": [0]}, 2)


if __name__ == "__main__":
    unittest.main()
