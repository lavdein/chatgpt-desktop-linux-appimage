# Upstream rename to "ChatGPT Classic" (2026-07)

Context: the `OpenAI.ChatGPT-Desktop` MSIXBundle (observed with bundle version
`2026.709.1617.0`, app version `1.2026.190.0`) changed internal naming.

## Findings

- The per-architecture payload inside the bundle is no longer named
  `ChatGPT_x64.msix` / `ChatGPT_arm64.msix`. It is now
  `ChatGPT%20Classic_x64.msix` / `ChatGPT%20Classic_arm64.msix` (the literal
  zip entry name is percent-encoded with `%20`, not a real space).
  `build.sh` now discovers the x64 entry name dynamically via
  `7z l -slt | grep -i '_x64\.msix$'` instead of hardcoding it.
- `getUserDataFolder()` in the main chunk now aliases the app display name
  back to `"ChatGPT"` when building the Windows Roaming folder path:
  `Ze.getName().replace("ChatGPT Classic", "ChatGPT")`. This keeps user data
  compatible with a presumably separate, non-Classic "ChatGPT" desktop app
  that OpenAI is shipping in parallel. `scripts/patch-asar.js`'s "linux
  userData path" patch anchor was updated to include this `.replace(...)`
  call.
- The minified `path.join` default-import alias (previously hardcoded as
  `Tg` in the patcher) changed to `qu` in this build. It's now extracted
  dynamically (`N.pathJoin`) the same way `N.app` and `N.os` are, instead of
  being assumed stable.

## Implication

Watch for a distinct, non-Classic "ChatGPT" Windows Store app/MSIX appearing
alongside this one — the userData-folder aliasing suggests OpenAI intends
both to share the same profile directory on Windows.
