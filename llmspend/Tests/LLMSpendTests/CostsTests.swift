import SwiftUI
import Testing
@testable import LLMSpend

private let date = Date(timeIntervalSince1970: 1709251199) // Feb 29 2024 23:59:59 UTC
private let first = #"{"data":[{"start_time":1709164800,"end_time":1709251200,"results":[{"amount":{"currency":"usd","value":0.003},"api_key_id":"a"},{"amount":{"currency":"usd","value":2},"api_key_id":null}]}],"has_more":true,"next_page":"page/2"}"#
private let last = #"{"data":[{"start_time":1709164800,"end_time":1709251200,"results":[{"amount":{"currency":"usd","value":0.003},"api_key_id":"a"},{"amount":{"currency":"usd","value":-1},"api_key_id":"b"}]}],"next_page":null}"#

private let marchFirst = last.replacingOccurrences(
    of: #"}],"next_page""#,
    with: #"},{"start_time":1709251200,"end_time":1709337600,"results":[]}],"next_page""#)

@Test func leapMonthAndPagination() async throws {
    let costs = Costs { request in
        let url = try #require(request.url)
        #expect(url.host == "api.openai.com")
        #expect(url.path == "/v1/organization/costs")
        #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer fixture")
        let query = try #require(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
        #expect(query.contains(URLQueryItem(name: "start_time", value: "1706745600")))
        #expect(query.contains(URLQueryItem(name: "end_time", value: "1709251200")))
        #expect(query.contains(URLQueryItem(name: "group_by", value: "api_key_id")))
        #expect(!query.contains { $0.name == "api_key_ids" })
        let second = query.contains(URLQueryItem(name: "page", value: "page/2"))
        return (Data((second ? last : first).utf8), 200)
    }
    let report = try await costs.fetch(key: "fixture", period: Period(date))
    #expect(report.month.amounts == ["a": 0.006, "b": -1, "": 2])
    #expect(report.month.total == Decimal(string: "1.006"))
    #expect(Period(date.addingTimeInterval(1)).start == 1709251200)
}

@Test func fallback() async throws {
    let costs = Costs { request in
        if request.url?.query?.contains("group_by") == true { return (Data(), 400) }
        return (Data(#"{"data":[{"start_time":1709164800,"end_time":1709251200,"results":[{"amount":{"value":99,"currency":"USD"}}]}]}"#.utf8), 200)
    }
    let report = try await costs.fetch(key: "fixture", period: Period(date))
    #expect(!report.grouped)
    #expect(report.month.total == 99)
}

@Test(arguments: [first, last.replacingOccurrences(of: "usd", with: "eur"),
                  #"{"data":[],"has_more":true}"#, #"{"data":[{"start_time":1709164800,"end_time":1709251200,"results":[{}]}]}"#, "bad response"])
func incomplete(body: String) async {
    let costs = Costs { _ in (Data(body.utf8), 200) }
    await #expect(throws: Failure.incomplete) {
        try await costs.fetch(key: "fixture", period: Period(date))
    }
}

@Test(arguments: [401, 403, 429, 500])
func errors(code: Int) async {
    let costs = Costs { _ in (Data("private response".utf8), code) }
    let expected: Failure = code == 429 ? .rate : code == 500 ? .network : .access
    await #expect(throws: expected) {
        try await costs.fetch(key: "fixture", period: Period(date))
    }
}

@MainActor @Test func lifecycle() async throws {
    let store = CredentialStore(directory: URL.temporaryDirectory.appending(path: UUID().uuidString))
    defer { try? FileManager.default.removeItem(at: store.directory) }
    let costs = Costs { request in
        if request.value(forHTTPHeaderField: "Authorization") == "Bearer invalid" {
            return (Data(), 403)
        }
        let march = request.url?.query?.contains("end_time=1709337600") == true
        return (Data((march ? marchFirst : last).utf8), 200)
    }
    var clock = date
    let tracker = Tracker(store: store, costs: costs, now: { clock })
    await tracker.refresh()
    #expect(!tracker.connected)
    await tracker.refresh(replacement: "fixture")
    #expect(try store.read() == "fixture")
    #expect(!tracker.stale)
    await tracker.refresh(replacement: "invalid")
    #expect(try store.read() == "fixture")
    #expect(tracker.stale)
    #expect(tracker.title.contains("⚠"))
    await tracker.refresh(replacement: "updated")
    #expect(try store.read() == "updated")
    clock.addTimeInterval(2)
    tracker.tick()
    #expect(tracker.report == nil)
    await tracker.refresh()
    #expect(tracker.report?.period.start == 1709251200)
    tracker.disconnect()
    #expect(try store.read() == nil)
    #expect(tracker.report == nil)
}

@MainActor @Test func renderPanel() async throws {
    let store = CredentialStore(directory: URL.temporaryDirectory.appending(path: UUID().uuidString))
    defer { try? FileManager.default.removeItem(at: store.directory) }
    let costs = Costs { request in
        let url = try #require(request.url)
        if url.path.hasSuffix("/projects") {
            return (Data(#"{"data":[{"id":"proj_demo"}],"has_more":false}"#.utf8), 200)
        }
        if url.path.hasSuffix("/api_keys") {
            return (Data(#"{"data":[{"id":"key_demoA","name":"Production reporting service 2026"},{"id":"key_demoB","name":"Playground"}],"has_more":false}"#.utf8), 200)
        }
        func bucket(_ day: Int, _ a: String, _ b: String, _ other: String) -> String {
            #"{"start_time":\#(day),"end_time":\#(day + 86400),"results":[{"amount":{"currency":"usd","value":\#(a)},"api_key_id":"key_demoA"},{"amount":{"currency":"usd","value":\#(b)},"api_key_id":"key_demoB"},{"amount":{"currency":"usd","value":\#(other)}}]}"#
        }
        let buckets = [
            bucket(1706745600, "60.55", "30.12", "2.80"),
            bucket(1708732800, "13.50", "6.20", "0.70"),
            bucket(1709078400, "4.08", "2.14", "0.10"),
            bucket(1709164800, "3.07", "1.06", "0.20")
        ]
        let json = #"{"data":[\#(buckets.joined(separator: ","))]}"#
        return (Data(json.utf8), 200)
    }
    var clock = date.addingTimeInterval(-3600)
    let tracker = Tracker(store: store, costs: costs, now: { clock })
    await tracker.refresh(replacement: "fixture")
    #expect(tracker.title == "$125")
    #expect(tracker.report?.columns.map { $0.0 } == ["Feb", "7D", "Today"])
    #expect(tracker.report?.columns.map { $0.1.total.roundedUSD } == ["$125", "$27", "$5"])
    await tracker.lookup?.value
    #expect(tracker.updateLabel == "Last refreshed 0s ago")
    clock.addTimeInterval(1)
    #expect(tracker.updateLabel == "Last refreshed 1s ago")
    clock.addTimeInterval(2)
    #expect(tracker.updateLabel == "Last refreshed 3s ago")
    #expect(tracker.report?.label("key_demoA") == "Production reporting service 2026")
    try tracker.importCredits(sampleGrants)
    _ = NSApplication.shared
    let suite = "sh.aak.llmspend.tests." + UUID().uuidString
    let preferences = try #require(UserDefaults(suiteName: suite))
    defer { preferences.removePersistentDomain(forName: suite) }
    var size: NSSize?
    for cents in [false, true] {
        preferences.set(cents, forKey: "showCents")
        let view = NSHostingView(rootView: Panel(tracker: tracker)
            .defaultAppStorage(preferences).background(Color(white: 0.12)).environment(\.colorScheme, .dark))
        view.appearance = NSAppearance(named: .darkAqua)
        view.setFrameSize(view.fittingSize)
        let window = NSWindow(contentRect: view.bounds, styleMask: .borderless, backing: .buffered, defer: false)
        window.contentView = view
        view.layoutSubtreeIfNeeded()
        #expect(view.bounds.width == 610)
        if let size { #expect(view.bounds.size == size) }
        size = view.bounds.size
        if let path = ProcessInfo.processInfo.environment[cents ? "CENTS_PNG" : "PANEL_PNG"] {
            let rep = try #require(view.bitmapImageRepForCachingDisplay(in: view.bounds))
            view.cacheDisplay(in: view.bounds, to: rep)
            let data = try #require(rep.representation(using: .png, properties: [:]))
            try data.write(to: URL(fileURLWithPath: path))
        }
    }
    #expect(tracker.title == "$125")
    clock.addTimeInterval(57)
    #expect(tracker.updateLabel == "Last refreshed 1m ago")
    clock.addTimeInterval(60)
    #expect(tracker.updateLabel == "Last refreshed 2m ago")
    clock.addTimeInterval(3480)
    #expect(tracker.updateLabel == "Last refreshed 1h ago")
}

@Test func newMonthIncludesPriorDays() async throws {
    let midnight = date.addingTimeInterval(1)
    let period = Period(midnight)
    #expect(period.today == period.start)
    #expect(period.week == 1708646400)
    let costs = Costs { request in
        #expect(request.url?.query?.contains("start_time=1708646400") == true)
        #expect(request.url?.query?.contains("bucket_width=1d") == true)
        return (Data(marchFirst.utf8), 200)
    }
    let report = try await costs.fetch(key: "fixture", period: period)
    #expect(report.keys.count == 2)
    #expect(report.month.total == 0)
    #expect(report.today.total == 0)
    #expect(report.week.total == -0.997)
    #expect(report.period.month == "Mar")
}

@Test func directoryPaginationAndDuplicateNames() async {
    let costs = Costs { request in
        let url = try #require(request.url)
        if url.path.hasSuffix("/projects") {
            return (Data(#"{"data":[{"id":"proj_test"}],"has_more":false}"#.utf8), 200)
        }
        #expect(url.path == "/v1/organization/projects/proj_test/api_keys")
        if url.query?.contains("after=key_abc") == true {
            return (Data(#"{"data":[{"id":"key_def","name":"App"}],"has_more":false}"#.utf8), 200)
        }
        return (Data(#"{"data":[{"id":"key_abc","name":"App"}],"has_more":true,"last_id":"key_abc"}"#.utf8), 200)
    }
    var report = Dashboard(period: Period(date), grouped: true)
    report.names = await costs.names(key: "fixture", ids: ["key_abc", "key_def"])
    #expect(report.names.count == 2)
    #expect(report.label("key_abc") != report.label("key_def"))
    #expect(report.label("unknown") == "unknown")
    #expect(report.label("") == "Unattributed")
    let denied = Costs { _ in (Data(), 403) }
    #expect(await denied.names(key: "fixture", ids: ["key_abc"]).isEmpty)
}

@Test func menuRounding() {
    #expect(Decimal(0).usd(showCents: true) == "$0.00")
    #expect(Decimal(string: "2.495")?.usd(showCents: true) == "$2.50")
    #expect(Decimal(string: "2.495")?.roundedUSD == "$3")
    #expect(Decimal(0).roundedUSD == "$0")
    #expect(Decimal(13).roundedUSD == "$13")
    #expect(Decimal(string: "0.0001")?.roundedUSD == "$1")
    #expect(Decimal(string: "0.0001")?.usd(showCents: true) == "$0.01")
    #expect(Decimal(string: "1.01")?.usd(showCents: true) == "$1.01")
    #expect(Decimal(string: "1.0101")?.usd(showCents: true) == "$1.02")
    #expect(Decimal(string: "2.49")?.roundedUSD == "$3")
    #expect(Decimal(string: "2.50")?.roundedUSD == "$3")
    #expect(Decimal(string: "-2.50")?.roundedUSD == "-$2")
    #expect(Decimal(string: "-1.25")?.roundedUSD == "-$1")
}

@Test func storagePermissions() throws {
    let store = CredentialStore(directory: URL.temporaryDirectory.appending(path: UUID().uuidString))
    defer { try? FileManager.default.removeItem(at: store.directory) }
    try store.save("fixture")
    #expect(try store.read() == "fixture")
    try FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: store.file.path)
    #expect(throws: Failure.storage) { try store.read() }
    try store.remove()
    #expect(try store.read() == nil)
}

@MainActor @Test func minuteRefresh() async throws {
    let store = CredentialStore(directory: URL.temporaryDirectory.appending(path: UUID().uuidString))
    defer { try? FileManager.default.removeItem(at: store.directory) }
    let costs = Costs { _ in (Data(last.utf8), 200) }
    var clock = date.addingTimeInterval(-3600)
    let tracker = Tracker(store: store, costs: costs, now: { clock })
    await tracker.refresh(replacement: "fixture")
    let initial = try #require(tracker.report?.period.end)
    clock.addTimeInterval(59)
    tracker.tick()
    await Task.yield()
    #expect(tracker.report?.period.end == initial)
    clock.addTimeInterval(1)
    tracker.tick()
    for _ in 0..<100 where tracker.report?.period.end == initial {
        try await Task.sleep(for: .milliseconds(10))
    }
    #expect(tracker.report?.period.end == initial + 60)
}

@MainActor @Test func menuIconAndAmount() throws {
    let amount = MenuAmount(title: "$125")
    let image = try #require(amount.template())
    #expect(image.isTemplate)
    #expect(image.size.height == 18)
    #expect(image.size.width < 65)
    if let path = ProcessInfo.processInfo.environment["MENU_PNG"] {
        let renderer = ImageRenderer(content: amount.foregroundStyle(.white)
            .padding(.horizontal, 8).frame(height: 24).background(Color(white: 0.13)))
        renderer.scale = 2
        let cg = try #require(renderer.cgImage)
        let data = try #require(NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:]))
        try data.write(to: URL(fileURLWithPath: path))
    }
}

@Test func sevenFullDaysExcludeToday() {
    let period = Period(date)
    var report = Dashboard(period: period, grouped: true)
    for daysAgo in 0...8 {
        report.add(1, id: "day-\(daysAgo)", day: period.today - daysAgo * 86400)
    }
    #expect(report.week.total == 7)
    #expect(Set(report.week.amounts.keys) == Set((1...7).map { "day-\($0)" }))
    #expect(report.today.amounts == ["day-0": 1])
    #expect(report.month.total == 9)
}

private let sampleGrants = """
Received\tState\tBalance\tExpires
Jan 1, 2024\tExpired\t$299.00 / $300.00\tFeb 1, 2024
Feb 1, 2024\tAvailable\t$125.40 / $2,500.00\tDec 1, 2024
Feb 2, 2024\tAvailable\t$1,000.00 / $1,250.00\tJan 1, 2025
"""

@Test func creditGrants() throws {
    let credits = try CreditSnapshot(table: sampleGrants, now: date)
    #expect(credits.available == Decimal(string: "1125.40"))
    #expect(try #require(credits.largestExpiry) > #require(credits.firstExpiry))
    let tie = try CreditSnapshot(table: sampleGrants.replacingOccurrences(of: "$125.40", with: "$1,000.00"), now: date)
    #expect(tie.largestExpiry == tie.firstExpiry)
    #expect(throws: CreditSnapshot.ImportError.self) {
        try CreditSnapshot(table: sampleGrants + "\ninvalid", now: date)
    }
}

@MainActor @Test func creditLifecycle() async throws {
    let store = CredentialStore(directory: URL.temporaryDirectory.appending(path: UUID().uuidString))
    defer { try? FileManager.default.removeItem(at: store.directory) }
    var clock = date
    let tracker = Tracker(store: store, costs: Costs { _ in (Data(last.utf8), 200) }, now: { clock })
    await tracker.refresh(replacement: "fixture")
    try tracker.importCredits(sampleGrants)
    #expect(store.readCredits()?.available == Decimal(string: "1125.40"))
    #expect(!tracker.creditsExpired)
    #expect(tracker.dailyTarget?.usd(showCents: true) == "$3.67")
    #expect(tracker.dailyTarget?.roundedUSD == "$4")
    clock = try #require(tracker.credits?.firstExpiry)
    #expect(tracker.creditsExpired)
    clock = date
    await tracker.refresh(replacement: "replacement")
    #expect(store.readCredits() == nil)
    #expect(tracker.credits == nil)
    try tracker.importCredits(sampleGrants)
    tracker.disconnect()
    #expect(store.readCredits() == nil)
}

@Test func creditTargetUsesUTCDays() throws {
    let table = """
    Received\tState\tBalance\tExpires
    Feb 1, 2024\tAvailable\t$30.00 / $35.00\tMar 1, 2024
    """
    let snapshot = try CreditSnapshot(table: table, now: date)
    #expect(snapshot.dailyTarget(at: date.addingTimeInterval(-86400)) == 15)
    #expect(snapshot.dailyTarget(at: date) == 30)
    #expect(snapshot.dailyTarget(at: date.addingTimeInterval(1)) == nil)
}

@Test func partialDayQueryIncludesToday() async throws {
    let period = Period(date.addingTimeInterval(-43200))
    let costs = Costs { request in
        let includesToday = request.url?.query?.contains("end_time=1709251200") == true
        return (Data((includesToday ? last : #"{"data":[]}"#).utf8), 200)
    }
    let report = try await costs.fetch(key: "fixture", period: period)
    #expect(report.today.amounts["a"] == Decimal(string: "0.003"))
    #expect(report.month.amounts == report.today.amounts)
    #expect(report.week.total == 0)
    #expect(report.period.end == 1709207999)
}

@Test func missingCurrentDayIsIncomplete() async {
    let costs = Costs { _ in (Data(last.utf8), 200) }
    await #expect(throws: Failure.incomplete) {
        try await costs.fetch(key: "fixture", period: Period(date.addingTimeInterval(1)))
    }
}
