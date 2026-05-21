# ChatGPT Desktop для Linux

Неофициальная сборка ChatGPT Desktop в формате **AppImage**.

## Быстрый старт

### 1) Установите зависимости

Нужны команды:

- `7z`
- `node`
- `npm`
- `wget` **или** `curl`

Примеры:

Fedora:

```bash
sudo dnf install p7zip p7zip-plugins nodejs npm wget curl
```

Debian / Ubuntu:

```bash
sudo apt install p7zip-full nodejs npm wget curl
```

### 2) Соберите AppImage

```bash
./build.sh
```

Готовый файл появится в папке `dist/`.

### 3) Запустите

```bash
chmod +x ./dist/ChatGPT-*.AppImage
./dist/ChatGPT-*.AppImage
```

---

## Основные команды

| Задача | Команда |
|---|---|
| Обычная сборка | `./build.sh` |
| Сохранить `build/` после сборки | `./build.sh --keep-build` |
| Игнорировать кэш и скачать заново | `./build.sh --refresh-download` |
| Сборка из локального `.Msixbundle` | `./build.sh --msix /path/to/OpenAI.ChatGPT-Desktop_*.Msixbundle` |

---

## Ярлык в меню (опционально)

По умолчанию AppImage не создаёт ярлык автоматически.

Если нужно **разово создать/обновить ярлык** и привязку `chatgpt://`:

```bash
APPIMAGE_PATH="/path/to/ChatGPT.AppImage"
CHATGPT_CREATE_SHORTCUT=1 "$APPIMAGE_PATH"
```

---

## Хоткей Companion (опционально)

Команда для открытия companion-окна:

```bash
APPIMAGE_PATH="/path/to/ChatGPT.AppImage"
"$APPIMAGE_PATH" --chatgpt-companion
```

Её можно назначить как custom shortcut в настройках вашей DE.

---

## Если что-то не работает

- Если не открывается `chatgpt://` из браузера — выполните разовую регистрацию ярлыка (раздел выше).
- Если `./build.sh` пишет `Missing required command` — установите недостающую утилиту.
- Если `store.rg-adguard.net` вернул Cloudflare challenge — повторите позже или соберите через `--msix`.

---

Для разработчиков: `CLAUDE.md`.
