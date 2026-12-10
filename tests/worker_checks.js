import { handle } from '/worker-under-test.js';
const origin = 'https://silos3980-create.github.io';
const env = { ALLOWED_ORIGIN: origin, CR_API_TOKEN: 'TEST-SECRET-NEVER-PUBLISH' };
const tasks = [];
const ctx = { waitUntil(task) { tasks.push(task); } };
const assert = (value, message) => { if (!value) throw new Error(message); };
function request(query = '?tag=%232PP', method = 'GET', from = origin) {
  // Browser Request strips forbidden Origin headers; emulate the server request shape.
  return { url: 'https://test.example/api/player' + query, method,
    headers: new Headers({ Origin: from, 'CF-Connecting-IP': '192.0.2.1' }) };
}
const noCache = { match: async () => undefined, put: async () => {} };
try {
  let calls = [];
  const profile = { tag: '#2PP', name: 'Tester', cards: [], internal: 'private' };
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    assert(options.headers.Authorization === 'Bearer ' + env.CR_API_TOKEN, 'Upstream auth only');
    return Response.json(url.endsWith('/battlelog') ? [] : profile);
  };
  const binding = { limit: async () => ({ success: true }) };
  const config = { ...env, RATE_LIMITER: binding };
  const deps = { cache: noCache, fetch: fetcher };
  let result = await handle(request(), config, ctx, deps);
  if (result.status !== 200) throw new Error('Valid request HTTP ' + result.status + ': ' + await result.text());
  const payload = await result.json();
  assert(payload.player.tag === '#2PP' && !('internal' in payload.player), 'Public profile whitelist');
  assert(!JSON.stringify(payload).includes(env.CR_API_TOKEN), 'No token in response');
  assert(result.headers.get('Access-Control-Allow-Origin') === origin, 'Exact CORS origin');
  assert(result.headers.get('Cache-Control') === 'no-store', 'Browser response not shared');
  assert(calls.length === 2 && calls[0].url.includes('/players/%232PP'), 'Encoded tag and two endpoints');
  assert(calls.every(call => call.url.startsWith('https://proxy.royaleapi.dev/v1/players/')), 'Fixed upstream only');
  const before = calls.length;
  assert((await handle(request('?tag=bad/path'), config, ctx, deps)).status === 400, 'Reject invalid tag');
  assert((await handle(request('', 'POST'), config, ctx, deps)).status === 405, 'No POST');
  assert((await handle(request('', 'OPTIONS'), config, ctx, deps)).status === 204, 'Preflight');
  result = await handle(request('?tag=%232PP', 'GET', 'https://evil.example'), config, ctx, deps);
  assert(result.status === 403 && !result.headers.has('Access-Control-Allow-Origin'), 'Reject foreign origin');
  assert((await handle(request(), { ...config, ALLOWED_ORIGIN: 'invalid' }, ctx, deps)).status === 503, 'Bad origin config');
  assert((await handle(request(), { ...config, CR_API_TOKEN: '' }, ctx, deps)).status === 503, 'Missing secret');
  assert(calls.length === before, 'Rejected requests never call upstream');
  result = await handle(request(), { ...config, RATE_LIMITER: { limit: async () => ({ success: false }) } }, ctx, deps);
  assert(result.status === 429 && result.headers.get('Retry-After') === '60', 'Rate binding respected');
  const cached = { match: async () => Response.json(payload), put: async () => {} };
  result = await handle(request(), config, ctx, { cache: cached, fetch: () => { throw new Error('Should not fetch'); } });
  assert(result.status === 200 && (await result.json()).player.tag === '#2PP', 'Edge cache hit');
  for (const status of [401, 403, 404, 429, 500]) {
    result = await handle(request(), config, ctx, { cache: noCache, fetch: async () => new Response(env.CR_API_TOKEN, { status }) });
    assert(result.status === (status === 404 ? 404 : status === 429 ? 429 : 502), 'Mapped error ' + status);
    assert(!(await result.text()).includes(env.CR_API_TOKEN), 'Redacted error ' + status);
  }
  result = await handle(request(), config, ctx, { cache: noCache, fetch: async () => { throw new Error(env.CR_API_TOKEN); } });
  assert(result.status === 504 && !(await result.text()).includes(env.CR_API_TOKEN), 'Network error redacted');
  let stored;
  await handle(request(), config, ctx, { fetch: fetcher, cache: { match: async () => undefined, put: async (key, value) => { stored = value; } } });
  await Promise.all(tasks);
  assert(stored?.headers.get('Cache-Control') === 'public, max-age=60', 'TTL edge cache');
  assert(!stored.headers.has('Access-Control-Allow-Origin'), 'Cached payload origin-independent');
  const localBindingEnv = { ...env };
  for (let i = 0; i < 12; i++) {
    assert((await handle(request(), localBindingEnv, ctx, { cache: cached, fetch: fetcher })).status === 200, 'Local burst allowance');
  }
  assert((await handle(request(), localBindingEnv, ctx, { cache: cached, fetch: fetcher })).status === 429, 'Fallback burst guard');
  result = await handle({ ...request(), url: 'https://test.example/arbitrary?url=https://evil.example' }, config, ctx, deps);
  assert(result.status === 404, 'No arbitrary proxy route');
  result = await handle(request(), config, ctx, { cache: noCache, fetch: async (url) => Response.json(url.endsWith('/battlelog') ? [] : { tag: '#8PP', cards: [] }) });
  assert(result.status === 502, 'Reject mismatched player');
  result = await handle(request(), config, ctx, { cache: noCache, fetch: async () => new Response('not-json') });
  assert(result.status === 502, 'Malformed upstream JSON');
  document.documentElement.dataset.viewport = innerWidth;
  document.documentElement.dataset.test = 'PASS';
} catch (error) {
  document.documentElement.dataset.test = 'FAIL: ' + error.message;
}
