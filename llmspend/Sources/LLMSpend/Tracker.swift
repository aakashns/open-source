import AppKit
import Observation

extension Decimal {
    var usd: String {
        formatted(.currency(code: "USD").locale(Locale(identifier: "en_US")))
    }
}

@MainActor @Observable
final class Tracker {
    private(set) var report: Report?
    private(set) var failure: Failure?
    private(set) var busy = false
    private(set) var connected = false
    private var lastAttempt: Date?
    private var timer: Timer?
    private let store: Keychain
    private let costs: Costs
    private let now: () -> Date

    init(store: Keychain = Keychain(), costs: Costs = Costs(), now: @escaping () -> Date = Date.init) {
        self.store = store
        self.costs = costs
        self.now = now
    }

    var stale: Bool {
        guard let report else { return false }
        return failure != nil || Int(now().timeIntervalSince1970) - report.period.end >= 600
    }

    var title: String {
        guard let report else { return failure != nil ? "$— ⚠" : busy ? "$…" : "$—" }
        return report.total.usd + (stale ? " ⚠" : "")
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
        let rollover = report.map { $0.period.start != Period(date).start } ?? false
        if rollover { report = nil }
        guard connected, !busy else { return }
        let elapsed = date.timeIntervalSince(lastAttempt ?? .distantPast)
        if rollover || elapsed >= 300 || elapsed < 0 {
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
            // The API requires a nonempty interval, even when connecting at midnight.
            let period = Period(now())
            if period.start == period.end {
                try await Task.sleep(for: .seconds(1))
            }
            var result = try await costs.fetch(key: key, period: Period(now()))
            // A request can finish after midnight or resume after sleep.
            if result.period.start != Period(now()).start {
                result = try await costs.fetch(key: key, period: Period(now()))
            }
            guard result.period.start == Period(now()).start else { throw Failure.incomplete }
            if replacement != nil { try store.save(key) }
            connected = true
            report = result
            failure = nil
        } catch {
            if report?.period.start != Period(now()).start { report = nil }
            failure = error as? Failure ?? .network
        }
    }

    func disconnect() {
        guard !busy else { return }
        do {
            try store.remove()
            connected = false
            report = nil
            failure = nil
        } catch { failure = .keychain }
    }
}
