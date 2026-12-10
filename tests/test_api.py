import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError
import json
from scripts import fetch_battles as collector
from test_fetch_battles import TAG, battle



class PersistenceAndAPITests(unittest.TestCase):
    def test_atomic_write_and_noop(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "data.json"
            self.assertTrue(collector.write_json(path, [battle()]))
            stamp = path.stat().st_mtime_ns
            self.assertFalse(collector.write_json(path, [battle()]))
            self.assertEqual(path.stat().st_mtime_ns, stamp)
            self.assertEqual(list(Path(directory).glob("*.tmp")), [])

    def test_corrupt_archive_is_not_overwritten(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "battles.json"
            path.write_text("broken", encoding="utf-8")
            with self.assertRaises(ValueError):
                collector.read_json(path, [])
            self.assertEqual(path.read_text(), "broken")

    def test_encoded_endpoint_and_authentication(self):
        response = io.BytesIO(json.dumps([battle()]).encode())
        with patch.object(collector, "urlopen", return_value=response) as request:
            self.assertEqual(len(collector.fetch_battlelog("secret", TAG)), 1)
        sent = request.call_args.args[0]
        self.assertEqual(sent.full_url, "https://proxy.royaleapi.dev/v1/players/%232PP/battlelog")
        self.assertEqual(sent.get_header("Authorization"), "Bearer secret")
        self.assertEqual(request.call_args.kwargs["timeout"], 30)

    def test_retries_rate_limit(self):
        error = HTTPError("url", 429, "limit", {"Retry-After": "1"}, None)
        with patch.object(collector, "urlopen", side_effect=[error, io.BytesIO(b"[]")]) as request, \
                patch.object(collector.time, "sleep") as sleep:
            self.assertEqual(collector.fetch_battlelog("secret", TAG), [])
            self.assertEqual(request.call_count, 2)
            sleep.assert_called_once_with(1)

    def test_no_retry_or_token_leak_on_forbidden(self):
        error = HTTPError("url", 403, "secret", {}, None)
        with patch.object(collector, "urlopen", side_effect=error) as request:
            with self.assertRaises(RuntimeError) as raised:
                collector.fetch_battlelog("secret", TAG)
            self.assertNotIn("secret", str(raised.exception))
            self.assertEqual(request.call_count, 1)

    def test_network_failure_after_four_attempts(self):
        with patch.object(collector, "urlopen", side_effect=URLError("secret")) as request, \
                patch.object(collector.time, "sleep"):
            with self.assertRaises(RuntimeError):
                collector.fetch_battlelog("secret", TAG)
            self.assertEqual(request.call_count, 4)

    def test_main_is_idempotent_and_appends_history(self):
        with tempfile.TemporaryDirectory() as directory, \
                patch.object(collector, "DATA_DIR", Path(directory)), \
                patch.dict(os.environ, {"CR_API_TOKEN": "secret", "PLAYER_TAG": TAG}), \
                patch.object(collector, "fetch_battlelog", return_value=[battle()]) as fetch, \
                patch("sys.stdout", new_callable=io.StringIO):
            self.assertEqual(collector.main(), 0)
            before = {p.name: p.read_bytes() for p in Path(directory).glob("*.json")}
            self.assertEqual(collector.main(), 0)
            self.assertEqual(before, {p.name: p.read_bytes() for p in Path(directory).glob("*.json")})
            fetch.return_value = [battle(2)]
            collector.main()
            self.assertEqual(len(collector.read_json(Path(directory) / "battles.json", [])), 2)

    def test_change_player_guard(self):
        with tempfile.TemporaryDirectory() as directory, \
                patch.object(collector, "DATA_DIR", Path(directory)), \
                patch.dict(os.environ, {"CR_API_TOKEN": "secret", "PLAYER_TAG": "#8PP"}), \
                patch.object(collector, "fetch_battlelog") as fetch:
            collector.write_json(Path(directory) / "stats.json", {"player": {"tag": TAG}})
            with self.assertRaises(ValueError):
                collector.main()
            fetch.assert_not_called()

    def test_missing_token(self):
        with patch.dict(os.environ, {}, clear=True), self.assertRaises(ValueError):
            collector.main()


if __name__ == "__main__":
    unittest.main()
