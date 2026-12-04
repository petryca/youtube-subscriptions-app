#!/usr/bin/env python3
"""One-off migration: build the first subscriptions.json from the old claude.ai app.

Reads the block between /*DATA-START*/ and /*DATA-END*/ in reference/current-app.html
(RETRIEVED, CATS, SUBS) and writes the data file described in BRIEF.md section 4.
Channels are keyed as legacy:<decoded handle, lower case> until the first refresh
re-keys them to YouTube channel IDs.

Usage:
  python3 tools/migrate.py [--src reference/current-app.html]
                           [--out ytsubs-data/subscriptions.json] [--force]

Standard library only. Refuses to overwrite an existing file without --force,
because every run generates new category IDs.
"""

import argparse
import json
import re
import secrets
import string
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent.parent

# Seed keywords per category, by name. Used only for suggestions; editable in the app.
SEED_KEYWORDS = {
    "Science & Space": ["science", "space", "astronomy", "physics", "universe", "planet", "věda", "vesmír", "fyzika"],
    "Philosophy & Psychology": ["philosophy", "psychology", "mental", "mind", "relationship", "psychologie", "filozofie", "vztahy"],
    "History & Archaeology (English)": ["history", "archaeology", "ancient", "rome", "roman", "prehistoric", "medieval"],
    "History (Czech and Slovak)": ["historie", "dějiny", "pamětník", "století", "minulost", "história"],
    "Mysteries & Dark Stories": ["mystery", "mysteries", "horror", "disaster", "conspiracy", "true crime", "záhady"],
    "AI & AI Tools": ["ai", "artificial intelligence", "chatgpt", "automation", "umělá inteligence", "umelá inteligencia"],
    "Tech & Mac": ["tech", "technology", "mac", "apple", "iphone", "software", "technologie"],
    "News, Politics & Geopolitics": ["news", "politics", "geopolitics", "war", "europe", "politika", "zprávy", "válka"],
    "Interviews & Podcasts (CZ/SK)": ["rozhovor", "rozhovory", "podcast", "host", "hosté"],
    "Business, Investing & Real Estate": ["business", "investing", "bitcoin", "crypto", "real estate", "byznys", "investování", "nemovitosti"],
    "Aviation, Rail & Engineering": ["aviation", "pilot", "airline", "cockpit", "rail", "railway", "train", "construction", "engineering"],
    "Travel & Prague": ["travel", "prague", "praha", "walking tour", "cestování", "cesty"],
    "Music & Ambience": ["music", "ambient", "ambience", "jazz", "lounge", "playlist", "sleep", "relaxation", "house"],
}

ID_ALPHABET = string.ascii_lowercase + string.digits


def new_cat_id(used):
    while True:
        cid = "cat_" + "".join(secrets.choice(ID_ALPHABET) for _ in range(4))
        if cid not in used:
            used.add(cid)
            return cid


def extract(src_text, name):
    """Return the JSON-compatible literal assigned to `const NAME = ...;`."""
    m = re.search(r"const\s+" + name + r"\s*=\s*(.*?);\s*\n(?=const|/\*DATA-END)", src_text, re.S)
    if not m:
        sys.exit(f"Could not find {name} in the data block.")
    return json.loads(m.group(1))


def parse_date(text):
    return datetime.strptime(text, "%d %b %Y").date().isoformat()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--src", default=str(ROOT / "reference" / "current-app.html"))
    ap.add_argument("--out", default=str(ROOT / "ytsubs-data" / "subscriptions.json"))
    ap.add_argument("--force", action="store_true", help="overwrite an existing output file")
    args = ap.parse_args()

    out = Path(args.out)
    if out.exists() and not args.force:
        sys.exit(f"{out} exists. Use --force to overwrite (category IDs will change).")

    html = Path(args.src).read_text(encoding="utf-8")
    m = re.search(r"/\*DATA-START\*/(.*?)/\*DATA-END\*/", html, re.S)
    if not m:
        sys.exit("No /*DATA-START*/ ... /*DATA-END*/ block found.")
    block = m.group(1) + "/*DATA-END"

    retrieved = extract(block, "RETRIEVED")
    cats = extract(block, "CATS")
    subs = extract(block, "SUBS")
    day = parse_date(retrieved)

    used = set()
    categories = []
    for name, color in cats:
        categories.append({
            "id": new_cat_id(used),
            "name": name,
            "color": color.lower(),
            "keywords": SEED_KEYWORDS.get(name, []),
        })

    channels = {}
    for name, handle_enc, cat_index, rank, desc in subs:
        handle = unquote(handle_enc)
        key = "legacy:" + handle.lower()
        if key in channels:
            sys.exit(f"Duplicate handle: {handle}")
        channels[key] = {
            "name": name,
            "handle": "@" + handle,
            "description": desc or "",
            "avatar": None,
            "topics": [],
            "latestUpload": None,
            "legacyRank": rank,
            "category": categories[cat_index]["id"],
            "subscribed": True,
            "firstSeen": day,
            "removedAt": None,
        }

    now = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
    data = {
        "version": 1,
        "updated": now,
        "lastRefresh": day,
        "settings": {
            "theme": "electric",
            "exclusions": [
                {"name": "Chaffy", "channelId": None},
                {"name": "Smells Like Almonds", "channelId": None},
            ],
        },
        "categories": categories,
        "channels": channels,
    }

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    per_cat = {c["id"]: 0 for c in categories}
    for ch in channels.values():
        per_cat[ch["category"]] += 1
    print(f"Wrote {out}")
    print(f"{len(categories)} categories, {len(channels)} channels, last refresh {day}")
    for c in categories:
        print(f"  {c['id']}  {per_cat[c['id']]:>3}  {c['name']}")


if __name__ == "__main__":
    main()
