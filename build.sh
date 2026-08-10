#!/usr/bin/env bash
set -euo pipefail

PACKAGE_NAME='chatgpt-desktop'
DESCRIPTION='ChatGPT Desktop for Linux'
DEFAULT_STORE_URL='https://apps.microsoft.com/detail/9nt1r1c2hh7j'
DEFAULT_STORE_RING='Retail'
DEFAULT_STORE_LANG='en'

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$script_dir"

msixbundle_path=''
store_url="$DEFAULT_STORE_URL"
store_product_id=''
store_ring="$DEFAULT_STORE_RING"
store_lang="$DEFAULT_STORE_LANG"
keep_build='false'
refresh_download='false'

usage() {
  cat <<'USAGE'
Usage: ./build.sh [options]

Download the official ChatGPT Desktop MSIX bundle and repackage it as a Linux AppImage.

Options:
  --msix PATH       Use an already downloaded OpenAI.ChatGPT-Desktop *.Msixbundle
  --store-url URL   Microsoft Store URL to resolve when --msix is not provided
  --product-id ID   Microsoft Store ProductId to resolve when --msix is not provided
  --ring RING       Microsoft Store ring: Retail, RP, WIS, WIF (default: Retail)
  --lang LANG       Store language passed to rg-adguard (default: en)
  --keep-build      Keep build/ directory for inspection
  --refresh-download Ignore cached MSIXBundle and download from Store again
  -h, --help        Show this help
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --msix)
      msixbundle_path="$2"
      shift
      ;;
    --store-url)
      store_url="$2"
      shift
      ;;
    --product-id)
      store_product_id="$2"
      shift
      ;;
    --ring)
      store_ring="$2"
      shift
      ;;
    --lang)
      store_lang="$2"
      shift
      ;;
    --appimage)
      # Kept as a no-op for compatibility. AppImage is the only output.
      ;;
    --keep-build)
      keep_build='true'
      ;;
    --refresh-download)
      refresh_download='true'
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

require_any_command() {
  for cmd in "$@"; do
    if command -v "$cmd" >/dev/null 2>&1; then
      return 0
    fi
  done
  echo "Missing required command: one of [$*]" >&2
  exit 1
}

require_command 7z
require_command node
require_command npm
require_any_command wget curl

architecture='amd64'
work_dir="$script_dir/build"
dist_dir="$script_dir/dist"
cache_dir="$script_dir/cache"
download_dir="$cache_dir/downloads"
node_dir="$work_dir/node"
staging_dir="$work_dir/staging"
extract_dir="$work_dir/extract"
asar_dir="$work_dir/app.asar.contents"
rm -rf "$work_dir"
mkdir -p "$download_dir" "$node_dir" "$staging_dir" "$extract_dir"

if [[ -z "$msixbundle_path" && "$refresh_download" != 'true' ]]; then
  shopt -s nullglob
  cached_bundles=("$download_dir"/OpenAI.ChatGPT-Desktop_*.msixbundle "$download_dir"/OpenAI.ChatGPT-Desktop_*.Msixbundle)
  shopt -u nullglob
  if [[ ${#cached_bundles[@]} -gt 0 ]]; then
    msixbundle_path=$(printf '%s\n' "${cached_bundles[@]}" | sort -V | tail -n 1)
    echo "==> Using cached MSIX bundle: $msixbundle_path"
  fi
fi

if [[ -z "$msixbundle_path" ]]; then
  download_args=(
    --output-dir "$download_dir"
    --ring "$store_ring"
    --lang "$store_lang"
  )
  if [[ -n "$store_product_id" ]]; then
    download_args+=(--product-id "$store_product_id")
  else
    download_args+=(--store-url "$store_url")
  fi
  msixbundle_path=$(node scripts/download/msixbundle.js "${download_args[@]}")
fi

if [[ ! -f "$msixbundle_path" ]]; then
  echo "MSIX bundle not found: $msixbundle_path" >&2
  exit 1
fi

echo '==> Installing build-time Node dependencies'
cp package.json package-lock.json "$node_dir/"
npm ci --prefix "$node_dir" --omit=dev

# Electron 43 replaced the package postinstall hook with an explicit installer
# binary. Download and unpack the platform runtime before staging the AppImage.
"$node_dir/node_modules/.bin/install-electron"
if [[ ! -x "$node_dir/node_modules/electron/dist/electron" ]]; then
  echo 'Electron runtime installer did not produce dist/electron' >&2
  exit 1
fi

echo '==> Extracting MSIX bundle'
x64_msix_entry=$(7z l -slt "$msixbundle_path" | sed -n 's/^Path = //p' | grep -i '_x64\.msix$' | head -n 1)
if [[ -z "$x64_msix_entry" ]]; then
  echo 'No *_x64.msix payload found in bundle' >&2
  exit 1
fi

7z x -y "$msixbundle_path" -o"$extract_dir/bundle" "$x64_msix_entry" AppxManifest.xml >/dev/null

x64_msix_path="$extract_dir/bundle/$x64_msix_entry"
if [[ ! -f "$x64_msix_path" ]]; then
  echo "$x64_msix_entry not found in bundle" >&2
  exit 1
fi

bundle_filename=$(basename "$msixbundle_path")
bundle_version=$(printf '%s\n' "$bundle_filename" | sed -n 's/.*_\([0-9][0-9.]*\)_neutral_.*/\1/p' | head -n 1)
if [[ -z "$bundle_version" ]]; then
  bundle_version='unknown'
fi

echo '==> Extracting x64 MSIX payload'
7z x -y "$x64_msix_path" -o"$extract_dir/msix" >/dev/null

manifest="$extract_dir/msix/AppxManifest.xml"
version=$(sed -n 's/.*<Identity[^>]* Version="\([^"]*\)".*/\1/p' "$manifest" | head -n 1)
if [[ -z "$version" ]]; then
  version='1.0.0'
fi
echo "Detected bundle version: $bundle_version"
echo "Detected x64 app version: $version"

if [[ ! -f "$extract_dir/msix/app/resources/app.asar" ]]; then
  echo 'app/resources/app.asar not found in MSIX payload' >&2
  exit 1
fi

echo '==> Extracting app.asar'
"$node_dir/node_modules/.bin/asar" extract "$extract_dir/msix/app/resources/app.asar" "$asar_dir"

echo '==> Applying Linux runtime injections'
node scripts/patch-asar.js "$asar_dir"

echo '==> Repacking app.asar'
"$node_dir/node_modules/.bin/asar" pack "$asar_dir" "$staging_dir/app.asar"

echo '==> Staging Electron Linux runtime'
mkdir -p "$staging_dir/node_modules"
cp -a "$node_dir/node_modules/electron" "$staging_dir/node_modules/"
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
mkdir -p "$dist_dir"
output="$dist_dir/ChatGPT-${version}-x86_64.AppImage"
mv "$work_dir/ChatGPT-${version}-x86_64.AppImage" "$output"
echo "Created: $output"

if [[ "$keep_build" != 'true' ]]; then
  rm -rf "$work_dir"
else
  echo "Kept build directory: $work_dir"
fi
