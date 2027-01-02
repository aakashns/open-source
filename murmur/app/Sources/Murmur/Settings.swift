import SwiftUI
import Combine
import ServiceManagement
import AVFoundation
import IOKit.hidsystem

@Observable @MainActor
final class Setup {
    let apiKey = APIKeyStore()
    var hasKey = false
    var keyError: String?
    var microphone = AVCaptureDevice.authorizationStatus(for: .audio)
    var listening = CGPreflightListenEventAccess()
    var accessibility = CGPreflightPostEventAccess()
    var allowOpenAI: Bool {
        didSet { UserDefaults.standard.set(allowOpenAI, forKey: "allowOpenAI") }
    }

    init(allowOpenAI: Bool = UserDefaults.standard.bool(forKey: "allowOpenAI")) {
        self.allowOpenAI = allowOpenAI
    }

    enum Activity { case idle, recording, transcribing }
    var activity: Activity = .idle
    var connected: Bool { hasKey && allowOpenAI }

    enum Permission: String {
        case microphone = "Microphone"
        case accessibility = "Accessibility"
        case input = "Input Monitoring"

        var explanation: String {
            switch self {
            case .microphone: "Murmur records your voice only when you start dictation."
            case .accessibility: "Fn pastes your transcript and presses Return.\nShift + Fn pastes without pressing Return."
            case .input: "This Mac needs separate permission for Murmur to detect Fn and Escape across apps."
            }
        }
    }

    // Accessibility can cover both posting and listening. Only offer a separate
    // request when the system still denies listening after granting posting.
    var nextPermission: Permission? {
        if microphone != .authorized { return .microphone }
        if !accessibility { return .accessibility }
        if !listening { return .input }
        return nil
    }
    var permissionsGranted: Bool { nextPermission == nil }
    var ready: Bool { connected && permissionsGranted }

    func checkKey() {
        do {
            hasKey = try apiKey.containsKey()
            keyError = nil
        } catch {
            keyError = error.localizedDescription
        }
    }

    func refresh() {
        microphone = AVCaptureDevice.authorizationStatus(for: .audio)
        listening = CGPreflightListenEventAccess()
        accessibility = CGPreflightPostEventAccess()
    }

    func request(_ permission: Permission) {
        refresh()
        guard permission == nextPermission else { return }
        switch permission {
        case .microphone:
            if microphone == .notDetermined {
                Task {
                    _ = await AVCaptureDevice.requestAccess(for: .audio)
                    refresh()
                }
            } else {
                openPrivacy("Microphone")
            }
        case .accessibility:
            if !CGRequestPostEventAccess() { openPrivacy("Accessibility") }
        case .input:
            if !IOHIDRequestAccess(kIOHIDRequestTypeListenEvent) { openPrivacy("ListenEvent") }
        }
        refresh()
    }

    private func openPrivacy(_ pane: String) {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_\(pane)") {
            NSWorkspace.shared.open(url)
        }
    }
}

private let panelWidth: CGFloat = 358
private let support = URL(string: "https://murmur.aak.sh/#support")!
private let privacy = URL(string: "https://murmur.aak.sh/privacy/")!

private struct PrimaryButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 14, weight: .semibold))
            .foregroundStyle(.black)
            .padding(.horizontal, 16)
            .frame(height: 40)
            .background(.white.opacity(configuration.isPressed ? 0.72 : 1), in: Capsule())
    }
}

private struct SetupMark: View {
    let done: Bool

    var body: some View {
        Image(systemName: done ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
            .symbolRenderingMode(.monochrome)
            .foregroundStyle(done ? Color.green : Color.red)
            .accessibilityLabel(done ? "Complete" : "Pending")
    }
}

private struct PermissionChecklist: View {
    let setup: Setup

    var body: some View {
        VStack(spacing: 10) {
            entry("Microphone", done: setup.microphone == .authorized)
            entry("Accessibility", done: setup.accessibility)
            if setup.accessibility {
                entry(setup.listening ? "Keyboard shortcuts" : "Input Monitoring", done: setup.listening)
            }
        }.padding(.vertical, 12)
    }

    private func entry(_ title: String, done: Bool) -> some View {
        HStack(spacing: 9) {
            Text(title).fontWeight(.medium)
            Spacer()
            Text(done ? "Allowed" : "Pending").foregroundStyle(.secondary)
            SetupMark(done: done).frame(width: 16)
        }.accessibilityElement(children: .combine)
    }
}

struct PermissionGuide: View {
    let setup: Setup
    let request: (Setup.Permission) -> Void

    static func appProvider() -> NSItemProvider {
        NSItemProvider(object: Bundle.main.bundleURL as NSURL)
    }

