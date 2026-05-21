# ChatGPT Desktop for Linux

Экспериментальный репак официального Windows `OpenAI.ChatGPT-Desktop` MSIX в Linux AppImage.

Проект не является web-wrapper. Сборка берёт официальный `.Msixbundle`, извлекает `ChatGPT_x64.msix`, патчит `app/resources/app.asar` минимальными Linux runtime-инъекциями и упаковывает результат вместе с Linux Electron runtime в AppImage.

## Статус

- Единственный поддерживаемый формат: **AppImage**.
- Источник по умолчанию: `OpenAI.ChatGPT-Desktop_2026.514.421.0_neutral_~_2p2nqsd0c76g0.Msixbundle`.
- Desktop entry / protocol handler создаются внутри AppImage при запуске.
- Titlebar: системный, через `ELECTRON_USE_SYSTEM_TITLE_BAR=1` и XWayland fallback на GNOME Wayland, когда доступен `DISPLAY`.

Некоторые Windows-native функции ожидаемо заглушены или работают ограниченно: Windows jump list, startup task, Windows update API, Windows app pairing native addon.

## Структура

```text
build.sh                         # основной AppImage build pipeline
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

Сохранить `build/` для инспекции:

```bash
./build.sh --keep-build
```

Указать MSIX вручную:

```bash
./build.sh --msix /path/to/OpenAI.ChatGPT-Desktop_*.Msixbundle
```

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
