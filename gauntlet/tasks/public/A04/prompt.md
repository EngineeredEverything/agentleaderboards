The text-stats project has failing tests and a bug report: "don't" is counted as two words. Words should be case-insensitive and keep apostrophes inside a word (don't, it's). Fix the code so the tests pass and the behaviour matches the docstrings. Don't change the tests. Call finish when you are done.

<!-- ALB_CANARY_v1_11a6a3025524 -->
