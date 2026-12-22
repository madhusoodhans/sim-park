#!/usr/bin/env python3
"""Count leaderboard entries that cannot have come from honest play. Read-only; prints numbers only, never names or player ids.

  python scripts/count_impossible_scores.py [town.db] [--day-seconds 480]

A score is resets * 12 h + the hour of the winning day, so it can never be much less than 12 h per full day length of real play.
Entries under that came from a client-chosen day length. --day-seconds is the longest day this game ever ran with (480 before
phase 5, 300 now); the longer value is the lenient one, so honest old entries are not counted."""
import argparse, os, sqlite3


def count(path, day_s=480.0):
    db = sqlite3.connect(f"file:{os.path.abspath(path)}?mode=ro", uri=True, timeout=5)
    try:
        if not db.execute("select 1 from sqlite_master where name='leaderboard'").fetchone():
            return {"entries": 0, "impossible": 0, "zero_hours": 0}
        n = lambda where, *a: db.execute("select count(*) from leaderboard" + where, a).fetchone()[0]
        return {"entries": n(""), "impossible": n(" where score_hours < 12.0 * play_seconds / ? - 1", day_s),   # -1: both numbers are rounded
                "zero_hours": n(" where score_hours <= 0")}
    finally:
        db.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("db", nargs="?", default=os.environ.get("TOWN_DB", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "town.db")))
    ap.add_argument("--day-seconds", type=float, default=480.0)
    a = ap.parse_args()
    print(" ".join(f"{k}={v}" for k, v in count(a.db, a.day_seconds).items()))
