// Cloudflare Worker ES module. Paste this whole file into the dashboard editor.
// Secrets: CR_API_TOKEN. Text variable: ALLOWED_ORIGIN (origin only, no /cr/).
const API = "https://proxy.royaleapi.dev/v1";
const bursts = new Map();

function tagOf(value) {
  const tag = String(value || "").trim().toUpperCase().replace(/^#/, "");
  if (!/^[0289CGJLPQRUVY]{3,20}$/.test(tag)) throw new Error("INVALID_TAG");
  return `#${tag}`;
}

// Best-effort per-isolate burst guard for dashboard-only deployment, not a global quota.
function allowBurst(key, now = Date.now()) {
  if (bursts.size > 2000) {
    for (const [ip, entry] of bursts) if (entry.until <= now) bursts.delete(ip);
    if (bursts.size > 2000) return false;
  }
  const entry = bursts.get(key);
  if (!entry || entry.until <= now) { bursts.set(key, { count: 1, until: now + 60000 }); return true; }
  entry.count += 1;
  return entry.count <= 12;
}

function json(value, status = 200, origin = "", extra = {}) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff", "Vary": "Origin", ...extra
  };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(value), { status, headers });
}

async function upstream(path, token, fetcher) {
  let response;
  try {
    response = await fetcher(`${API}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(12000), redirect: "error"
    });
  } catch { throw new Error("UPSTREAM_NETWORK"); }
  if (!response.ok) throw new Error(`UPSTREAM_${response.status}`);
  try { return await response.json(); } catch { throw new Error("UPSTREAM_FORMAT"); }
}

export async function handle(request, env, ctx, dependencies = {}) {
  const origin = request.headers.get("Origin") || "";
  const allowed = String(env.ALLOWED_ORIGIN || "").trim();
  const url = new URL(request.url);
  // CORS is browser isolation, not authentication. Do not expose arbitrary proxy URLs.
  let validOrigin = false;
  try { validOrigin = /^https?:\/\//.test(allowed) && new URL(allowed).origin === allowed; } catch { /* Invalid configuration. */ }
  if (!validOrigin) {
    return json({ error: "Настрой ALLOWED_ORIGIN: только origin сайта, без пути и / в конце." }, 503);
  }
  if (origin !== allowed) return json({ error: "Этот origin не разрешён." }, 403);
  if (url.pathname !== "/api/player") return json({ error: "Маршрут не найден." }, 404, origin);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Max-Age": "600", "Vary": "Origin"
    } });
  }
  if (request.method !== "GET") return json({ error: "Разрешён только GET." }, 405, origin, { Allow: "GET, OPTIONS" });
  let tag;
  try { tag = tagOf(url.searchParams.get("tag")); }
  catch { return json({ error: "Некорректный тег игрока." }, 400, origin); }
  if (!env.CR_API_TOKEN) return json({ error: "Добавь секрет CR_API_TOKEN в Worker." }, 503, origin);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  try {
    const permitted = env.RATE_LIMITER ? (await env.RATE_LIMITER.limit({ key: ip })).success : allowBurst(ip);
    if (!permitted) return json({ error: "Слишком много запросов. Подожди минуту." }, 429, origin, { "Retry-After": "60" });
    const cache = dependencies.cache || globalThis.caches?.default;
    const key = new Request(`${url.origin}/cache/v1/player?tag=${encodeURIComponent(tag)}`);
    let cached;
    try { cached = cache && await cache.match(key); } catch { /* Cache is optional. */ }
    if (cached) return json(await cached.json(), 200, origin);
    const fetcher = dependencies.fetch || globalThis.fetch;
    const path = `/players/${encodeURIComponent(tag)}`;
    const [profile, battles] = await Promise.all([
      upstream(path, env.CR_API_TOKEN, fetcher), upstream(`${path}/battlelog`, env.CR_API_TOKEN, fetcher)
    ]);
    if (profile?.tag?.toUpperCase() !== tag || !Array.isArray(profile.cards) ||
        !Array.isArray(battles) || battles.some(battle => !battle || typeof battle.battleTime !== "string")) {
      throw new Error("UPSTREAM_FORMAT");
    }
    const player = {};
    for (const field of ["tag", "name", "trophies", "bestTrophies", "expLevel", "clan", "cards", "currentDeck", "currentDeckSupportCards"]) {
      if (profile[field] !== undefined) player[field] = profile[field];
    }
    const data = { schemaVersion: 1, fetchedAt: new Date().toISOString(), player, battles };
    if (cache) {
      const stored = json(data, 200, "", { "Cache-Control": "public, max-age=60" });
      ctx.waitUntil(cache.put(key, stored).catch(() => {}));
    }
    return json(data, 200, origin);
  } catch (error) {
    const messages = {
      UPSTREAM_404: [404, "Игрок не найден. Проверь тег."],
      UPSTREAM_401: [502, "API-ключ Worker недействителен."],
      UPSTREAM_403: [502, "Проверь API-ключ Worker и разрешённый IP 45.79.218.79."],
      UPSTREAM_429: [429, "API временно ограничил запросы. Подожди минуту."],
      UPSTREAM_FORMAT: [502, "API вернул неожиданный формат данных."],
      UPSTREAM_NETWORK: [504, "API не ответил вовремя. Попробуй позже."]
    };
    const [status, message] = messages[error.message] || [502, "Не удалось получить данные API. Попробуй позже."];
    // Never forward upstream bodies, request headers or exception details.
    return json({ error: message }, status, origin, status === 429 ? { "Retry-After": "60" } : {});
  }
}

export default { fetch: (request, env, ctx) => handle(request, env, ctx) };
