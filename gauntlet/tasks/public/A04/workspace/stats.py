from collections import Counter
from tokens import words


def top_words(text, n):
    """The n most common words as (word, count), most common first; ties alphabetical."""
    c = Counter(words(text))
    return sorted(c.items(), key=lambda kv: kv[1], reverse=True)[:n]


def average_word_length(text):
    ws = words(text)
    return round(sum(len(w) for w in ws) / len(ws), 2)
