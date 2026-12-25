import AppKit
import SwiftUI

@main @MainActor
final class App: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private let setup = Setup()
    private let keyboard = Keyboard()
    private let bubble = Bubble()
    private var settings: NSWindow?
    private var item: NSStatusItem!
    private var recorder: Recorder?
    private var metering: Task<Void, Never>?
    private var submission: SubmitGesture?
    private var upload: Task<Void, Never>?
    private var permissionCheck: Task<Void, Never>?

    static func main() {
        let app = NSApplication.shared
        let delegate = App()
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        installEditMenu()
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.menu = NSMenu()
        item.menu?.delegate = self
        updateIcon()
        setup.checkKey()
        checkPermissions()
        if !setup.ready { showSettings() }
        let center = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.willSleepNotification, NSWorkspace.sessionDidResignActiveNotification] {
            center.addObserver(self, selector: #selector(cancel), name: name, object: nil)
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showSettings()
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        cancel()
        keyboard.stop()
        permissionCheck?.cancel()
    }

    private func checkPermissions() {
        setup.refresh()
        if setup.listening {
            keyboard.start { [weak self] time in self?.fnTapped(at: time) }
        } else {
            keyboard.stop()
        }
    }

    @objc private func showSettings() {
        if settings == nil {
            let window = NSWindow(contentViewController: NSHostingController(rootView: SettingsView(setup: setup)))
            window.title = "Murmur Settings"
            window.styleMask = [.titled, .closable]
            window.isReleasedWhenClosed = false
            window.center()
            settings = window
        }
        NSApp.activate(ignoringOtherApps: true)
        settings?.makeKeyAndOrderFront(nil)
        permissionCheck?.cancel()
        permissionCheck = Task {
            while !Task.isCancelled {
                checkPermissions()
                if settings?.isVisible != true && setup.listening { break }
                try? await Task.sleep(for: .seconds(1))
            }
        }
    }

    // Accessory apps need a responder-chain Edit menu for Command-V in the key field.
    private func installEditMenu() {
        let bar = NSMenu()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        appMenu.addItem(withTitle: "Quit Murmur", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        bar.addItem(withTitle: "Murmur", action: nil, keyEquivalent: "").submenu = appMenu
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        bar.addItem(withTitle: "Edit", action: nil, keyEquivalent: "").submenu = edit
        NSApp.mainMenu = bar
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        if upload == nil {
            let title = recorder == nil ? "Start Dictation" : "Stop and Transcribe"
            menu.addItem(withTitle: title, action: #selector(toggle), keyEquivalent: "").target = self
        }
        if recorder != nil || upload != nil {
            let title = recorder != nil ? "Discard Recording" : "Cancel Transcription"
            menu.addItem(withTitle: title, action: #selector(cancel), keyEquivalent: "").target = self
        }
        menu.addItem(.separator())
        menu.addItem(withTitle: "Settings…", action: #selector(showSettings), keyEquivalent: ",").target = self
        menu.addItem(withTitle: "Quit Murmur", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    }

    private func updateIcon() {
        let name = recorder != nil ? "stop.circle.fill" : (upload != nil ? "ellipsis.circle" : "waveform")
        item.button?.image = NSImage(systemSymbolName: name, accessibilityDescription: "Murmur")
        item.button?.toolTip = "Murmur"
    }

    private func fnTapped(at time: TimeInterval) {
        if submission?.consumeTap(at: time) == true {
            if bubble.phase == .transcribing { bubble.show(.submitQueued) }
            return
        }
        if recorder != nil { submission = SubmitGesture(stoppedAt: time) }
        toggle()
    }

    @objc private func toggle() {
        guard upload == nil else { return }
        if let recorder {
            stop(recorder)
            return
        }
        submission = nil
        setup.refresh()
        guard setup.ready else {
            showSettings()
            return
        }
        do {
            recorder = try Recorder()
            bubble.show(.recording)
            updateIcon()
            metering = Task {
                while !Task.isCancelled, let recorder = self.recorder {
                    guard recorder.isRecording else {
                        if recorder.reachedLimit {
                            stop(recorder, atLimit: true)
                        } else {
                            cancel()
                            bubble.show(.notice("Recording interrupted. Check your microphone."))
                        }
                        return
                    }
                    let seconds = recorder.seconds
                    if seconds != bubble.seconds { bubble.seconds = seconds }
                    bubble.meter.sample(recorder.level())
                    try? await Task.sleep(for: .milliseconds(33))
                }
            }
        } catch {
            bubble.show(.notice("Couldn’t record. Check your microphone."))
        }
    }

    private func stop(_ recording: Recorder, atLimit: Bool = false) {
        metering?.cancel()
        recorder = nil
        guard setup.allowOpenAI else {
            recording.discard()
            submission = nil
            bubble.show(.notice("Recording discarded. OpenAI access is off."))
            updateIcon()
            return
        }
        // At the limit the user may be away or in an unrelated app.
        let copyOnly = atLimit || (!recording.isRecording && recording.reachedLimit)
        if copyOnly { submission = nil }
        let target = PasteTarget(keyboard: keyboard)
        bubble.show(.transcribing)
        do {
            let audio = try recording.finish()
            guard let key = try Keychain.read() else {
                submission = nil
                setup.checkKey()
                bubble.show(.idle)
                showSettings()
                updateIcon()
                return
            }
            let model = Model.selected
            upload = Task {
                do {
                    let text = try await Transcription.send(audio: audio, key: key, model: model)
                    guard !Task.isCancelled else { return }
                    if try target.deliver(text, copyOnly: copyOnly) {
                        bubble.show(.idle)
                        // Give the destination time to process ⌘V before sending Return.
                        try await Task.sleep(for: .milliseconds(180))
                        submission?.didPaste { [weak self] in
                            if !target.submit() {
                                self?.bubble.show(.notice("Couldn’t submit. Check the original field."))
                            }
                        }
                    } else {
                        submission = nil
                        bubble.show(.notice(copyOnly ? "10-minute limit reached. Transcript copied."
                                                     : "Transcript copied. Press ⌘V to paste."))
                    }
                } catch {
                    guard !Task.isCancelled else { return }
                    submission = nil
                    bubble.show(.notice(error.localizedDescription))
                }
                upload = nil
                updateIcon()
            }
        } catch {
            submission = nil
            bubble.show(.notice(error.localizedDescription))
        }
        updateIcon()
    }

    @objc private func cancel() {
        submission = nil
        metering?.cancel()
        recorder?.discard()
        recorder = nil
        upload?.cancel()
        upload = nil
        bubble.show(.idle)
        updateIcon()
    }
}
