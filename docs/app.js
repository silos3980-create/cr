"use strict";

const $ = (id) => document.getElementById(id);
const state = { stats: null, battles: new Map(), mode: "All", sort: "games", deck: null, limit: 20 };
const number = new Intl.NumberFormat("ru-RU");
const percent = (value) => `${Number(value || 0).toLocaleString("ru-RU", { maximumFractionDigits: 1 })}%`;
const labels = { wins: "ПОБЕДА", losses: "ПОРАЖЕНИЕ", draws: "НИЧЬЯ" };
const POL_LEAGUES = {
  1: "Мастер I",
  2: "Мастер II",
  3: "Мастер III",
  4: "Чемпион",
  5: "Великий чемпион",
  6: "Королевский чемпион",
  7: "Абсолютный чемпион"
};

function formatRanked(pol) {
  if (!pol || !pol.leagueNumber) return "";
  const league = POL_LEAGUES[pol.leagueNumber] || `Лига ${pol.leagueNumber}`;
  if (pol.leagueNumber === 10) {
    const trophies = pol.trophies ? ` (${number.format(pol.trophies)})` : "";
    const rank = pol.rank ? ` · Топ #${number.format(pol.rank)}` : "";
    return ` · ⚔️ ${league}${trophies}${rank}`;
  }
  return ` · ⚔️ ${league}`;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function icon(card, slotIndex = null, isTower = false) {
  const fallback = () => element("span", "card-fallback", (card.name || "Карта").slice(0, 4));
  const canUseEvo = slotIndex === null || slotIndex < 2;
  const evoLevel = Number(card.evolutionLevel || 0);

  const queenUrl = ["https://", "royaleapi", ".github.io/cr-api-assets/cards/archer-queen.png"].join("");
  let rawUrl = card.iconUrls?.medium;

  let variantClass = isTower ? " is-tower" : "";

  if (!isTower) {
    if (canUseEvo && evoLevel === 2 && card.iconUrls?.heroMedium) {
      rawUrl = card.iconUrls.heroMedium;
      variantClass = " is-hero";
    } else if (canUseEvo && evoLevel >= 1 && card.iconUrls?.evolutionMedium) {
      rawUrl = card.iconUrls.evolutionMedium;
      variantClass = " is-evo";
    } else if (card.rarity === "champion") {
      variantClass = " is-champion";
    }
      if (card.id === 26000072) {
    rawUrl = queenUrl;
  }
  }

  let url;
  try { url = new URL(rawUrl); } catch { return fallback(); }
  if (url.protocol !== "https:") return fallback();

  const image = element("img", `card-icon${variantClass}`);
  image.src = url.href;
  image.alt = card.name || `Карта ${card.id}`;
  image.title = isTower ? `Башня: ${image.alt}` : (evoLevel >= 1 ? `${image.alt} (Evo/Hero)` : image.alt);
  image.loading = "lazy";
  image.decoding = "async";
  image.referrerPolicy = "no-referrer";
   image.addEventListener("error", () => {
    const safeUrl = card.id === 26000072 ? queenUrl : card.iconUrls?.medium;
    if (safeUrl && image.src !== safeUrl) {
      image.src = safeUrl;
      return;
    }
    image.replaceWith(fallback());
  }, { once: true }); 
  return image;
}

function cardStrip(cards, supportCard = null, checkSlots = false) {
  const strip = element("div", "deck-cards");
  (cards || []).forEach((card, index) => {
    strip.append(icon(card, checkSlots ? index : null, false));
  });
  if (supportCard && supportCard.iconUrls?.medium) {
    strip.append(element("span", "tower-sep", "|"), icon(supportCard, null, true));
  }
  return strip;
}

function progress(value) {
  const bar = element("div", "progress");
  const fill = element("div", `progress-fill${value < 50 ? " low" : ""}`);
  fill.style.width = `${Math.max(0, Math.min(100, Number(value) || 0))}%`;
  bar.append(fill);
  bar.setAttribute("aria-hidden", "true");
  return bar;
}

function battleDate(value) {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})\.(\d+)Z$/.exec(value || "");
  if (!match) return "Неизвестная дата";
  return formatDate(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`);
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("ru-RU", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
  });
}

function selectedMetrics(deck) {
  return state.mode === "All" ? deck : deck.modes[state.mode];
}

function renderSummary() {
  const stats = state.mode === "All" ? state.stats.summary : state.stats.modes[state.mode];
  const cards = [
    ["Всего боёв <span style=\"color:#ff4d4d;font-size:1.15em;font-weight:700;\">(больше 30 дней неактив не выдаст данные)</span>", number.format(stats.games), "В выбранном режиме", "⚔️"],
    ["Винрейт", percent(stats.winRate), "Каждая победа имеет значение", "↗", true],
    ["Победы / поражения", `${number.format(stats.wins)} / ${number.format(stats.losses)}`, `Ничьих: ${number.format(stats.draws)}`, "◎"],
    ["Средние короны", stats.averageCrowns.toLocaleString("ru-RU"), "За один матч", "♛"]
  ];
  $("summary").replaceChildren(...cards.map(([title, value, hint, symbol, accent]) => {
    const card = element("article", `summary-card${accent ? " accent" : ""}`);
    const decorative = element("span", "summary-symbol", symbol);
    decorative.setAttribute("aria-hidden", "true");
    const label = element("p", "summary-label");
label.innerHTML = title;
      card.append(label, element("p", "summary-number", value),
      element("p", "summary-hint", hint), decorative);
    return card;
  }));
     const p = state.profile || state.stats?.player || {};
  const totalBattles = Number(p.battleCount || 0);
  const totalWins = Number(p.wins || 0);
  const totalLosses = Number(p.losses || 0);
  const totalDraws = Math.max(0, totalBattles - totalWins - totalLosses);
  const totalWinRate = totalBattles ? (totalWins / totalBattles) * 100 : 0;

  if ($("alltime-summary")) {
    $("alltime-battles").textContent = `${number.format(totalBattles)} боёв`;
    const allCards = [
      ["Всего боёв", number.format(totalBattles), "За всю историю аккаунта", "⚔"],
      ["Винрейт", percent(totalWinRate), "По всем сыгранным матчам", "♛", true],
      ["Победы / поражения", `${number.format(totalWins)} / ${number.format(totalLosses)}`, `Ничьи и 2×2: ${number.format(totalDraws)}`, "◈"],
      ["Победы на 3 короны", number.format(p.threeCrownWins || 0), "За всё время", "♜"]
    ];
    $("alltime-summary").replaceChildren(...allCards.map(([title, value, hint, symbol, accent]) => {
      const card = element("article", `summary-card${accent ? " accent" : ""}`);
      const decorative = element("span", "summary-symbol", symbol);
      decorative.setAttribute("aria-hidden", "true");
      card.append(element("p", "summary-label", title), element("p", "summary-value", value),
        element("p", "summary-hint", hint), decorative);
      return card;
    }));
  } 
}

function renderDecks() {
  const decks = state.stats.decks.filter((deck) => selectedMetrics(deck)?.games > 0);
  const lastPlayedInMode = (deck) => state.mode === "All" ? deck.lastPlayed : state.stats.matches.find((match) => match.deckId === deck.id && match.mode === state.mode)?.battleTime || deck.lastPlayed;
  decks.sort((a, b) => state.sort === "recent" ? lastPlayedInMode(b).localeCompare(lastPlayedInMode(a)) :
    selectedMetrics(b)[state.sort] - selectedMetrics(a)[state.sort] || b.games - a.games);
  $("deck-count").textContent = decks.length;
  $("empty-state").hidden = decks.length > 0;
  $("empty-state").querySelector("h3").textContent = state.stats.archivedBattles ? "В этом режиме пока нет колод" : "История начинается здесь";
  $("empty-state").querySelector("p").textContent = state.stats.archivedBattles ? "Выбери другой режим или дождись новых матчей 1×1 с колодой из 8 карт." : "После первого запуска GitHub Actions здесь появятся твои колоды и результаты боёв.";
  $("deck-rows").replaceChildren(...decks.map((deck) => {
    const stats = selectedMetrics(deck);
    const row = element("tr");
    const cardsCell = element("td");
    const open = element("button", "deck-open");
    open.type = "button";
    open.setAttribute("aria-label", `Открыть колоду: ${deck.cards.map((card) => card.name).join(", ")}`);
    open.append(cardStrip(deck.cards, deck.supportCard), element("p", "deck-caption", `Последняя игра · ${battleDate(lastPlayedInMode(deck))}`));
    open.addEventListener("click", () => openDeck(deck));
    cardsCell.append(open);
    const result = element("td", "results");
    result.append(element("span", "win-text", stats.wins), " / ", element("span", "loss-text", stats.losses), ` / ${stats.draws}`);
    const rate = element("td", "winrate");
    rate.append(element("span", "winrate-value", percent(stats.winRate)), progress(stats.winRate));
    const action = element("td");
    const button = element("button", "detail-link", "↗");
    button.type = "button";
    button.setAttribute("aria-label", "Открыть статистику колоды");
    button.addEventListener("click", () => openDeck(deck));
    action.append(button);
    row.append(cardsCell, element("td", "", number.format(stats.games)), result, rate,
      element("td", "", `♛ ${stats.averageCrowns.toLocaleString("ru-RU")}`), action);
    return row;
  }));
}


function deckMatches() {
  return state.stats.matches.filter((match) => match.deckId === state.deck.id &&
    (state.mode === "All" || match.mode === state.mode));
}

function participants(battle) {
  const tag = state.stats.player.tag.toUpperCase();
  const team = battle?.team || [];
  const opponents = battle?.opponent || [];
  if (team.some((player) => player.tag?.toUpperCase() === tag)) return opponents[0] || {};
  return team[0] || {};
}

function renderMatches(matches) {
  $("matches").replaceChildren(...matches.slice(0, state.limit).map((match) => {
    const enemy = participants(state.battles.get(match.battleTime));
    const entry = element("article", "match");
    const heading = element("div", "match-heading");
    heading.append(element("span", "", enemy.name || "Соперник"),
      element("strong", "", `${match.crowns} : ${match.opponentCrowns}`));
    const resultClass = match.result === "wins" ? "win-text" : match.result === "losses" ? "loss-text" : "muted";
    entry.append(heading, element("span", `outcome ${resultClass}`, labels[match.result]),
            element("p", "muted small", `${battleDate(match.battleTime)} · ${match.mode}`), cardStrip(enemy.cards, enemy.supportCards?.[0]));
    return entry;
  }));
  $("more-matches").hidden = matches.length <= state.limit;
}

function renderMatchups(matches) {
  const cards = new Map();
  for (const match of matches) {
    const seen = new Set();
    for (const card of participants(state.battles.get(match.battleTime)).cards || []) {
      if (!Number.isInteger(card.id) || seen.has(card.id)) continue;
      seen.add(card.id);
      const stats = cards.get(card.id) || { card, games: 0, wins: 0, losses: 0, draws: 0 };
      stats.games += 1;
      stats[match.result] += 1;
      cards.set(card.id, stats);
    }
  }
  const sorted = [...cards.values()].sort((a, b) => b.games - a.games || a.wins / a.games - b.wins / b.games);
  $("matchups").replaceChildren(...sorted.map((stats) => {
    const row = element("div", "matchup");
    const name = element("div");
    name.append(element("p", "matchup-name", stats.card.name || `Карта ${stats.card.id}`),
      element("small", "", `${stats.games} игр · ${stats.wins}В / ${stats.losses}П / ${stats.draws}Н`));
    const rate = 100 * stats.wins / stats.games;
    const result = element("div", "matchup-result");
    result.append(element("span", rate >= 50 ? "win-text" : "loss-text", percent(rate)), progress(rate));
    row.append(icon(stats.card), name, result);
    return row;
  }));
  if (!sorted.length) $("matchups").append(element("p", "muted", "Нет данных о картах соперников."));
}

function openDeck(deck) {
  state.deck = deck;
  state.limit = 20;
  $("detail-mode").textContent = state.mode === "All" ? "ВСЕ РЕЖИМЫ" : state.mode.toUpperCase();
    const detailNodes = deck.cards.map((card, index) => icon(card, index, false));
  if (deck.supportCard?.iconUrls?.medium) {
    detailNodes.push(element("span", "tower-sep", "|"), icon(deck.supportCard, null, true));
  }
  $("detail-cards").replaceChildren(...detailNodes);
  const stats = selectedMetrics(deck);
  $("detail-summary").textContent = `${stats.games} игр · ${stats.wins} побед · ${stats.losses} поражений · ${stats.draws} ничьих · Винрейт ${percent(stats.winRate)} · Средние короны ${stats.averageCrowns}`;
  const matches = deckMatches();
  renderMatches(matches);
  renderMatchups(matches);
  $("deck-dialog").showModal();
}

function render() {
  const stats = state.stats;
  $("player-name").textContent = stats.player.name || "Твой следующий рекорд";
  $("player-tag").textContent = stats.player.tag || "Тег ещё не настроен";
  $("player-clan").textContent = stats.player.clan ? ` · ${stats.player.clan}` : "";
    const baseTrophies = Number.isFinite(stats.player.trophies)
    ? `♜ ${number.format(stats.player.trophies)} трофеев`
    : `♜ ${Number.isFinite(stats.player.startingTrophies) ? number.format(stats.player.startingTrophies) : "—"} трофеев перед последним боем`;
  const polData = state.profile?.currentPathOfLegendSeasonResult || stats.player.ranked;
  $("player-trophies").textContent = `${baseTrophies}${formatRanked(polData)}`;
  $("updated-at").textContent = stats.updatedAt ? `Данные обновлены ${formatDate(stats.updatedAt)}` : "Ожидаем первый сбор";
  $("archive-note").textContent = `В архиве ${number.format(stats.archivedBattles)} боёв`;
  $("excluded-note").textContent = stats.excludedBattles ? `Не учтено: ${stats.excludedBattles}.` : "";
  renderSummary();
  renderDecks();
  updateClanSection();
}

async function loadData() {
  if (state.externalTag && window.openExternalPlayer) return window.openExternalPlayer(state.externalTag);
  const generation = state.loadGeneration = (state.loadGeneration || 0) + 1;
  $("refresh").disabled = true;
  $("status").className = "status";
  $("status").textContent = "Загружаем боевой журнал…";
  try {
    const stamp = Date.now();
    const fetchJSON = async (path) => {
      const response = await fetch(`${path}?v=${stamp}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${path}`);
      return response.json();
    };
    const [stats, battles] = await Promise.all([fetchJSON("data/stats.json"), fetchJSON("data/battles.json")]);
    if (stats.schemaVersion !== 1 || !Array.isArray(stats.decks) || !Array.isArray(stats.matches) || !Array.isArray(battles)) {
      throw new Error("Неподдерживаемый формат данных");
    }
    const battleMap = new Map(battles.map((battle) => [battle.battleTime, battle]));
    if (stats.archivedBattles !== battles.length || stats.matches.some((match) => !battleMap.has(match.battleTime))) {
      throw new Error("JSON-файлы ещё синхронизируются. Повтори обновление через минуту");
    }
    if (generation !== state.loadGeneration) return;
    state.stats = stats;
    state.battles = battleMap;
    state.profile = null;
    if ($("deck-dialog").open) $("deck-dialog").close();
    render();
    window.dispatchEvent(new Event("crownlog:data"));
      fetchJSON("data/profile.json").then((snapshot) => {
      if (generation === state.loadGeneration && snapshot.player?.tag === stats.player.tag) {
        state.profile = snapshot.player;
        state.profileFetchedAt = snapshot.fetchedAt;
        render();
        window.dispatchEvent(new Event("crownlog:data"));
      }
    }).catch(() => { /* Older deployments may not contain a collection snapshot yet. */ }); 
    $("status").textContent = stats.archivedBattles ? "● Архив загружен · сбор по расписанию каждые 10 минут" :
      "Пока нет данных. Настрой секреты и запусти workflow — инструкция в README.";
  } catch (error) {
    if (generation !== state.loadGeneration) return;
    $("status").className = "status error";
    $("status").textContent = `Не удалось обновить данные. Включи ВПН. ${error.message}. Открывай сайт через HTTP, не file://. ${state.stats ? "Показаны ранее загруженные данные." : ""}`;
  } finally {
    if (generation === state.loadGeneration) $("refresh").disabled = false;
  }
}