    var body: some View {
        VStack(spacing: 16) {
            if let step = setup.nextPermission {
                let microphone = step == .microphone
                let prompt = microphone && setup.microphone == .notDetermined
                if microphone {
                    Image(systemName: "mic.fill").font(.system(size: 30))
                        .frame(width: 64, height: 64).background(.white.opacity(0.08), in: Circle())
                } else {
                    Image(nsImage: NSApp.applicationIconImage)
                        .resizable().frame(width: 74, height: 74)
                        .onDrag { Self.appProvider() }
                        .accessibilityLabel("Drag Murmur to " + step.rawValue)
                        .help("Drag Murmur into the list in System Settings")
                }
                VStack(spacing: 8) {
                    Text("Allow " + step.rawValue).font(.system(size: 22, weight: .semibold))
                    Text(step.explanation).foregroundStyle(.secondary)
                }
                PermissionChecklist(setup: setup).grouped()
                if !microphone {
                    VStack(spacing: 6) {
                        Text("Turn on Murmur in " + step.rawValue + ".").fontWeight(.medium)
                        Text("If Murmur is missing, drag the icon above into the list, or click + and choose Murmur in Applications.")
                            .foregroundStyle(.secondary)
                        Text("If asked, choose Quit & Reopen.").foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity)
                } else if !prompt {
                    Text("Turn on Murmur under Microphone in System Settings.")
                }
                Button { request(step) } label: {
                    Text(prompt ? "Allow Microphone" : "Open " + step.rawValue + " Settings")
                        .frame(maxWidth: .infinity)
                }.buttonStyle(PrimaryButton())
            } else {
                HStack {
                    SetupMark(done: true)
                    Text("Ready to dictate")
                }
            }
        }
        .multilineTextAlignment(.center).lineSpacing(2)
        .padding(22).frame(width: panelWidth).fixedSize(horizontal: false, vertical: true)
        .foregroundStyle(.white).background(Color(white: 0.063)).environment(\.colorScheme, .dark)
    }
}

struct ControlPanel: View {
    let setup: Setup
    let toggle: () -> Void
    let discard: () -> Void
    let configure: () -> Void
    let quit: () -> Void
    let resumeSetup: () -> Void
    @AppStorage(Model.preference) private var model = Model.transcribe
    @AppStorage(Microphone.preference) private var microphoneID = Microphone.system.id
    @State private var microphones = Microphone.available
    @State private var showPermissions = false
    @State private var loginItem = LoginItem()

