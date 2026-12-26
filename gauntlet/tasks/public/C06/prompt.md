Write a Python module semver.py implementing Semantic Versioning 2.0.0 precedence.

- compare(a, b) returns -1, 0 or 1 for version strings like "1.2.3", "1.0.0-rc.1", "1.0.0+build.5".
  Build metadata (after "+") is ignored. A pre-release sorts before its release. Pre-release identifiers
  compare left to right: numeric identifiers numerically, others in ASCII order, numeric before
  non-numeric, and a longer list wins when all earlier identifiers are equal.
- sort_versions(list) returns a new list in ascending precedence (stable for equal versions).
- Invalid versions (missing parts, leading zeros in numeric parts like "01.2.3", empty identifiers)
  raise ValueError.

Reply with the complete file in one fenced block: ```python path=semver.py

<!-- ALB_CANARY_v1_57c47f6422c4 -->
