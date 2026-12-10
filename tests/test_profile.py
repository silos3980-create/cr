"""Tests for independent collection snapshot generation."""
import copy
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from scripts import fetch_profile
from scripts.fetch_battles import read_json, write_json


class ProfileTests(unittest.TestCase):
    def setUp(self):
        self.profile = {"tag": "#2PP", "name": "Tester", "trophies": 9000,
                        "cards": [{"id": 26000000, "name": "Knight", "level": 14, "maxLevel": 16, "rarity": "common"}],
                        "secretExtra": "must not persist"}

    def test_snapshot_fields_noop_and_upgrade(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(fetch_profile, "DATA_DIR", Path(folder)), \
                patch.dict(os.environ, {"CR_API_TOKEN": "secret", "PLAYER_TAG": "#2PP"}), \
                patch.object(fetch_profile, "fetch_api_json", return_value=self.profile) as fetch, \
                patch("sys.stdout", new_callable=io.StringIO):
            fetch_profile.main()
            path = Path(folder) / "profile.json"
            first = path.read_bytes()
            self.assertNotIn("secretExtra", read_json(path, {})["player"])
            fetch_profile.main()
            self.assertEqual(path.read_bytes(), first)
            changed = copy.deepcopy(self.profile)
            changed["cards"][0]["level"] += 1
            fetch.return_value = changed
            fetch_profile.main()
            self.assertEqual(read_json(path, {})["player"]["cards"][0]["level"], 15)

    def test_bad_profile_preserves_snapshot(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(fetch_profile, "DATA_DIR", Path(folder)), \
                patch.dict(os.environ, {"CR_API_TOKEN": "secret", "PLAYER_TAG": "#2PP"}), \
                patch.object(fetch_profile, "fetch_api_json", return_value={"tag": "#8PP", "cards": []}):
            path = Path(folder) / "profile.json"
            write_json(path, {"old": True})
            with self.assertRaises(ValueError):
                fetch_profile.main()
            self.assertEqual(read_json(path, {}), {"old": True})

    def test_missing_token(self):
        with patch.dict(os.environ, {}, clear=True), self.assertRaises(ValueError):
            fetch_profile.main()
