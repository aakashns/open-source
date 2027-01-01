# MailMenu

Check unread Gmail and the next 24 hours of Google Calendar from your Mac’s menu bar. Connect multiple accounts, preview a message, or join a meeting directly from the panel.

Website: [mailmenu.aak.sh](https://mailmenu.aak.sh/)

![MailMenu showing unread mail and upcoming events for two accounts](docs/screenshot.jpg)

## Features

- Unread count in the menu bar, across multiple Google accounts
- Unread or all inbox mail, with collapsible accounts
- Text preview of email on hover, click to open in browser
- Buttons to archive, unsubscribe, or block and report spam
- Lists upcoming calendar events in the next 24 hours
- Join video calls (Meet, Zoom, etc.) with one click
- Optional Open at Login and automatic refresh every 2 minutes
- Stores Google refresh tokens in the macOS Keychain

Choose **Explore sample inbox** before signing in to try the panel with fictional data. **Exit Demo** returns to sign-in. The gear menu contains Open at Login, support and the [privacy policy](https://mailmenu.aak.sh/privacy/).

## Building from source

### Prerequisites

- macOS 14+ and Xcode 26+.
- Your own Google OAuth client for source builds.

  1. Go to the [Google Cloud console](https://console.cloud.google.com/) and create a project (e.g. "MailMenu").
  2. Enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) and the [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com) for the project.
  3. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview) and click **Get started**:
     - App name: `MailMenu`, plus your email as the support email.
     - Audience: **External**.
  4. Under **Audience → Test users**, add the Google account(s) you want to sign in with.
  5. Under **Data Access**, add the scopes `https://www.googleapis.com/auth/gmail.modify`, `https://www.googleapis.com/auth/gmail.settings.basic` and `https://www.googleapis.com/auth/calendar.events.readonly`.
  6. Under **Clients**, click **Create client**:
     - Application type: **iOS** (Google uses iOS clients for macOS apps; they need no client secret)
     - Bundle ID: `app.mailmenu.MailMenu`
  7. Copy the client ID (it looks like `1234567890-abc…xyz.apps.googleusercontent.com`).

## Install

1. Clone the repository:

   ```sh
   git clone https://github.com/aakashns/open-source.git
   cd open-source/mailmenu
   ```

2. Create `app/Config/Local.xcconfig` and set `GOOGLE_CLIENT_ID` to your client ID:

   ```sh
   cp app/Config/Local.xcconfig.example app/Config/Local.xcconfig
   # edit app/Config/Local.xcconfig and set GOOGLE_CLIENT_ID
   ```

3. Build and install:

   ```sh
   scripts/install.sh
   ```

   This builds a release copy, installs it to `/Applications/MailMenu.app` and launches it. An envelope icon appears in the menu bar. Click it, then click **Continue with Google**.

4. To start automatically, choose **Open at Login** in the gear menu.

To update, pull the latest changes and run `scripts/install.sh` again. It quits the running copy before replacing it. To uninstall, quit MailMenu and delete `/Applications/MailMenu.app`. Before uninstalling, sign out of each account and optionally [revoke Google access](https://myaccount.google.com/connections). The Store build uses the app’s private Data Protection Keychain and requires signing in separately from ad hoc builds.

To install somewhere else, set `INSTALL_DIR`, e.g. `INSTALL_DIR=~/Applications scripts/install.sh`.

## Repository layout

```
app/        macOS app (SwiftUI, Xcode project)
  Config/   build settings, Info.plist, entitlements
  MailMenu/ Swift sources (Demo/ has the fake data and server for demo mode)
scripts/    install and demo scripts
site/       mailmenu.aak.sh (Caddyfile, and public/ for the static files)
```

## Development setup

Complete the [prerequisites](#prerequisites), clone the repository and create `app/Config/Local.xcconfig` as described in [Install](#install). Then open the project in Xcode:

```sh
open app/MailMenu.xcodeproj
```

Press **⌘R** in Xcode. An envelope icon appears in the menu bar (there's no Dock icon). Click it, then click **Continue with Google**.

To build and run from the terminal instead, run this from the `mailmenu/` folder:

```sh
xcodebuild -project app/MailMenu.xcodeproj -scheme MailMenu -configuration Debug -derivedDataPath app/build -quiet \
  && { pkill -x MailMenu; open app/build/Build/Products/Debug/MailMenu.app; }
```

The command quits any running copy of the app before opening the new build. If the build fails, the old copy keeps running.

If you've also installed MailMenu with `scripts/install.sh`, quit the installed copy while developing, or you'll see two menu bar icons.

### Demo mode

To work on the app without your real mail, run it in demo mode:

```sh
scripts/demo.sh
```

It shows made-up accounts, mail and events, served by a fake Google server inside the app (`app/MailMenu/Demo/`). The real Gmail and Calendar code runs as usual, but nothing goes over the network, and your accounts and Keychain aren't touched. Archiving, deleting, snoozing, blocking and unsubscribing all work against the fake data, and **Add sample account** adds another demo account. The scripted test includes a Flaky Bot message whose actions always fail to exercise error handling. Everything resets when the app quits. You don't need a Google client ID for demo mode.

Use demo mode for screenshots and recordings in issues and pull requests, since this repository is public.

`scripts/demo.sh --script` walks through the actions most likely to upset the layout (deleting, a failed action, collapsing an account, switching filters, signing out and in). It saves a snapshot of the panel after each step and reports any frame where the window didn't match the size of its content.

In Xcode, turn on the `--demo` argument under **Product → Scheme → Edit Scheme → Run → Arguments**. `--open` opens the panel at launch.

### Mac App Store archive

Set the OAuth client ID, Apple development team and signing identity in the ignored `app/Config/Local.xcconfig`. Use the registered bundle ID associated with the client. Increment the build number before another upload.

```sh
scripts/archive.sh
xcodebuild -exportArchive -archivePath app/build/MailMenu.xcarchive -exportOptionsPlist app/ExportOptions.plist -exportPath app/build/Store -allowProvisioningUpdates
```

To regenerate the icon and listing image, run the following from this folder on a Mac with a desktop session. The screenshot uses the demo panel only.

```sh
swift scripts/Icon.swift app/MailMenu/Assets.xcassets/AppIcon.appiconset
scripts/demo.sh --script
app/build-demo/Build/Products/Debug/MailMenu.app/Contents/MacOS/MailMenu --demo --snapshot
mkdir -p app/build
cp "$TMPDIR/MailMenuDemo/01-open.png" app/build/store-panel.png
swift scripts/StoreScreenshot.swift
```

### Things to know for local development

- **Google may display an unverified app warning** for your test project. Check the OAuth client and requested scopes before connecting an account.
- **You'll be signed out after 7 days.** Google expires refresh tokens after 7 days for apps in Testing mode. Sign in again when it happens.
- **macOS asks for Keychain access after each rebuild.** The default ad-hoc signature changes with every build. To avoid the prompt, set `DEVELOPMENT_TEAM` in `Local.xcconfig` (a free Apple ID personal team works).

## How it works

- **Sign-in** uses OAuth 2.0 for native apps (authorization code + PKCE) through `ASWebAuthenticationSession`. The refresh token is stored in the macOS Keychain. Mail and calendar requests go directly to Google. Unsubscribe actions can contact a sender’s service. Opening links hands them to the browser or meeting app.
- **Mail** is read and changed through the Gmail REST API with the `gmail.modify` scope. The app lists messages labeled both `INBOX` and `UNREAD`. Archiving removes the conversation from the inbox. Blocking reports the conversation as spam and, using the `gmail.settings.basic` scope, adds a Gmail filter that sends future mail from that sender to the trash. You can find and remove these filters in Gmail under Settings > Filters and Blocked Addresses. Unsubscribing uses the message's `List-Unsubscribe` header: senders that support one-click unsubscribe (RFC 8058) are unsubscribed directly and the conversation is archived; otherwise the app opens the sender's unsubscribe page, or a prefilled unsubscribe email in Gmail.
- **Events** are read through the Google Calendar API with the read-only `calendar.events.readonly` scope. The app shows timed events from your primary calendar, and skips all-day events, declined invitations and working location entries.
- Everything refreshes every 2 minutes, and whenever you open the menu.

## License

[MIT](LICENSE)
