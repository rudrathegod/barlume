#!/bin/sh
# Wraps `electron-builder` for mac targets. If the project lives under iCloud
# Drive (~/Documents, ~/Desktop with "Desktop & Documents" sync on), macOS
# stamps freshly-written .app bundles with sync-related extended attributes
# (com.apple.FinderInfo / fileprovider xattrs) that make codesign fail with
# "resource fork, Finder information, or similar detritus not allowed" —
# even ad-hoc signing. Building to a plain /tmp dir sidesteps that, then the
# already-signed result is copied into dist/ same as a normal build would.
set -e

ARGS="$*" # e.g. "--dir" or "--mac"
OUT="/tmp/doji-build-$$"
trap 'rm -rf "$OUT"' EXIT

npx electron-builder $ARGS --config.directories.output="$OUT"

rm -rf dist
mkdir -p dist
cp -R "$OUT"/. dist/
echo "Built into dist/ (via $OUT to avoid iCloud-synced-folder codesign issues)"
