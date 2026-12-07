import Foundation

/// One Server-Sent Event: its name (`message` unless the stream named one)
/// and its data lines joined with newlines.
nonisolated struct SSEEvent: Equatable, Sendable {
    var name: String = "message"
    var data: String
    var id: String? = nil
}

/// Splits a stream's bytes into lines as the SSE spec does: a line ends at
/// LF, CR or CRLF. URLSession's `bytes.lines` would do, but it drops the
/// empty lines that end each event.
nonisolated struct SSELineSplitter {
    private var buffer: [UInt8] = []
    private var afterCR = false

    /// The lines one byte completes (none, or one).
    mutating func feed(_ byte: UInt8) -> String? {
        switch byte {
        case 0x0A where afterCR:
            // The LF of a CRLF: the line ended at the CR.
            afterCR = false
            return nil
        case 0x0A, 0x0D:
            afterCR = byte == 0x0D
            defer { buffer.removeAll(keepingCapacity: true) }
            return String(decoding: buffer, as: UTF8.self)
        default:
            afterCR = false
            buffer.append(byte)
            return nil
        }
    }
}

/// Turns a stream's lines into events (the SSE spec's "interpret the event
/// stream", without `id`'s use for resuming): `event:` names the next
/// event, `data:` lines gather, an empty line sends what's gathered, a line
/// starting with `:` is a comment (a heartbeat), and `retry:` is how long to
/// wait before reconnecting.
nonisolated struct SSEParser {
    private var name = ""
    private var data: [String] = []
    private var id: String?
    /// The server's `retry:`, if it sent one.
    private(set) var retry: Duration?
    /// Comments seen (the heartbeats), for telling a live stream.
    private(set) var comments = 0

    /// The event a line completes, if it does.
    mutating func feed(line: String) -> SSEEvent? {
        if line.isEmpty {
            defer {
                name = ""
                data = []
            }
            // Nothing gathered: no event (a lone `event:` included).
            guard !data.isEmpty else { return nil }
            return SSEEvent(name: name.isEmpty ? "message" : name, data: data.joined(separator: "\n"), id: id)
        }
        if line.hasPrefix(":") {
            comments += 1
            return nil
        }
        let field: Substring
        var value: Substring
        if let colon = line.firstIndex(of: ":") {
            field = line[..<colon]
            value = line[line.index(after: colon)...]
            if value.hasPrefix(" ") { value = value.dropFirst() }
        } else {
            field = Substring(line)
            value = ""
        }
        switch field {
        case "event": name = String(value)
        case "data": data.append(String(value))
        case "id": if !value.contains("\0") { id = String(value) }
        case "retry": if let ms = Int(value), ms >= 0 { retry = .milliseconds(ms) }
        default: break
        }
        return nil
    }
}

/// How long to wait before connecting again: the server's `retry:` (else a
/// second) after the first failure, doubling with each one after it, at most
/// 30 s; back to none once a stream opens.
nonisolated struct ReconnectBackoff: Equatable {
    static let cap: Duration = .seconds(30)
    private(set) var failures = 0
    var base: Duration = .seconds(1)

    /// The wait before the next try, counting this failure.
    mutating func failed() -> Duration {
        let wait = base * (1 << min(failures, 5))
        failures += 1
        return min(wait, Self.cap)
    }

    mutating func connected() {
        failures = 0
    }
}

/// The server's `GET /api/events` (backend/src/events/), kept open while the
/// app runs: each `changed` it sends is told to `changed`, as is each
/// (re)connect, since what changed while it was down wasn't heard. It
/// connects to wherever `endpoint` says the server is now (the port and the
/// key change when the supervisor restarts it), and tries again with backoff
/// when the stream ends or fails.
final class ServerEvents {
    /// The server's base URL and the key, or nil while it isn't up.
    var endpoint: () -> (base: URL, key: String)? = { nil }
    /// Something changed (or the stream just opened): read again.
    var changed: () -> Void = {}
    /// The key was refused: the model makes another.
    var unauthorized: () -> Void = {}
    var note: (String) -> Void = { _ in }

    /// Whether a stream is open now.
    private(set) var connected = false
    private var loop: Task<Void, Never>?
    private var backoff = ReconnectBackoff()
    private let session: URLSession

    init() {
        let configuration = URLSessionConfiguration.ephemeral
        // Between bytes: the server's heartbeat comes every 15 s.
        configuration.timeoutIntervalForRequest = 45
        configuration.timeoutIntervalForResource = .infinity
        session = URLSession(configuration: configuration)
    }

    func start() {
        guard loop == nil else { return }
        loop = Task { await run() }
    }

    func stop() {
        loop?.cancel()
        loop = nil
        connected = false
    }

    private func run() async {
        while !Task.isCancelled {
            guard let (base, key) = endpoint() else {
                // Not up yet (or restarting): look again shortly.
                try? await Task.sleep(for: .seconds(1))
                continue
            }
            let outcome = await stream(base: base, key: key)
            connected = false
            if Task.isCancelled { return }
            if outcome == .unauthorized { unauthorized() }
            let wait = backoff.failed()
            note("Events: \(outcome.text); again in \(wait.formatted(.units(allowed: [.seconds])))")
            try? await Task.sleep(for: wait)
        }
    }

    private enum Outcome: Equatable {
        case ended, unauthorized, status(Int), failed(String)

        var text: String {
            switch self {
            case .ended: "the stream ended"
            case .unauthorized: "the key was refused"
            case .status(let status): "the server answered \(status)"
            case .failed(let reason): reason
            }
        }
    }

    /// One stream, from connecting to its end.
    private func stream(base: URL, key: String) async -> Outcome {
        var request = URLRequest(url: base.appending(path: "api/events"))
        request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        do {
            let (bytes, response) = try await session.bytes(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            guard status == 200 else { return status == 401 ? .unauthorized : .status(status) }
            connected = true
            backoff.connected()
            note("Events: connected to \(base.absoluteString)")
            changed()
            var lines = SSELineSplitter()
            var parser = SSEParser()
            for try await byte in bytes {
                guard let line = lines.feed(byte) else { continue }
                if let event = parser.feed(line: line), event.name == "changed" {
                    changed()
                }
                if let retry = parser.retry { backoff.base = retry }
            }
            return .ended
        } catch {
            return .failed(error.localizedDescription)
        }
    }
}
