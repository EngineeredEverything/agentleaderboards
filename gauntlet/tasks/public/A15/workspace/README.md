# Merge rules

Merge config/base.json with config/local.json into merged.json at the project root:

1. Objects merge key by key, recursively.
2. For any other value, local wins.
3. Lists are combined: base items first, then local items not already present (no duplicates).
4. A key set to null in local is removed from the result.
5. Write merged.json with its top-level keys sorted.
