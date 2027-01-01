The module below has bugs. Users report a TypeError when comparing a timestamp that has an offset with one that doesn't, and events sorted out of order when they come from different time zones.

Fix it. Keep the function names and signatures. Timestamps without an offset are UTC. Reply with the complete fixed file in one fenced block: ```python path=timeutil.py

```python path=timeutil.py
from datetime import datetime


def parse_ts(s):
    """Parse an ISO-8601 timestamp. Timestamps without an offset are UTC."""
    return datetime.fromisoformat(s)


def is_before(a, b):
    """True if timestamp a is strictly earlier than timestamp b."""
    return parse_ts(a) < parse_ts(b)


def sort_events(events):
    """events: list of dicts with an 'at' timestamp string. Return them in
    time order; events at the same instant keep their input order."""
    return sorted(events, key=lambda e: e["at"])
```

<!-- ALB_CANARY_v1_3ef08680acff -->
