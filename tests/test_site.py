"""Live browser/Worker extension checks use mocks; see tests/README.md."""
import json
from html.parser import HTMLParser
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]


class Markup(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []
        self.assets = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if 'id' in attrs:
            self.ids.append(attrs['id'])
        key = 'src' if tag == 'script' else 'href' if tag == 'link' else None
        if key and key in attrs:
            self.assets.append(attrs[key])


class SiteIntegrityTests(unittest.TestCase):
    def test_assets_and_dom_references(self):
        parser = Markup()
        parser.feed((ROOT / 'docs/index.html').read_text(encoding='utf-8'))
        self.assertEqual(len(parser.ids), len(set(parser.ids)))
        for asset in parser.assets:
            self.assertTrue((ROOT / 'docs' / asset).is_file(), asset)
        for filename in ('app.js', 'arsenal.js'):
            text = (ROOT / 'docs' / filename).read_text(encoding='utf-8')
            for reference in re.findall(r'\$\("([^\"]+)"\)', text):
                self.assertIn(reference, parser.ids, filename + ': ' + reference)

    def test_no_embedded_jwt(self):
        for directory in ('docs', 'worker', 'scripts'):
            for path in (ROOT / directory).rglob('*'):
                if path.suffix in ('.js', '.json', '.py', '.html', '.jsonc'):
                    self.assertIsNone(re.search(r'eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.', path.read_text(encoding='utf-8')), str(path))

    def test_worker_configuration_and_workflow(self):
        config = json.loads((ROOT / 'worker/wrangler.jsonc').read_text(encoding='utf-8'))
        self.assertEqual(config['ratelimits'][0]['name'], 'RATE_LIMITER')
        self.assertEqual(config['vars']['ALLOWED_ORIGIN'], 'https://silos3980-create.github.io')
        workflow = (ROOT / '.github/workflows/update.yml').read_text(encoding='utf-8')
        for expected in ('python scripts/fetch_profile.py', 'docs/data/profile.json', '--rebase --autostash', 'PYTHONDONTWRITEBYTECODE'):
            self.assertIn(expected, workflow)
