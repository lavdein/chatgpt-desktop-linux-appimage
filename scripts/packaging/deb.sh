#!/usr/bin/env bash
set -euo pipefail

version="$1"
architecture="$2"
work_dir="$3"
staging_dir="$4"
package_name="$5"
maintainer="$6"
description="$7"

package_root="$work_dir/package-deb"
install_dir="$package_root/usr"
resources_dir="$install_dir/lib/$package_name/node_modules/electron/dist/resources"
electron_root="$install_dir/lib/$package_name/node_modules/electron"

rm -rf "$package_root"
mkdir -p "$package_root/DEBIAN" "$resources_dir" "$electron_root" "$install_dir/bin" "$install_dir/share/applications"

cp -a "$staging_dir/node_modules" "$install_dir/lib/$package_name/"
cp "$staging_dir/app.asar" "$resources_dir/app.asar"
if [[ -d "$staging_dir/assets" ]]; then
  cp -a "$staging_dir/assets" "$electron_root/assets"
  mkdir -p "$resources_dir/assets"
  cp -a "$staging_dir/assets/." "$resources_dir/assets/"
fi

for size in 16 24 32 48 64 128 256; do
  icon_src="$staging_dir/assets/AppList.targetsize-${size}.png"
  if [[ ! -f "$icon_src" && "$size" == 128 ]]; then
    icon_src="$staging_dir/assets/AppList.targetsize-128.png"
  fi
  if [[ ! -f "$icon_src" ]]; then
    icon_src="$staging_dir/assets/AppList.targetsize-256.png"
  fi
  if [[ -f "$icon_src" ]]; then
    install -Dm 644 "$icon_src" "$install_dir/share/icons/hicolor/${size}x${size}/apps/chatgpt-desktop.png"
  fi
done

cat > "$install_dir/share/applications/chatgpt-desktop.desktop" <<'DESKTOP'
[Desktop Entry]
Name=ChatGPT
Comment=ChatGPT Desktop Application
Exec=/usr/bin/chatgpt-desktop %u
Icon=chatgpt-desktop
Type=Application
Terminal=false
Categories=Network;Office;Utility;
MimeType=x-scheme-handler/chatgpt;
StartupWMClass=ChatGPT
DESKTOP

cat > "$install_dir/bin/chatgpt-desktop" <<EOF
#!/usr/bin/env bash
set -euo pipefail
export ELECTRON_IS_DEV=0
export ELECTRON_FORCE_IS_PACKAGED=true
export ELECTRON_USE_SYSTEM_TITLE_BAR=1
export NODE_ENV=production
electron_flags=(
  --high-dpi-support=1
  --disable-features=CustomTitlebar
)
if [[ -n "\${WAYLAND_DISPLAY:-}" ]]; then
  desktop="\${XDG_CURRENT_DESKTOP:-}"
  desktop="\${desktop,,}"
  if [[ -n "\${DISPLAY:-}" && -z "\${NIRI_SOCKET:-}" && "\$desktop" != *niri* ]]; then
    electron_flags+=(--ozone-platform=x11)
  else
    electron_flags+=(--enable-features=UseOzonePlatform,WaylandWindowDecorations)
    electron_flags+=(--ozone-platform=wayland)
    electron_flags+=(--enable-wayland-ime)
    electron_flags+=(--wayland-text-input-version=3)
    export GDK_BACKEND=wayland
  fi
fi
exec /usr/lib/$package_name/node_modules/electron/dist/electron "\${electron_flags[@]}" /usr/lib/$package_name/node_modules/electron/dist/resources/app.asar "\$@"
EOF
chmod +x "$install_dir/bin/chatgpt-desktop"

cat > "$package_root/DEBIAN/control" <<EOF
Package: $package_name
Version: $version
Section: utils
Priority: optional
Architecture: $architecture
Maintainer: $maintainer
Description: $description
 Unofficial Linux repack of the ChatGPT Desktop Electron application.
EOF

cat > "$package_root/DEBIAN/postinst" <<EOF
#!/bin/sh
set -e
update-desktop-database /usr/share/applications >/dev/null 2>&1 || true
if [ -f /usr/lib/$package_name/node_modules/electron/dist/chrome-sandbox ]; then
  chown root:root /usr/lib/$package_name/node_modules/electron/dist/chrome-sandbox || true
  chmod 4755 /usr/lib/$package_name/node_modules/electron/dist/chrome-sandbox || true
fi
EOF
chmod 755 "$package_root/DEBIAN/postinst"

cat > "$package_root/DEBIAN/postrm" <<'EOF'
#!/bin/sh
set -e
update-desktop-database /usr/share/applications >/dev/null 2>&1 || true
EOF
chmod 755 "$package_root/DEBIAN/postrm"

find "$package_root" -type d -exec chmod 755 {} +
find "$package_root" -type f -not -path '*/DEBIAN/*' -exec chmod 644 {} +
chmod 755 "$install_dir/bin/chatgpt-desktop"
chmod -R 755 "$install_dir/lib/$package_name/node_modules/electron/dist" || true

dpkg-deb --build "$package_root" "$work_dir/${package_name}_${version}_${architecture}.deb"
