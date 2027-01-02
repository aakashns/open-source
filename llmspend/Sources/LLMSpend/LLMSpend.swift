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
            Image(systemName: "sparkle").font(.system(size: 12, weight: .medium)).offset(y: 0.5)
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
    private var creditsWindow: NSWindow?

    private func showCredits() {
        popover.performClose(nil)
        if let creditsWindow, creditsWindow.isVisible {
            creditsWindow.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            return
        }
        let window = NSWindow(contentViewController: NSHostingController(
            rootView: CreditImport(tracker: tracker) { [weak self] in self?.creditsWindow?.close() }))
        window.title = "Import OpenAI credits"
        window.styleMask = [.titled, .closable]
        window.isReleasedWhenClosed = false
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        creditsWindow = window
    }

    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private let popover = NSPopover()

    private func updateTitle() {
        withObservationTracking {
            let image = MenuAmount(title: tracker.title).template()
            item.button?.image = image
            item.button?.title = image == nil ? tracker.title : ""
            item.button?.setAccessibilityLabel("OpenAI Spend " + tracker.title)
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
        item.button?.toolTip = "OpenAI Spend · Month to date in USD"
        popover.behavior = .transient
        popover.contentViewController = NSHostingController(rootView: Panel(tracker: tracker, showCredits: { [weak self] in self?.showCredits() }))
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
                print("Credit snapshot loaded: \(tracker.credits != nil).")
                NSApp.terminate(nil)
                return
            }
            tracker.start()
            if tracker.connected {
                if CommandLine.arguments.contains("--import-credits") { showCredits() }
                return
            }
            let window = NSWindow(contentViewController: NSHostingController(
                rootView: Panel(tracker: tracker, onboarding: true)))
            window.title = "OpenAI Spend"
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
    var showCredits: () -> Void = {}
    @AppStorage("showCents") private var showCents = false
    @State private var editing = false
    @State private var credential = ""
    @State private var removing = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Label("OpenAI Spend", systemImage: "sparkle").font(.headline)
                Spacer()
                if tracker.busy { ProgressView().controlSize(.small) }
                if !editing, tracker.report != nil {
                    TimelineView(.periodic(from: .now, by: 1)) { _ in
                        Text(tracker.stale ? "UTC • 7D excludes today • Stale" : "UTC • 7D excludes today")
                            .help(tracker.updateLabel)
                            .font(.caption).monospacedDigit()
                            .foregroundStyle(tracker.stale ? Color.orange : .secondary)
                    }
                }
                if !onboarding {
                    Button { Task { await tracker.refresh() } } label: {
                        Image(systemName: "arrow.clockwise")
                    }.help("Refresh").disabled(tracker.busy)
                    if tracker.connected && !editing {
                        Toggle(isOn: $showCents) {
                            Text(".00").monospacedDigit().frame(width: 26)
                        }
                        .toggleStyle(.button)
                        .accessibilityLabel("Show cents")
                        .help(showCents ? "Hide cents" : "Show cents")
                    }
                }
            }
            if let failure = tracker.failure {
                Label(failure.rawValue, systemImage: "exclamationmark.triangle.fill")
                    .foregroundStyle(.orange).fixedSize(horizontal: false, vertical: true)
            }
            if editing || !tracker.connected {
                setup
            } else if let report = tracker.report {
                Breakdown(report: report, showCents: showCents)
            } else if tracker.busy {
                Text("Fetching organization costs…")
            }
            Divider()
            HStack {
                if tracker.connected && !editing {
                    Button("Replace key") { editing = true }
                    Button("Disconnect") { removing = true }
                        .confirmationDialog("Remove the Admin key from this Mac?", isPresented: $removing) {
                            Button("Disconnect", role: .destructive) {
                                tracker.disconnect()
                            }
                        }
                    CreditSummary(tracker: tracker, showCents: showCents, action: showCredits)
                        .padding(.leading, 6)
                }
                Spacer()
                Button("Quit") { NSApp.terminate(nil) }.keyboardShortcut("q")
            }.disabled(tracker.busy)
        }
        .padding(18).frame(width: tracker.connected && !editing ? 610 : 354)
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
    let showCents: Bool
    private let amountWidth: CGFloat = 92

    var body: some View {
        let keys = report.keys
        HStack(spacing: 10) {
            Text("API key").frame(maxWidth: .infinity, alignment: .leading)
            ForEach(report.columns, id: \.0) { label, _ in
                Text(label)
                    .frame(width: amountWidth, alignment: .trailing)
            }
        }.font(.headline).foregroundStyle(.secondary)
        row("Total", id: nil).frame(height: 21).font(.system(size: 17, weight: .semibold))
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
        Group {
            if !report.grouped {
                Text("Per-key breakdown unavailable. Totals include all charges.")
            }
            if keys.contains(where: { !$0.isEmpty && report.names[$0] == nil }) {
                Text("IDs shown where key names are unavailable.")
            }
        }.font(.caption).foregroundStyle(.secondary)
    }

    private func row(_ name: String, id: String?) -> some View {
        HStack(spacing: 10) {
            Text(name).lineLimit(1).truncationMode(.middle)
                .frame(maxWidth: .infinity, alignment: .leading)
                .help([name, id ?? ""].filter { !$0.isEmpty }.joined(separator: " · "))
            ForEach(report.columns, id: \.0) { _, column in
                let amount = id.map { column.amounts[$0] ?? 0 } ?? column.total
                Text(amount.usd(showCents: showCents)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.55)
                    .frame(width: amountWidth, alignment: .trailing)
            }
        }
    }
}
