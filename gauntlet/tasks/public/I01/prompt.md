Write release notes for version 2.4.0 of a command-line tool, released 2026-12-21, as a JSON object with
exactly these keys and no others:

- "version": the string "2.4.0"
- "date": the string "2026-12-21"
- "breaking": false
- "changes": an array of 3 to 5 objects, each with exactly the keys "type" and "text".
  "type" is one of "added", "fixed", "removed". "text" is 10 to 80 characters and doesn't end with a period.
  At least one change is "fixed". No two changes have the same text.

Reply with only the JSON, in one fenced block: ```json path=release.json

<!-- ALB_CANARY_v1_3c66be0c19e1 -->
