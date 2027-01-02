import AppKit
import Observation

extension Decimal {
    var roundedUSD: String {
        var value = self
        var rounded = Decimal()
        NSDecimalRound(&rounded, &value, 0, .plain)
        return rounded.formatted(.currency(code: "USD").precision(.fractionLength(0))
            .locale(Locale(identifier: "en_US")))
    }
}

@MainActor @Observable
final class Tracker {
    private(set) var report: Dashboard?
    private(set) var failure: Failure?
    private(set) var busy = false
    private(set) var connected = false
    private var lastAttempt: Date?
    private var updatedAt: Date?

    var updateLabel: String {
        guard let updatedAt else { return "" }
        let seconds = max(0, Int(now().timeIntervalSince(updatedAt)))
        let (count, unit) = seconds < 60 ? (seconds, "second") :
            seconds < 3600 ? (seconds / 60, "minute") : (seconds / 3600, "hour")
        let elapsed = seconds == 0 ? "just now" : "\(count) \(unit)\(count == 1 ? "" : "s") ago"
        return (stale ? "Stale · " : "Updated ") + elapsed
    }

    private var timer: Timer?
    private(set) var lookup: Task<Void, Never>?
    private var lastLookup: Date?
    private let store: CredentialStore
    private let costs: Costs
    private let now: () -> Date

    init(store: CredentialStore = CredentialStore(), costs: Costs = Costs(), now: @escaping () -> Date = Date.init) {
        self.store = store
        self.costs = costs
        self.now = now
    }

    var stale: Bool {
        guard let report else { return false }
        return failure != nil || Int(now().timeIntervalSince1970) - report.period.end >= 120
    }

    var title: String {
        guard let report else { return failure != nil ? "$— ⚠" : busy ? "$…" : "$—" }
        return report.month.total.roundedUSD + (stale ? " ⚠" : "")
    }

    func start() {
        guard timer == nil else { return }
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        NSWorkspace.shared.notificationCenter.addObserver(
            self, selector: #selector(tick), name: NSWorkspace.didWakeNotification, object: nil)
    }

    @objc func tick() {
        let date = now()
        let rollover = report.map { $0.period.today != Period(date).today } ?? false
        if rollover { report = nil }
        guard connected, !busy else { return }
        let elapsed = date.timeIntervalSince(lastAttempt ?? .distantPast)
        if rollover || elapsed >= 60 || elapsed < 0 {
            Task { await refresh() }
        }
    }

    func refresh(replacement: String? = nil) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        lastAttempt = now()
        do {
            guard let key = try replacement ?? store.read() else {
                connected = false
                report = nil
                failure = nil
                return
            }
            if replacement == nil { connected = true }
            var result = try await costs.fetch(key: key, period: Period(now()))
            // Never present yesterday’s snapshot under today’s headings.
            if result.period.today != Period(now()).today {
                result = try await costs.fetch(key: key, period: Period(now()))
            }
            guard result.period.today == Period(now()).today else { throw Failure.incomplete }
            if replacement != nil { try store.save(key) }
            connected = true
            let changed = replacement != nil || Set(result.keys) != Set(report?.keys ?? [])
            if replacement == nil { result.names = report?.names ?? [:] }
            updatedAt = now()
            report = result
            failure = nil
            if changed || now().timeIntervalSince(lastLookup ?? .distantPast) >= 3600 {
                lookup?.cancel()
                lastLookup = now()
                let ids = Set(result.keys)
                lookup = Task {
                    let names = await costs.names(key: key, ids: ids)
                    guard !Task.isCancelled else { return }
                    report?.names = names
                }
            }
        } catch {
            if report?.period.today != Period(now()).today { report = nil }
            failure = error as? Failure ?? .network
        }
    }

    func disconnect() {
        guard !busy else { return }
        do {
            try store.remove()
            lookup?.cancel()
            connected = false
            report = nil
            failure = nil
        } catch { failure = .storage }
    }
}