for (const tab of document.querySelectorAll("[data-mode]")) {
  tab.addEventListener("click", () => {
    state.mode = tab.dataset.mode;
    for (const item of document.querySelectorAll("[data-mode]")) {
      const active = item === tab;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    }
    if (state.stats) { renderSummary(); renderDecks(); }
  });
}
$("sort").addEventListener("change", (event) => { state.sort = event.target.value; if (state.stats) renderDecks(); });
$("refresh").addEventListener("click", loadData);
$("close-dialog").addEventListener("click", () => $("deck-dialog").close());
$("deck-dialog").addEventListener("click", (event) => {
  const rect = $("deck-dialog").getBoundingClientRect();
  if (event.target === $("deck-dialog") && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) $("deck-dialog").close();
});
$("more-matches").addEventListener("click", () => { state.limit += 20; renderMatches(deckMatches()); });
const initialTag = new URLSearchParams(window.location.search).get("tag");
if (!initialTag) {
  $("status").textContent = "Введи тег игрока или нажми «Основной аккаунт»";
  if ($("clan-section")) $("clan-section").style.display = "none";
}
function buildDeckDeepLink(deck) {
  const ids = (deck.cards || []).map((c) => c.id).join(";");
  const tt = deck.supportCard?.id ? `&tt=${deck.supportCard.id}` : "";
    return `clashroyale://copyDeck?deck=${ids}${tt}`;
}

