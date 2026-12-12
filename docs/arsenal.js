"use strict";
(() => {
  const Core = window.Crownlog;
  const PREFIX = "crownlog.v2.";
  let suggestionLimit = 12;
  const sources = { own: "Мои бои", opponent: "Соперники", template: "Шаблон" };
  function stored(key, fallback) {
    try { const value = JSON.parse(localStorage.getItem(PREFIX + key)); return value ?? fallback; }
    catch { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; }
    catch { return false; }
  }
  function workerURL(value) {
    const url = new URL(String(value).trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
      throw new Error("Нужен HTTPS-адрес Worker без пути, токена, параметров и /api/player.");
    }
    return url.origin;
  }
  function configuredWorker() { return stored("worker", "") || window.CROWNLOG_CONFIG?.workerUrl || ""; }
  function savedTags() {
    const values = stored("tags", []);
    return Array.isArray(values) ? values.filter((value) => { try { return Core.tag(value) === value; } catch { return false; } }).slice(0, 10) : [];
  }
  function renderSaved() {
    $("saved-profiles").replaceChildren(...savedTags().map((tag) => {
      const group = element("span", "saved-profile");
      const open = element("button", "saved-open", tag);
      open.type = "button";
      open.addEventListener("click", () => openPlayer(tag));
      const remove = element("button", "saved-remove", "×");
      remove.type = "button";
      remove.setAttribute("aria-label", `Удалить локальный архив ${tag}`);
      remove.addEventListener("click", () => {
        if (!confirm(`Удалить локальный архив ${tag} из этого браузера? Основной архив GitHub не изменится.`)) return;
        try { localStorage.removeItem(PREFIX + `player.${tag}`); } catch { /* Storage blocked. */ }
        save("tags", savedTags().filter((value) => value !== tag));
        renderSaved();
      });
      group.append(open, remove);
      return group;
    }));
  }
  function applySnapshot(snapshot, warning = "") {
    const profile = snapshot.player;
    const battles = Core.merge([], snapshot.battles, Core.tag(profile.tag));
    state.profile = profile;
    state.profileFetchedAt = snapshot.fetchedAt;
    state.externalTag = profile.tag;
    state.battles = new Map(battles.map((battle) => [battle.battleTime, battle]));
    state.stats = Core.buildStats(battles, profile, snapshot.fetchedAt);
    if ($("deck-dialog").open) $("deck-dialog").close();
    $("tag-input").value = profile.tag;
    render();
    renderArsenal();
    $("status").className = "status";
    $("status").textContent = `● Профиль ${profile.tag} · архив этого браузера · обновление по кнопке`;
    $("account-status").textContent = warning || "Другие игроки обновляются при открытии и по кнопке «Обновить». Это не фоновый сбор. Локально сохраняется до 1500 последних боёв на игрока и до 10 профилей.";
  }
  async function openPlayer(value) {
    let tag;
    try { tag = Core.tag(value); } catch (error) { $("account-status").textContent = error.message; return; }
    const generation = state.loadGeneration = (state.loadGeneration || 0) + 1;
    const cached = stored(`player.${tag}`, null);
    const validCache = cached?.player?.tag === tag && Array.isArray(cached?.player?.cards) && Array.isArray(cached?.battles);
    $("open-player").disabled = true;
    $("refresh").disabled = true;
    $("account-status").textContent = "Получаем профиль и карты…";
    try {
      if (!configuredWorker()) throw new Error("Открой «Настройка подключения API» и укажи адрес Cloudflare Worker. Инструкция в WORKER_SETUP.md.");
      const base = workerURL(configuredWorker());
      const response = await fetch(`${base}/api/player?tag=${encodeURIComponent(tag)}`, { signal: AbortSignal.timeout(20000), cache: "no-store", credentials: "omit" });
      let data;
      try { data = await response.json(); } catch { throw new Error("Worker вернул не JSON. Проверь адрес и его публикацию."); }
      if (!response.ok) throw new Error(data.error || `Ошибка Worker: HTTP ${response.status}`);
      if (data.schemaVersion !== 1 || data.player?.tag !== tag || !Array.isArray(data.player.cards) || !Array.isArray(data.battles)) throw new Error("Неподдерживаемый ответ Worker.");
      if (generation !== state.loadGeneration) return;
      const primary = state.stats?.player.tag === tag ? [...state.battles.values()] : [];
      const battles = Core.merge(Core.merge(validCache ? cached.battles : [], primary, tag), data.battles, tag);
      const snapshot = { player: data.player, fetchedAt: data.fetchedAt, battles: battles.slice(0, 1500) };
      let warning = "";
      const tags = savedTags();
      if (!tags.includes(tag) && tags.length >= 10) warning = "Профиль открыт без сохранения: лимит 10 профилей. Удали ненужный крестиком.";
      else if (!save(`player.${tag}`, snapshot)) warning = "Профиль загружен, но браузер не сохранил архив: хранилище недоступно или заполнено.";
      else if (!save("tags", [...new Set([...tags, tag])])) warning = "Архив записан, но список профилей не удалось сохранить.";
      // Full in-memory history remains visible until switching; only the local snapshot is bounded.
      applySnapshot({ ...snapshot, battles }, warning);
      renderSaved();
    } catch (error) {
          if (generation !== state.loadGeneration) return;
      if (validCache) {
        applySnapshot(cached, "");
        $("account-status").innerHTML = `Не удалось обновить <span style="color: #ff6b6b; font-size: 1.25rem; font-weight: 700;">(включи ВПН)</span>: ${error.message}. Показан локальный снимок от ${formatDate(cached.fetchedAt)}.`;
      } else {
        $("account-status").innerHTML = `Не удалось открыть игрока <span style="color: #ff6b6b; font-size: 1.25rem; font-weight: 700;">(включи ВПН)</span>. ${error.message}`;
        if (!configuredWorker()) $("api-settings").open = true;
      }
    }
  }
  window.openExternalPlayer = openPlayer;

  function cardWithLevel(card, minimum) {
    const good = card.owned !== false && card.displayLevel !== null && card.displayLevel >= minimum;
    const wrapper = element("div", `level-card${good ? " ready" : " shortfall"}`);
    wrapper.title = `${card.name || card.id} · ${card.owned === false ? "Не открыта" : card.displayLevel === null ? "Уровень неизвестен" : `Уровень ${card.displayLevel}`}`;
    wrapper.append(icon(card), element("span", "level-label", card.owned === false ? "Нет" : card.displayLevel === null ? "?" : `ур. ${card.displayLevel}`));
    return wrapper;
  }
  function renderCollection(cards, minimum) {
    const search = $("card-search").value.trim().toLocaleLowerCase();
    const only = $("only-upgraded").checked;
    const filtered = cards.filter((card) => (!only || card.displayLevel >= minimum) && (!search || String(card.name).toLocaleLowerCase().includes(search)));
    filtered.sort((a, b) => (b.displayLevel || 0) - (a.displayLevel || 0) || String(a.name).localeCompare(String(b.name)));
    $("collection-grid").replaceChildren(...filtered.map((card) => {
      const wrapper = element("div", "collection-item");
      wrapper.append(cardWithLevel(card, minimum), element("span", "", card.name));
      return wrapper;
    }));
    if (!filtered.length) $("collection-grid").append(element("p", "muted", "Нет карт по выбранным условиям."));
  }
  function renderArsenal() {
    const profile = state.profile;
    const minimum = Number($("minimum-level").value);
    const cards = Core.collection(profile);
    $("collection-count").textContent = `${cards.length} карт`;
    $("ready-count").textContent = `· ${cards.filter((card) => card.displayLevel >= minimum).length} от ур. ${minimum}`;
    $("collection-status").textContent = cards.length ? `Коллекция ${profile.tag} · снимок ${formatDate(state.profileFetchedAt)} · уровни приведены к игровой шкале.` :
      "Полного профиля пока нет. Для основного аккаунта запусти обновлённый workflow; для другого — введи тег выше после настройки Worker.";
    renderCollection(cards, minimum);
    $("suggested-empty").hidden = true;
    $("suggested-decks").replaceChildren();
    $("more-suggestions").hidden = true;
    if (!cards.length || !state.stats) return;
    const suggestions = Core.suggest(profile, [...state.battles.values()], minimum, Number($("max-shortfalls").value), $("deck-source").value);
    $("suggested-empty").hidden = suggestions.length > 0;
    $("more-suggestions").hidden = suggestions.length <= suggestionLimit;
    $("suggested-decks").replaceChildren(...suggestions.slice(0, suggestionLimit).map((deck) => {
      const panel = element("article", "suggestion-card");
      const heading = element("div", "suggestion-heading");
      heading.append(element("h3", "", deck.title), element("span", deck.ready === 8 ? "readiness good" : "readiness", `${deck.ready}/8 готовы`));
      const strip = element("div", "suggestion-cards");
      strip.append(...deck.cards.map((card) => cardWithLevel(card, minimum)));
      const info = element("p", "muted small", `${deck.sources.map((source) => sources[source]).join(" · ")} · средний уровень ${deck.averageLevel.toFixed(1)}${deck.elixir === null ? "" : ` · эликсир ${deck.elixir.toFixed(1)}`}`);
      const shortfalls = element("p", "shortfall-description", deck.shortfalls.length ?
        `Улучшить: ${deck.shortfalls.map((card) => `${card.name || card.id} (${!card.owned ? "не открыта" : card.displayLevel === null ? "уровень неизвестен" : `${card.displayLevel} → ${minimum}`})`).join(", ")}` : "Все 8 карт есть и соответствуют порогу уровня.");
      const history = state.stats.decks.find((item) => item.id === deck.id);
      const actions = element("div", "suggestion-actions");
      const copy = element("button", "button", "Копировать ссылку на колоду");
      copy.type = "button";
      copy.addEventListener("click", async () => {
        const link = `https://link.clashroyale.com/deck/en?deck=${deck.cards.map((card) => card.id).join(";")}`;
        try { await navigator.clipboard.writeText(link); copy.textContent = "Ссылка скопирована ✓"; }
        catch { prompt("Скопируй ссылку вручную:", link); }
      });
      actions.append(copy);
      if (history) {
        info.append(` · Личная история: ${history.games} игр, ${percent(history.winRate)} побед (все режимы)`);
        const detail = element("button", "button", "Мои матчи");
        detail.type = "button";
        detail.addEventListener("click", () => {
          if (!selectedMetrics(history)?.games) document.querySelector('[data-mode="All"]').click();
          openDeck(history);
        });
        actions.append(detail);
      }
      panel.append(heading, strip, info, progress(100 * deck.ready / 8), shortfalls, actions);
      return panel;
    }));
  }

  $("player-form").addEventListener("submit", (event) => { event.preventDefault(); openPlayer($("tag-input").value); });
  $("home-profile").addEventListener("click", () => {
    state.externalTag = null;
    $("open-player").disabled = false;
    $("account-status").textContent = "Основной аккаунт: постоянный архив GitHub Actions. Локальные профили сохранены отдельно.";
    loadData();
  });
  $("worker-url").value = configuredWorker();
  $("worker-form").addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      const base = workerURL($("worker-url").value);
      if (!save("worker", base)) throw new Error("Браузер не разрешил сохранить настройку.");
      $("worker-url").value = base;
      $("account-status").textContent = "Адрес API сохранён. Теперь введи тег игрока и нажми «Открыть игрока».";
      $("api-settings").open = false;
    } catch (error) { $("account-status").textContent = error.message; }
  });
  for (const id of ["minimum-level", "max-shortfalls", "deck-source", "only-upgraded"]) {
    $(id).addEventListener("change", () => { suggestionLimit = 12; renderArsenal(); });
  }
  $("card-search").addEventListener("input", renderArsenal);
  $("more-suggestions").addEventListener("click", () => { suggestionLimit += 12; renderArsenal(); });
  window.addEventListener("crownlog:data", () => { suggestionLimit = 12; renderArsenal(); });
  renderSaved();
  renderArsenal();
})();
