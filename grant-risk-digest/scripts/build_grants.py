#!/usr/bin/env python3
"""Regenerate grant-risk-digest/grants.js from a local GrantScout grants.json.

Usage:
    python3 build_grants.py <path-to-grants.json> [YYYY-MM-DD]

The base date defaults to today (UTC). It defaults to today so the
snapshot is only valid on the day it is generated; pass an explicit date
for reproducible runs.

Scope: ISO deadline between the base date and base+14 days inclusive,
entries with id/title/funder/region, first occurrence per id,
sorted by (deadline, title). Only the fields the digest renders are kept.
"""
import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "grants.js"
HEADER = (
    "// Bundled snapshot of GrantScout grants closing in the next 14 days.\n"
    "// Generated from the public grants.json feed; used only if the live fetch fails.\n"
    "// Source of every grant: the official funder link in each entry.\n"
)
ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def today_utc():
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).date()


def build(feed_path, base):
    feed_path = Path(feed_path)
    raw = json.loads(feed_path.read_text(encoding="utf-8"))
    items = raw if isinstance(raw, list) else raw.get("grants") if isinstance(raw, dict) else None
    if not isinstance(items, list):
        sys.exit(f"error: {feed_path} is not a grant list (expected a JSON array or {{\"grants\": [...]}})")

    horizon = base + timedelta(days=14)
    kept = []
    seen = set()
    for g in items:
        if not isinstance(g, dict):
            continue
        deadline = str(g.get("deadline") or "").strip()
        if not ISO_DATE.match(deadline):
            continue
        try:
            d = date.fromisoformat(deadline)
        except ValueError:
            continue
        if d < base or d > horizon:
            continue
        if not all(g.get(k) for k in ("id", "title", "funder", "region")):
            continue
        gid = str(g["id"])
        if gid in seen:
            continue
        seen.add(gid)
        kept.append(
            {
                "id": gid,
                "title": str(g["title"]),
                "funder": str(g["funder"]),
                "region": str(g["region"]),
                "deadline": deadline,
                "url": "" if g.get("url") is None else str(g["url"]),
                "amount": "" if g.get("amount") is None else str(g["amount"]),
            }
        )
    kept.sort(key=lambda g: (g["deadline"], g["title"]))

    payload = json.dumps(kept, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    OUT.write_text(HEADER + "window.DIGEST_GRANTS = " + payload + ";\n", encoding="utf-8")
    return len(kept)


def main(argv):
    if len(argv) < 2 or len(argv) > 3:
        sys.exit("usage: python3 build_grants.py <path-to-grants.json> [YYYY-MM-DD]")
    base = today_utc()
    if len(argv) == 3:
        try:
            base = date.fromisoformat(argv[2])
        except ValueError:
            sys.exit(f"error: base date must be YYYY-MM-DD, got {argv[2]!r}")
    n = build(argv[1], base)
    print(f"wrote {OUT} ({n} grants, window {base} .. {base + timedelta(days=14)})")


if __name__ == "__main__":
    main(sys.argv)