async function loadAndRenderMeta() {
  const tbody = $("meta-rows");
  if (!tbody) return;
  try {
    const res = await fetch(`data/meta.json?v=${Date.now()}`);
    if (!res.ok) return;
    const meta = await res.json();
    const decks = meta.decks || [];

    if ($("meta-count")) $("meta-count").textContent = `${decks.length} колод`;
    if ($("meta-subtitle") && meta.analyzedMatches) {
      $("meta-subtitle").textContent = `Собрано по ${number.format(meta.analyzedMatches)} матчам из Топ-${meta.sampledPlayers || 200} мира.`;
    }

    tbody.replaceChildren(...decks.map((deck) => {
      const tr = element("tr");

      const tdCards = element("td");
      tdCards.append(cardStrip(deck.cards, deck.supportCard));

      const tdRecord = element("td", "", `${deck.wins} / ${deck.losses} / ${deck.draws}`);
      const tdWr = element("td", "winrate-cell", percent(deck.winRate));

      const tdCopy = element("td");
      const link = element("a", "button meta-copy-btn");
      link.href = buildDeckDeepLink(deck);
      link.textContent = "В игру";
      tdCopy.append(link);

      tr.append(tdCards, tdRecord, tdWr, tdCopy);
      return tr;
    }));
  } catch (err) {
    console.warn("Meta load skipped:", err);
  }
}

