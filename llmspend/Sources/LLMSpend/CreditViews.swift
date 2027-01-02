import SwiftUI

struct CreditSummary: View {
    let tracker: Tracker
    let showCents: Bool
    let action: () -> Void

    private func amount(_ value: Decimal) -> some View {
        ZStack(alignment: .trailing) {
            Text(value.usd(showCents: true)).hidden()
            Text(value.usd(showCents: showCents))
        }.monospacedDigit()
    }

    var body: some View {
        Button(action: action) {
            if let snapshot = tracker.credits, !tracker.creditsExpired {
                HStack(spacing: 4) {
                    Text("Credits:")
                    amount(snapshot.available)
                    if let expiry = snapshot.largestExpiry, let target = tracker.dailyTarget {
                        Text("• " + CreditSnapshot.dateLabel(expiry) + " •")
                        HStack(spacing: 0) {
                            amount(target)
                            Text("/day")
                        }
                    }
                }.lineLimit(1).minimumScaleFactor(0.8)
                    .help("Snapshot from " + CreditSnapshot.dateLabel(snapshot.imported)
                          + ". Target uses the days until the largest grant expires. Click to update credits.")
            } else {
                Label(tracker.creditsExpired ? "Update expired credits" : "Import credits",
                      systemImage: "arrow.down.doc")
            }
        }
        .buttonStyle(.plain).font(.caption)
    }
}

struct CreditImport: View {
    let tracker: Tracker
    let close: () -> Void
    @State private var table = ""
    @State private var message = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Link("Open OpenAI credit grants ↗", destination: URL(string: "https://platform.openai.com/settings/organization/billing/credit-grants")!)
            Text("Check the organization, then copy the complete English USD table, including the headings. Paste it below. Credits are a snapshot. Reimport to update the balance.")
                .fixedSize(horizontal: false, vertical: true)
            TextEditor(text: $table)
                .font(.system(.body, design: .monospaced))
                .accessibilityLabel("Credit grants table")
                .frame(height: 120)
                .border(.secondary.opacity(0.4))
            if !message.isEmpty { Text(message).foregroundStyle(.orange) }
            HStack {
                if tracker.credits != nil {
                    Button("Clear snapshot") {
                        do { try tracker.clearCredits(); close() }
                        catch { message = Failure.storage.rawValue }
                    }
                }
                Spacer()
                Button("Cancel", action: close).keyboardShortcut(.cancelAction)
                Button("Import") {
                    do { try tracker.importCredits(table); close() }
                    catch is CreditSnapshot.ImportError {
                        message = "Couldn’t read every grant. Copy the full table from Received through the last expiry."
                    } catch { message = Failure.storage.rawValue }
                }.keyboardShortcut(.defaultAction).disabled(table.isEmpty || tracker.busy || !tracker.connected)
            }
        }.padding(20).frame(width: 480)
    }
}
