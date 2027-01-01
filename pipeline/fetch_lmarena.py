#!/usr/bin/env python3
"""Fetch stage (LMArena): pull the CC-BY-4.0 LMArena leaderboard dataset and
write a normalized snapshot to data/sources/lmarena.json.

The dataset ships one parquet per board; we take the `latest` split, which is
the currently published leaderboard. Text boards carry Elo `rating`; agent
boards carry Arena's agent `score` (an IPS effect estimate vs the average model,
0 = average, can be negative). We keep them as separate scales and
never mix them into one number.

Source: https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset (CC-BY-4.0)
"""
import io
import json
import os
import sys
import time
import urllib.request

import pyarrow.parquet as pq

BASE = "https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset/resolve/main"
SRC_URL = "https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset"
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "sources", "lmarena.json")
UA = "AgentLeaderboardsBot/1.0 (+https://agentleaderboards.com; data refresh)"

# Text-board categories we surface. Keys are our stable slugs.
TEXT_CATEGORIES = {
    "overall": "overall",
    "coding": "coding",
    "math": "math",
    "creative_writing": "creative_writing",
    "instruction_following": "instruction_following",
    "multi_turn": "multi_turn",
    "hard_prompts": "hard_prompts",
    "longer_query": "longer_query",
    "industry_software_and_it_services": "software_it",
    "industry_legal_and_government": "legal",
    "industry_medicine_and_healthcare": "medicine",
    "industry_mathematical": "mathematical",
    "industry_life_and_physical_and_social_science": "science",
    "industry_business_and_management_and_financial_operations": "business_finance",
    "industry_writing_and_literature_and_language": "writing",
}

# Other Arena leaderboards on the Elo scale, used as extra sources in combined
# rankings (pipeline/combine.js), not as boards of their own. The dataset folder
# name for WebDev is not yet confirmed; a missing folder only logs a warning.
EXTRA_ELO_BOARDS = {
    "webdev": "webdev",
}

# Agent boards: board dir -> our slug. These use the `score` scale.
AGENT_BOARDS = {
    "agent": "agent_overall",
    "agent_steerability": "agent_steerability",
    "agent_tool_hallucination": "agent_tool_hallucination",
    "agent_task_outcome_explicit": "agent_task_outcome",
    "agent_bash_recovery_steps": "agent_bash_recovery",
}


def fetch_parquet(path):
    req = urllib.request.Request(f"{BASE}/{path}", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=90) as r:
        return pq.read_table(io.BytesIO(r.read())).to_pandas()


def rows_from(df, score_col, cat_filter=None):
    """Extract ranked rows, keeping numeric fields JSON-safe."""
    if cat_filter is not None:
        df = df[df["category"] == cat_filter]
    if score_col not in df.columns or df.empty:
        return []
    df = df.sort_values(score_col, ascending=False)
    out = []
    for _, r in df.iterrows():
        v = r.get(score_col)
        if v is None or v != v:  # NaN
            continue
        votes = r.get("vote_count", r.get("observation_count"))
        out.append({
            "model_name": str(r["model_name"]),
            "organization": str(r.get("organization") or ""),
            "license": str(r.get("license") or ""),
            "score": round(float(v), 4),
            "ci_lower": round(float(r[lo]), 4) if (lo := ("rating_lower" if "rating_lower" in df.columns else "score_ci_lower")) in df.columns and r[lo] == r[lo] else None,
            "ci_upper": round(float(r[hi]), 4) if (hi := ("rating_upper" if "rating_upper" in df.columns else "score_ci_upper")) in df.columns and r[hi] == r[hi] else None,
            "votes": int(votes) if votes is not None and votes == votes else None,
            "rank": int(r["rank"]) if r.get("rank") == r.get("rank") and r.get("rank") is not None else None,
        })
    return out


def main():
    boards = {}
    published = {}

    # --- text boards (Elo scale) ---
    try:
        df = fetch_parquet("text/latest-00000-of-00001.parquet")
        pub = sorted(df["leaderboard_publish_date"].astype(str).unique())[-1]
        published["text"] = pub
        for cat, slug in TEXT_CATEGORIES.items():
            rows = rows_from(df, "rating", cat)
            if rows:
                boards[slug] = {"scale": "elo", "board": "text", "category": cat,
                                "published": pub, "count": len(rows), "models": rows}
                print(f"  lmarena text/{cat}: {len(rows)} models", file=sys.stderr)
    except Exception as e:
        print(f"  lmarena text FAILED: {e}", file=sys.stderr)

    # --- other Elo leaderboards (extra sources for combined rankings) ---
    for board, slug in EXTRA_ELO_BOARDS.items():
        try:
            df = fetch_parquet(f"{board}/latest-00000-of-00001.parquet")
            pub = sorted(df["leaderboard_publish_date"].astype(str).unique())[-1]
            published[board] = pub
            if "category" in df.columns and (df["category"] == "overall").any():
                df = df[df["category"] == "overall"]
            rows = rows_from(df, "rating")
            if rows:
                boards[slug] = {"scale": "elo", "board": board, "category": "overall",
                                "published": pub, "count": len(rows), "models": rows}
                print(f"  lmarena {board}: {len(rows)} models", file=sys.stderr)
        except Exception as e:
            print(f"  lmarena {board} not fetched (optional): {e}", file=sys.stderr)
        time.sleep(0.5)

    # --- agent boards (Arena agent score: IPS effect vs the average model) ---
    for board, slug in AGENT_BOARDS.items():
        try:
            df = fetch_parquet(f"{board}/latest-00000-of-00001.parquet")
            pub = sorted(df["leaderboard_publish_date"].astype(str).unique())[-1]
            published[board] = pub
            rows = rows_from(df, "score")
            if rows:
                boards[slug] = {"scale": "bt_score", "board": board, "category": "overall",
                                "published": pub, "count": len(rows), "models": rows}
                print(f"  lmarena {board}: {len(rows)} models", file=sys.stderr)
        except Exception as e:
            print(f"  lmarena {board} FAILED: {e}", file=sys.stderr)
        time.sleep(0.5)

    if not boards:
        print("FATAL: no LMArena boards fetched", file=sys.stderr)
        sys.exit(1)

    snap = {
        "source": SRC_URL,
        "license": "CC-BY-4.0",
        "attribution": "LMArena (lmarena.ai) leaderboard dataset, CC-BY-4.0",
        "retrieved_at": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()) + "Z",
        "published": published,
        "payload": boards,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT + ".tmp"
    with open(tmp, "w") as f:
        json.dump(snap, f)
    os.replace(tmp, OUT)
    print(f"✓ lmarena snapshot saved ({len(boards)} boards, {os.path.getsize(OUT)//1024} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
