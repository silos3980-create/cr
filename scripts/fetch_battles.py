"""Collect Clash Royale battles and derive deterministic statistics (stdlib only)."""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time
from datetime import datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "docs" / "data"
API_BASE = "https://proxy.royaleapi.dev/v1"
MODES = ("Ladder", "Path of Legends", "Challenges", "Other")


def normalize_tag(value: str) -> str:
    tag = value.strip().upper().lstrip("#")
    if not tag or not re.fullmatch(r"[0289CGJLPQRUVY]+", tag):
        raise ValueError("PLAYER_TAG must be a valid player tag, for example #2PP.")
    return "#" + tag


def read_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default
    except (json.JSONDecodeError, UnicodeError) as exc:
        raise ValueError(f"Invalid JSON in {path}; refusing to overwrite history.") from exc


def write_json(path: Path, value) -> bool:
    """Replace one file atomically; unchanged bytes preserve timestamps."""
    text = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", newline="\n", dir=path.parent,
            suffix=".tmp", delete=False,
        ) as handle:
            temporary = Path(handle.name)
            handle.write(text)
        temporary.replace(path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
    return True


def validate_battles(battles) -> None:
    if not isinstance(battles, list):
        raise ValueError("Battle log must be a JSON array.")
    for battle in battles:
        if not isinstance(battle, dict) or not isinstance(battle.get("battleTime"), str):
            raise ValueError("Each battle must contain a string battleTime.")
        try:
            datetime.strptime(battle["battleTime"], "%Y%m%dT%H%M%S.%fZ")
        except ValueError as exc:
            raise ValueError("Unexpected battleTime format; archive was not changed.") from exc


def merge_battles(existing: list, incoming: list) -> tuple[list, int]:
    validate_battles(existing)
    validate_battles(incoming)
    indexed = {battle["battleTime"]: battle for battle in existing}
    added = 0
    for battle in incoming:
        if battle["battleTime"] not in indexed:
            indexed[battle["battleTime"]] = battle
            added += 1
    return sorted(indexed.values(), key=lambda b: b["battleTime"], reverse=True), added


def battle_mode(battle: dict) -> str:
    kind = str(battle.get("type", "")).lower()
    mode = str((battle.get("gameMode") or {}).get("name", "")).lower()
    if kind in {"pathoflegend", "pathoflegends"} or "pathoflegend" in mode.replace(" ", ""):
        return "Path of Legends"
    if "challenge" in kind or kind == "trail" or "challenge" in mode:
        return "Challenges"
    if kind == "pvp" or (not kind and mode == "ladder"):
        return "Ladder"
    return "Other"


def player_view(battle: dict, tag: str):
    """Return the tracked participant and opponent regardless of API team side."""
    for side, other in (("team", "opponent"), ("opponent", "team")):
        participants = battle.get(side) or []
        opponents = battle.get(other) or []
        if not isinstance(participants, list) or not isinstance(opponents, list):
            continue
        for participant in participants:
            if isinstance(participant, dict) and str(participant.get("tag", "")).upper() == tag:
                return participant, opponents, len(participants)
    return None, [], 0


def deck_cards(player: dict) -> list | None:
    cards = player.get("cards") or []
    if not isinstance(cards, list) or len(cards) != 8:
        return None
    if any(not isinstance(c, dict) or type(c.get("id")) is not int for c in cards):
        return None
    if len({c["id"] for c in cards}) != 8:
        return None
    return sorted(cards, key=lambda c: c["id"])

def public_card(card: dict) -> dict:
    return {
        key: card[key]
        for key in ("id", "name", "iconUrls", "elixirCost", "evolutionLevel", "rarity")
        if key in card
    }


def deck_support_card(player: dict) -> dict | None:
    support = player.get("supportCards") or []
    if isinstance(support, list) and support and isinstance(support[0], dict):
        return public_card(support[0])
    return None



def counter() -> dict:
    return {"games": 0, "wins": 0, "losses": 0, "draws": 0, "crowns": 0}


def record(counts: dict, result: str, crowns: int) -> None:
    counts["games"] += 1
    counts[result] += 1
    counts["crowns"] += crowns


def metrics(counts: dict) -> dict:
    games = counts["games"]
    return {**counts, "winRate": round(100 * counts["wins"] / games, 2) if games else 0,
            "averageCrowns": round(counts["crowns"] / games, 2) if games else 0}


def build_stats(battles: list, tag: str, updated_at: str | None = None) -> dict:
    validate_battles(battles)
    tag = normalize_tag(tag)
    totals = counter()
    modes = {mode: counter() for mode in MODES}
    decks = {}
    matches = []
    player_info = {"tag": tag, "name": None, "clan": None, "startingTrophies": None}
    profile_found = False
    for battle in sorted(battles, key=lambda b: b["battleTime"], reverse=True):
        player, opponents, team_size = player_view(battle, tag)
        if player and not profile_found:
            player_info.update({key: player.get(key) for key in ("name", "startingTrophies")})
            player_info["clan"] = (player.get("clan") or {}).get("name")
            profile_found = True
        if not player or team_size != 1 or len(opponents) != 1:
            continue
        cards = deck_cards(player)
        if cards is None or not isinstance(opponents[0], dict):
            continue
        crowns = player.get("crowns")
        enemy_crowns = opponents[0].get("crowns")
        if type(crowns) is not int or type(enemy_crowns) is not int or min(crowns, enemy_crowns) < 0:
            continue
        result = "wins" if crowns > enemy_crowns else "losses" if crowns < enemy_crowns else "draws"
        mode = battle_mode(battle)
        deck_id = "-".join(str(card["id"]) for card in cards)
        if deck_id not in decks:
            decks[deck_id] = {
                               "id": deck_id, "cards": [public_card(card) for card in cards],
                "supportCard": deck_support_card(player),
                "lastPlayed": battle["battleTime"], "counts": counter(),
                "modeCounts": {name: counter() for name in MODES},
            }
        record(totals, result, crowns)
        record(modes[mode], result, crowns)
        record(decks[deck_id]["counts"], result, crowns)
        record(decks[deck_id]["modeCounts"][mode], result, crowns)
        matches.append({"battleTime": battle["battleTime"], "deckId": deck_id, "mode": mode,
                        "result": result, "crowns": crowns, "opponentCrowns": enemy_crowns})
    deck_stats = []
    for deck in decks.values():
        counts = deck.pop("counts")
        mode_counts = deck.pop("modeCounts")
        deck_stats.append({**deck, **metrics(counts),
                           "modes": {name: metrics(value) for name, value in mode_counts.items()}})
    deck_stats.sort(key=lambda deck: (-deck["games"], deck["id"]))
    return {
        "schemaVersion": 1, "updatedAt": updated_at, "player": player_info,
        "archivedBattles": len(battles), "excludedBattles": len(battles) - totals["games"],
        "summary": metrics(totals),
        "modes": {name: metrics(value) for name, value in modes.items()},
        "decks": deck_stats, "matches": matches,
    }


def fetch_api_json(token: str, tag: str, suffix: str = ""):
    endpoint = f"{API_BASE}/players/{quote(tag, safe='')}{suffix}"
    request = Request(endpoint, headers={"Authorization": f"Bearer {token}",
                      "Accept": "application/json", "User-Agent": "Crownlog/1.0"})
    for attempt in range(4):
        try:
            with urlopen(request, timeout=30) as response:
                payload = json.load(response)
            return payload
        except HTTPError as exc:
            if (exc.code == 429 or 500 <= exc.code < 600) and attempt < 3:
                retry_after = exc.headers.get("Retry-After", "") if exc.headers else ""
                delay = min(int(retry_after), 60) if retry_after.isdigit() else 2 ** (attempt + 1)
                time.sleep(delay)
                continue
            explanations = {401: "Check CR_API_TOKEN.",
                            403: "Check token and whitelist proxy IP 45.79.218.79.",
                            404: "Check PLAYER_TAG.", 429: "Rate limit exceeded; try later."}
            raise RuntimeError(f"API HTTP {exc.code}. {explanations.get(exc.code, 'Try again later.')}") from None
        except (URLError, TimeoutError, ConnectionError, OSError):
            if attempt < 3:
                time.sleep(2 ** (attempt + 1))
                continue
            raise RuntimeError("API network error after four attempts.") from None
        except (json.JSONDecodeError, UnicodeError):
            raise ValueError("API returned invalid JSON; archive was not changed.") from None
    raise RuntimeError("Could not retrieve battle log.")


def fetch_battlelog(token: str, tag: str) -> list:
    payload = fetch_api_json(token, tag, "/battlelog")
    validate_battles(payload)
    return payload


def main() -> int:
    token = os.environ.get("CR_API_TOKEN", "").strip()
    if not token:
        raise ValueError("Set CR_API_TOKEN in environment or GitHub Actions secrets.")
    tag = normalize_tag(os.environ.get("PLAYER_TAG", ""))
    history_path = DATA_DIR / "battles.json"
    stats_path = DATA_DIR / "stats.json"
    existing = read_json(history_path, [])
    previous = read_json(stats_path, {})
    validate_battles(existing)
    if not isinstance(previous, dict):
        raise ValueError("stats.json must be an object.")
    old_tag = (previous.get("player") or {}).get("tag")
    if old_tag and normalize_tag(old_tag) != tag:
        raise ValueError("PLAYER_TAG changed. Back up and reset BOTH JSON files before tracking another player.")
    if any(player_view(battle, tag)[0] is None for battle in existing):
        raise ValueError("Archive contains battles for a different player; refusing to mix histories.")
    incoming = fetch_battlelog(token, tag)
    if any(player_view(battle, tag)[0] is None for battle in incoming):
        raise ValueError("API returned battles without the requested player.")
    battles, added = merge_battles(existing, incoming)
    updated_at = (datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
                  if added or not previous.get("updatedAt") else previous["updatedAt"])
    stats = build_stats(battles, tag, updated_at)
    # Derive everything before touching either file. Each replacement is atomic.
    history_changed = write_json(history_path, battles)
    stats_changed = write_json(stats_path, stats)
    print(f"New battles: {added}; archived: {len(battles)}; counted: {stats['summary']['games']}.")
    print(f"JSON changed: {history_changed or stats_changed}.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, RuntimeError, OSError) as error:
        print(f"Collector error: {error}", file=sys.stderr)
        sys.exit(1)
