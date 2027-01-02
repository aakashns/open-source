import SwiftUI

@main
struct LLMSpend: App {
    @NSApplicationDelegateAdaptor(Launch.self) private var launch

    private var tracker: Tracker { launch.tracker }

    var body: some Scene {
        MenuBarExtra {
            Panel(tracker: tracker)
        } label: {
            Text(tracker.title)
                .accessibilityLabel("LLM Spend " + tracker.title)
        }
        .menuBarExtraStyle(.window)
    }
}

@MainActor
final class Launch: NSObject, NSApplicationDelegate {
    let tracker = Tracker()
    private var setupWindow: NSWindow?

    func applicationDidFinishLaunching(_ notification: Notification) {
        Task {
            await tracker.refresh()
            tracker.start()
            guard !tracker.connected else { return }
            let window = NSWindow(contentViewController: NSHostingController(
                rootView: Panel(tracker: tracker, onboarding: true)))
            window.title = "LLM Spend"
            window.styleMask = [.titled, .closable]
            window.isReleasedWhenClosed = false
            window.center()
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            setupWindow = window
            withObservationTracking {
                _ = tracker.connected
            } onChange: {
                Task { @MainActor [weak self] in self?.setupWindow?.close() }
            }
        }
    }
}

struct Panel: View {
    let tracker: Tracker
    var onboarding = false
    @State private var editing = false
    @State private var credential = ""
    @State private var removing = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Label("LLM Spend", systemImage: "chart.bar.fill").font(.headline)
                Spacer()
                if tracker.busy { ProgressView().controlSize(.small) }
                if !onboarding {
                    Button { Task { await tracker.refresh() } } label: {
                        Image(systemName: "arrow.clockwise")
                    }.help("Refresh").disabled(tracker.busy)
                }
            }
            if let failure = tracker.failure {
                Label(failure.rawValue, systemImage: "exclamationmark.triangle.fill")
                    .foregroundStyle(.orange).fixedSize(horizontal: false, vertical: true)
            }
            if editing || !tracker.connected {
                setup
            } else if let report = tracker.report {
                Breakdown(report: report, stale: tracker.stale)
            } else if tracker.busy {
                Text("Fetching organization costs…")
            }
            Divider()
            HStack {
                if tracker.connected && !editing {
                    Button("Replace key") { editing = true }
                    Button("Disconnect") { removing = true }
                        .confirmationDialog("Remove the Admin key from Keychain?", isPresented: $removing) {
                            Button("Disconnect", role: .destructive) { tracker.disconnect() }
                        }
                }
                Spacer()
                Button("Quit") { NSApp.terminate(nil) }.keyboardShortcut("q")
            }.disabled(tracker.busy)
        }
        .padding(18).frame(width: 354)
        .onDisappear { credential = ""; editing = false }
    }

    private var setup: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Connect your OpenAI organization").font(.headline)
            Text("Create a restricted Admin key with Usage API Scope set to Read. The verified key is saved in macOS Keychain.")
                .foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            Link("Open Admin keys ↗", destination: URL(string: "https://platform.openai.com/settings/organization/admin-keys")!)
            SecureField("OpenAI Admin API key", text: $credential)
                .textFieldStyle(.roundedBorder)
            HStack {
                Button("Connect") {
                    let key = credential.trimmingCharacters(in: .whitespacesAndNewlines)
                    credential = ""
                    Task {
                        await tracker.refresh(replacement: key)
                        if tracker.failure == nil { editing = false }
                    }
                }.buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
                    .disabled(credential.isEmpty || credential.contains(where: \.isWhitespace))
                if editing {
                    Button("Cancel") { credential = ""; editing = false }
                }
            }
        }.disabled(tracker.busy)
    }
}

struct Breakdown: View {
    let report: Report
    let stale: Bool

    var body: some View {
        let date = Date(timeIntervalSince1970: Double(report.period.end))
        let month = date.formatted(Date.FormatStyle(timeZone: .gmt).month(.wide).year())
        let stamp = date.formatted(Date.FormatStyle(timeZone: .gmt).day().month().hour().minute())
        VStack(alignment: .leading, spacing: 6) {
            Text("OpenAI organization · " + month + " UTC").foregroundStyle(.secondary)
            Text(report.total.usd).font(.system(size: 34, weight: .semibold)).monospacedDigit()
                .lineLimit(1).minimumScaleFactor(0.55)
            Text((stale ? "Stale · " : "Updated ") + stamp + " UTC")
                .font(.caption).foregroundStyle(stale ? Color.orange : .secondary)
        }
        Divider()
        if !report.grouped {
            Text("Per-key breakdown unavailable. Total includes all charges.")
        } else if report.charges.isEmpty {
            Text("No charges reported this month.")
        } else {
            Text("By API key").font(.headline)
            let keys = report.charges.keys.sorted {
                if $0.isEmpty || $1.isEmpty { return !$0.isEmpty }
                return report.charges[$0]! > report.charges[$1]!
            }
            ScrollView {
                VStack(spacing: 0) {
                    ForEach(keys, id: \.self) { id in
                        HStack {
                            Text(id.isEmpty ? "Unattributed" : id)
                                .lineLimit(1).truncationMode(.middle).help(id)
                            Spacer()
                            Text(report.charges[id]!.usd).monospacedDigit().fixedSize()
                        }.frame(height: 27)
                    }
                }
            }.frame(height: CGFloat(min(keys.count, 8) * 27))
        }
        Text("Reported USD costs may lag. Final invoice may differ.")
            .font(.caption).foregroundStyle(.secondary)
    }
}