    var body: some View {
        VStack(spacing: 16) {
            HStack(spacing: 9) {
                Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 38, height: 38)
                Text("Murmur").font(.system(size: 21, weight: .semibold)).tracking(-0.7)
                Spacer()
                HStack(spacing: 5) {
                    if setup.activity == .idle { SetupMark(done: setup.ready && selectedMicrophone != nil) }
                    Text(status).foregroundStyle(.secondary)
                }.font(.system(size: 12, weight: .medium))
            }
            if setup.activity == .transcribing {
                HStack {
                    ProgressView().controlSize(.small)
                    Text("Transcribing…")
                    Spacer()
                    Button("Cancel  ·  Esc", action: discard)
                }.frame(height: 40)
            } else if setup.activity == .recording || setup.ready {
                let missingInput = setup.activity == .idle && selectedMicrophone == nil
                Button(action: toggle) {
                    HStack {
                        Image(systemName: setup.activity == .recording ? "stop.fill" : "mic.fill")
                        Text(setup.activity == .recording ? "Stop and paste" : "Start dictation")
                        Spacer()
                        if setup.activity == .recording { keycap("Shift", inverted: true) }
                        keycap(inverted: true)
                    }
                }.buttonStyle(PrimaryButton())
                .disabled(missingInput)
                .opacity(missingInput ? 0.45 : 1)
                if setup.activity == .recording {
                    Button("Discard recording  ·  Esc", action: discard)
                } else {
                    VStack(spacing: 9) {
                        shortcut("Paste and press Return")
                        shortcut("Paste only", shift: true)
                    }
                }
            } else if !setup.connected {
                Button(action: configure) {
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                SetupMark(done: false)
                                Text("Set up OpenAI").font(.system(size: 23, weight: .semibold)).tracking(-0.8)
                            }
                            Text(setup.hasKey ? "Allow transcription to start dictating." : "Add your API key to start dictating.")
                                .font(.system(size: 13)).foregroundStyle(.black.opacity(0.72))
                        }
                        Spacer()
                        Image(systemName: "arrow.right.circle.fill").font(.system(size: 26))
                    }
                    .foregroundStyle(.black).padding(16).background(.white, in: RoundedRectangle(cornerRadius: 17))
                }
            } else {
                Button(action: resumeSetup) {
                    Text("Continue setup").frame(maxWidth: .infinity)
                }.buttonStyle(PrimaryButton())
            }

            VStack(spacing: 0) {
                if setup.connected {
                    Button(action: configure) {
                        row("OpenAI", icon: "key") {
                            SetupMark(done: true)
                            Text("Manage").foregroundStyle(.secondary)
                            Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    Divider()
                }
                row("Microphone", icon: "mic") {
                    microphoneMenu
                }
                Divider()
                row("Model", icon: "slider.horizontal.3") {
                    Menu {
                        Picker("Transcription model", selection: $model) {
                            ForEach(Model.allCases, id: \.self) { option in
                                Text(option.rawValue + (option == .transcribe ? "" : " (legacy)")).tag(option)
                            }
                        }.pickerStyle(.inline)
                    } label: {
                        HStack(spacing: 5) {
                            Text(model.rawValue).lineLimit(1)
                            Image(systemName: "chevron.up.chevron.down").font(.caption)
                        }.foregroundStyle(.secondary)
                    }.menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                }
                Divider()
                if loginItem.status == .requiresApproval {
                    Button { SMAppService.openSystemSettingsLoginItems() } label: {
                        row("Open at Login", icon: "power") {
                            Text("Enable in Settings").foregroundStyle(.secondary)
                            Image(systemName: "arrow.up.right").font(.caption)
                        }
                    }.help("Allow Murmur in System Settings → General → Login Items")
                } else {
                    Toggle(isOn: Binding(get: { loginItem.enabled }, set: { loginItem.setEnabled($0) })) {
                        row("Open at Login", icon: "power") { EmptyView() }
                    }
                    .toggleStyle(.switch).controlSize(.small).tint(.accentColor)
                    if let error = loginItem.error {
                        Text("Couldn’t change Open at Login. " + error)
                            .font(.caption).foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true).padding(.bottom, 12)
                    }
                }
            }.disabled(setup.activity != .idle).grouped()

            if setup.permissionsGranted {
                VStack(spacing: 0) {
                    Button { showPermissions.toggle() } label: {
                        row("Permissions", icon: "lock") {
                            SetupMark(done: true)
                            Text("All allowed").foregroundStyle(.secondary)
                            Image(systemName: showPermissions ? "chevron.up" : "chevron.down")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    if showPermissions {
                        Divider()
                        PermissionChecklist(setup: setup)
                    }
                }.grouped()
            } else {
                PermissionChecklist(setup: setup).grouped()
            }
            HStack(spacing: 18) {
                Link("Support", destination: support)
                Link("Privacy", destination: privacy)
                Spacer()
                Button("Quit Murmur", action: quit)
            }.font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary)
        }
        .buttonStyle(.plain).tint(.white)
        .padding(20).frame(width: panelWidth).fixedSize(horizontal: false, vertical: true)
        .background(Color(white: 0.063)).environment(\.colorScheme, .dark)
    }

    private var selectedMicrophone: Microphone? {
        Microphone.selected(microphoneID, in: microphones)
    }

    private var microphoneMenu: some View {
        let name = selectedMicrophone?.name ?? "Unavailable"
        let menu = Menu {
            Picker("Microphone", selection: $microphoneID) {
                Text(Microphone.system.name).tag(Microphone.system.id)
                if selectedMicrophone == nil { Text("Unavailable").tag(microphoneID).disabled(true) }
                ForEach(microphones) { mic in
                    Text(mic.name).tag(mic.id)
                }
            }.pickerStyle(.inline)
        } label: {
            HStack(spacing: 5) {
                Text(name).lineLimit(1).truncationMode(.middle)
                Image(systemName: "chevron.up.chevron.down").font(.caption)
            }.foregroundStyle(.secondary)
        }
        .menuStyle(.borderlessButton).menuIndicator(.hidden)
        .accessibilityLabel("Microphone").accessibilityValue(name)
        return ViewThatFits(in: .horizontal) {
            menu.fixedSize()
            menu
        }
        .help(selectedMicrophone == nil ? "Reconnect your microphone or choose another input." : name)
        .onReceive(NotificationCenter.default.publisher(for: AVCaptureDevice.wasConnectedNotification)
            .merge(with: NotificationCenter.default.publisher(for: AVCaptureDevice.wasDisconnectedNotification))
            .receive(on: RunLoop.main)) { _ in
                microphones = Microphone.available
            }
    }

    private var status: String {
        switch setup.activity {
        case .idle:
            if !setup.ready { "Setup needed" }
            else { selectedMicrophone == nil ? "Check microphone" : "Ready" }
        case .recording: "Recording"
        case .transcribing: "Working"
        }
    }

    private func keycap(_ label: String = "Fn", inverted: Bool = false) -> some View {
        Text(label).font(.system(size: 11, weight: .semibold)).padding(.horizontal, 7).frame(minWidth: 28, minHeight: 21)
            .background((inverted ? Color.black : .white).opacity(0.09), in: RoundedRectangle(cornerRadius: 5))
            .overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(.primary.opacity(0.13)))
    }

    private func shortcut(_ title: String, shift: Bool = false) -> some View {
        HStack(spacing: 5) {
            Text(title).foregroundStyle(.secondary)
            Spacer()
            if shift { keycap("Shift") }
            keycap()
        }.padding(.horizontal, 6)
            .help(shift ? "Hold Shift and tap Fn to paste without submitting." : "Tap Fn to paste and press Return. This can send a message.")
    }

    private func row(_ name: String, icon: String, @ViewBuilder detail: () -> some View) -> some View {
        HStack(spacing: 8) {
            Image(systemName: icon).frame(width: 17).foregroundStyle(.secondary)
            Text(name).fontWeight(.medium).fixedSize()
            Spacer(minLength: 4)
            detail()
        }.frame(height: 43).contentShape(Rectangle())
    }
}

