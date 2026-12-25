import AppKit
import SwiftUI

@main @MainActor
final class App: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private let setup = Setup()
    private let keyboard = Keyboard()
    private let bubble = Bubble()
    private let panel = NSPopover()
    private var editor: NSWindow?
    private var destination: NSRunningApplication?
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
        item.button?.target = self
        item.button?.action = #selector(togglePanel)
        panel.behavior = .transient
        panel.appearance = NSAppearance(named: .darkAqua)
        updateIcon()
        keyboard.onEscape = { [weak self] in
            guard let self else { return }
            // Stop the in-flight task before its continuation can change the clipboard.
            if recorder != nil || upload != nil { cancel() }
            else { submission = nil }
        }
        setup.checkKey()
        checkPermissions()
        if !setup.ready { showPanel() }
        let center = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.willSleepNotification, NSWorkspace.sessionDidResignActiveNotification] {
            center.addObserver(self, selector: #selector(cancel), name: name, object: nil)
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showPanel()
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

    @objc private func togglePanel() {
        if panel.isShown { panel.performClose(nil) }
        else { showPanel() }
    }

    private func showPanel() {
        if let editor, editor.isVisible {
            NSApp.activate(ignoringOtherApps: true)
            editor.makeKeyAndOrderFront(nil)
            return
        }
        guard let button = item.button, !panel.isShown else { return }
        checkPermissions()
        let front = NSWorkspace.shared.frontmostApplication
        destination = front == .current ? nil : front
        panel.contentViewController = NSHostingController(rootView: ControlPanel(
            setup: setup,
            toggle: { [weak self] in self?.toggleFromPanel() },
            discard: { [weak self] in
                self?.panel.performClose(nil)
                self?.cancel()
            },
            configure: { [weak self] in self?.showEditor() },
            quit: { NSApp.terminate(nil) }
        ))
        panel.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
        permissionCheck?.cancel()
        permissionCheck = Task { [weak self] in
            while !Task.isCancelled, let self, panel.isShown || !setup.listening {
                checkPermissions()
                try? await Task.sleep(for: .seconds(1))
            }
        }
    }

    private func toggleFromPanel() {
        panel.performClose(nil)
        // Return focus only if Murmur took it. Never override a switch to another app.
        if NSWorkspace.shared.frontmostApplication == .current {
            destination?.activate(options: [])
        }
        toggle()
    }

    private func showEditor() {
        panel.performClose(nil)
        let view = OpenAISetup(setup: setup) { [weak self] in
            self?.editor?.close()
            self?.showPanel()
        }
        let window = NSWindow(contentViewController: NSHostingController(rootView: view))
        window.styleMask = [.titled, .closable]
        window.title = "Murmur"
        window.appearance = NSAppearance(named: .darkAqua)
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()
        editor = window
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
    }

    func windowWillClose(_ notification: Notification) {
        if notification.object as? NSWindow === editor { editor = nil }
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

    private func updateIcon() {
        setup.activity = recorder != nil ? .recording : (upload != nil ? .transcribing : .idle)
        item.button?.image = Waveform.menuIcon(heights: recorder == nil ? Waveform.peaks : bubble.meter.heights)
        item.button?.toolTip = recorder != nil ? "Stop and Transcribe" : (upload != nil ? "Transcribing…" : "Murmur")
    }

    private func fnTapped(at time: TimeInterval) {
        guard editor?.isKeyWindow != true else { return }
        if panel.isShown && setup.ready { panel.performClose(nil) }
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
            showPanel()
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
                    item.button?.image = Waveform.menuIcon(heights: bubble.meter.heights)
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
                showPanel()
                updateIcon()
                return
            }
            let model = Model.selected
            upload = Task {
                guard !Task.isCancelled else { return }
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
