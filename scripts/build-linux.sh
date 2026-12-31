#!/usr/bin/env bash
set -euo pipefail

# Build the Linux desktop app: build/backend (the NAM sidecar, converter, Floor tools and the app's own Python runtime),
# the React renderer and electron-builder's AppImage + .deb installers in dist. Run on the Linux architecture the app is
# for.
#
#   bash scripts/build-linux.sh                       # the host's architecture
#   HX_UNBOUND_ARCH=arm64 bash scripts/build-linux.sh # an explicit one
#   HX_UNBOUND_SKIP_BACKEND=1 bash scripts/build-linux.sh  # reuse an existing build/backend bundle

HERE="$(cd "$(dirname "$0")" && pwd -P)"
REPO="$(cd "$HERE/.." && pwd -P)"

if [ "$(uname -s)" != "Linux" ]; then
  echo "build-linux.sh must run on Linux." >&2
  exit 1
fi

ARCH="${HX_UNBOUND_ARCH:-$(uname -m)}"
case "$ARCH" in
  arm64|aarch64) ARCH="arm64" ;;
  x86_64|amd64) ARCH="x64" ;;
  *) echo "Unsupported architecture: $ARCH" >&2; exit 1 ;;
esac

if [ "${HX_UNBOUND_SKIP_BACKEND:-0}" != "1" ]; then
  # Bundle the NAM sidecar, the Floor tools and the app's own Linux Python runtime. --skip-runtime is still
  # available as an explicit bundler option.
  python3 "$HERE/bundle-backend.py" --arch "$ARCH" "$@"
fi

cd "$REPO"
if [ ! -d node_modules ]; then
  npm install
fi
npm run build
# The usb package ships a Linux N-API prebuild; do not rebuild it with node-gyp on this platform.
npx electron-builder --config "$REPO/config/electron-builder.config.cjs" --linux AppImage deb --"$ARCH" --config.npmRebuild=false --publish never
