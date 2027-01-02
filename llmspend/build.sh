#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
swift build -c release
app="build/LLM Spend.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" build/LLMSpend.iconset
swift Scripts/Icon.swift build/LLMSpend.iconset
iconutil -c icns build/LLMSpend.iconset -o "$app/Contents/Resources/LLMSpend.icns"
cp "$(swift build -c release --show-bin-path)/LLMSpend" "$app/Contents/MacOS/"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>LLM Spend</string>
<key>CFBundleExecutable</key><string>LLMSpend</string>
<key>CFBundleIdentifier</key><string>sh.aak.llmspend</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$(cat VERSION)</string>
<key>CFBundleIconFile</key><string>LLMSpend</string>
<key>CFBundleVersion</key><string>2</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
codesign --force --sign - "$app"
