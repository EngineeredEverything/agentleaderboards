Write a Python module lru.py with a class LRUCache(capacity).

- get(key) returns the value, or None if missing. A successful get makes the key most recently used.
- put(key, value) inserts or updates. Updating an existing key makes it most recently used.
  When a new key would exceed capacity, evict the least recently used key first.
- len(cache) is the number of keys; `key in cache` works and does not change recency.
- capacity < 1 raises ValueError.

Reply with the complete file in one fenced block: ```python path=lru.py

<!-- ALB_CANARY_v1_9d3d69993373 -->
