import Foundation

/// The backend's stdout and stderr, appended to backend.log, which is rotated
/// by size (backend.1.log … backend.3.log kept). Written from the pipes'
/// readability handlers, off the main thread, so it's a locked class.
nonisolated final class LogSink: @unchecked Sendable {
    let url: URL
    let maxBytes: Int
    let keep: Int
    private let lock = NSLock()
    private var handle: FileHandle?
    private var size = 0
    /// The end of what was written, for the last line a crash logged.
    private var tail = Data()

    init(url: URL, maxBytes: Int = 5_000_000, keep: Int = 3) {
        self.url = url
        self.maxBytes = maxBytes
        self.keep = keep
    }

    func write(_ data: Data) {
        guard !data.isEmpty else { return }
        lock.lock()
        defer { lock.unlock() }
        if handle == nil { open() }
        if size + data.count > maxBytes, size > 0 {
            rotate()
            open()
        }
        handle?.write(data)
        size += data.count
        tail.append(data)
        if tail.count > 8192 { tail = tail.suffix(4096) }
    }

    /// A line of the app's own, marked as such.
    func note(_ text: String) {
        let stamp = Date().formatted(.iso8601)
        write(Data("[Deplane Server \(stamp)] \(text)\n".utf8))
    }

    /// The last line written, trimmed (a JSON log line's `msg`, if it is one).
    var lastLine: String? {
        lock.lock()
        let text = String(decoding: tail, as: UTF8.self)
        lock.unlock()
        guard let line = CLIOutput.lastLine(of: text) else { return nil }
        if let data = line.data(using: .utf8),
            let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let message = object["msg"] as? String
        {
            return String(message.prefix(300))
        }
        return String(line.prefix(300))
    }

    func close() {
        lock.lock()
        defer { lock.unlock() }
        try? handle?.close()
        handle = nil
    }

    private func open() {
        let manager = FileManager.default
        try? manager.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        if !manager.fileExists(atPath: url.path) {
            manager.createFile(atPath: url.path, contents: nil)
        }
        handle = try? FileHandle(forWritingTo: url)
        size = Int((try? handle?.seekToEnd()) ?? 0)
    }

    /// backend.log → backend.1.log → … → backend.<keep>.log (dropped).
    private func rotate() {
        try? handle?.close()
        handle = nil
        Self.rotate(url, keep: keep)
    }

    static func rotate(_ url: URL, keep: Int) {
        let manager = FileManager.default
        let base = url.deletingPathExtension().lastPathComponent
        let folder = url.deletingLastPathComponent()
        let numbered = { (n: Int) in folder.appending(path: "\(base).\(n).log") }
        try? manager.removeItem(at: numbered(keep))
        if keep > 1 {
            for n in stride(from: keep - 1, through: 1, by: -1) {
                try? manager.moveItem(at: numbered(n), to: numbered(n + 1))
            }
        }
        try? manager.moveItem(at: url, to: numbered(1))
    }
}
