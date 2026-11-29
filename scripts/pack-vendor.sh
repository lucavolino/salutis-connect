#!/bin/sh
# Builds the packages a receiving app needs and packs them as tarballs into DEST,
# e.g. the vendor folder of Salutis Desktop, until they are published on npm.
#   scripts/pack-vendor.sh ../salutis/vendor/salutis-connect
set -eu
DEST="$(cd "${1:?destination folder}" && pwd)"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
npx tsc -b --force
rm -f "$DEST"/salutis-connect-*.tgz
for p in packages/core packages/native-bridge packages/inbox connectors/local-folders; do
  cp LICENSE "$p/LICENSE"
  (cd "$p" && pnpm pack --pack-destination "$DEST" >/dev/null)
  rm "$p/LICENSE"
done
git rev-parse --short HEAD > "$DEST/SOURCE_COMMIT"
ls -1 "$DEST"
