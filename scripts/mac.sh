#!/bin/bash
set -eu
cargo build --locked --release
app="${1:-dist/Luma.app}"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "${CARGO_TARGET_DIR:-target}/release/luma" "$app/Contents/MacOS/Luma"
cp scripts/Info.plist "$app/Contents/"
cp scripts/Luma.icns "$app/Contents/Resources/"
xattr -d com.apple.FinderInfo "$app" 2>/dev/null || true
codesign --force --sign - "$app"
