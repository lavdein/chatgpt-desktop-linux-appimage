#!/usr/bin/env bash
set -euo pipefail

PACKAGE_NAME='chatgpt-desktop'
DESCRIPTION='ChatGPT Desktop for Linux'
DEFAULT_MSIX='OpenAI.ChatGPT-Desktop_2026.514.421.0_neutral_~_2p2nqsd0c76g0.Msixbundle'

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$script_dir"

msixbundle_path="$DEFAULT_MSIX"
keep_build='false'

usage() {
  cat <<'USAGE'
Usage: ./build.sh [--msix PATH] [--keep-build]

Repackage the official ChatGPT Desktop MSIX bundle as a Linux AppImage.

Options:
  --msix PATH   Path to OpenAI.ChatGPT-Desktop *.Msixbundle
  --keep-build  Keep build/ directory for inspection
  -h, --help    Show this help
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --msix)
      msixbundle_path="$2"
      shift
      ;;
    --appimage)
      # Kept as a no-op for compatibility. AppImage is the only output.
      ;;
    --keep-build)
      keep_build='true'
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
  shift
done

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing required command: $1" >&2
    exit 1
  fi
}

require_command 7z
require_command node
require_command npm
if [[ ! -f "$msixbundle_path" ]]; then
  echo "MSIX bundle not found: $msixbundle_path" >&2
  exit 1
fi

if [[ ! -d node_modules/electron || ! -d node_modules/@electron/asar ]]; then
  npm install
fi

architecture='amd64'
work_dir="$script_dir/build"
staging_dir="$work_dir/staging"
extract_dir="$work_dir/extract"
asar_dir="$work_dir/app.asar.contents"
rm -rf "$work_dir"
mkdir -p "$staging_dir" "$extract_dir"

echo '==> Extracting MSIX bundle'
7z x -y "$msixbundle_path" -o"$extract_dir/bundle" ChatGPT_x64.msix >/dev/null

if [[ ! -f "$extract_dir/bundle/ChatGPT_x64.msix" ]]; then
  echo 'ChatGPT_x64.msix not found in bundle' >&2
  exit 1
fi

echo '==> Extracting x64 MSIX payload'
7z x -y "$extract_dir/bundle/ChatGPT_x64.msix" -o"$extract_dir/msix" >/dev/null

manifest="$extract_dir/msix/AppxManifest.xml"
version=$(sed -n 's/.*<Identity[^>]* Version="\([^"]*\)".*/\1/p' "$manifest" | head -n 1)
if [[ -z "$version" ]]; then
  version='1.0.0'
fi
echo "Detected package version: $version"

if [[ ! -f "$extract_dir/msix/app/resources/app.asar" ]]; then
  echo 'app/resources/app.asar not found in MSIX payload' >&2
  exit 1
fi

echo '==> Extracting app.asar'
node_modules/.bin/asar extract "$extract_dir/msix/app/resources/app.asar" "$asar_dir"

echo '==> Applying Linux runtime injections'
node scripts/patch-asar.js "$asar_dir"

echo '==> Repacking app.asar'
node_modules/.bin/asar pack "$asar_dir" "$staging_dir/app.asar"

echo '==> Staging Electron Linux runtime'
mkdir -p "$staging_dir/node_modules"
cp -a node_modules/electron "$staging_dir/node_modules/"
chmod +x "$staging_dir/node_modules/electron/dist/electron" || true

if [[ -d "$extract_dir/msix/assets" ]]; then
  cp -a "$extract_dir/msix/assets" "$staging_dir/assets"
  # The Linux fallback uses the macOS tray asset name. Reuse the Windows app icon
  # so the tray path resolves without changing bundled app logic.
  cp "$extract_dir/msix/assets/AppList.targetsize-32.png" "$staging_dir/assets/TrayTemplate.png" 2>/dev/null || true
fi

echo '==> Building AppImage'
chmod +x scripts/build-appimage.sh
scripts/build-appimage.sh \
  "$version" \
  "$architecture" \
  "$work_dir" \
  "$staging_dir" \
  "$PACKAGE_NAME" \
  "$DESCRIPTION"
output="$script_dir/ChatGPT-${version}-x86_64.AppImage"
mv "$work_dir/ChatGPT-${version}-x86_64.AppImage" "$output"
echo "Created: $output"

if [[ "$keep_build" != 'true' ]]; then
  rm -rf "$work_dir"
fi
