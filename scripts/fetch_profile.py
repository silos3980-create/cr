"""Fetch a public player collection snapshot independently of battle statistics."""
from datetime import datetime, timezone
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.fetch_battles import DATA_DIR, fetch_api_json, normalize_tag, read_json, write_json


def main():
    token = os.environ.get("CR_API_TOKEN", "").strip()
    if not token:
        raise ValueError("Set CR_API_TOKEN.")
    tag = normalize_tag(os.environ.get("PLAYER_TAG", ""))
    raw = fetch_api_json(token, tag)
    if not isinstance(raw, dict) or raw.get("tag", "").upper() != tag or not isinstance(raw.get("cards"), list):
        raise ValueError("API returned invalid player profile; snapshot was not changed.")
       fields = (
        "tag",
        "name",
        "trophies",
        "bestTrophies",
        "expLevel",
        "clan",
        "cards",
        "currentDeck",
        "currentDeckSupportCards",
        "currentPathOfLegendSeasonResult",
    )
    player = {key: raw[key] for key in fields if key in raw}
    path = DATA_DIR / "profile.json"
    previous = read_json(path, {})
    if isinstance(previous, dict) and previous.get("player") == player:
        print("Collection unchanged.")
        return
    snapshot = {"schemaVersion": 1, "fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"), "player": player}
    write_json(path, snapshot)
    print(f"Collection updated: {len(player['cards'])} cards.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, RuntimeError, OSError) as error:
        print(f"Profile error: {error}", file=sys.stderr)
        sys.exit(1)
