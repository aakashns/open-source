# Deaddict for Safari

The iPhone and Mac apps contain the [same extension as Chrome](../extension/). Safari uses a Manifest V3 background page and adds access to `m.youtube.com`. Both YouTube hosts share switches, timer location and today's total within the same browser profile.

## Run on iPhone

Use a Mac with Node, full Xcode (tested with 26.3) and the matching iOS platform installed under Xcode → Settings → Components. From the repository root run

```sh
node deaddict/safari/project.cjs
open deaddict/safari/build/Deaddict/Deaddict.xcodeproj
```

1. Choose **Deaddict (iOS)**. For a simulator, select an iPhone running iOS 18 or later. For a physical device, pair the iPhone, enable Developer Mode when prompted and select it as the run destination.
2. For hardware, select your development team for **both** the iOS app and extension under Signing & Capabilities. Enable automatic signing. The proposed identifiers are `sh.aak.deaddict` and `sh.aak.deaddict.Extension`. If unavailable, use a unique pair and update the extension identifier in the generated shared ViewController.swift for Mac.
3. Run the app. On iPhone go to **Settings → Apps → Safari → Extensions → Deaddict** and turn it on. Alternatively use Safari’s page menu → Manage Extensions.
4. Allow website access for YouTube (both hosts), Hacker News and Lobsters. Reload existing tabs after granting access. Open **Deaddict** from the page menu and expand the sheet for all the controls. Every site starts blocked. Turn off **Block** to restore the tab and adjust its switches.

## Run on Mac

Choose **Deaddict (macOS)** and **My Mac** on macOS 15 or later. Sign both Mac targets with your team and run. In Safari → Settings → Extensions enable Deaddict and grant the site permissions. Open the toolbar button. For local unsigned tests, enable developer features under Safari → Settings → Advanced, then allow unsigned extensions under Developer. Safari may reset that preference on relaunch.

## Development and checks

Edit `deaddict/extension` and rerun the Node command before rebuilding. It refreshes the staged extension, setup page, iOS icon and marketing version without replacing the Xcode project. When adding or removing files, regenerate from an empty `safari/build` directory and reapply local signing and build numbers. Generated files are ignored. Chrome continues to load the original directory directly.

With Playwright and its WebKit browser installed, run `node --test deaddict/safari/test.cjs` from the repository root. It checks the Safari manifest, popup width, site selection and mobile selectors with simulated extension APIs. Also run the [Chromium tests](../README.md). Before shipping, check both real browsers with these steps.

- Open each site in two tabs. Confirm the black screen, correct popup tab and stopped playback. Unblock and verify both original URLs, including queries and fragments. Test each switch, reopen the popup and restore defaults independently.
- Check mobile and desktop YouTube layouts, Shorts links and in-page navigation. Verify news discussion links and scores disappear while story links and voting remain usable.
- Move the timer through all corners. Switch tabs, background Safari, lock the phone, open the popup, switch Mac windows and cross local midnight. Check one focused timer, persistence and independent daily totals.

Safari needs site permission before it can block or hide anything. The native YouTube app and iPhone’s system fullscreen video player are outside the page. The latter can cover the timer. YouTube varies its mobile markup. Recheck selectors against live pages. Safari can suspend background work or terminate a tab before its final save. The timer checkpoints every 15 seconds while running. Settings and time do not sync across devices.

## Publish through Apple

1. Use an [Apple Developer Program](https://developer.apple.com/programs/enroll/) team. Check [current upload requirements](https://developer.apple.com/news/upcoming-requirements/) and confirm ownership of the bundle IDs. In [App Store Connect](https://appstoreconnect.apple.com/) create an app record for iOS and macOS with the same containing app ID, name, primary language and SKU. See [Apple’s app record instructions](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/).
2. For the custom setup screen, follow [Apple’s Xcode distribution process](https://developer.apple.com/documentation/safariservices/distributing-your-safari-web-extension). Set the manifest version, regenerate, and set a fresh matching build number on each app and its extension. Check signing, icons and deployment targets. Select a generic iOS device and **Product → Archive**, then repeat for Mac. In Organizer validate each archive and choose **Distribute App → App Store Connect → Upload**.
3. Alternatively, Apple’s [web packager](https://developer.apple.com/documentation/safariservices/packaging-and-distributing-safari-web-extensions-with-app-store-connect) supplies its own containing apps. Run `node deaddict/safari/project.cjs --web-only` from a clean checkout. Under **Users and Access → Xcode Cloud → Safari Web Extension Packager → Upload**, supply the complete contents of `deaddict/safari/build/extension` with the manifest at its root. Review packaging diagnostics.
4. After processing, test the builds through TestFlight. Complete platform screenshots, listing, age rating, support URL, [privacy policy](https://deaddict.aak.sh/privacy/), privacy disclosures, export compliance, pricing and availability. Give reviewers the enablement steps, host permissions and default block behavior. Select each platform build, choose release timing, **Add for Review** and [submit for App Review](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-app/).

The Chrome release workflow does not upload Apple builds.
