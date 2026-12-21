```python path=wrap.py
import re


def wrap(text, width):
    if width < 1:
        raise ValueError("width must be at least 1")
    out = []
    for para in re.split(r"\n\s*\n", text.strip()):
        words = para.split()
        if not words:
            continue
        lines, cur = [], ""
        for w in words:
            while len(w) > width:
                if cur:
                    lines.append(cur)
                    cur = ""
                lines.append(w[:width])
                w = w[width:]
            if not w:
                continue
            if not cur:
                cur = w
            elif len(cur) + 1 + len(w) <= width:
                cur += " " + w
            else:
                lines.append(cur)
                cur = w
        if cur:
            lines.append(cur)
        if out:
            out.append("")
        out += lines
    return out
```
