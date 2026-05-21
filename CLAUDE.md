# ChatGPT Desktop Linux - Development Notes

## Project Overview

This repository repackages the official Windows `OpenAI.ChatGPT-Desktop` MSIX bundle as a Linux **AppImage**.

Active build output is AppImage only. Do not add `.deb`, `.rpm`, APT/DNF repository, or distro package-manager flows unless explicitly requested.

The build pipeline:

1. Creates temporary `build/` workspace.
2. Resolves/downloads the latest `OpenAI.ChatGPT-Desktop_*.Msixbundle` unless `--msix` is provided.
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

By default, `build.sh` downloads the latest Store package through `store.rg-adguard.net/api/GetFiles` into `build/downloads/`. Use a specific MSIX bundle to skip network resolution:

```bash
./build.sh --msix /path/to/OpenAI.ChatGPT-Desktop_*.Msixbundle
```

If the rg-adguard endpoint returns a Cloudflare challenge, the downloader must fail with a clear error rather than silently using stale artifacts.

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

- Force system titlebar for main windows.
- Remove upstream frameless/WCO titlebar options from the main window.
- Preserve frameless popup/quick-entry behavior.
- Prefer XWayland on GNOME Wayland when `DISPLAY` is available so Mutter/DE draws the real system titlebar.
- Fall back to native Wayland only when X11/XWayland is unavailable.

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
