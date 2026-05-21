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

icon_src="$staging_dir/assets/AppList.targetsize-256.png"
if [[ -f "$icon_src" ]]; then
  cp "$icon_src" "$appdir/chatgpt-desktop.png"
  cp "$icon_src" "$appdir/usr/share/icons/hicolor/256x256/apps/chatgpt-desktop.png"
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
StartupWMClass=ChatGPT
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
)

# Match claude-desktop-debian's window-decoration policy automatically:
# on Wayland with XWayland available, prefer X11 so the DE/WM draws real
# server-side titlebars. Fall back to native Wayland only when X11 is absent
# or unavailable (for example Niri).
if [[ -n "${WAYLAND_DISPLAY:-}" ]]; then
  desktop="${XDG_CURRENT_DESKTOP:-}"
  desktop="${desktop,,}"
  if [[ -n "${DISPLAY:-}" && -z "${NIRI_SOCKET:-}" && "$desktop" != *niri* ]]; then
    electron_flags+=(--ozone-platform=x11)
  else
    electron_flags+=(--enable-features=UseOzonePlatform,WaylandWindowDecorations)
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

register_protocol_handler() {
  if [[ -z "${APPIMAGE:-}" ]] || ! command -v xdg-mime >/dev/null 2>&1; then
    return 0
  fi

  local apps_dir desktop_file icon_dir icon_file
  apps_dir="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
  icon_dir="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/256x256/apps"
  desktop_file="$apps_dir/chatgpt-desktop-appimage.desktop"
  icon_file="$icon_dir/chatgpt-desktop.png"
  mkdir -p "$apps_dir" "$icon_dir"

  if [[ -f "$HERE/chatgpt-desktop.png" ]]; then
    cp "$HERE/chatgpt-desktop.png" "$icon_file" 2>/dev/null || true
  fi

  cat > "$desktop_file" <<EOF
[Desktop Entry]
Name=ChatGPT
Comment=ChatGPT Desktop for Linux
Exec=$APPIMAGE %u
Icon=chatgpt-desktop
Type=Application
Terminal=false
Categories=Network;
MimeType=x-scheme-handler/chatgpt;
StartupWMClass=ChatGPT
EOF

  chmod 644 "$desktop_file" || true
  xdg-mime default chatgpt-desktop-appimage.desktop x-scheme-handler/chatgpt >/dev/null 2>&1 || true
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$apps_dir" >/dev/null 2>&1 || true
  fi
}

register_protocol_handler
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
