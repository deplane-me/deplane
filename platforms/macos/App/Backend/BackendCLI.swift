import Foundation

/// The backend's CLI, run with the bundled Node against the app's data
/// folder: with DATABASE=pglite it reaches the running server through
/// PGLITE_DIR/server.json, so it needs no key (`cli pair`, `cli api-keys`).
nonisolated struct BackendCLI: Sendable {
    let paths: Paths

    /// `cli pair --json [--name <name>]`: a new pairing code.
    func pair(name: String? = nil) async throws -> CreatedPairing {
        var args = ["pair", "--json"]
        if let name, !name.isEmpty { args += ["--name", name] }
        return try CLIOutput.decode(CreatedPairing.self, from: try await run(args).stdout)
    }

    /// `cli pairing status <id> --json`: whether it's been redeemed, and by what.
    func status(id: String) async throws -> PairingStatus {
        try CLIOutput.decode(PairingStatus.self, from: try await run(["pairing", "status", id, "--json"]).stdout)
    }

    /// `cli api-keys create --name mac-app --scope flights`: the app's own key.
    func createAppKey() async throws -> String {
        let result = try await run([
            "api-keys", "create", "--name", PairedPhones.appKeyName, "--scope", "flights",
        ])
        guard result.status == 0 else {
            throw CLIFailure(
                error: "CLI_FAILED",
                message: CLIOutput.lastLine(of: String(decoding: result.stderr, as: UTF8.self))
                    ?? "The server's command failed.")
        }
        return try CLIOutput.apiKey(from: result.stdout)
    }

    struct Result: Sendable {
        let status: Int32
        let stdout: Data
        let stderr: Data
    }

    /// Runs `node dist/cli.js <args>` off the main thread and waits for it.
    @concurrent
    func run(_ args: [String], timeout: TimeInterval = 60) async throws -> Result {
        let process = Process()
        process.executableURL = paths.node
        process.arguments = [paths.cli.path] + args
        process.currentDirectoryURL = paths.backend
        process.environment = BackendEnvironment.cli(paths: paths)
        let out = Pipe()
        let err = Pipe()
        process.standardOutput = out
        process.standardError = err
        process.standardInput = FileHandle.nullDevice
        try process.run()
        let deadline = DispatchWorkItem { if process.isRunning { process.terminate() } }
        DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: deadline)
        // Both pipes drained at once, so neither fills and stalls the command.
        let stderr = Drain(err.fileHandleForReading)
        let stdout = out.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        deadline.cancel()
        return Result(status: process.terminationStatus, stdout: stdout, stderr: stderr.wait())
    }
}

/// Reads a pipe to its end on another thread.
nonisolated final class Drain: @unchecked Sendable {
    private let done = DispatchSemaphore(value: 0)
    private var data = Data()

    init(_ handle: FileHandle) {
        DispatchQueue.global().async {
            self.data = handle.readDataToEndOfFile()
            self.done.signal()
        }
    }

    func wait() -> Data {
        done.wait()
        return data
    }
}
