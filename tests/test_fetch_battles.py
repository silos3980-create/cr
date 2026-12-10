"""Collector tests. Run: python -m unittest discover -s tests -v."""

import copy
import unittest

from scripts import fetch_battles as collector

TAG = "#2PP"


def battle(index=1, crowns=3, enemy_crowns=1, kind="PvP"):
    cards = [{"id": 26000000 + i, "name": f"Card {i}",
              "iconUrls": {"medium": f"https://example.com/{i}.png"}} for i in range(8)]
    return {"battleTime": f"20261210T1200{index:02d}.000Z", "type": kind,
            "gameMode": {"name": "Ladder"},
            "team": [{"tag": TAG, "name": "Tester", "crowns": crowns,
                      "startingTrophies": 9000, "clan": {"name": "Test clan"}, "cards": cards}],
            "opponent": [{"tag": "#8PP", "name": "Opponent", "crowns": enemy_crowns,
                          "cards": copy.deepcopy(cards)}]}


class StatisticsTests(unittest.TestCase):
    def test_merge_deduplicates_and_preserves_original(self):
        old = battle()
        changed = battle(crowns=0)
        merged, added = collector.merge_battles([old], [changed, battle(2), battle(2)])
        self.assertEqual(added, 1)
        self.assertEqual([b["battleTime"] for b in merged], [battle(2)["battleTime"], old["battleTime"]])
        self.assertEqual(merged[1], old)

    def test_deck_order_does_not_change_identity(self):
        first, second = battle(), battle(2)
        second["team"][0]["cards"].reverse()
        stats = collector.build_stats([first, second], TAG)
        self.assertEqual(len(stats["decks"]), 1)
        self.assertEqual(stats["decks"][0]["games"], 2)
        self.assertEqual(stats["decks"][0]["cards"][0]["id"], 26000000)

    def test_results_rates_crowns_and_modes(self):
        stats = collector.build_stats([battle(1, 3, 1), battle(2, 0, 1, "pathOfLegend"),
                                       battle(3, 1, 1, "challenge")], TAG)
        self.assertEqual(stats["summary"], {"games": 3, "wins": 1, "losses": 1, "draws": 1,
                                          "crowns": 4, "winRate": 33.33, "averageCrowns": 1.33})
        self.assertEqual(stats["modes"]["Ladder"]["wins"], 1)
        self.assertEqual(stats["modes"]["Path of Legends"]["losses"], 1)
        self.assertEqual(stats["decks"][0]["modes"]["Challenges"]["draws"], 1)

    def test_different_eight_cards_create_new_deck(self):
        other = battle(2)
        other["team"][0]["cards"][0]["id"] = 27000000
        self.assertEqual(len(collector.build_stats([battle(), other], TAG)["decks"]), 2)

    def test_player_on_opponent_side(self):
        item = battle()
        item["team"], item["opponent"] = item["opponent"], item["team"]
        stats = collector.build_stats([item], TAG)
        self.assertEqual(stats["summary"]["wins"], 1)
        self.assertEqual(stats["player"]["name"], "Tester")

    def test_excludes_2v2_and_incomplete_decks(self):
        duo, short, duplicate, unknown = [battle(i) for i in range(1, 5)]
        duo["team"].append(copy.deepcopy(duo["team"][0]))
        short["team"][0]["cards"].pop()
        duplicate["team"][0]["cards"][0] = duplicate["team"][0]["cards"][1]
        unknown["team"][0]["tag"] = "#9PP"
        stats = collector.build_stats([duo, short, duplicate, unknown], TAG)
        self.assertEqual(stats["excludedBattles"], 4)
        self.assertEqual(stats["summary"]["games"], 0)

    def test_unknown_mode_not_misclassified(self):
        self.assertEqual(collector.battle_mode(battle(kind="clanWarWarDay")), "Other")
        self.assertEqual(collector.battle_mode(battle(kind="friendly")), "Other")
        self.assertEqual(collector.battle_mode(battle(kind="grandChallenge")), "Challenges")
        self.assertEqual(collector.battle_mode(battle(kind="trail")), "Challenges")

    def test_empty_log_and_normalization(self):
        self.assertEqual(collector.build_stats([], TAG)["summary"]["winRate"], 0)
        self.assertEqual(collector.normalize_tag(" 2pp "), TAG)
        with self.assertRaises(ValueError):
            collector.normalize_tag("not-a-tag")

    def test_rejects_invalid_log(self):
        for payload in ({"reason": "denied"}, [None], [{"battleTime": "invalid"}]):
            with self.subTest(payload=payload), self.assertRaises(ValueError):
                collector.merge_battles([], payload)

    def test_latest_profile_wins(self):
        latest = battle(2)
        latest["team"][0]["name"] = "New name"
        self.assertEqual(collector.build_stats([battle(), latest], TAG)["player"]["name"], "New name")
