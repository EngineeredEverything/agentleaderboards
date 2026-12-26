Write a Python module wrap.py with wrap(text, width) returning a list of lines.

- Paragraphs are separated by one or more blank lines; keep exactly one empty string "" between
  wrapped paragraphs in the output, and none at the start or end.
- Within a paragraph, words are separated by any whitespace (including single newlines). Fill each line
  greedily with as many words as fit, separated by single spaces, with no trailing spaces.
- A word longer than width is split into chunks of width characters; the last chunk can share its line
  with following words if they fit.
- width < 1 raises ValueError. Empty or blank text returns [].

Reply with the complete file in one fenced block: ```python path=wrap.py

<!-- ALB_CANARY_v1_5ed2f9304eed -->
