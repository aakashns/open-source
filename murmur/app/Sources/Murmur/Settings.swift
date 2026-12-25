import SwiftUI
import AVFoundation

@Observable @MainActor
final class Setup {
    var hasKey = false
    var keyError: String?
    var microphone = AVCaptureDevice.authorizationStatus(for: .audio)
    var listening = CGPreflightListenEventAccess()
    var accessibility = CGPreflightPostEventAccess()
    var allowOpenAI = UserDefaults.standard.bool(forKey: "allowOpenAI") {
        didSet { UserDefaults.standard.set(allowOpenAI, forKey: "allowOpenAI") }
    }

    var ready: Bool { hasKey && allowOpenAI && microphone == .authorized && listening && accessibility }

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

struct SettingsView: View {
    @Bindable var setup: Setup
    @State private var key = ""
    @AppStorage(Model.preference) private var model = Model.transcribe

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack(spacing: 12) {
                Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 56, height: 56)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Murmur").font(.title.bold())
                    Text("Tap Fn to start. Tap once to paste or twice within two seconds to paste and press Return.")
                        .foregroundStyle(.secondary)
                }
            }
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Text("OpenAI API key").fontWeight(.semibold)
                    Spacer()
                    if setup.hasKey {
                        Label("Saved in Keychain", systemImage: "checkmark").foregroundStyle(.secondary)
                        Button("Remove", role: .destructive) { save(remove: true) }.buttonStyle(.link)
                    }
                }
                HStack {
                    SecureField(setup.hasKey ? "Enter a replacement key" : "sk-…", text: $key)
                        .textFieldStyle(.roundedBorder)
                        .onSubmit { if !key.isEmpty { save() } }
                    Button(setup.hasKey ? "Replace" : "Save") { save() }
                        .disabled(key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                if let error = setup.keyError {
                    Text(error).foregroundStyle(.red)
                }
                HStack {
                    Text("Transcription model")
                    Spacer()
                    Picker("Transcription model", selection: $model) {
                        ForEach(Model.allCases, id: \.self) { option in
                            Text(option.rawValue + (option == .transcribe ? "" : " (legacy)")).tag(option)
                        }
                    }.labelsHidden().fixedSize()
                }
                Toggle("Allow Murmur to send my recordings to OpenAI for transcription", isOn: $setup.allowOpenAI)
                    .fixedSize(horizontal: false, vertical: true)
                Text("OpenAI API charges may apply. Transcripts replace your clipboard contents. At 10 minutes, recording stops and the transcript is copied without pasting.")
                    .font(.callout).foregroundStyle(.secondary)
            }
            Divider()
            VStack(alignment: .leading, spacing: 14) {
                permission("Microphone", "Record your voice", "mic", setup.microphone == .authorized,
                           setup.microphone == .notDetermined ? "Allow…" : "Open Settings…", setup.requestMicrophone)
                permission("Input Monitoring", "Detect Fn taps and cursor changes", "keyboard", setup.listening,
                           "Open Settings…", setup.requestListening)
                permission("Accessibility", "Paste text and press Return", "text.cursor", setup.accessibility,
                           "Open Settings…", setup.requestAccessibility)
            }
            HStack {
                Link("Support", destination: URL(string: "https://murmur.aak.sh/")!)
                Spacer()
                Link("Privacy Policy", destination: URL(string: "https://murmur.aak.sh/privacy/")!)
            }.font(.callout)
        }
        .tint(.primary)
        .padding(.horizontal, 26).padding(.vertical, 22)
        .frame(width: 458, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
        .onDisappear { key = "" }
    }

    private func permission(_ title: String, _ detail: String, _ icon: String, _ enabled: Bool,
                            _ button: String, _ action: @escaping () -> Void) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon).font(.title2).foregroundStyle(.secondary).frame(width: 26)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).fontWeight(.medium)
                Text(detail).foregroundStyle(.secondary).font(.callout)
            }
            Spacer()
            if enabled {
                Label("Allowed", systemImage: "checkmark.circle.fill").foregroundStyle(.primary)
            } else {
                Button(button, action: action)
            }
        }
    }

    private func save(remove: Bool = false) {
        do {
            if remove { try Keychain.remove() } else { try Keychain.save(key) }
            key = ""
            setup.hasKey = !remove
            setup.keyError = nil
        } catch {
            setup.keyError = error.localizedDescription
        }
    }
}
