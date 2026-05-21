#!/usr/bin/env bash
set -euo pipefail

version="$1"
architecture="$2"
work_dir="$3"
staging_dir="$4"
package_name="$5"
description="$6"

appdir="$work_dir/AppDir"
appimage_arch='x86_64'
if [[ "$architecture" == 'arm64' || "$architecture" == 'aarch64' ]]; then
  appimage_arch='aarch64'
fi

rm -rf "$appdir"
mkdir -p \
  "$appdir/usr/lib/$package_name/node_modules/electron/dist/resources" \
  "$appdir/usr/bin" \
  "$appdir/usr/share/applications" \
  "$appdir/usr/share/icons/hicolor/256x256/apps"

cp -a "$staging_dir/node_modules" "$appdir/usr/lib/$package_name/"
cp "$staging_dir/app.asar" "$appdir/usr/lib/$package_name/node_modules/electron/dist/resources/app.asar"

if [[ -d "$staging_dir/assets" ]]; then
  cp -a "$staging_dir/assets" "$appdir/usr/lib/$package_name/node_modules/electron/assets"
  mkdir -p "$appdir/usr/lib/$package_name/node_modules/electron/dist/resources/assets"
  cp -a "$staging_dir/assets/." "$appdir/usr/lib/$package_name/node_modules/electron/dist/resources/assets/"
fi

icon_src=''
for candidate in \
  "$staging_dir/assets/AppList.targetsize-256.png" \
  "$staging_dir/assets/AppList.targetsize-256_altform-unplated.png" \
  "$staging_dir/assets/Square44x44Logo.targetsize-256.png" \
  "$staging_dir/assets/Square44x44Logo.targetsize-256_altform-unplated.png" \
  "$staging_dir/assets/StoreLogo.scale-400.png" \
  "$staging_dir/assets/AppList.targetsize-48.png"; do
  if [[ -f "$candidate" ]]; then
    icon_src="$candidate"
    break
  fi
done
if [[ -n "$icon_src" ]]; then
  cp "$icon_src" "$appdir/chatgpt-desktop.png"
  cp "$icon_src" "$appdir/usr/share/icons/hicolor/256x256/apps/chatgpt-desktop.png"
else
  echo 'Warning: no ChatGPT PNG icon found in staged assets' >&2
fi

cat > "$appdir/chatgpt-desktop.desktop" <<DESKTOP
[Desktop Entry]
Name=ChatGPT
Comment=$description
Exec=chatgpt-desktop %u
Icon=chatgpt-desktop
Type=Application
Terminal=false
Categories=Network;
MimeType=x-scheme-handler/chatgpt;
StartupWMClass=chatgpt-desktop
X-AppImage-Name=ChatGPT
X-AppImage-Version=$version
DESKTOP
cp "$appdir/chatgpt-desktop.desktop" "$appdir/usr/share/applications/chatgpt-desktop.desktop"

cat > "$appdir/usr/bin/chatgpt-desktop" <<'LAUNCHER'
#!/usr/bin/env bash
set -euo pipefail
HERE="$(dirname "$(readlink -f "${0}")")"
APPDIR_ROOT="$(readlink -f "$HERE/../..")"

export ELECTRON_IS_DEV=0
export ELECTRON_FORCE_IS_PACKAGED=true
export NODE_ENV=production

# Always use the system titlebar. Do not expose frameless/WCO modes.
export ELECTRON_USE_SYSTEM_TITLE_BAR=1

electron_flags=(
  --high-dpi-support=1
  --disable-features=CustomTitlebar
  --class=chatgpt-desktop
)

# Match claude-desktop-debian's stable default:
# on Wayland with XWayland available, prefer X11 so Mutter/DE draws the real
# server-side titlebar. Fall back to native Wayland only when X11/XWayland is
# unavailable (for example Niri or DISPLAY unset).
if [[ -n "${WAYLAND_DISPLAY:-}" ]]; then
  desktop="${XDG_CURRENT_DESKTOP:-}"
  desktop="${desktop,,}"
  if [[ -n "${DISPLAY:-}" && -z "${NIRI_SOCKET:-}" && "$desktop" != *niri* ]]; then
    electron_flags+=(--ozone-platform=x11)
  else
    electron_flags+=(--enable-features=UseOzonePlatform,WaylandWindowDecorations,GlobalShortcutsPortal)
    electron_flags+=(--ozone-platform=wayland)
    electron_flags+=(--enable-wayland-ime)
    electron_flags+=(--wayland-text-input-version=3)
    export GDK_BACKEND=wayland
  fi
fi

