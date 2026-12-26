```python path=timeutil.py
from datetime import datetime, timezone


def parse_ts(s):
    """Parse an ISO-8601 timestamp. Timestamps without an offset are UTC."""
    s = s.strip()
    if s[-1:] in ("Z", "z"):
        s = s[:-1] + "+00:00"
    dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def is_before(a, b):
    """True if timestamp a is strictly earlier than timestamp b."""
    return parse_ts(a) < parse_ts(b)


def sort_events(events):
    """events: list of dicts with an 'at' timestamp string. Return them in
    time order; events at the same instant keep their input order."""
    return sorted(events, key=lambda e: parse_ts(e["at"]))
```
