# ChatGPT Desktop для Linux

Неофициальная сборка официального Windows-приложения **ChatGPT Desktop** в формат **Linux AppImage**.

Проект не является web-wrapper. Скрипт сборки скачивает официальный пакет из Microsoft Store, извлекает приложение, добавляет Linux-совместимость и собирает готовый `.AppImage`.

## Что получится

После успешной сборки готовый файл появится в папке `dist/`:

```text
dist/ChatGPT-1.2026.133.0-x86_64.AppImage
```

Его можно запускать как обычное AppImage-приложение.

## Быстрый старт

### 1. Установить зависимости

Fedora:

```bash
sudo dnf install p7zip p7zip-plugins nodejs npm wget curl
```

Debian / Ubuntu:

```bash
sudo apt install p7zip-full nodejs npm wget curl
```

### 2. Собрать AppImage

```bash
./build.sh
```

Готово. Скрипт сам:

1. создаст временную папку `build/`;
2. скачает свежий официальный `OpenAI.ChatGPT-Desktop_*.Msixbundle` из Microsoft Store;
3. извлечёт из него `ChatGPT_x64.msix`;
4. извлечёт и пропатчит `app.asar`;
5. установит build-time npm-зависимости в `build/node/`;
6. соберёт `dist/ChatGPT-<version>-x86_64.AppImage`;
7. удалит временную папку `build/`, если не указан `--keep-build`.

## Запуск

```bash
chmod +x ./dist/ChatGPT-*.AppImage
./dist/ChatGPT-*.AppImage
```

При первом запуске AppImage также создаёт desktop entry и регистрирует protocol handler `chatgpt://`, если в системе доступны `xdg-mime` / `update-desktop-database`.

## Основные команды

Обычная автоматическая сборка:

```bash
./build.sh
```

Сохранить временную папку `build/` для отладки:

```bash
./build.sh --keep-build
```

В этом режиме после сборки останутся скачанный MSIXBundle, распакованные файлы, `app.asar.contents`, staging AppDir, `appimagetool` и build-time `node_modules` в `build/node/`.

Собрать из уже скачанного MSIXBundle, без обращения к Microsoft Store / rg-adguard:

```bash
./build.sh --msix /path/to/OpenAI.ChatGPT-Desktop_*.Msixbundle
```

Скачать MSIXBundle отдельно:

```bash
npm run download:msix
```

После этого файл будет лежать в:

```text
build/downloads/
```

## Откуда скачивается ChatGPT

По умолчанию используется страница Microsoft Store:

```text
https://apps.microsoft.com/detail/9nt1r1c2hh7j
```

Для получения временной прямой ссылки на `.msixbundle` используется endpoint:

```text
https://store.rg-adguard.net/api/GetFiles
```

Это тот же принцип, что при ручном использовании сайта `store.rg-adguard.net`:

1. вставить ссылку Microsoft Store;
2. выбрать `Retail`;
3. получить прямые временные ссылки на `.msixbundle`.

Скрипт делает это автоматически.

## Настройка источника

Обычно ничего указывать не нужно. Но можно явно задать Product ID:

```bash
./build.sh --product-id 9NT1R1C2HH7J --ring Retail --lang en
```

Или явно задать Store URL:

```bash
./build.sh --store-url https://apps.microsoft.com/detail/9nt1r1c2hh7j
```

Доступные ring-значения:

```text
Retail
RP
WIS
WIF
```

По умолчанию используется:

```text
Retail
```

## Возможные проблемы

### rg-adguard вернул Cloudflare challenge

Иногда `store.rg-adguard.net` вместо списка ссылок может вернуть антибот-страницу Cloudflare. Скрипт это определит и остановится с ошибкой.

Что можно сделать:

- повторить сборку позже;
- открыть `https://store.rg-adguard.net/` в браузере и проверить, отдаёт ли сайт ссылки вручную;
- скачать `.Msixbundle` вручную и собрать так:

```bash
./build.sh --msix /path/to/OpenAI.ChatGPT-Desktop_*.Msixbundle
```

### Не найден `7z`, `node`, `npm`, `wget` или `curl`

Установите зависимости из раздела «Быстрый старт».

### Хочется посмотреть, что лежит внутри сборки

Запускайте так:

```bash
./build.sh --keep-build
```

После успешного завершения останется папка:

```text
build/
```

Если сборка падает с ошибкой, `build/` тоже остаётся, потому что очистка выполняется только после успешной сборки.

## Поведение окна на Linux

AppImage запускает Electron так, чтобы использовался системный titlebar:

- `ELECTRON_USE_SYSTEM_TITLE_BAR=1`;
- Chromium `CustomTitlebar` отключён;
- на GNOME Wayland при доступном XWayland используется `--ozone-platform=x11`, чтобы системную рамку рисовал Mutter/DE;
- native Wayland используется только когда X11/XWayland недоступен, например в Niri или если нет `DISPLAY`.

Дополнительные переменные:

```bash
CHATGPT_DISABLE_GPU=1 ./dist/ChatGPT-*.AppImage
```

Отключает GPU/аппаратное ускорение, если окно не рисуется или есть проблемы с драйвером.

```bash
CHATGPT_FORCE_DEVICE_SCALE_FACTOR=1.25 ./dist/ChatGPT-*.AppImage
```

Принудительно задаёт scale factor.

```bash
CHATGPT_MENU_BAR=visible ./dist/ChatGPT-*.AppImage
CHATGPT_MENU_BAR=hidden ./dist/ChatGPT-*.AppImage
CHATGPT_MENU_BAR=auto ./dist/ChatGPT-*.AppImage
```

Управляет меню Electron.

```bash
CHATGPT_QUIT_ON_CLOSE=1 ./dist/ChatGPT-*.AppImage
```

Закрытие главного окна завершает приложение вместо скрытия в tray.

## Структура проекта

```text
build.sh                         # основной автоматический build pipeline
build/                           # временная рабочая папка, удаляется после успешной сборки
dist/                            # готовые AppImage-артефакты
scripts/download/msixbundle.js    # скачивание свежего MSIXBundle
scripts/build-appimage.sh         # упаковка AppDir в AppImage
scripts/patch-asar.js             # патчи извлечённого app.asar
scripts/runtime/frame-fix-wrapper.js
                                 # runtime wrapper, внедряемый в app.asar
docs/notes/                       # технические заметки и исследования
.brain/claude-desktop-debian/     # reference-код, не активная сборка
```

## Что патчится

`scripts/patch-asar.js` делает минимальные Linux-патчи:

- Linux больше не падает на `Unsupported platform`;
- Windows native addon заменяется Linux stub-реализацией;
- macOS-only вызовы защищены Linux-условиями;
- tray icon получает PNG fallback;
- companion shortcut на Linux использует `Ctrl+Alt+Space`;
- внутрь `app.asar` добавляется Linux runtime entrypoint.

## Важные заметки

- Проект собирает только **AppImage**.
- `.deb` / `.rpm` / APT / DNF сейчас не поддерживаются.
- Прямые Microsoft download links временные, поэтому скрипт получает свежую ссылку при каждой сборке.
- Версия в имени скачанного `.msixbundle` и версия готового AppImage могут отличаться: Microsoft Store bundle имеет свою версию, а AppImage именуется по версии внутреннего x64 app-пакета из `ChatGPT_x64.msix`.
- Исследование GNOME/XWayland titlebar theming лежит здесь:

```text
docs/notes/gnome-xwayland-titlebar-theming.md
```
