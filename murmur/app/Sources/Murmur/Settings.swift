import SwiftUI
import AVFoundation

@Observable @MainActor
final class Setup {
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
    var permissionsGranted: Bool { microphone == .authorized && listening && accessibility }
    var ready: Bool { connected && permissionsGranted }

    func checkKey() {
        do {
            hasKey = try Keychain.read() != nil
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

    func requestMicrophone() {
        if microphone == .notDetermined {
            Task {
                _ = await AVCaptureDevice.requestAccess(for: .audio)
                refresh()
            }
        } else {
            openPrivacy("Microphone")
        }
    }

    func requestListening() {
        if !CGRequestListenEventAccess() { openPrivacy("ListenEvent") }
        refresh()
    }

    func requestAccessibility() {
        if !CGRequestPostEventAccess() { openPrivacy("Accessibility") }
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

struct ControlPanel: View {
    let setup: Setup
    let toggle: () -> Void
    let discard: () -> Void
    let configure: () -> Void
    let quit: () -> Void
    @AppStorage(Model.preference) private var model = Model.transcribe
    @State private var showPermissions = false

    var body: some View {
        VStack(spacing: 16) {
            HStack(spacing: 9) {
                Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 38, height: 38)
                Text("Murmur").font(.system(size: 21, weight: .semibold)).tracking(-0.7)
                Spacer()
                Text(status).font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary)
            }
            if setup.activity == .transcribing {
                HStack {
                    ProgressView().controlSize(.small)
                    Text("Transcribing…")
                    Spacer()
                    Button("Cancel  ·  Esc", action: discard)
                }.frame(height: 40)
            } else if setup.activity == .recording || setup.ready {
                Button(action: toggle) {
                    HStack {
                        Image(systemName: setup.activity == .recording ? "stop.fill" : "mic.fill")
                        Text(setup.activity == .recording ? "Stop and transcribe" : "Start dictation")
                        Spacer()
                        keycap(inverted: true)
                    }
                }.buttonStyle(PrimaryButton())
                if setup.activity == .recording {
                    Button("Discard recording  ·  Esc", action: discard)
                } else {
                    VStack(spacing: 9) {
                        shortcut("Stop and paste")
                        shortcut("Paste and press Return", shift: true)
                    }
                }
            } else if !setup.connected {
                Button(action: configure) {
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Set up OpenAI").font(.system(size: 25, weight: .semibold)).tracking(-0.8)
                            Text(setup.hasKey ? "Allow transcription to start dictating." : "Add your API key to start dictating.")
                                .font(.system(size: 13)).foregroundStyle(.black.opacity(0.72))
                        }
                        Spacer()
                        Image(systemName: "arrow.right.circle.fill").font(.system(size: 26))
                    }
                    .foregroundStyle(.black).padding(16).background(.white, in: RoundedRectangle(cornerRadius: 17))
                }
            } else {
                Text("Allow the permissions below to start dictating.")
                    .frame(maxWidth: .infinity, alignment: .leading)
            }

            VStack(spacing: 0) {
                if setup.connected {
                    Button(action: configure) {
                        row("OpenAI", icon: "key") {
                            Text("Manage").foregroundStyle(.secondary)
                            Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    Divider()
                }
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
            }.disabled(setup.activity != .idle).grouped()

            VStack(spacing: 0) {
                if setup.permissionsGranted {
                    Button { showPermissions.toggle() } label: {
                        row("Permissions", icon: "lock") {
                            Text("All allowed").foregroundStyle(.secondary)
                            Image(systemName: showPermissions ? "chevron.up" : "chevron.down")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                if !setup.permissionsGranted || showPermissions {
                    if setup.permissionsGranted { Divider() }
                    permission("Microphone", "mic", "Record your voice", setup.microphone == .authorized,
                               setup.microphone == .notDetermined ? "Allow" : "Settings", setup.requestMicrophone)
                    Divider()
                    permission("Input Monitoring", "keyboard", "Detect Fn taps", setup.listening, "Allow", setup.requestListening)
                    Divider()
                    permission("Accessibility", "text.cursor", "Paste and press Return", setup.accessibility, "Allow", setup.requestAccessibility)
                }
            }.grouped()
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

    private var status: String {
        switch setup.activity {
        case .idle: setup.ready ? "Ready" : "Setup needed"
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
            .help(shift ? "Hold Shift and tap Fn to finish and press Return after pasting." : "Tap once when you finish speaking.")
    }

    private func row(_ name: String, icon: String, @ViewBuilder detail: () -> some View) -> some View {
        HStack(spacing: 8) {
            Image(systemName: icon).frame(width: 17).foregroundStyle(.secondary)
            Text(name).fontWeight(.medium)
            Spacer(minLength: 4)
            detail()
        }.frame(height: 43).contentShape(Rectangle())
    }

    private func permission(_ title: String, _ icon: String, _ usage: String, _ granted: Bool,
                            _ actionName: String, _ action: @escaping () -> Void) -> some View {
        HStack(spacing: 9) {
            Image(systemName: icon).frame(width: 17).foregroundStyle(.secondary)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).fontWeight(.medium)
                Text(usage).font(.system(size: 11)).foregroundStyle(.secondary)
            }
            Spacer()
            if granted {
                Image(systemName: "checkmark.circle.fill").accessibilityLabel("Allowed")
            } else {
                Button(action: action) {
                    Text(actionName).font(.system(size: 12, weight: .medium))
                        .padding(.horizontal, 12).padding(.vertical, 6).background(.white.opacity(0.12), in: Capsule())
                }.accessibilityLabel("Allow " + title)
            }
        }.frame(height: 52)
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
            Text(setup.hasKey ? "OpenAI settings" : "Set up OpenAI")
                .font(.system(size: 26, weight: .semibold)).tracking(-0.7)
            VStack(alignment: .leading, spacing: 9) {
                HStack {
                    Text("OpenAI API key").fontWeight(.semibold)
                    Spacer()
                    Link("Get an API key ↗", destination: URL(string: "https://platform.openai.com/api-keys")!)
                }
                SecureField(setup.hasKey ? "Saved in Keychain · Replace API key" : "sk-…", text: $key)
                    .textFieldStyle(.plain).padding(12).grouped()
                if let error = setup.keyError { Text(error).fontWeight(.medium) }
                Text("Murmur saves your API key in Keychain on this Mac. OpenAI bills your account for transcription.")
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
                        .confirmationDialog("Remove this API key from Keychain?", isPresented: $confirmRemoval,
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
            if remove { try Keychain.remove() }
            else if !key.isEmpty { try Keychain.save(key) }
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
