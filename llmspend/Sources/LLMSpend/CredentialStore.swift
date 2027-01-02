import Foundation

struct CredentialStore {
    var directory = URL.applicationSupportDirectory.appending(path: "sh.aak.llmspend", directoryHint: .isDirectory)
    var file: URL { directory.appending(path: "credential") }

    private func validate(_ url: URL, type: FileAttributeType, mode: Int) throws {
        let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
        guard attributes[.type] as? FileAttributeType == type,
              attributes[.ownerAccountID] as? UInt32 == getuid(),
              attributes[.posixPermissions] as? Int == mode else { throw Failure.storage }
    }

    func read() throws -> String? {
        guard FileManager.default.fileExists(atPath: file.path) else { return nil }
        do {
            try validate(directory, type: .typeDirectory, mode: 0o700)
            try validate(file, type: .typeRegular, mode: 0o600)
            let value = try String(contentsOf: file, encoding: .utf8)
            guard !value.isEmpty, !value.contains(where: \.isWhitespace) else { throw Failure.storage }
            return value
        } catch { throw Failure.storage }
    }

    private var creditsFile: URL { directory.appending(path: "credits.json") }

    func readCredits() -> CreditSnapshot? {
        do {
            try validate(directory, type: .typeDirectory, mode: 0o700)
            try validate(creditsFile, type: .typeRegular, mode: 0o600)
            return try JSONDecoder().decode(CreditSnapshot.self, from: Data(contentsOf: creditsFile))
        } catch { return nil }
    }

    func saveCredits(_ credits: CreditSnapshot) throws {
        try write(JSONEncoder().encode(credits), to: creditsFile)
    }

    func clearCredits() throws {
        if FileManager.default.fileExists(atPath: creditsFile.path) {
            try validate(directory, type: .typeDirectory, mode: 0o700)
            try FileManager.default.removeItem(at: creditsFile)
        }
    }

    func save(_ key: String) throws {
        try clearCredits()
        try write(Data(key.utf8), to: file)
    }

    private func write(_ data: Data, to destination: URL) throws {
        do {
            let manager = FileManager.default
            try manager.createDirectory(at: directory, withIntermediateDirectories: true,
                                        attributes: [.posixPermissions: 0o700])
            try validate(directory, type: .typeDirectory, mode: 0o700)
            var folder = directory
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try folder.setResourceValues(values)
            let temporary = directory.appending(path: UUID().uuidString)
            defer { try? manager.removeItem(at: temporary) }
            try data.write(to: temporary, options: .withoutOverwriting)
            try manager.setAttributes([.posixPermissions: 0o600], ofItemAtPath: temporary.path)
            try validate(temporary, type: .typeRegular, mode: 0o600)
            guard rename(temporary.path, destination.path) == 0 else { throw Failure.storage }
        } catch { throw Failure.storage }
    }

    func remove() throws {
        try clearCredits()
        if FileManager.default.fileExists(atPath: file.path) {
            try validate(directory, type: .typeDirectory, mode: 0o700)
            try FileManager.default.removeItem(at: file)
        }
    }
}
