import unittest

from app.services.bayesian_knowledge_tracing import (
    DEFAULT_BKT_PARAMETERS,
    predict_correct_probability,
    trace_mastery,
    update_mastery,
)
from app.services.irt_rasch import estimate_learner_ability, fit_rasch_model


class BayesianKnowledgeTracingTests(unittest.TestCase):
    def test_correct_response_increases_mastery_and_wrong_response_decreases_it(self):
        prior = DEFAULT_BKT_PARAMETERS.initial_mastery
        self.assertGreater(update_mastery(prior, True), prior)
        self.assertLess(update_mastery(prior, False), prior)

    def test_mastery_trace_and_prediction_are_bounded(self):
        mastery = trace_mastery([True, True, True])
        self.assertGreater(mastery, DEFAULT_BKT_PARAMETERS.initial_mastery)
        self.assertGreater(predict_correct_probability(mastery), 0.5)
        self.assertLess(mastery, 1)


class RaschIRTTests(unittest.TestCase):
    def test_model_waits_until_response_history_is_large_enough(self):
        model = fit_rasch_model([("learner-1", 1, True), ("learner-1", 2, False)])
        self.assertEqual(model["status"], "collecting")
        self.assertIsNone(estimate_learner_ability("learner-1", model))

    def test_model_calibrates_ability_and_relative_item_difficulty(self):
        responses = []
        for learner_index in range(30):
            for item_index in range(10):
                is_correct = learner_index % 10 > item_index
                responses.append((f"learner-{learner_index}", item_index, is_correct))
        model = fit_rasch_model(responses)
        self.assertEqual(model["status"], "calibrated")
        self.assertGreater(
            estimate_learner_ability("learner-29", model),
            estimate_learner_ability("learner-0", model),
        )
        self.assertGreater(model["difficulty_by_item"][9], model["difficulty_by_item"][0])

    def test_retries_do_not_inflate_irt_sample_size(self):
        responses = [(f"learner-{learner_index}", item_index, learner_index % 10 > item_index)
                     for learner_index in range(30) for item_index in range(10)]
        responses.extend([responses[0], responses[0]])
        model = fit_rasch_model(responses)
        self.assertEqual(model["responses"], 300)


if __name__ == "__main__":
    unittest.main()
