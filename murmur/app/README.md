# Murmur

A macOS 14+ menu bar app for dictation. Tap **Fn** to record. Tap **Fn** again to **paste and press Return**. This can send a message or insert a newline, depending on the destination app. To review or edit the text first, finish with **Shift + Fn** or click **Stop and paste** in the menu bar panel. Both paste without pressing Return. Shift + Fn has no effect when idle or during transcription.

The bottom-center bubble shows microphone levels and elapsed time. Murmur sends the recording to OpenAI, copies the result and presses ⌘V in the destination app. When you finish with Fn alone the bubble shows “Transcribing & Submitting…” until Murmur has pasted and pressed Return once. At ten minutes recording stops automatically and the result is copied without pasting or submitting.

Press **Esc** during recording to discard the audio, or during transcription to cancel the request and any queued Return. Murmur observes Escape without intercepting it. The frontmost app can respond to the same key. Cancellation cannot recall audio already sent or undo text already pasted.

## Install from source

On macOS 14 or later, install Xcode with the Swift 6 toolchain and open it once to finish setup. Quit any running copy of Murmur. In Terminal, run the following commands from a directory where you want to keep the source.

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/aakashns/open-source.git murmur-source
cd murmur-source
git sparse-checkout set murmur/app
cd murmur/app
./build.sh
mkdir -p ~/Applications
ditto .build/Murmur.xcarchive/Products/Applications/Murmur.app ~/Applications/Murmur.app
open ~/Applications/Murmur.app
```

The default local build is ad hoc signed and keeps your API key in memory only until you quit. macOS may ask for permissions again after you rebuild. The first run requires an OpenAI API key and an internet connection.

## First run

**Open at Login** is checked by default on the welcome screen. Click **Continue** to start Murmur automatically when you log in to your Mac, or uncheck it first to start Murmur manually. You can change this from the menu bar waveform. If macOS requires approval, choose **Open Login Items** and turn on Murmur. If you choose **Later**, use **Enable in Settings** in the menu bar panel when you’re ready.

1. If macOS also responds to Fn, choose **Do Nothing** for the Fn/Globe action under System Settings → Keyboard.
2. Enter your OpenAI API key in **Set up OpenAI**, allow transcription and save. You can reopen setup from the menu bar waveform. Choose a model in the panel. The default is [gpt-transcribe](https://developers.openai.com/api/docs/guides/speech-to-text). OpenAI lists the other models as legacy.
3. Allow Microphone for recording, then Accessibility for paste and Return. If Murmur is missing from the Accessibility list, drag the app icon from the setup window into the list or use **+** to select the running copy. Enable Input Monitoring only if Murmur still asks for it to detect Fn and Escape. Choose **Quit & Reopen** if macOS asks. The setup window closes when Murmur is ready.
4. Close the panel and click a text field. Tap Fn, say a short phrase and finish with Shift + Fn to paste without submitting. The same panel offers recording, discard, model and permission controls. Use **OpenAI → Manage** to change your API key or withdraw consent.

Choose **Microphone** above **Model** in the menu bar panel. **System Default** follows your Mac’s input when each recording starts. Choose a specific microphone to use it only in Murmur. If it disconnects, reconnect it or choose another input before dictating.

Other Fn combinations and holds longer than 650 ms are ignored. If the frontmost app changes, secure input is active, or a key or mouse click intervenes, Murmur leaves the result on the clipboard for manual paste. The sandbox prevents direct inspection of another app’s text field. Programmatic focus changes within an app can go undetected. macOS cannot confirm whether a paste was accepted.

## Data and limits

- TestFlight, App Store and other builds with a signed application identifier save the API key in Murmur’s private Data Protection Keychain access group on this Mac. The key is available only while unlocked. Murmur disables authentication dialogs for all key operations. The microphone, model and consent preferences are saved in user defaults.
- When upgrading from build 13 or earlier, enter your OpenAI API key once more. Murmur leaves the previous login Keychain item untouched to avoid a password prompt. To remove the old copy, open Keychain Access, select **login** and look for service `sh.aak.murmur` and account `OpenAI API key`.
- Recording uses a temporary, private M4A file. Murmur removes the file on stop or discard. Discard before stopping to avoid uploading. Cancelling an in-flight request cannot retract audio already sent.
- The [OpenAI transcription endpoint](https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create/) uses your API account. Keep recordings below 25 MB. There is no local history or recovery after a failed upload.
- Successful transcription replaces the system clipboard. Clipboard managers and Universal Clipboard may retain or share its contents.

## Development

With Xcode and Swift 6 installed, run these commands from this folder.

```sh
swift test
./build.sh
open .build/Murmur.xcarchive/Products/Applications/Murmur.app
```

The same sandboxed target produces the local app and the App Store archive. By default the build is ad hoc signed. To use automatic signing, sign in to Xcode and run `DEVELOPMENT_TEAM=YOUR_TEAM_ID ./build.sh`. For a fork, use your own bundle ID in Murmur.xcconfig and Info.plist and change the Keychain service in APIKeyStore.swift. Quit any running copy before replacing it. Set a new CFBundleVersion in Info.plist for each upload. To export a signed package without uploading, run this command.

```sh
xcodebuild -exportArchive -archivePath .build/Murmur.xcarchive -exportOptionsPlist ExportOptions.plist -exportPath .build/Store -allowProvisioningUpdates
```

For a local visual check with synthetic input, run the following in a desktop session after building. It briefly shows the bubble states and saves a recording preview to `.build/bubble.png`.

```sh
swiftc -swift-version 6 Sources/Murmur/Waveform.swift Sources/Murmur/Bubble.swift Scripts/BubbleCheck.swift -o .build/BubbleCheck
.build/BubbleCheck
```
