import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from stats import top_words, average_word_length


class StatsTests(unittest.TestCase):
    def test_case_insensitive(self):
        self.assertEqual(top_words("The cat. the CAT!", 1), [("cat", 2)])

    def test_ties_alphabetical(self):
        self.assertEqual(top_words("b a c a b c", 3), [("a", 2), ("b", 2), ("c", 2)])

    def test_capitals_count(self):
        self.assertEqual(top_words("Dog dog DOG cat", 1), [("dog", 3)])

    def test_average_empty(self):
        self.assertEqual(average_word_length(""), 0.0)


if __name__ == "__main__":
    unittest.main()
