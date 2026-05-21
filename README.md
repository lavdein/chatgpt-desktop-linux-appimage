# ChatGPT Desktop for Linux

Экспериментальный репак официального Windows `OpenAI.ChatGPT-Desktop` MSIX под Linux по подходу `claude-desktop-debian`.

Проект не делает web-wrapper. Он берёт официальный `.Msixbundle`, извлекает `ChatGPT_x64.msix`, патчит `app/resources/app.asar` минимальными runtime-инъекциями и запускает его на Linux Electron той же major-версии.

## Текущий статус

- Источник: `../OpenAI.ChatGPT-Desktop_2026.514.421.0_neutral_~_2p2nqsd0c76g0.Msixbundle`
- Electron из приложения: `39.2.7`
- Основной entrypoint: `.vite/build/main.js`
- Патч: Linux fallback использует macOS-like platform adapter, чтобы обойти Windows native addon (`windowsaddon.node`).
- Сборка: AppImage по умолчанию, `.deb` опционально

Это первая рабочая попытка. Некоторые native desktop-фичи ожидаемо заглушены или работают ограниченно: Windows jump list, startup task, Windows update API, Windows app pairing native addon.

## Сборка

```bash
./build.sh --appimage --keep-build
```

Или с явным путём:

```bash
./build.sh --msix ../OpenAI.ChatGPT-Desktop_2026.514.421.0_neutral_~_2p2nqsd0c76g0.Msixbundle --appimage
```

Для `.deb`:

```bash
./build.sh --deb
```

Готовый пакет появится рядом с `build.sh`.

## Запуск AppImage

```bash
chmod +x ./ChatGPT-1.2026.133.0-x86_64.AppImage
./ChatGPT-1.2026.133.0-x86_64.AppImage
```

## Установка `.deb`, если собирался deb

```bash
sudo apt install ./chatgpt-desktop_1.2026.133.0_amd64.deb
```

## Что патчится

Скрипт `scripts/patch-asar.js` делает точечные изменения в bundled main-файле:

- `linux` больше не падает на `Unsupported platform`;
- Linux идёт через macOS-like adapter, который не требует `windowsaddon.node`;
- macOS-only `activate`, `setVibrancy`, `ioreg` и update URL защищены Linux-условиями;
- `package.json` внутри `app.asar` получает `desktopName`.
