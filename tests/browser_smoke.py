"""Headless Chromium smoke test. Python stdlib only; never modifies real JSON."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from threading import Thread

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.fetch_battles import build_stats
from test_fetch_battles import TAG, battle

# Injected by the test server, never shipped to Pages.
CHECKS = r"""
<script>
window.addEventListener('error', event => {
  document.documentElement.dataset.test = 'FAIL: ' + event.message;
});
window.addEventListener('DOMContentLoaded', async () => {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  try {
    for (let i = 0; i < 150 && !state.stats && !document.querySelector('#status.error'); i++) {
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    assert(state.stats, 'Data did not load: ' + $('status').textContent);
    assert(document.querySelectorAll('.summary-card').length === 4, 'Summary');
    if (location.pathname.startsWith('/fixture/')) {
      assert($('deck-rows').children.length === 2, 'Two distinct decks');
      assert($('player-name').textContent === '<img src=x onerror=alert(1)>', 'Safe API text');
      assert(!$('player-name').querySelector('img'), 'No HTML injection');
      document.querySelector('[data-mode="Path of Legends"]').click();
      assert($('deck-rows').children.length === 1, 'Mode filter');
      assert(document.querySelector('.summary-number').textContent === '1', 'Filtered summary');
      document.querySelector('.deck-open').click();
      assert($('deck-dialog').open, 'Dialog opens');
      assert($('matches').children.length === 1, 'Filtered matches');
      assert($('matchups').children.length === 8, 'Eight opponent cards');
      assert($('detail-summary').textContent.includes('0%'), 'Filtered win rate');
      $('close-dialog').click();
      assert(!$('deck-dialog').open, 'Dialog closes');
      document.querySelector('[data-mode="All"]').click();
      document.querySelector('.deck-open').click();
      assert($('matches').children.length === 3, 'Full deck history');
      assert($('matchups').firstChild.textContent.includes('3 игр'), 'Per-card encounters');
      $('close-dialog').click();
      $('sort').value = 'winRate';
      $('sort').dispatchEvent(new Event('change'));
      assert(document.querySelector('.winrate-value').textContent === '100%', 'Sort win rate');
    } else {
      assert($('empty-state').hidden === false, 'Empty state');
      assert($('deck-rows').children.length === 0, 'No fake matches');
    }
    await window.runExtensionChecks(assert, location.pathname.startsWith('/fixture/'));
    assert(document.documentElement.scrollWidth <= innerWidth, 'No page overflow: ' + document.documentElement.scrollWidth + '/' + innerWidth + ' ' + [...document.querySelectorAll('body *')].filter(node => node.getBoundingClientRect().right > innerWidth).map(node => node.tagName + '.' + node.className + ':' + Math.round(node.getBoundingClientRect().right)).join(','));
    document.documentElement.dataset.viewport = innerWidth;
    document.documentElement.dataset.test = 'PASS';
  } catch (error) {
    document.documentElement.dataset.test = 'FAIL: ' + error.message;
  }
});
</script>
"""


class Handler(SimpleHTTPRequestHandler):
    fixture = []
    stats = {}
    profile = {}

    def log_message(self, *_):
        pass

    def do_GET(self):
        path = self.path.split('?', 1)[0]
        if path == '/extension-checks.js':
            self.send_bytes((ROOT / 'tests/extension_checks.js').read_bytes(), 'text/javascript')
            return
        if path == '/worker-under-test.js':
            self.send_bytes((ROOT / 'worker/worker.js').read_bytes(), 'text/javascript')
            return
        if path == '/worker-checks.js':
            self.send_bytes((ROOT / 'tests/worker_checks.js').read_bytes(), 'text/javascript')
            return
        if path == '/worker-tests/':
            self.send_bytes(b'<!doctype html><html><head><script type="module" src="/worker-checks.js"></script></head><body>Worker handler tests</body></html>', 'text/html')
            return
        if path == '/test-profile.json':
            self.send_bytes(json.dumps(self.profile).encode(), 'application/json')
            return
        if path == '/mobile/':
            html = '''<!doctype html><html><body style="margin:0"><iframe src="/fixture/"
                style="width:390px;height:950px;border:0"></iframe><script>
                const timer = setInterval(() => {
                  const frame = document.querySelector('iframe').contentDocument.documentElement;
                  if (frame.dataset.test) {
                    document.documentElement.dataset.test = frame.dataset.test;
                    document.documentElement.dataset.viewport = frame.dataset.viewport || '390';
                    clearInterval(timer);
                  }
                }, 50);</script></body></html>'''
            self.send_bytes(html.encode(), 'text/html; charset=utf-8')
            return
        fixture = path.startswith('/fixture/')
        if fixture:
            path = path.removeprefix('/fixture')
        if path == '/data/profile.json':
            self.send_bytes(json.dumps({'schemaVersion': 1, 'fetchedAt': '2026-12-10T12:00:00Z', 'player': self.profile} if fixture else {}).encode(), 'application/json')
        elif path in ('/data/battles.json', '/data/stats.json'):
            if fixture:
                value = self.fixture if path.endswith('battles.json') else self.stats
            else:
                value = [] if path.endswith('battles.json') else build_stats([], TAG)
            self.send_bytes(json.dumps(value).encode(), 'application/json')
        elif path in ('/', '/index.html'):
            html = (ROOT / 'docs' / 'index.html').read_text(encoding='utf-8')
            html = html.replace('</head>', '<script src="/extension-checks.js" defer></script></head>')
            self.send_bytes(html.replace('</body>', CHECKS + '</body>').encode(), 'text/html; charset=utf-8')
        else:
            self.path = path
            super().do_GET()

    def send_bytes(self, content, mime):
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(content)))
        self.end_headers()
        self.wfile.write(content)


def main():
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
    candidates = [os.environ.get('BROWSER_PATH'), shutil.which('chromium'), shutil.which('google-chrome'),
                  r'C:\Program Files\Google\Chrome\Application\chrome.exe',
                  r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe']
    browser = next((p for p in candidates if p and Path(p).is_file()), None)
    if not browser:
        raise SystemExit('Install Chrome/Edge or set BROWSER_PATH to a Chromium executable.')
    Handler.fixture = [battle(1), battle(2, 0, 1, 'pathOfLegend'), battle(3, 1, 1, 'challenge'), battle(4)]
    Handler.fixture[3]['team'][0]['cards'][0]['id'] = 27000000
    for item in Handler.fixture:
        item['team'][0]['name'] = '<img src=x onerror=alert(1)>'
        for player in item['team'] + item['opponent']:
            for card in player['cards']:
                card.pop('iconUrls', None)
    Handler.stats = build_stats(Handler.fixture, TAG, '2026-12-10T12:00:00Z')
    cards = [dict(card, level=14, maxLevel=16, rarity='common', elixirCost=3) for card in Handler.fixture[0]['team'][0]['cards']]
    for index, rarity, level, maximum in [(1, 'rare', 12, 14), (2, 'epic', 9, 11), (3, 'legendary', 6, 8), (4, 'champion', 4, 6)]:
        cards[index].update(rarity=rarity, level=level, maxLevel=maximum)
    Handler.profile = {'tag': TAG, 'name': 'Collection tester', 'trophies': 9001, 'cards': cards}
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT / 'docs')))
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        for route, width in [('/', 1280), ('/fixture/', 1280), ('/mobile/', 500), ('/worker-tests/', 1280)]:
            with tempfile.TemporaryDirectory(prefix='crownlog-browser-') as profile:
                result = subprocess.run([browser, '--headless=new', '--disable-gpu', '--no-first-run',
                    '--no-default-browser-check', f'--user-data-dir={profile}', '--dump-dom',
                    '--virtual-time-budget=7000', f'--window-size={width},1000',
                    f'http://127.0.0.1:{server.server_port}{route}'], capture_output=True, timeout=45)
                output = result.stdout.decode('utf-8', errors='replace')
                if result.returncode or 'data-test="PASS"' not in output:
                    print(re.findall(r'<html[^>]*>', output)[:1])
                    print(output[-3000:])
                    print(result.stderr.decode('utf-8', errors='replace')[-3000:])
                    raise SystemExit(f'FAIL {route} width={width}')
                viewport = re.search(r'data-viewport="(\d+)"', output).group(1)
                print(f'PASS {route} requested-width={width} actual-viewport={viewport}')
    finally:
        server.shutdown()
        server.server_close()


if __name__ == '__main__':
    main()

