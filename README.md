# ChatGPT Desktop for Linux

Экспериментальный репак официального Windows `OpenAI.ChatGPT-Desktop` MSIX в Linux AppImage.

Сборка сама получает официальный `.Msixbundle` через Microsoft Store link resolver, извлекает `ChatGPT_x64.msix`, патчит `app/resources/app.asar` минимальными Linux runtime-инъекциями и упаковывает результат вместе с Linux Electron runtime в AppImage.

## Статус

- Единственный поддерживаемый формат: **AppImage**.
- Источник по умолчанию: актуальный Microsoft Store пакет `https://apps.microsoft.com/detail/9nt1r1c2hh7j`, resolved через `store.rg-adguard.net/api/GetFiles`.
- Desktop entry / protocol handler создаются внутри AppImage при запуске.
- Titlebar: системный, через `ELECTRON_USE_SYSTEM_TITLE_BAR=1` и XWayland fallback на GNOME Wayland, когда доступен `DISPLAY`.

Некоторые Windows-native функции ожидаемо заглушены или работают ограниченно: Windows jump list, startup task, Windows update API, Windows app pairing native addon.

## Структура

```text
build.sh                         # основной AppImage build pipeline
scripts/download/msixbundle.js    # получение свежего MSIXBundle из Microsoft Store
scripts/build-appimage.sh         # упаковка AppDir -> AppImage
scripts/patch-asar.js             # патчи извлечённого app.asar
scripts/runtime/frame-fix-wrapper.js
                                 # runtime wrapper, внедряемый в app.asar
docs/notes/                       # технические заметки и расследования
.brain/claude-desktop-debian/     # reference-код/идеи из upstream проекта
```

## Требования

```bash
sudo dnf install p7zip p7zip-plugins nodejs npm wget
```

Для Debian/Ubuntu аналоги:

```bash
sudo apt install p7zip-full nodejs npm wget
```

Node dependencies подтягиваются автоматически через `npm install`, если отсутствуют `node_modules/electron` или `node_modules/@electron/asar`.

## Сборка

```bash
./build.sh
```

По умолчанию `build.sh`:

1. создаёт временную `build/`;
2. скачивает свежий `OpenAI.ChatGPT-Desktop_*.Msixbundle` в `build/downloads/`;
3. извлекает и патчит `app.asar`;
4. собирает AppImage рядом с `build.sh`;
5. удаляет `build/`, если не указан `--keep-build`.

Сохранить `build/` для инспекции:

```bash
./build.sh --keep-build
```

Указать MSIX вручную, чтобы не обращаться к сети за Store link resolver:

```bash
./build.sh --msix /path/to/OpenAI.ChatGPT-Desktop_*.Msixbundle
```

Настроить Store resolver:

```bash
./build.sh --product-id 9NT1R1C2HH7J --ring Retail --lang en
# или
./build.sh --store-url https://apps.microsoft.com/detail/9nt1r1c2hh7j
```

Важно: `store.rg-adguard.net` иногда отдаёт Cloudflare challenge вместо HTML со ссылками. Скрипт это детектит и падает с понятной ошибкой; интерактивные антибот-челленджи в CLI/CI не решаются.

Готовый файл появится рядом с `build.sh`:

```text
ChatGPT-<version>-x86_64.AppImage
```

## Запуск

```bash
chmod +x ./ChatGPT-*.AppImage
./ChatGPT-*.AppImage
```

## Runtime-поведение AppImage

Launcher внутри AppImage:

- выставляет production Electron env;
- форсирует системный titlebar;
- отключает Chromium `CustomTitlebar`;
- на Wayland с доступным XWayland предпочитает `--ozone-platform=x11`, чтобы DE/WM рисовал настоящий системный titlebar;
- fallback на native Wayland используется только когда X11 недоступен, например Niri/no `DISPLAY`;
- поддерживает `CHATGPT_DISABLE_GPU=1` и `CHATGPT_FORCE_DEVICE_SCALE_FACTOR`.

## Что патчится

`scripts/patch-asar.js` делает точечные изменения в bundled JavaScript:

- Linux больше не падает на `Unsupported platform`;
- Windows native addon заменяется Linux stub-реализацией;
- macOS-only `activate`, `setVibrancy`, system UUID и update URL защищены Linux-условиями;
- tray icon получает PNG fallback;
- shortcut companion window на Linux использует `Ctrl+Alt+Space`;
- `package.json` внутри `app.asar` получает Linux entrypoint через `frame-fix-entry.js`.

## Заметки

- Исследование GNOME/XWayland titlebar theming: `docs/notes/gnome-xwayland-titlebar-theming.md`.
- `.brain/claude-desktop-debian/` хранится как reference, не как активный build pipeline.