loadAndRenderMeta();
let lastLoadedClanTag = "";

function resolveWorkerBase() {
  const raw = document.body?.dataset?.workerUrl
    || window.CROWNLOG_CONFIG?.workerUrl
    || document.querySelector("[data-worker-url]")?.dataset?.workerUrl
    || "";
  return raw.replace(/\/api\/player\/?$/, "").replace(/\/$/, "");
}

async function loadAndRenderClan() {
  const section = $("clan-section");
  if (!section) return;

    const activePlayer = state.stats?.player || state.profile || {};
  const clanTag = activePlayer.clan?.tag || activePlayer.clanTag || "";
  if (!clanTag) {
    section.style.display = "none";
    lastLoadedClanTag = "";
    return;
  }

  const workerBase = resolveWorkerBase();
  if (!workerBase) return;

  section.style.display = "";
  if (clanTag === lastLoadedClanTag) return;
  lastLoadedClanTag = clanTag;

  try {
    const res = await fetch(`${workerBase}/api/clan?tag=${encodeURIComponent(clanTag)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const { clan, riverRace } = data;

    if ($("clan-tag-eyebrow")) $("clan-tag-eyebrow").textContent = `${clan.tag} • ${clan.members}/50 участников`;
    if ($("clan-title")) $("clan-title").textContent = clan.name || "Клан";
    if ($("clan-war-trophies")) $("clan-war-trophies").textContent = `${number.format(clan.clanWarTrophies || 0)} 🏆 КВ`;

    const participants = [...(riverRace?.clan?.participants || [])].sort((a, b) => (b.fame || 0) - (a.fame || 0));
    const isWarDay = riverRace?.periodType === "warDay";

    if ($("clan-subtitle")) {
      const stage = isWarDay ? `Боевой день ${(riverRace.periodIndex || 0) + 1}` : "Тренировочные дни";
      const fameTotal = number.format(riverRace?.clan?.fame || 0);
      $("clan-subtitle").textContent = riverRace
        ? `${stage} • Слава клана: ${fameTotal} • Донаты/нед: ${number.format(clan.donationsPerWeek || 0)}`
        : `Очки клана: ${number.format(clan.clanScore || 0)} • Донаты/нед: ${number.format(clan.donationsPerWeek || 0)}`;
    }

    const tbody = $("clan-rows");
    if (tbody) {
      tbody.replaceChildren(...participants.map((m) => {
        const tr = element("tr");
        const usedToday = Number(m.decksUsedToday || 0);
        const tdName = element("td", "", m.name || m.tag);
        const tdFame = element("td", "winrate-cell", number.format(m.fame || 0));
        const tdDecks = element("td", "", `${usedToday} / 4`);
        if (isWarDay && usedToday < 4) {
          tdDecks.style.color = "#ff4d4d";
          tdDecks.style.fontWeight = "700";
        }
        tr.append(tdName, tdFame, tdDecks);
        return tr;
      }));
    }
  } catch (err) {
    console.warn("Clan load failed:", err);
    if ($("clan-subtitle")) $("clan-subtitle").textContent = "Не удалось загрузить данные клана и КВ.";
  }
}

window.addEventListener("crownlog:data", loadAndRenderClan);
loadAndRenderClan();
// === ПОДЕЛИТЬСЯ ПРОФИЛЕМ И ОТКРЫТИЕ ПО ССЫЛКЕ (?tag=...) ===
function initProfileSharing() {
  const tagEl = $("player-tag");
  if (!tagEl) return;

// Берём кнопку из HTML, а если её нет — создаём
let shareBtn = $("share-profile-btn");
if (!shareBtn) {
  shareBtn = element("button", "button share-profile-btn", "🔗 Поделиться");
  shareBtn.id = "share-profile-btn";
  shareBtn.type = "button";
  shareBtn.style.marginLeft = "8px";
  shareBtn.style.padding = "4px 10px";
  shareBtn.style.fontSize = "12px";
  shareBtn.style.cursor = "pointer";
  tagEl.insertAdjacentElement("afterend", shareBtn);
}

if (shareBtn.dataset.bound === "1") return;
shareBtn.dataset.bound = "1";

  shareBtn.addEventListener("click", async () => {
    const rawTag = state.externalTag || state.stats?.player?.tag || tagEl.textContent || "";
    const cleanTag = rawTag.replace(/^#/, "").trim().toUpperCase();
    const url = new URL(window.location.href);

    if (cleanTag && !cleanTag.includes("НЕ НАСТРОЕН")) {
      url.searchParams.set("tag", cleanTag);
    } else {
      url.searchParams.delete("tag");
    }

    const shareUrl = url.toString();

    // На мобилках откроет системное меню «Поделиться» (Telegram, WhatsApp и др.)
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Crownlog — ${$("player-name")?.textContent || "Профиль"} (#${cleanTag})`,
          url: shareUrl
        });
        return;
      } catch (err) {
        if (err.name === "AbortError") return;
      }
    }

    // На ПК или при отказе — копируем ссылку в буфер обмена
    try {
      await navigator.clipboard.writeText(shareUrl);
      const oldText = shareBtn.textContent;
      shareBtn.textContent = "✓ Скопировано!";
      setTimeout(() => { shareBtn.textContent = oldText; }, 2000);
    } catch {
      prompt("Скопируй ссылку на профиль:", shareUrl);
    }
  });

  // Синхронизируем ?tag= в адресной строке при смене игрока
  window.addEventListener("crownlog:data", () => {
    const activeTag = (state.externalTag || state.stats?.player?.tag || "").replace(/^#/, "").trim().toUpperCase();
    const currentUrl = new URL(window.location.href);
    if (state.externalTag && activeTag) {
      currentUrl.searchParams.set("tag", activeTag);
      history.replaceState(null, "", currentUrl.toString());
    } else if (!state.externalTag && currentUrl.searchParams.has("tag")) {
      currentUrl.searchParams.delete("tag");
      history.replaceState(null, "", currentUrl.toString());
    }
  });

  // Если перешли по ссылке с ?tag=..., автоматически открываем этот профиль
  const sharedTag = new URLSearchParams(window.location.search).get("tag");
  if (sharedTag) {
    const formatted = `#${sharedTag.replace(/^#/, "").trim().toUpperCase()}`;
    let attempts = 0;
    const tryOpen = setInterval(() => {
      attempts += 1;
      if (typeof window.openExternalPlayer === "function") {
        clearInterval(tryOpen);
        window.openExternalPlayer(formatted);
      } else if (attempts > 30) {
        clearInterval(tryOpen);
      }
    }, 100);
  }
}

