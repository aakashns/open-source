#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build
archive="$PWD/build/LLMSpend.xcarchive"
options=()
if [[ -n "${DEVELOPMENT_TEAM:-}" ]]; then
    options+=("DEVELOPMENT_TEAM=$DEVELOPMENT_TEAM" -allowProvisioningUpdates)
else
    options+=("CODE_SIGN_STYLE=Manual" "CODE_SIGN_IDENTITY=-" "AD_HOC_CODE_SIGNING_ALLOWED=YES")
fi
xcodebuild -quiet -project LLMSpend.xcodeproj -scheme LLMSpend -configuration Release \
    -destination 'generic/platform=macOS' -archivePath "$archive" \
    -derivedDataPath "$PWD/build/Xcode" "${options[@]}" archive
app="$archive/Products/Applications/LLM Spend.app"
codesign --verify --strict "$app"
echo "$app"
