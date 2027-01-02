import Foundation

struct Charges {
    var amounts: [String: Decimal] = [:]
    var total: Decimal { amounts.values.reduce(0, +) }
}

struct Dashboard {
    let period: Period
    let grouped: Bool
    var month = Charges()
    var week = Charges()
    var yesterday = Charges()
    var today = Charges()
    var names: [String: String] = [:]

    mutating func add(_ amount: Decimal, id: String, day: Int) {
        if day >= period.start { month.amounts[id, default: 0] += amount }
        if day >= period.week { week.amounts[id, default: 0] += amount }
        if day == period.yesterday { yesterday.amounts[id, default: 0] += amount }
        if day == period.today { today.amounts[id, default: 0] += amount }
    }

    var columns: [(String, Charges)] {
        [(period.month, month), ("7D", week), ("Yesterday", yesterday), ("Today", today)]
    }

    var title: String {
        columns.map { $0.0 + " " + $0.1.total.usd }.joined(separator: "  ")
    }

    var keys: [String] {
        guard grouped else { return [] }
        let ids = Set(month.amounts.keys).union(week.amounts.keys)
        return ids.sorted { a, b in
            if a.isEmpty || b.isEmpty { return !a.isEmpty }
            for (_, report) in columns {
                let lhs = report.amounts[a] ?? 0
                let rhs = report.amounts[b] ?? 0
                if lhs != rhs { return lhs > rhs }
            }
            return a < b
        }
    }

    func label(_ id: String) -> String {
        guard !id.isEmpty else { return "Unattributed" }
        guard let name = names[id] else { return id }
        return names.values.filter { $0 == name }.count > 1 ? name + " · " + id.suffix(5) : name
    }
}

private struct DirectoryPage: Decodable {
    struct Item: Decodable {
        let id: String
        let name: String?
    }
    let data: [Item]
    let has_more: Bool
    let last_id: String?
}

extension Costs {
    // Name lookup is optional. Missing permissions or archived projects must
    // never hide charges, and only IDs and names are decoded from the directory.
    func names(key: String, ids: Set<String>) async -> [String: String] {
        var result: [String: String] = [:]
        let projects = URL(string: "https://api.openai.com/v1/organization/projects")!
        let needed = ids.subtracting([""])
        guard !needed.isEmpty, let list = try? await directory(projects, key: key) else { return [:] }
        for project in list {
            guard !Task.isCancelled, result.count < needed.count else { break }
            guard project.id.range(of: #"^[A-Za-z0-9_-]+$"#, options: .regularExpression) != nil else { continue }
            let url = projects.appending(path: project.id).appending(path: "api_keys")
            guard let keys = try? await directory(url, key: key) else { continue }
            for item in keys where needed.contains(item.id) {
                if let name = item.name?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty {
                    result[item.id] = name
                }
            }
        }
        return result
    }

    private func directory(_ url: URL, key: String) async throws -> [DirectoryPage.Item] {
        var items = [DirectoryPage.Item]()
        var cursors = Set<String>()
        var query = [URLQueryItem(name: "limit", value: "100")]
        while true {
            try Task.checkCancellation()
            var request = URLRequest(url: url.appending(queryItems: query))
            request.setValue("Bearer " + key, forHTTPHeaderField: "Authorization")
            let (data, status) = try await send(request)
            guard status == 200 else { throw Failure.access }
            let page = try JSONDecoder().decode(DirectoryPage.self, from: data)
            items += page.data
            guard page.has_more else { return items }
            guard let next = page.last_id, !next.isEmpty, cursors.insert(next).inserted else {
                throw Failure.incomplete
            }
            query.removeAll { $0.name == "after" }
            query.append(URLQueryItem(name: "after", value: next))
        }
    }
}
