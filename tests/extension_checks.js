"use strict";
window.runExtensionChecks = async (assert, fixture) => {
  const C = window.Crownlog;
  const profile = await (await fetch('/test-profile.json')).json();
  assert(C.tag(' 2pp ') === '#2PP', 'Normalize tag');
  let invalid = false;
  try { C.tag('../token'); } catch { invalid = true; }
  assert(invalid, 'Reject path-like tag');
  assert(C.collection(profile).length === 8, 'Full collection');
  assert(C.collection(profile).every(card => card.displayLevel === 14), 'Normalize five rarities to same level');
  const shifted = structuredClone(profile);
  for (const card of shifted.cards) { card.level += 1; card.maxLevel += 1; }
  assert(C.collection(shifted).every(card => card.displayLevel === 15), 'Max-level-relative conversion survives cap shift');
  const tower = { id: 159000000, name: 'Tower', rarity: 'common', level: 14, maxLevel: 16 };
  assert(C.collection({ ...profile, cards: [...profile.cards, tower] }).length === 8, 'Exclude tower troops');
  const unknown = structuredClone(profile);
  unknown.cards[0].rarity = 'unknown';
  unknown.cards[0].maxLevel = null;
  assert(C.collection(unknown)[0].displayLevel === null, 'Unknown level not ready');
  if (fixture) {
    for (let i = 0; i < 120 && !state.profile; i++) await new Promise(resolve => setTimeout(resolve, 20));
    assert(state.profile, 'Static collection snapshot loaded');
    assert($('collection-count').textContent === '8 карт', 'Collection count UI');
    const battles = [...state.battles.values()];
    assert(C.merge(battles, battles, '#2PP').length === 4, 'Local archive dedup');
    const stats = C.buildStats(battles, profile, 'now');
    assert(stats.summary.games === 4 && stats.summary.wins === 2 && stats.summary.draws === 1, 'JS/Python results parity');
    assert(stats.modes['Path of Legends'].losses === 1, 'JS modes');
    const ready = C.suggest(profile, battles, 14, 0, 'all');
    assert(ready.length === 1 && ready[0].ready === 8, 'Ready deck filter');
    assert(C.suggest(profile, battles, 15, 0).length === 0, 'Upgrade threshold');
    const own = C.suggest(profile, battles, 14, 8, 'own');
    assert(own.length === 2 && own[1].shortfalls.some(card => !card.owned), 'Unowned card remains unavailable');
    assert(C.suggest(profile, [], 14, 8, 'template').length === 6, 'Six baseline templates');
    $('max-shortfalls').value = '0';
    $('max-shortfalls').dispatchEvent(new Event('change'));
    assert($('suggested-decks').children.length === 1, 'Ready deck rendered');
    assert($('suggested-decks').textContent.includes('8/8 готовы'), 'Readiness UI');
    $('minimum-level').value = '15';
    $('minimum-level').dispatchEvent(new Event('change'));
    assert(!$('suggested-empty').hidden, 'No-ready empty state');
    $('minimum-level').value = '14';
    $('minimum-level').dispatchEvent(new Event('change'));
  }
  // Exercise site forms and switching via a mock Worker. No actual API secrets.
  const originalFetch = window.fetch;
  let requested = [], fail = false;
  const originalBattles = fixture ? [...state.battles.values()] : [];
  window.fetch = async (input, options) => {
    if (String(input).startsWith('https://mock.example/')) {
      requested.push(String(input));
      if (fail) throw new Error('Simulated network failure');
      const tag = new URL(input).searchParams.get('tag');
      return Response.json({ schemaVersion: 1, fetchedAt: '2026-12-10T13:00:00Z', player: { ...profile, tag, name: 'Opened ' + tag },
        battles: originalBattles.map(battle => ({ ...battle, team: battle.team.map(player => ({ ...player, tag })) })) });
    }
    return originalFetch(input, options);
  };
  try {
    $('worker-url').value = 'https://mock.example';
    $('worker-form').dispatchEvent(new Event('submit', { cancelable: true }));
    assert(JSON.parse(localStorage.getItem('crownlog.v2.worker')) === 'https://mock.example', 'Save endpoint from site');
    await window.openExternalPlayer('#8PP');
    assert(state.stats.player.tag === '#8PP', 'Open arbitrary profile');
    assert($('player-name').textContent === 'Opened #8PP', 'Render opened player');
    assert(state.profile.cards.length === 8, 'Opened collection');
    assert($('saved-profiles').textContent.includes('#8PP'), 'Save profile button');
    const count = state.stats.archivedBattles;
    await window.openExternalPlayer('#8PP');
    assert(state.stats.archivedBattles === count, 'Repeat fetch deduplicated');
    await window.openExternalPlayer('#9PP');
    assert(state.stats.player.tag === '#9PP' && state.stats.archivedBattles === count, 'No cross-player archive mixing');
    fail = true;
    await window.openExternalPlayer('#8PP');
    assert(state.stats.player.tag === '#8PP' && $('account-status').textContent.includes('локальный снимок'), 'Offline cached fallback');
    const before = requested.length;
    await window.openExternalPlayer('../bad');
    assert(requested.length === before, 'Invalid tag never reaches backend');
    assert(document.documentElement.scrollWidth <= innerWidth, 'Arsenal mobile layout');
    $('home-profile').click();
    for (let i = 0; i < 150 && (state.stats.player.tag !== '#2PP' || $('refresh').disabled); i++) await new Promise(resolve => setTimeout(resolve, 20));
    assert(!state.externalTag && state.stats.player.tag === '#2PP', 'Return to permanent archive');
  } finally { window.fetch = originalFetch; }
};
