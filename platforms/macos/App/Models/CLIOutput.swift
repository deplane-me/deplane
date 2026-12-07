import Foundation

/// `cli pair --json`: a code just made (PAIRING-CONTRACT.md's `Pairing`).
nonisolated struct CreatedPairing: Decodable, Equatable, Sendable {
    let id: String
    /// Grouped: K7QM-3XPD-9T4B.
    let code: String
    /// deplane://pair?code=…&ticket=…, what the QR code holds (the backend makes it).
    let link: String
    let ticket: String?
    let url: String?
    let expiresAt: Date
}

/// `cli pairing status <id> --json`, and GraphQL's `pairing(id)`.
nonisolated struct PairingStatus: Decodable, Equatable, Sendable {
    let id: String
    let expiresAt: Date
    let redeemedAt: Date?
    let deviceName: String?
}

/// What a `--json` command prints instead when it fails: `{"error","message"}`.
nonisolated struct CLIFailure: Decodable, Error, Equatable, Sendable, LocalizedError {
    let error: String
    let message: String

    var errorDescription: String? { message }
}

nonisolated enum CLIOutput {
    /// The answer of a `--json` command: its last non-empty line on stdout,
    /// as `T`, or the failure it reports instead.
    static func decode<T: Decodable>(_ type: T.Type, from stdout: Data) throws -> T {
        let text = String(decoding: stdout, as: UTF8.self)
        guard let line = lastLine(of: text) else {
            throw CLIFailure(error: "NO_OUTPUT", message: "The server's command printed nothing.")
        }
        let data = Data(line.utf8)
        let decoder = JSONDecoder.flights
        if let failure = try? decoder.decode(CLIFailure.self, from: data) {
            throw failure
        }
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            throw CLIFailure(
                error: "BAD_OUTPUT", message: "The server's command answered something unexpected.")
        }
    }

    /// `cli api-keys create`'s key: the one line it prints on stdout (sk_…).
    static func apiKey(from stdout: Data) throws -> String {
        let text = String(decoding: stdout, as: UTF8.self)
        guard let line = lastLine(of: text), line.hasPrefix("sk_"), !line.contains(" ") else {
            throw CLIFailure(error: "NO_KEY", message: "The server didn't make a key for the app.")
        }
        return line
    }

    static func lastLine(of text: String) -> String? {
        text.split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .last { !$0.isEmpty }
    }
}

extension JSONDecoder {
    /// The backend's dates: ISO 8601, with or without fractional seconds.
    nonisolated static var flights: JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let container = try decoder.singleValueContainer()
            let text = try container.decode(String.self)
            if let date = ISO8601.parse(text) { return date }
            throw DecodingError.dataCorruptedError(
                in: container, debugDescription: "Not an ISO 8601 date: \(text)")
        }
        return decoder
    }
}

nonisolated enum ISO8601 {
    static func parse(_ text: String) -> Date? {
        if let date = try? Date(text, strategy: .iso8601) { return date }
        let fractional = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
        return try? Date(text, strategy: fractional)
    }
}
