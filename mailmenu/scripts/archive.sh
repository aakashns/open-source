#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../app"
archive="$PWD/build/MailMenu.xcarchive"
xcodebuild -quiet -project MailMenu.xcodeproj -scheme MailMenu -configuration Release \
    -destination 'generic/platform=macOS' -archivePath "$archive" \
    -derivedDataPath "$PWD/build/Xcode" -allowProvisioningUpdates archive
app="$archive/Products/Applications/MailMenu.app"
codesign --verify --strict "$app"
client=$(plutil -extract GoogleClientID raw "$app/Contents/Info.plist")
[[ "$client" =~ ^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$ ]] || {
    echo 'Set GOOGLE_CLIENT_ID in Config/Local.xcconfig before distribution.' >&2
    exit 1
}
plutil -extract ApplicationProperties.Team raw "$archive/Info.plist" >/dev/null
echo "$archive"
