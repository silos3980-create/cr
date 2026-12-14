"use strict";
// Pure data functions shared by the UI and browser tests; no network or storage.
window.Crownlog = (() => {
  const MODES = ["Ladder", "Path of Legends", "Challenges", "Other"];
  const OFFSETS = { common: 0, rare: 2, epic: 5, legendary: 8, champion: 10 };
  function tag(value) {
    const clean = String(value || "").trim().toUpperCase().replace(/^#/, "");
    if (!/^[0289CGJLPQRUVY]{3,20}$/.test(clean)) throw new Error("Тег должен содержать # и символы игрового тега, не имя игрока.");
    return `#${clean}`;
  }
  function mode(battle) {
    const type = String(battle.type || "").toLowerCase();
    const name = String(battle.gameMode?.name || "").toLowerCase();
    if (["pathoflegend", "pathoflegends"].includes(type) || name.replaceAll(" ", "").includes("pathoflegend")) return MODES[1];
    if (type.includes("challenge") || type === "trail" || name.includes("challenge")) return MODES[2];
    return type === "pvp" || (!type && name === "ladder") ? MODES[0] : MODES[3];
  }
  function view(battle, playerTag) {
    for (const [side, other] of [["team", "opponent"], ["opponent", "team"]]) {
      const team = Array.isArray(battle[side]) ? battle[side] : [];
      const player = team.find((item) => item?.tag?.toUpperCase() === playerTag);
      if (player) return { player, enemies: Array.isArray(battle[other]) ? battle[other] : [], size: team.length };
    }
    return { player: null, enemies: [], size: 0 };
  }
  function cardsOf(cards) {
    if (!Array.isArray(cards) || cards.length !== 8 || cards.some((card) => !Number.isInteger(card?.id)) || new Set(cards.map((card) => card.id)).size !== 8) return null;
    return [...cards].sort((a, b) => a.id - b.id);
  }
  const deckId = (cards) => cards.map((card) => card.id).sort((a, b) => a - b).join("-");
  function merge(existing, incoming, playerTag) {
    const rows = new Map();
    for (const battle of [...existing, ...incoming]) {
      if (!battle || !/^\d{8}T\d{6}\.\d+Z$/.test(battle.battleTime) || !view(battle, playerTag).player) continue;
      if (!rows.has(battle.battleTime)) rows.set(battle.battleTime, battle);
    }
    return [...rows.values()].sort((a, b) => b.battleTime.localeCompare(a.battleTime));
  }
  const counter = () => ({ games: 0, wins: 0, losses: 0, draws: 0, crowns: 0 });
  const modes = () => Object.fromEntries(MODES.map((name) => [name, counter()]));
  function metric(counts) {
    return { ...counts, winRate: counts.games ? Math.round(10000 * counts.wins / counts.games) / 100 : 0,
      averageCrowns: counts.games ? Math.round(100 * counts.crowns / counts.games) / 100 : 0 };
  }
  function buildStats(battles, profile, fetchedAt) {
    const playerTag = tag(profile.tag);
    const all = counter(), byMode = modes(), decks = new Map(), matches = [];
    for (const battle of battles) {
      const { player, enemies, size } = view(battle, playerTag);
      if (!player || size !== 1 || enemies.length !== 1) continue;
      const cards = cardsOf(player.cards), crowns = player.crowns, opponentCrowns = enemies[0]?.crowns;
      if (!cards || !Number.isInteger(crowns) || !Number.isInteger(opponentCrowns) || Math.min(crowns, opponentCrowns) < 0) continue;
      const result = crowns > opponentCrowns ? "wins" : crowns < opponentCrowns ? "losses" : "draws";
      const id = deckId(cards), name = mode(battle);
      if (!decks.has(id)) decks.set(id, { id, cards, supportCard: player.supportCards?.[0] || null, lastPlayed: battle.battleTime, counts: counter(), modes: modes() });
      const deck = decks.get(id);
      for (const counts of [all, byMode[name], deck.counts, deck.modes[name]]) {
        counts.games += 1; counts[result] += 1; counts.crowns += crowns;
      }
      matches.push({ battleTime: battle.battleTime, deckId: id, mode: name, result, crowns, opponentCrowns });
    }
    return { schemaVersion: 1, updatedAt: fetchedAt,
      player: { tag: playerTag, name: profile.name, clan: profile.clan?.name || null, trophies: profile.trophies, ranked: profile.currentPathOfLegendSeasonResult || null,
        battleCount: profile.battleCount || 0, wins: profile.wins || 0, losses: profile.losses || 0, threeCrownWins: profile.threeCrownWins || 0 },
      archivedBattles: battles.length, excludedBattles: battles.length - all.games, summary: metric(all),
      modes: Object.fromEntries(Object.entries(byMode).map(([name, counts]) => [name, metric(counts)])),
      decks: [...decks.values()].map((deck) => ({ id: deck.id, cards: deck.cards, supportCard: deck.supportCard || null, lastPlayed: deck.lastPlayed,
        ...metric(deck.counts), modes: Object.fromEntries(Object.entries(deck.modes).map(([name, counts]) => [name, metric(counts)]))
      })).sort((a, b) => b.games - a.games || a.id.localeCompare(b.id)), matches };
  }
  function collection(profile) {
    const cards = (profile?.cards || []).filter((card) => Number.isInteger(card?.id) && card.id >= 26000000 && card.id < 29000000);
    const commonMax = Math.max(0, ...cards.filter((card) => String(card.rarity).toLowerCase() === "common").map((card) => card.maxLevel || 0));
    return cards.map((card) => {
      const rarity = String(card.rarity || "").toLowerCase();
      const offset = commonMax && card.maxLevel ? commonMax - card.maxLevel : OFFSETS[rarity] ?? null;
      const level = offset !== null && Number.isInteger(card.level) && card.level > 0 ? card.level + offset : null;
      return { ...card, rarity, displayLevel: level, displayMaxLevel: offset !== null && card.maxLevel ? card.maxLevel + offset : null };
    });
  }
  const TEMPLATES = [
    ["Hog 2.6 — базовый цикл", [26000021,26000014,26000038,26000010,26000030,27000000,28000000,28000011]],
    ["Log Bait — базовый", [26000000,26000026,26000041,26000030,27000003,28000004,28000003,28000011]],
    ["PEKKA Bridge Spam — базовый", [26000004,26000036,26000046,26000042,26000062,26000027,28000009,28000008]],
    ["LavaLoon — базовый", [26000029,26000006,26000037,26000039,26000080,27000009,28000000,28000008]],
    ["Giant Double Prince — базовый", [26000003,26000016,26000027,26000039,26000042,26000032,28000000,28000008]],
    ["Miner Poison — базовый", [26000032,28000009,26000000,26000002,26000010,26000030,27000003,28000011]]
  ];
  function suggest(profile, battles, minimum = 14, maximumShortfalls = 2, source = "all") {
    const inventory = new Map(collection(profile).map((card) => [card.id, card]));
    const candidates = new Map();
    function add(cards, origin, title) {
      cards = cardsOf(cards);
      if (!cards) return;
      const id = deckId(cards);
      if (!candidates.has(id)) candidates.set(id, { id, cards, sources: new Set(), title });
      const candidate = candidates.get(id);
      candidate.sources.add(origin);
      if (origin === "template") candidate.title = title;
    }
    for (const battle of battles) {
      const { player, enemies, size } = view(battle, tag(profile.tag));
      if (!player || size !== 1 || enemies.length !== 1) continue;
      add(player.cards, "own", "Колода из твоих боёв");
      add(enemies[0].cards, "opponent", "Колода соперника");
    }
    for (const [title, ids] of TEMPLATES) add(ids.map((id) => inventory.get(id) || { id, name: `Карта ${id}` }), "template", title);
    return [...candidates.values()].filter((deck) => source === "all" || deck.sources.has(source)).map((deck) => {
      const cards = deck.cards.map((card) => ({ ...card, ...inventory.get(card.id), owned: inventory.has(card.id),
        displayLevel: inventory.get(card.id)?.displayLevel ?? null }));
      const shortfalls = cards.filter((card) => !card.owned || card.displayLevel === null || card.displayLevel < minimum);
      const deficit = cards.reduce((sum, card) => sum + (card.displayLevel === null ? minimum : Math.max(0, minimum - card.displayLevel)), 0);
      const costs = cards.map((card) => card.elixirCost);
      return { ...deck, sources: [...deck.sources], cards, shortfalls, deficit, ready: 8 - shortfalls.length,
        averageLevel: cards.reduce((sum, card) => sum + (card.displayLevel || 0), 0) / 8,
        elixir: costs.every(Number.isFinite) ? costs.reduce((a, b) => a + b, 0) / 8 : null };
    }).filter((deck) => deck.shortfalls.length <= maximumShortfalls)
      .sort((a, b) => b.ready - a.ready || a.deficit - b.deficit || b.averageLevel - a.averageLevel || a.id.localeCompare(b.id));
  }
  return { MODES, tag, mode, view, cardsOf, deckId, merge, buildStats, collection, suggest, TEMPLATES };
})();
