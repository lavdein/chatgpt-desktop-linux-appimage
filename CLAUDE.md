# ChatGPT Desktop Linux - Development Notes

## Project Overview

This repository repackages the official Windows `OpenAI.ChatGPT-Desktop` MSIX bundle as a Linux **AppImage**.

Active build output is AppImage only. Do not add `.deb`, `.rpm`, APT/DNF repository, or distro package-manager flows unless explicitly requested.

The build pipeline:

1. Creates temporary `build/` workspace.
2. Reuses a cached `cache/downloads/OpenAI.ChatGPT-Desktop_*.Msixbundle` when present, or resolves/downloads it unless `--msix` is provided.
3. Installs build-time npm dependencies into `build/node/`.
4. Extracts `ChatGPT_x64.msix` from the MSIX bundle.
5. Extracts `app/resources/app.asar`.
6. Applies Linux compatibility patches with `scripts/patch-asar.js`.
7. Injects runtime Electron hooks from `scripts/runtime/frame-fix-wrapper.js`.
8. Packages the patched app with Linux Electron into an AppImage via `scripts/build-appimage.sh`.
9. Moves the finished AppImage into `dist/`.
10. Deletes `build/` after success unless `--keep-build` is set.

## Important Paths

- `build.sh` — top-level AppImage build pipeline.
- `dist/` — finished AppImage artifacts.
- `scripts/download/msixbundle.js` — Microsoft Store/rg-adguard MSIXBundle resolver/downloader.
- `scripts/build-appimage.sh` — AppDir/AppImage packaging and launcher generation.
- `scripts/patch-asar.js` — patcher for extracted `app.asar` JavaScript.
- `scripts/runtime/frame-fix-wrapper.js` — Electron runtime wrapper copied into `app.asar`.
- `docs/notes/` — investigation notes and future ideas.
- `.brain/claude-desktop-debian/` — reference material only; not active build code.

## Build

```bash
./build.sh
```

Keep build artifacts for inspection:

```bash
./build.sh --keep-build
```

Without `--keep-build`, `build/` is deleted after a successful build. If a command fails before cleanup, `build/` remains for debugging.

By default, `build.sh` reuses `cache/downloads/OpenAI.ChatGPT-Desktop_*.Msixbundle` if present. If the cache is empty, it downloads the Store package through `store.rg-adguard.net/api/GetFiles` into `cache/downloads/`. Use a specific MSIX bundle to skip cache/network resolution:

```bash
./build.sh --msix /path/to/OpenAI.ChatGPT-Desktop_*.Msixbundle
```

Use `./build.sh --refresh-download` to ignore the cached MSIXBundle and download again. If the rg-adguard endpoint returns a Cloudflare challenge, the downloader must fail with a clear error rather than silently using stale artifacts during refresh.

## Coding Guidelines

### Shell

- Use Bash with `set -euo pipefail` for build scripts.
- Use `[[ ... ]]` for conditionals.
- Quote expansions unless there is a deliberate reason not to.
- Keep scripts AppImage-focused; avoid dead package-manager branches.

### JavaScript patching

The upstream app is minified and changes between releases. In `scripts/patch-asar.js`:

- Prefer stable string/structural anchors over minified variable names.
- When minified names are unavoidable, extract them dynamically before patching.
- Make patches idempotent or fail loudly with a clear message.
- Keep runtime hooks in `scripts/runtime/`, not inline in the patcher.

### Runtime wrapper

`scripts/runtime/frame-fix-wrapper.js` patches Electron at runtime. Keep changes minimal and Linux-specific where possible.

Current important behavior:

- Use Electron 43's native rounded Linux CSD surface for the frameless main window.
- Preserve upstream custom titlebar/drag regions and frameless popup/quick-entry behavior.
- Draw a thin in-app border overlay matching Electron's native 8px surface radius without changing layout or resize hit areas.
- Add GNOME-style minimize, maximize/restore, and close controls to the main titlebar.
- Prefer native Wayland in Wayland sessions and native X11 in X11 sessions.
- Companion can be triggered externally via `--chatgpt-companion` (used for DE-native global hotkeys when Electron `globalShortcut` is focus-bound on Wayland compositors).
- AppImage desktop/protocol integration is opt-in at runtime via `CHATGPT_CREATE_SHORTCUT=1` (disabled by default; legacy aliases `CHATGPT_REGISTER_PROTOCOL_HANDLER=1` and `CHATGPT_ENABLE_DESKTOP_INTEGRATION=1` remain supported).

User-facing runtime env vars currently supported:

- `CHATGPT_CREATE_SHORTCUT=1` — one-shot create/update desktop entry + `chatgpt://` handler.
- `CHATGPT_DISABLE_GPU=1` — disable GPU acceleration fallback.
- `CHATGPT_FORCE_DEVICE_SCALE_FACTOR=<number>` — force Chromium scale factor.
- `CHATGPT_MENU_BAR=auto|visible|hidden` — Linux menu bar behavior.
- `CHATGPT_CLOSE_TO_TRAY=1` — keep app running in tray after window close.

## Notes / Learnings

- GNOME XWayland titlebar theming investigation: `docs/notes/gnome-xwayland-titlebar-theming.md`.

When discovering non-obvious behavior, add a concise note under `docs/notes/`.

## Validation

Before handing off code changes, run the most relevant checks:

```bash
bash -n build.sh
bash -n scripts/build-appimage.sh
node --check scripts/download/msixbundle.js
node --check scripts/patch-asar.js
node --check scripts/runtime/frame-fix-wrapper.js
npm run build -- --help
```

For build-affecting changes, run:

```bash
./build.sh
```

Do not claim a build/test passed unless it was actually run.
