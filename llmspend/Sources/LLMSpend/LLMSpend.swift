import SwiftUI

@main
struct LLMSpend: App {
    @NSApplicationDelegateAdaptor(Launch.self) private var launch

    var body: some Scene {
        Settings { EmptyView() }
    }
}

// Render as one template so AppKit cannot position the symbol and text
// on different baselines. macOS supplies the menu bar foreground color.
struct MenuAmount: View {
    let title: String

    var body: some View {
        HStack(alignment: .center, spacing: 3) {
            Image(systemName: "sparkles").font(.system(size: 12, weight: .medium)).offset(y: 0.5)
            Text(title).font(.system(size: 13, weight: .medium)).monospacedDigit()
        }
        .fixedSize()
        .frame(height: 18)
    }

    @MainActor func template() -> NSImage? {
        let renderer = ImageRenderer(content: foregroundStyle(.black))
        renderer.scale = 2
        let image = renderer.nsImage
        image?.isTemplate = true
        return image
    }
}

@MainActor
final class Launch: NSObject, NSApplicationDelegate {
    let tracker = Tracker()
    private var setupWindow: NSWindow?

    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private let popover = NSPopover()

    private func updateTitle() {
        withObservationTracking {
            let image = MenuAmount(title: tracker.title).template()
            item.button?.image = image
            item.button?.title = image == nil ? tracker.title : ""
            item.button?.setAccessibilityLabel("LLM Spend " + tracker.title)
        } onChange: {
            Task { @MainActor [weak self] in self?.updateTitle() }
        }
    }

    @objc private func toggle() {
        guard let button = item.button else { return }
        if popover.isShown {
            popover.performClose(nil)
        } else {
            popover.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
            popover.contentViewController?.view.window?.makeKey()
        }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        item.button?.target = self
        item.button?.action = #selector(toggle)
        item.button?.toolTip = "LLM Spend · Rounded up to whole USD · Click for cents"
        popover.behavior = .transient
        popover.contentViewController = NSHostingController(rootView: Panel(tracker: tracker))
        updateTitle()
        Task {
            await tracker.refresh()
            if CommandLine.arguments.contains("--check-connection") {
                await tracker.lookup?.value
                if let report = tracker.report {
                    print("Costs connected. Grouped by key: \(report.grouped). Resolved key names: \(!report.names.isEmpty).")
                } else {
                    print(tracker.failure?.rawValue ?? "No key configured.")
                }
                NSApp.terminate(nil)
                return
            }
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
                Label("LLM Spend", systemImage: "sparkles").font(.headline)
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
                        .confirmationDialog("Remove the Admin key from this Mac?", isPresented: $removing) {
                            Button("Disconnect", role: .destructive) { tracker.disconnect() }
                        }
                }
                Spacer()
                Button("Quit") { NSApp.terminate(nil) }.keyboardShortcut("q")
            }.disabled(tracker.busy)
        }
        .padding(18).frame(width: tracker.connected && !editing ? 590 : 354)
        .onDisappear { credential = ""; editing = false }
    }

    private var setup: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Connect your OpenAI organization").font(.headline)
            Text("Set Usage API Scope to Read on a restricted Admin key. For key names, also set Organization Administration to Read. The key is stored unencrypted in an owner-only file in Application Support.")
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
    let report: Dashboard
    let stale: Bool

    var body: some View {
        let date = Date(timeIntervalSince1970: Double(report.period.end))
        let stamp = date.formatted(Date.FormatStyle(timeZone: .gmt).day().month().hour().minute())
        let keys = report.keys
        HStack {
            Text("OpenAI organization").font(.headline)
            Spacer()
            Text((stale ? "Stale · " : "Updated ") + stamp + " UTC")
                .font(.caption).foregroundStyle(stale ? Color.orange : .secondary)
        }
        HStack(spacing: 10) {
            Text("API key").frame(maxWidth: .infinity, alignment: .leading)
            ForEach(report.columns, id: \.0) { label, _ in
                Text(label)
                    .frame(width: 91, alignment: .trailing)
            }
        }.font(.headline).foregroundStyle(.secondary)
        row("Total", id: nil).font(.system(size: 17, weight: .semibold))
        Divider()
        if !keys.isEmpty {
            ScrollView {
                VStack(spacing: 0) {
                    ForEach(keys, id: \.self) { id in
                        row(report.label(id), id: id).frame(height: 28)
                    }
                }
            }.frame(height: CGFloat(min(keys.count, 9) * 28))
        } else if report.grouped {
            Text("No charges reported in these periods.")
        }
        VStack(alignment: .leading, spacing: 4) {
            if !report.grouped {
                Text("Per-key breakdown unavailable. Totals include all charges.")
            }
            if keys.contains(where: { !$0.isEmpty && report.names[$0] == nil }) {
                Text("IDs shown where key names are unavailable.")
            }
            Text("All dates UTC · 7D includes today and the previous six days · Costs may lag.")
        }.font(.caption).foregroundStyle(.secondary)
    }

    private func row(_ name: String, id: String?) -> some View {
        HStack(spacing: 10) {
            Text(name).lineLimit(1).truncationMode(.middle)
                .frame(maxWidth: .infinity, alignment: .leading)
                .help([name, id ?? ""].filter { !$0.isEmpty }.joined(separator: " · "))
            ForEach(report.columns, id: \.0) { _, column in
                let amount = id.map { (column.amounts[$0] ?? 0).usd } ?? column.total.usd
                Text(amount).monospacedDigit().lineLimit(1).minimumScaleFactor(0.55)
                    .frame(width: 91, alignment: .trailing)
            }
        }
    }
}