private extension View {
    func grouped() -> some View {
        padding(.horizontal, 13)
            .background(.white.opacity(0.055), in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(.white.opacity(0.07)))
    }
}

struct OpenAISetup: View {
    let setup: Setup
    let close: () -> Void
    @State private var key = ""
    @State private var consent: Bool
    @State private var confirmRemoval = false

    init(setup: Setup, close: @escaping () -> Void) {
        self.setup = setup
        self.close = close
        _consent = State(initialValue: setup.allowOpenAI && setup.hasKey)
    }

    private var canSave: Bool {
        setup.hasKey || (consent && !key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Text(setup.hasKey ? "OpenAI settings" : "Set up OpenAI")
                    .font(.system(size: 26, weight: .semibold)).tracking(-0.7)
                Spacer()
                SetupMark(done: setup.connected).font(.title3)
            }
            VStack(alignment: .leading, spacing: 9) {
                HStack {
                    Text("OpenAI API key").fontWeight(.semibold)
                    Spacer()
                    Link("Get an API key ↗", destination: URL(string: "https://platform.openai.com/api-keys")!)
                }
                SecureField(setup.hasKey ? "Replace API key" : "sk-…", text: $key)
                    .textFieldStyle(.plain).padding(12).grouped()
                if let error = setup.keyError { Text(error).fontWeight(.medium) }
                if setup.apiKey.persists && setup.allowOpenAI && !setup.hasKey && setup.keyError == nil {
                    Text("Please enter your OpenAI API key once more. Murmur no longer uses the login Keychain.")
                }
                Text(setup.apiKey.persists
                     ? "Murmur saves your key in its private Keychain on this Mac. OpenAI bills you for transcription."
                     : "This local build keeps your key only until you quit Murmur. OpenAI bills you for transcription.")
                    .foregroundStyle(.secondary)
            }
            Toggle("Allow Murmur to send my recordings to OpenAI for transcription", isOn: $consent)
                .toggleStyle(.checkbox).fontWeight(.medium)
            Text("Stopping sends the recording directly to OpenAI. Transcripts replace the clipboard. At ten minutes, recording stops and the result is copied without pasting.")
                .foregroundStyle(.secondary)
            HStack {
                Link("Privacy", destination: privacy)
                if setup.hasKey {
                    Button("Remove API key") { confirmRemoval = true }
                        .confirmationDialog("Remove this API key from Murmur?", isPresented: $confirmRemoval,
                                            titleVisibility: .visible) {
                            Button("Remove API key", role: .destructive) { save(remove: true) }
                            Button("Cancel", role: .cancel) {}
                        }
                }
                Spacer()
                Button("Cancel", action: close).keyboardShortcut(.cancelAction)
                Button("Save") { save() }.buttonStyle(PrimaryButton()).keyboardShortcut(.defaultAction)
                    .disabled(!canSave).opacity(canSave ? 1 : 0.45)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .tint(.white).buttonStyle(.plain)
        .padding(20).frame(width: panelWidth).background(Color(white: 0.063))
        .environment(\.colorScheme, .dark)
        .onDisappear { key = "" }
    }

    private func save(remove: Bool = false) {
        guard remove || canSave else { return }
        do {
            if remove { try setup.apiKey.remove() }
            else if !key.isEmpty { try setup.apiKey.save(key) }
            setup.hasKey = !remove
            setup.allowOpenAI = !remove && consent
            setup.keyError = nil
            key = ""
            close()
        } catch {
            setup.keyError = error.localizedDescription
        }
    }
}
