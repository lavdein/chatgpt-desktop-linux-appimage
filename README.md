> [!WARNING]
> Этот репозиторий и весь код в нём **полностью написаны ИИ-агентом** (Claude Code) без ручной правки логики.
> Автор не является разработчиком OpenAI, не несёт ответственности за работу, безопасность, потерю данных
> или любые другие последствия использования этого софта. Используете на свой страх и риск.

<p align="center">
  <img src="docs/assets/chatgpt-icon.png" width="128" height="128" alt="ChatGPT">
</p>

<h1 align="center">ChatGPT Desktop для Linux</h1>

<p align="center">
  <img alt="Unofficial" src="https://img.shields.io/badge/unofficial-yes-critical">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Linux-blue">
  <img alt="Format" src="https://img.shields.io/badge/format-AppImage-orange">
  <img alt="Made with AI" src="https://img.shields.io/badge/made%20with-AI-8A2BE2">
</p>

Неофициальный порт официального Windows-приложения **ChatGPT Desktop** в Linux **AppImage**.

## Чем это отличается от обычных "обёрток"

| | Этот AppImage | Типичная неофициальная обёртка |
|---|---|---|
| Источник | Настоящий `.msixbundle` OpenAI из Microsoft Store | WebView вокруг сайта chatgpt.com |
| Что внутри | Оригинальный `app.asar` приложения, точечно пропатченный под Linux | Код написан с нуля поверх браузерного движка |
| Функциональность | Как в Windows-версии: deep link `chatgpt://`, companion-окно, авторизация | Ограничена тем, что доступно на сайте |

## Быстрый старт

Зависимости: `7z`, `node`, `npm`, `wget` или `curl`.

```bash
# Fedora
sudo dnf install p7zip p7zip-plugins nodejs npm wget curl

# Debian / Ubuntu
sudo apt install p7zip-full nodejs npm wget curl
```

Сборка и запуск:

```bash
./build.sh
chmod +x ./dist/ChatGPT-*.AppImage
./dist/ChatGPT-*.AppImage
```

## Команды

| Задача | Команда |
|---|---|
| Обычная сборка | `./build.sh` |
| Сохранить `build/` после сборки | `./build.sh --keep-build` |
| Игнорировать кэш и скачать заново | `./build.sh --refresh-download` |
| Сборка из локального `.Msixbundle` | `./build.sh --msix /path/to/OpenAI.ChatGPT-Desktop_*.Msixbundle` |

## Опционально

Создать ярлык в меню и привязку `chatgpt://` (по умолчанию выключено):

```bash
CHATGPT_CREATE_SHORTCUT=1 ./dist/ChatGPT-*.AppImage
```

Открыть companion-окно (можно повесить на хоткей в настройках DE):

```bash
./dist/ChatGPT-*.AppImage --chatgpt-companion
```

## Если что-то не работает

- `chatgpt://` не открывается из браузера — выполните разовую регистрацию ярлыка (см. выше).
- `./build.sh` пишет `Missing required command` — установите недостающую утилиту.
- `store.rg-adguard.net` вернул Cloudflare challenge — повторите позже или соберите через `--msix`.

---

Для разработчиков: `CLAUDE.md`.
