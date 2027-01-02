import SwiftUI
import Testing
@testable import LLMSpend

private let date = Date(timeIntervalSince1970: 1709251199) // Feb 29 2024 23:59:59 UTC
private let first = #"{"data":[{"results":[{"amount":{"currency":"usd","value":0.003},"api_key_id":"a"},{"amount":{"currency":"usd","value":2},"api_key_id":null}]}],"has_more":true,"next_page":"page/2"}"#
private let last = #"{"data":[{"results":[{"amount":{"currency":"usd","value":0.003},"api_key_id":"a"},{"amount":{"currency":"usd","value":-1},"api_key_id":"b"}]}],"next_page":null}"#

@Test func leapMonthAndPagination() async throws {
    let costs = Costs { request in
        let url = try #require(request.url)
        #expect(url.host == "api.openai.com")
        #expect(url.path == "/v1/organization/costs")
        #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer fixture")
        let query = try #require(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
        #expect(query.contains(URLQueryItem(name: "start_time", value: "1706745600")))
        #expect(query.contains(URLQueryItem(name: "end_time", value: "1709251199")))
        #expect(query.contains(URLQueryItem(name: "group_by", value: "api_key_id")))
        #expect(!query.contains { $0.name == "api_key_ids" })
        let second = query.contains(URLQueryItem(name: "page", value: "page/2"))
        return (Data((second ? last : first).utf8), 200)
    }
    let report = try await costs.fetch(key: "fixture", period: Period(date))
    #expect(report.charges == ["a": 0.006, "b": -1, "": 2])
    #expect(report.total.usd == "$1.01")
    #expect(Period(date.addingTimeInterval(1)).start == 1709251200)
}

@Test func fallback() async throws {
    let costs = Costs { request in
        if request.url?.query?.contains("group_by") == true { return (Data(), 400) }
        return (Data(#"{"data":[{"results":[{"amount":{"value":99,"currency":"USD"}}]}]}"#.utf8), 200)
    }
    let report = try await costs.fetch(key: "fixture", period: Period(date))
    #expect(!report.grouped)
    #expect(report.total == 99)
}

@Test(arguments: [first, last.replacingOccurrences(of: "usd", with: "eur"),
                  #"{"data":[],"has_more":true}"#, #"{"data":[{"results":[{}]}]}"#, "bad response"])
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
    let store = Keychain(service: "sh.aak.llmspend.tests." + UUID().uuidString)
    defer { try? store.remove() }
    let costs = Costs { request in
        if request.value(forHTTPHeaderField: "Authorization") == "Bearer invalid" {
            return (Data(), 403)
        }
        return (Data(last.utf8), 200)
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
    let store = Keychain(service: "sh.aak.llmspend.tests." + UUID().uuidString)
    defer { try? store.remove() }
    let costs = Costs { _ in
        (Data(#"{"data":[{"results":[{"amount":{"currency":"usd","value":81.20},"api_key_id":"key_demoA"},{"amount":{"currency":"usd","value":39.52},"api_key_id":"key_demoB"},{"amount":{"currency":"usd","value":3.80}}]}]}"#.utf8), 200)
    }
    let tracker = Tracker(store: store, costs: costs, now: { date })
    await tracker.refresh(replacement: "fixture")
    #expect(tracker.title == "$124.52")
    _ = NSApplication.shared
    let view = NSHostingView(rootView: Panel(tracker: tracker)
        .background(Color(white: 0.12)).environment(\.colorScheme, .dark))
    view.appearance = NSAppearance(named: .darkAqua)
    view.setFrameSize(view.fittingSize)
    let window = NSWindow(contentRect: view.bounds, styleMask: .borderless, backing: .buffered, defer: false)
    window.contentView = view
    view.layoutSubtreeIfNeeded()
    #expect(view.bounds.width == 354)
    if let path = ProcessInfo.processInfo.environment["PANEL_PNG"] {
        let rep = try #require(view.bitmapImageRepForCachingDisplay(in: view.bounds))
        view.cacheDisplay(in: view.bounds, to: rep)
        let data = try #require(rep.representation(using: .png, properties: [:]))
        try data.write(to: URL(fileURLWithPath: path))
    }
}
