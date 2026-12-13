"""Collect global top-200 ladder meta decks from Path of Legends leaderboard."""

from __future__ import annotations

import json
import os
import sys
import time
from datetime import datetime, timezone
from urllib.request import Request, urlopen

from fetch_battles import (
    API_BASE,
    DATA_DIR,
    counter,
    deck_cards,
    deck_support_card,
    fetch_api_json,
    metrics,
    public_card,
    record,
    validate_battles,
    write_json,
)


def fetch_top_tags(token: str, limit: int = 200) -> list[str]:
    endpoint = f"{API_BASE}/locations/global/pathoflegend/players?limit={limit}"
    req = Request(
        endpoint,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "User-Agent": "Crownlog/1.0",
        },
    )
    with urlopen(req, timeout=30) as resp:
        data = json.load(resp)
    return [item["tag"] for item in data.get("items", []) if "tag" in item]


def build_meta(token: str, top_limit: int = 200) -> dict:
    tags = fetch_top_tags(token, limit=top_limit)
    seen_battles: dict[str, dict] = {}

    for tag in tags:
        try:
            battles = fetch_api_json(token, tag, "/battlelog")
            validate_battles(battles)
            for b in battles:
                seen_battles[b["battleTime"]] = b
        except Exception:
            continue
        time.sleep(0.1)

    decks: dict[str, dict] = {}
    total_matches = 0

    for battle in seen_battles.values():
        team = battle.get("team") or []
        opp = battle.get("opponent") or []
        if len(team) != 1 or len(opp) != 1:
            continue

        p1, p2 = team[0], opp[0]
        c1, c2 = p1.get("crowns"), p2.get("crowns")
        if type(c1) is not int or type(c2) is not int:
            continue

        cards1, cards2 = deck_cards(p1), deck_cards(p2)
        if not cards1 or not cards2:
            continue

        total_matches += 1
        pairs = [
            (p1, cards1, "wins" if c1 > c2 else "losses" if c1 < c2 else "draws", c1),
            (p2, cards2, "wins" if c2 > c1 else "losses" if c2 < c1 else "draws", c2),
        ]

        for player_obj, cards, result, crowns in pairs:
            deck_id = "-".join(str(c["id"]) for c in cards)
            if deck_id not in decks:
                decks[deck_id] = {
                    "id": deck_id,
                    "cards": [public_card(c) for c in cards],
                    "supportCard": deck_support_card(player_obj),
                    "counts": counter(),
                }
            record(decks[deck_id]["counts"], result, crowns)

    meta_decks = []
    for d in decks.values():
        counts = d.pop("counts")
        if counts["games"] < 5:
            continue
        meta_decks.append({**d, **metrics(counts)})

    meta_decks.sort(key=lambda x: (-x["games"], -x["winRate"]))

    return {
        "updatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "sampledPlayers": len(tags),
        "analyzedMatches": total_matches,
        "decks": meta_decks[:50],
    }


def main() -> int:
    token = os.environ.get("CR_API_TOKEN", "").strip()
    if not token:
        raise ValueError("Set CR_API_TOKEN in environment.")
    meta = build_meta(token, top_limit=200)
    changed = write_json(DATA_DIR / "meta.json", meta)
    print(f"Meta updated: {len(meta['decks'])} decks from {meta['analyzedMatches']} matches. Changed: {changed}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as err:
        print(f"Meta collector error: {err}", file=sys.stderr)
        sys.exit(1)