# Optional fallback for users hitting GPU-process/rendering issues.
if [[ "${CHATGPT_DISABLE_GPU:-}" == "1" ]]; then
  electron_flags+=(--disable-gpu --disable-software-rasterizer)
fi

if [[ -n "${CHATGPT_FORCE_DEVICE_SCALE_FACTOR:-}" ]]; then
  electron_flags+=(--force-device-scale-factor="${CHATGPT_FORCE_DEVICE_SCALE_FACTOR}")
fi

exec "$APPDIR_ROOT/usr/lib/chatgpt-desktop/node_modules/electron/dist/electron" "${electron_flags[@]}" "$APPDIR_ROOT/usr/lib/chatgpt-desktop/node_modules/electron/dist/resources/app.asar" "$@"
LAUNCHER
chmod +x "$appdir/usr/bin/chatgpt-desktop"

cat > "$appdir/AppRun" <<'APPRUN'
#!/usr/bin/env bash
set -euo pipefail
HERE="$(dirname "$(readlink -f "${0}")")"

quote_desktop_exec_arg() {
  local value="$1"
  if [[ "$value" =~ [[:space:]\"\`\$\\] ]]; then
    value="${value//\\/\\\\}"
    value="${value//\"/\\\"}"
    printf '"%s"' "$value"
  else
    printf '%s' "$value"
  fi
}

register_desktop_integration() {
  if [[ -z "${APPIMAGE:-}" ]]; then
    return 0
  fi

  local data_home apps_dir desktop_file icon_dir icon_file appimage_exec
  data_home="${XDG_DATA_HOME:-$HOME/.local/share}"
  apps_dir="$data_home/applications"
  icon_dir="$data_home/icons/hicolor/256x256/apps"
  desktop_file="$apps_dir/chatgpt-desktop.desktop"
  icon_file="$icon_dir/chatgpt-desktop.png"
  appimage_exec="$(quote_desktop_exec_arg "$APPIMAGE")"
  mkdir -p "$apps_dir" "$icon_dir"

  if [[ -f "$HERE/chatgpt-desktop.png" ]]; then
    cp "$HERE/chatgpt-desktop.png" "$icon_file" 2>/dev/null || true
  fi

  cat > "$desktop_file" <<EOF
[Desktop Entry]
Name=ChatGPT
Comment=ChatGPT Desktop for Linux
Exec=$appimage_exec %u
Icon=chatgpt-desktop
Type=Application
Terminal=false
Categories=Network;
MimeType=x-scheme-handler/chatgpt;
StartupWMClass=chatgpt-desktop
X-AppImage-Path=$APPIMAGE
EOF

  chmod 644 "$desktop_file" || true
  if command -v xdg-mime >/dev/null 2>&1; then
    xdg-mime default chatgpt-desktop.desktop x-scheme-handler/chatgpt >/dev/null 2>&1 || true
  fi
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$apps_dir" >/dev/null 2>&1 || true
  fi
  if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -q "$data_home/icons/hicolor" >/dev/null 2>&1 || true
  fi
}

# Opt-in one-shot XDG registration (desktop file + chatgpt:// protocol handler).
# Preferred flag: CHATGPT_CREATE_SHORTCUT=1
# Backward-compatible aliases:
#   CHATGPT_REGISTER_PROTOCOL_HANDLER=1
#   CHATGPT_ENABLE_DESKTOP_INTEGRATION=1
if [[ "${CHATGPT_CREATE_SHORTCUT:-0}" == "1" || "${CHATGPT_REGISTER_PROTOCOL_HANDLER:-0}" == "1" || "${CHATGPT_ENABLE_DESKTOP_INTEGRATION:-0}" == "1" ]]; then
  register_desktop_integration
fi
exec "$HERE/usr/bin/chatgpt-desktop" "$@"
APPRUN
chmod +x "$appdir/AppRun"
chmod +x "$appdir/usr/lib/$package_name/node_modules/electron/dist/electron" || true

appimagetool="$work_dir/appimagetool-${appimage_arch}.AppImage"
if [[ ! -f "$appimagetool" ]]; then
  url="https://github.com/AppImage/AppImageKit/releases/download/continuous/appimagetool-${appimage_arch}.AppImage"
  echo "Downloading appimagetool: $url"
  if command -v wget >/dev/null 2>&1; then
    wget -O "$appimagetool" "$url"
  else
    curl -L -o "$appimagetool" "$url"
  fi
fi
chmod +x "$appimagetool"

output="$work_dir/ChatGPT-${version}-${appimage_arch}.AppImage"
rm -f "$output"
ARCH="$appimage_arch" "$appimagetool" "$appdir" "$output"
chmod +x "$output"
