#!/bin/bash
set -eu
cargo build --locked --release
app="${1:-dist/Naobi.app}"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "${CARGO_TARGET_DIR:-target}/release/naobi" "$app/Contents/MacOS/Naobi"
cp scripts/Info.plist "$app/Contents/"
cp scripts/Naobi.icns "$app/Contents/Resources/"
xattr -d com.apple.FinderInfo "$app" 2>/dev/null || true
codesign --force --sign - "$app"
