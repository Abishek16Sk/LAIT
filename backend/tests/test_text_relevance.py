import unittest

from app.services.retrieval import retrieve_reference_context
from app.services.text_relevance import query_terms


class TextRelevanceTests(unittest.TestCase):
    def test_negated_topic_and_prompt_fillers_are_not_retrieval_terms(self):
        self.assertEqual(
            query_terms("Explain binary search with a small worked example. Focus on time complexity, not probability."),
            ["binary", "search"],
        )

    def test_unrelated_knowledge_chunks_are_not_added_for_binary_search(self):
        context, sources = retrieve_reference_context("Explain binary search. Do not discuss probability.")
        self.assertIsNone(context)
        self.assertEqual(sources, [])


if __name__ == "__main__":
    unittest.main()
