import Foundation

struct Period: Equatable {
    let start: Int
    let end: Int
    let today: Int
    // Costs may omit the current daily bucket when end_time is mid-day.
    // Keep the actual fetch timestamp separate for freshness checks.
    var exclusiveEnd: Int { today + 86400 }
    var week: Int { today - 7 * 86400 }
    var firstDay: Int { min(start, week) }
    let month: String

    init(_ now: Date) {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        end = Int(now.timeIntervalSince1970)
        start = Int(calendar.dateInterval(of: .month, for: now)!.start.timeIntervalSince1970)
        today = Int(calendar.startOfDay(for: now).timeIntervalSince1970)
        let index = calendar.component(.month, from: now)
        month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                 "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][index - 1]
    }
}

enum Failure: String, Error {
    case access = "Access denied. Use an OpenAI Admin API key with organization Costs access."
    case incomplete = "Incomplete or non-USD cost data. Try refreshing later."
    case rate = "OpenAI rate limit reached. Try again later."
    case network = "Couldn’t reach OpenAI. Check your connection and refresh."
    case storage = "Couldn’t access private app storage. Check Application Support permissions."
    case rejected = "OpenAI rejected the costs request. Check organization access."
}

private struct Page: Decodable {
    let data: [Bucket]
    let next_page: String?
    let has_more: Bool?

    struct Bucket: Decodable {
        let start_time: Int
        let end_time: Int
        let results: [Row]
    }

    struct Row: Decodable {
        let api_key_id: String?
        let amount: Amount
    }

    struct Amount: Decodable {
        let currency: String
        let value: Decimal
    }
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct Costs {
    typealias Transport = @Sendable (URLRequest) async throws -> (Data, Int)
    let send: Transport

    init(send: @escaping Transport = Costs.request) {
        self.send = send
    }

    static func request(_ request: URLRequest) async throws -> (Data, Int) {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForResource = 30
        let session = URLSession(configuration: config)
        defer { session.finishTasksAndInvalidate() }
        let (data, response) = try await session.data(for: request, delegate: NoRedirects())
        return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }

    func fetch(key: String, period: Period) async throws -> Dashboard {
        do {
            return try await load(key: key, period: period, grouped: true)
        } catch Failure.rejected {
            return try await load(key: key, period: period, grouped: false)
        }
    }

    private func load(key: String, period: Period, grouped: Bool) async throws -> Dashboard {
        var report = Dashboard(period: period, grouped: grouped)
        var query = [
            URLQueryItem(name: "start_time", value: String(period.firstDay)),
            URLQueryItem(name: "end_time", value: String(period.exclusiveEnd)),
            URLQueryItem(name: "bucket_width", value: "1d"),
            URLQueryItem(name: "limit", value: "31")
        ]
        if grouped { query.append(URLQueryItem(name: "group_by", value: "api_key_id")) }
        var sawToday = false
        var cursors = Set<String>()
        while true {
            try Task.checkCancellation()
            let url = URL(string: "https://api.openai.com/v1/organization/costs")!
            var request = URLRequest(url: url.appending(queryItems: query))
            request.setValue("Bearer " + key, forHTTPHeaderField: "Authorization")
            let (data, status) = try await send(request)
            switch status {
            case 200: break
            case 401, 403: throw Failure.access
            case 429: throw Failure.rate
            case 400: throw Failure.rejected
            default: throw Failure.network
            }
            guard let page = try? JSONDecoder().decode(Page.self, from: data) else {
                throw Failure.incomplete
            }
            for bucket in page.data {
                let day = bucket.start_time
                guard day >= period.firstDay, day < period.exclusiveEnd, day % 86400 == 0,
                      bucket.end_time == day + 86400 || bucket.end_time == period.end && day == period.today
                else { throw Failure.incomplete }
                if day == period.today { sawToday = true }
                for row in bucket.results {
                    guard row.amount.currency.lowercased() == "usd" else { throw Failure.incomplete }
                    report.add(row.amount.value, id: row.api_key_id ?? "", day: day)
                }
            }
            guard let next = page.next_page else {
                guard sawToday, page.has_more != true else { throw Failure.incomplete }
                return report
            }
            guard !next.isEmpty, cursors.insert(next).inserted else { throw Failure.incomplete }
            query.removeAll { $0.name == "page" }
            query.append(URLQueryItem(name: "page", value: next))
        }
    }
}
