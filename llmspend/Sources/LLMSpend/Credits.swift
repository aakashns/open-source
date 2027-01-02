import Foundation

struct CreditSnapshot: Codable {
    let imported: Date
    let available: Decimal
    let largestExpiry: Date?
    let firstExpiry: Date?

    enum ImportError: Error { case invalidTable }

    // The English Credit grants table puts remaining USD before original USD.
    // Parse every row or reject the import without replacing a good snapshot.
    init(table: String, now: Date) throws {
        let date = DateFormatter()
        date.locale = Locale(identifier: "en_US_POSIX")
        date.timeZone = .gmt
        date.dateFormat = "MMM d, yyyy"
        let lines = table.split(whereSeparator: \.isNewline)
        guard let header = lines.firstIndex(where: {
            $0.split(whereSeparator: \.isWhitespace) == ["Received", "State", "Balance", "Expires"]
        }), header + 1 < lines.count else { throw ImportError.invalidTable }
        var active: [(amount: Decimal, expiry: Date)] = []
        for line in lines.dropFirst(header + 1) {
            let cells = line.split(separator: "\t").map { $0.trimmingCharacters(in: .whitespaces) }
            guard cells.count == 4, date.date(from: cells[0]) != nil else { throw ImportError.invalidTable }
            if ["Expired", "Exhausted", "Used", "Depleted"].contains(cells[1]) { continue }
            guard cells[1] == "Available", let expiry = date.date(from: cells[3]) else {
                throw ImportError.invalidTable
            }
            let parts = cells[2].split(separator: "/", omittingEmptySubsequences: false)
            guard parts.count == 2 else { throw ImportError.invalidTable }
            let amounts = parts.compactMap { raw -> Decimal? in
                let text = raw.trimmingCharacters(in: .whitespaces)
                guard text.wholeMatch(of: /\$(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?/) != nil else { return nil }
                return Decimal(string: text.dropFirst().replacingOccurrences(of: ",", with: ""),
                               locale: Locale(identifier: "en_US_POSIX"))
            }
            guard amounts.count == 2, amounts[0] <= amounts[1] else { throw ImportError.invalidTable }
            if amounts[0] > 0 { active.append((amounts[0], expiry)) }
        }
        imported = now
        available = active.reduce(0) { $0 + $1.amount }
        firstExpiry = active.map(\.expiry).min()
        largestExpiry = active.sorted {
            $0.amount == $1.amount ? $0.expiry < $1.expiry : $0.amount > $1.amount
        }.first?.expiry
    }

    // Count today as a spending day, excluding the UTC expiry date.
    func dailyTarget(at now: Date) -> Decimal? {
        guard let expiry = largestExpiry, let firstExpiry, now < firstExpiry else { return nil }
        let days = (Int(expiry.timeIntervalSince1970) - Period(now).today) / 86400
        guard days > 0 else { return nil }
        return available / Decimal(days)
    }

    static func dateLabel(_ date: Date) -> String {
        date.formatted(Date.FormatStyle(locale: Locale(identifier: "en_US"), timeZone: .gmt)
            .month(.abbreviated).day().year())
    }
}
