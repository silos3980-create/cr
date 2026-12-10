# Обновление работающего сайта без потери истории

Архив `crownlog-update.zip` подготовлен **без** `docs/data/battles.json` и `docs/data/stats.json`, чтобы не стереть уже собранные бои. Нельзя загружать ZIP как один файл на GitHub: сначала распакуй его.

1. Скачай резервные копии текущих `docs/data/battles.json` и `docs/data/stats.json` из репозитория.
2. Распакуй `C:\Users\silos\Desktop\project\crownlog-update.zip` в отдельную папку.
3. В репозитории **Code → Add file → Upload files** загрузи содержимое распакованной папки, сохраняя вложенные папки. Сами архивы `.zip` загружать не нужно.
4. Если загрузчик не захватывает скрытую `.github`, отдельно открой `.github/workflows/update.yml` на GitHub → карандаш → замени содержимым одноимённого файла из обновления → Commit changes. Убедись, что workflow запускает **оба** скрипта и добавляет `profile.json` в коммит.
5. Проверь, что появились `docs/arsenal.js`, `docs/arsenal.css`, `docs/tracker-core.js`, `docs/config.js`, `scripts/fetch_profile.py`, а `docs/index.html` обновлён.
6. **Actions → Update Clash Royale stats → Run workflow → main → Run workflow**. Дождись публикации Pages.
7. Открой сайт, Ctrl+F5. Карты основного аккаунта появятся после сбора `profile.json`.
8. Для ввода любых тегов настрой Worker по **WORKER_SETUP.md**. Ключ хранится в Cloudflare Secret, адрес Worker — в настройке на сайте.

Изменения подготовлены локально; автоматического обновления твоего репозитория и Cloudflare этим архивом не происходит.
