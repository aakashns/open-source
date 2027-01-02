import AppKit
import SwiftUI
import ServiceManagement

@main @MainActor
final class App: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private let setup = Setup()
    private let keyboard = Keyboard()
    private let bubble = Bubble()
    private let panel = NSPopover()
    private var editor: NSWindow?
    private var guide: NSPanel?
    private var destination: NSRunningApplication?
    private var item: NSStatusItem!
    private var recorder: Recorder?
    private var metering: Task<Void, Never>?
    private var upload: Task<Void, Never>?
    private var permissionCheck: Task<Void, Never>?
    private var pendingPopover: Task<Void, Never>?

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
        }
        let openLoginItems = configureLogin()
        setup.checkKey()
        checkPermissions()
        if !setup.ready { showSetup() }
        if openLoginItems { SMAppService.openSystemSettingsLoginItems() }
        let center = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.willSleepNotification, NSWorkspace.sessionDidResignActiveNotification] {
            center.addObserver(self, selector: #selector(cancel), name: name, object: nil)
        }
    }

    // Open System Settings after setup so the editor doesn't steal focus.
    private func configureLogin() -> Bool {
        var openLoginItems = false
        let login = LoginItem()
        login.configureOnFirstLaunch {
            NSApp.activate(ignoringOtherApps: true)
            let alert = LoginItem.welcomeAlert()
            return alert.runModal() == .alertFirstButtonReturn
                && (alert.accessoryView as? NSButton)?.state == .on
        } approvalRequired: {
            let alert = NSAlert()
            alert.messageText = "Allow Murmur to open at login"
            alert.informativeText = "Turn on Murmur in System Settings → General → Login Items to finish enabling Open at Login."
            alert.addButton(withTitle: "Open Login Items")
            alert.addButton(withTitle: "Later").keyEquivalent = "\u{1b}"
            openLoginItems = alert.runModal() == .alertFirstButtonReturn
        }
        if let error = login.error {
            bubble.show(.notice("Couldn’t change Open at Login. " + error))
        }
        return openLoginItems
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showPanel()
        return true
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard recorder != nil || upload != nil else { return .terminateNow }
        // Give the capture session time to close and remove its temporary file.
        keyboard.stop()
        metering?.cancel()
        upload?.cancel()
        Task { [recorder, upload] in
            await recorder?.discard()
            await upload?.value
            sender.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }

    func applicationWillTerminate(_ notification: Notification) {
        keyboard.stop()
        permissionCheck?.cancel()
    }

    private func checkPermissions() {
        setup.refresh()
        if setup.ready {
            keyboard.start { [weak self] action in self?.fnTapped(action) }
        } else {
            keyboard.stop()
        }
    }

    @objc private func togglePanel() {
        if panel.isShown { panel.performClose(nil) }
        else { showPanel(fromMenu: true) }
    }

    // Never anchor a popover to the temporary status item window at the bottom of the screen.
    static func validAnchor(_ rect: NSRect, screen: NSRect, thickness: CGFloat) -> Bool {
        !rect.isEmpty && screen.intersects(rect) && abs(rect.maxY - screen.maxY) <= thickness
    }

    private func showPanel(fromMenu: Bool = false, retries: Int = 12) {
        pendingPopover?.cancel()
        if let editor, editor.isVisible {
            NSApp.activate(ignoringOtherApps: true)
            editor.makeKeyAndOrderFront(nil)
            return
        }
        checkPermissions()
        if !fromMenu && setup.connected && !setup.permissionsGranted && setup.activity == .idle {
            showSetup()
            return
        }
        if let guide { guide.close() }
        guard let button = item.button, !panel.isShown else { return }
        guard let window = button.window, let screen = window.screen,
              Self.validAnchor(window.convertToScreen(button.convert(button.bounds, to: nil)),
                               screen: screen.frame, thickness: NSStatusBar.system.thickness) else {
            guard retries > 0 else { return }
            pendingPopover = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(80))
                if !Task.isCancelled { self?.showPanel(fromMenu: fromMenu, retries: retries - 1) }
            }
            return
        }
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
            quit: { NSApp.terminate(nil) },
            resumeSetup: { [weak self] in self?.showSetup() }
        ))
        panel.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
        watchPermissions()
    }

    private func watchPermissions() {
        permissionCheck?.cancel()
        permissionCheck = Task { [weak self] in
            while !Task.isCancelled, let self, panel.isShown || guide != nil {
                checkPermissions()
                if let guide, setup.ready {
                    guide.close()
                    bubble.show(.notice("Murmur is ready · Tap Fn to dictate"))
                    return
                }
                try? await Task.sleep(for: .milliseconds(750))
            }
        }
    }

    private func showSetup() {
        panel.performClose(nil)
        if !setup.connected {
            showEditor()
            return
        }
        if let guide {
            NSApp.activate(ignoringOtherApps: true)
            guide.makeKeyAndOrderFront(nil)
            return
        }
        let window = NSPanel(contentRect: .zero, styleMask: [.titled, .closable],
                             backing: .buffered, defer: false)
        window.title = "Set up Murmur"
        window.appearance = NSAppearance(named: .darkAqua)
        window.isReleasedWhenClosed = false
        window.hidesOnDeactivate = false
        window.level = .floating
        window.delegate = self
        let view = NSHostingView(rootView: PermissionGuide(setup: setup) { [weak self, weak window] step in
            guard let self, let window else { return }
            // Leave the center of the display free for System Settings.
            if !(step == .microphone && setup.microphone == .notDetermined),
               let frame = window.screen?.visibleFrame {
                window.setFrameOrigin(NSPoint(x: frame.minX + 16, y: frame.midY - window.frame.height / 2))
            }
            setup.request(step)
        })
        window.contentView = view
        window.setContentSize(view.fittingSize)
        window.center()
        guide = window
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
        watchPermissions()
    }

    private func toggleFromPanel() {
        panel.performClose(nil)
        // Return focus only if Murmur took it. Never override a switch to another app.
        if NSWorkspace.shared.frontmostApplication == .current {
            destination?.activate(options: [])
        }
        if let recorder { stop(recorder) }
        else { startRecording() }
    }

    private func showEditor() {
        panel.performClose(nil)
        let view = OpenAISetup(setup: setup) { [weak self] in
            guard let self else { return }
            editor?.close()
            checkPermissions()
            if setup.connected && !setup.ready { showSetup() }
            else if setup.ready { showPanel() }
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
        guard let window = notification.object as? NSWindow else { return }
        if window === editor { editor = nil }
        if window === guide {
            permissionCheck?.cancel()
            guide = nil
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

    private func updateIcon() {
        setup.activity = recorder != nil ? .recording : (upload != nil ? .transcribing : .idle)
        item.button?.image = Waveform.menuIcon(heights: recorder == nil ? Waveform.peaks : bubble.meter.heights)
        item.button?.toolTip = recorder != nil ? "Stop and Transcribe" : (upload != nil ? "Transcribing…" : "Murmur")
    }

    private func fnTapped(_ shortcut: DictationShortcut) {
        guard editor == nil, guide == nil, upload == nil,
              let action = shortcut.action(isRecording: recorder != nil) else { return }
        if panel.isShown && setup.ready { panel.performClose(nil) }
        switch action {
        case .start: startRecording()
        case .stop(let submit):
            if let recorder { stop(recorder, submit: submit) }
        }
    }

    private func startRecording() {
        guard upload == nil, recorder == nil else { return }
        setup.refresh()
        guard setup.ready else {
            showPanel()
            return
        }
        let recording = Recorder()
        recorder = recording
        let microphoneID = UserDefaults.standard.string(forKey: Microphone.preference) ?? Microphone.system.id
        updateIcon()
        metering = Task {
            do {
                try await recording.start(microphoneID: microphoneID)
            } catch {
                guard !Task.isCancelled else { return }
                recorder = nil
                updateIcon()
                bubble.show(.notice((error as? DictationError ?? .noAudio).localizedDescription))
                return
            }
            guard !Task.isCancelled else { return }
            bubble.show(.recording)
            while !Task.isCancelled {
                let sample = await recording.sample()
                guard !Task.isCancelled else { return }
                if let end = sample.end {
                    if end == .limit {
                        stop(recording)
                    } else {
                        cancel()
                        bubble.show(.notice("Recording interrupted. Check your microphone."))
                    }
                    return
                }
                if sample.seconds != bubble.seconds { bubble.seconds = sample.seconds }
                bubble.meter.sample(sample.level)
                item.button?.image = Waveform.menuIcon(heights: bubble.meter.heights)
                try? await Task.sleep(for: .milliseconds(33))
            }
        }
    }

    private func stop(_ recording: Recorder, submit: Bool = false) {
        metering?.cancel()
        recorder = nil
        guard setup.allowOpenAI else {
            Task { await recording.discard() }
            bubble.show(.notice("Recording discarded. OpenAI access is off."))
            updateIcon()
            return
        }
        let target = PasteTarget(keyboard: keyboard)
        bubble.show(submit ? .transcribingAndSubmitting : .transcribing)
        upload = Task {
            do {
                // At the limit the user may be away or in an unrelated app.
                let (audio, copyOnly) = try await recording.finish()
                guard !Task.isCancelled else { return }
                guard let key = try setup.apiKey.read() else {
                    setup.hasKey = false
                    upload = nil
                    bubble.show(.idle)
                    showPanel()
                    updateIcon()
                    return
                }
                let model = Model.selected
                let text = try await Transcription.send(audio: audio, key: key, model: model)
                guard !Task.isCancelled else { return }
                if let reason = try target.deliver(text, copyOnly: copyOnly) {
                    bubble.show(.notice("\(reason.rawValue). Copied · ⌘V to paste"))
                } else if submit {
                    // Escape cancels the task during this pause. Recheck the
                    // destination before Return, even after a successful paste.
                    try await Task.sleep(for: .milliseconds(180))
                    try Task.checkCancellation()
                    if let reason = target.submit() {
                        bubble.show(.notice("\(reason.rawValue). Return skipped."))
                    } else {
                        bubble.show(.idle)
                    }
                } else {
                    bubble.show(.idle)
                }
            } catch {
                guard !Task.isCancelled else { return }
                bubble.show(.notice(error.localizedDescription))
            }
            upload = nil
            updateIcon()
        }
        updateIcon()
    }

    @objc private func cancel() {
        metering?.cancel()
        if let recorder { Task { await recorder.discard() } }
        recorder = nil
        upload?.cancel()
        upload = nil
        bubble.show(.idle)
        updateIcon()
    }
}
