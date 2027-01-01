from collections import Counter
from tokens import words


def top_words(text, n):
    """The n most common words as (word, count), most common first; ties alphabetical."""
    c = Counter(words(text))
    return sorted(c.items(), key=lambda kv: (-kv[1], kv[0]))[:n]


def average_word_length(text):
    ws = words(text)
    if not ws:
        return 0.0
    return round(sum(len(w) for w in ws) / len(ws), 2)
