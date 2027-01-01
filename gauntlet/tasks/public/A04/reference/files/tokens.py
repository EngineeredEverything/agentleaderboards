import re


def words(text):
    """Lower-cased words: runs of letters, digits and apostrophes inside words (don't, it's)."""
    return re.findall(r"[a-z0-9]+(?:'[a-z0-9]+)*", text.lower())
