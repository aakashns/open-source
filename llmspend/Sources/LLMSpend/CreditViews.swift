import SwiftUI

struct CreditSummary: View {
    let tracker: Tracker
    let showCents: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            if let snapshot = tracker.credits, !tracker.creditsExpired {
                HStack(spacing: 14) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Credits " + snapshot.available.usd(showCents: showCents))
                            .fontWeight(.medium).monospacedDigit()
                            .frame(width: 132, alignment: .leading)
                        Text("As of " + CreditSnapshot.dateLabel(snapshot.imported))
                            .foregroundStyle(.secondary)
                    }
                    if let expiry = snapshot.largestExpiry {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Largest grant expires")
                            Text(CreditSnapshot.dateLabel(expiry)).foregroundStyle(.secondary)
                        }
                    }
                }.lineLimit(1).minimumScaleFactor(0.8)
            } else {
                Label(tracker.creditsExpired ? "Update expired credits" : "Import credits",
                      systemImage: "arrow.down.doc")
            }
        }
        .buttonStyle(.plain).font(.caption)
        .help("Import a snapshot from OpenAI Billing. Credits are separate from the live spend refresh.")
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