initProfileSharing();
let lastClanTag = "";

async function updateClanSection() {
  const section = $("clan-section");
  if (!section) return;

  const clanTag = state.profile?.clan?.tag;
  if (!clanTag) {
    lastClanTag = "";
    section.style.display = "none";
    return;
  }

  let worker = "";
  try { worker = JSON.parse(localStorage.getItem("crownlog.v2.worker")) || ""; } catch {}
  if (!worker) worker = window.CROWNLOG_CONFIG?.workerUrl || "";
  if (!worker || clanTag === lastClanTag) return;

  lastClanTag = clanTag;
  try {
    const res = await fetch(`${worker.replace(/\/$/, "")}/api/clan?tag=${encodeURIComponent(clanTag)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const c = data.clan;
    const rr = data.riverRace;

    $("clan-tag-eyebrow").textContent = `${c.tag} · ${c.members}/50 участников`;
    $("clan-title").textContent = c.name;
    $("clan-war-trophies").textContent = `${number.format(c.clanWarTrophies || 0)} 🏆 КВ`;

    const myClan = rr?.clans?.find((item) => item.tag === c.tag) || rr?.clan;
    const day = rr ? `Боевой день ${(rr.periodIndex || 0) + 1}` : "Речная гонка неактивна";
    const fame = myClan ? ` · Слава клана: ${number.format(myClan.fame || 0)}` : "";
    const donations = ` · Донаты/нед: ${number.format(c.donationsPerWeek || 0)}`;
    $("clan-subtitle").textContent = `${day}${fame}${donations}`;

    const participants = (rr?.clan?.participants || [])
      .slice()
      .sort((a, b) => (b.fame || 0) - (a.fame || 0));

    const rows = participants.map((p) => {
      const tr = element("tr");
      tr.append(
        element("td", "", p.name || "—"),
        element("td", "", number.format(p.fame || 0)),
        element("td", "", `${p.decksUsedToday || 0}/4`)
      );
      return tr;
    });
    $("clan-rows").replaceChildren(...rows);
    section.style.display = "";
  } catch {
    lastClanTag = "";
    section.style.display = "none";
  }
}
