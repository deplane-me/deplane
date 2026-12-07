import Darwin
import Foundation
import Observation

/// Runs the bundled backend (`node dist/main.js`) as a child process: starts
/// it on a free localhost port, waits for /health, restarts it with backoff
/// when it crashes (SupervisorMachine decides), and stops it with SIGTERM,
/// waiting for it to exit, so PGlite closes cleanly and lets go of its lock.
@Observable
final class BackendSupervisor {
    private(set) var machine = SupervisorMachine()
    /// The port of the process running now (or starting).
    private(set) var port: Int?
    /// When the process running now answered /health first.
    private(set) var runningSince: Date?
    /// The last time it stopped by itself, and how (for the status window).
    private(set) var lastCrash: (at: Date, exit: ExitInfo)?
    let paths: Paths
    let log: LogSink
    /// Read at each start; set it, then restart, to apply new settings.
    var provider = ProviderSettings()
    /// Where pushes go: read at each start, as `provider`.
    var push = PushSetting()
    /// Where traces, logs and metrics go, if anywhere: read at each start, as `provider`.
    var telemetry = TelemetrySetting()
    /// Called once the backend answers /health, with its port.
    @ObservationIgnored var onRunning: ((Int) -> Void)?

    /// How long a SIGTERM gets before SIGKILL.
    @ObservationIgnored var stopTimeout: Duration = .seconds(20)

    @ObservationIgnored private var process: Process?
    @ObservationIgnored private var restartTask: Task<Void, Never>?
    @ObservationIgnored private var exitWaiters: [CheckedContinuation<Void, Never>] = []

    var phase: BackendPhase { machine.phase }

    init(paths: Paths, log: LogSink) {
        self.paths = paths
        self.log = log
    }

    /// Start it, or start it again now (from a crash's wait).
    func start() {
        restartTask?.cancel()
        restartTask = nil
        guard paths.hasBundle else {
            machine.unavailable(
                "This build has no server in it: build it with `just bundle` (platforms/macos/README.md).")
            return
        }
        guard machine.start(now: .now) == .launch else { return }
        Task { await launch() }
    }

    /// Stop it and wait for it to exit (SIGKILL after `stopTimeout`).
    func stop() async {
        restartTask?.cancel()
        restartTask = nil
        guard machine.stop() == .terminate, let process else { return }
        await terminate(process)
    }

    /// Stop, then start again (new settings, or "Restart server").
    func restart() async {
        await stop()
        start()
    }

    // MARK: - The process

    private func launch() async {
        let manager = FileManager.default
        try? manager.createDirectory(at: paths.data, withIntermediateDirectories: true)
        // A backend the app left running when it was killed still holds the
        // data's lock: stop it first. (One that crashed or lost power left a
        // stale lock, which the backend clears itself: pglite/lock.ts.)
        await Orphans.stop(dataDir: paths.data, node: paths.node, log: log)
        guard case .starting = machine.phase else {
            // Stopped while that was going on: there's no process to wait for.
            _ = machine.exited(ExitInfo(status: 0, signaled: false, lastLine: nil), now: .now)
            return
        }

        let port = Ports.free(preferred: UserDefaults.standard.integer(forKey: "backendPort"))
        UserDefaults.standard.set(port, forKey: "backendPort")
        self.port = port

        let process = Process()
        process.executableURL = paths.node
        process.arguments = ["--import", paths.tracing.path, paths.main.path]
        process.currentDirectoryURL = paths.backend
        process.environment = BackendEnvironment.make(
            paths: paths, port: port, provider: provider, push: push, telemetry: telemetry)
        process.standardInput = FileHandle.nullDevice
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = pipe
        pipe.fileHandleForReading.readabilityHandler = Self.reader(log)
        process.terminationHandler = Self.exitHandler(for: self)
        log.note("Starting the server on 127.0.0.1:\(port) (attempt \(machine.attempts))")
        do {
            try process.run()
        } catch {
            log.note("Couldn't start the server: \(error.localizedDescription)")
            machine.unavailable("Couldn't start the server: \(error.localizedDescription)")
            return
        }
        self.process = process
        await waitUntilHealthy(process, port: port)
    }

    private func waitUntilHealthy(_ process: Process, port: Int) async {
        let api = ServerAPI(port: port, key: "")
        while self.process === process, case .starting = machine.phase {
            if await api.healthy() {
                machine.becameHealthy(port: port)
                runningSince = .now
                log.note("The server is up on 127.0.0.1:\(port)")
                onRunning?(port)
                return
            }
            if machine.checkStart(now: .now) == .terminate {
                log.note("The server didn't answer in time; stopping it")
                await terminate(process)
                return
            }
            try? await Task.sleep(for: .milliseconds(500))
        }
    }

    private func terminate(_ process: Process) async {
        guard process.isRunning else { return }
        process.terminate()
        let pid = process.processIdentifier
        let timeout = stopTimeout
        let killer = Task {
            try? await Task.sleep(for: timeout)
            guard !Task.isCancelled, process.isRunning else { return }
            log.note("The server didn't stop in time; killing it")
            kill(pid, SIGKILL)
        }
        await withCheckedContinuation { continuation in
            if self.process === process && process.isRunning {
                exitWaiters.append(continuation)
            } else {
                continuation.resume()
            }
        }
        killer.cancel()
    }

    fileprivate func processExited(_ process: Process, status: Int32, signaled: Bool) {
        guard self.process === process else { return }
        self.process = nil
        let exit = ExitInfo(status: status, signaled: signaled, lastLine: log.lastLine)
        log.note("The server stopped: \(exit.description)")
        let effect = machine.exited(exit, now: .now)
        runningSince = nil
        if case .restart = effect { lastCrash = (.now, exit) }
        for waiter in exitWaiters { waiter.resume() }
        exitWaiters.removeAll()
        if case .restart(let delay) = effect {
            restartTask = Task {
                try? await Task.sleep(for: .seconds(delay))
                guard !Task.isCancelled else { return }
                start()
            }
        }
    }

    // MARK: - Handlers that run off the main thread

    /// The pipe's readability handler: on a background queue, never the main actor.
    nonisolated private static func reader(_ log: LogSink) -> @Sendable (FileHandle) -> Void {
        { handle in
            let data = handle.availableData
            if data.isEmpty {
                handle.readabilityHandler = nil
            } else {
                log.write(data)
            }
        }
    }

    /// Process's termination handler: on a background thread, so it hops to the main actor.
    nonisolated private static func exitHandler(for supervisor: BackendSupervisor) -> @Sendable (Process) -> Void {
        { [weak supervisor] process in
            let status = process.terminationStatus
            let signaled = process.terminationReason == .uncaughtSignal
            let box = ProcessBox(process)
            Task { @MainActor in
                supervisor?.processExited(box.process, status: status, signaled: signaled)
            }
        }
    }
}

/// A Process carried to the main actor to compare by identity.
nonisolated private struct ProcessBox: @unchecked Sendable {
    let process: Process
    init(_ process: Process) { self.process = process }
}

/// A free TCP port on this Mac: the one asked for if it's free, else one the system picks.
nonisolated enum Ports {
    static func free(preferred: Int) -> Int {
        if preferred > 1024, preferred < 65536, isFree(preferred) { return preferred }
        return pick() ?? 38_123
    }

    /// The port must be free on every interface, as anything else on the Mac
    /// listening on it there would take the backend's connections.
    static func isFree(_ port: Int) -> Bool { bound(port) != nil }

    static func pick() -> Int? { bound(0) }

    private static func bound(_ port: Int) -> Int? {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        defer { close(fd) }
        // As Node listens: a port the last backend left in TIME_WAIT is free to it.
        var on: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, socklen_t(MemoryLayout<Int32>.size))
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = in_port_t(UInt16(port).bigEndian)
        address.sin_addr = in_addr(s_addr: INADDR_ANY)
        let size = socklen_t(MemoryLayout<sockaddr_in>.size)
        let result = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, size) }
        }
        guard result == 0 else { return nil }
        var actual = sockaddr_in()
        var length = size
        _ = withUnsafeMutablePointer(to: &actual) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &length) }
        }
        return Int(UInt16(bigEndian: actual.sin_port))
    }
}

/// A backend left running by an earlier run of the app (killed, so it
/// couldn't stop its child): found by the data's lock file, and stopped only
/// if it's this app's Node.
nonisolated enum Orphans {
    @concurrent
    static func stop(dataDir: URL, node: URL, log: LogSink) async {
        let lock = dataDir.appending(path: "deplane.lock")
        guard let text = try? String(contentsOf: lock, encoding: .utf8),
            let pid = pid_t(text.trimmingCharacters(in: .whitespacesAndNewlines)), pid > 0,
            kill(pid, 0) == 0, executable(of: pid) == node.resolvingSymlinksInPath().path
        else { return }
        log.note("Stopping a server an earlier run left behind (pid \(pid))")
        kill(pid, SIGTERM)
        for _ in 0..<40 {
            if kill(pid, 0) != 0 { return }
            try? await Task.sleep(for: .milliseconds(500))
        }
        kill(pid, SIGKILL)
    }

    /// The process's executable, by `ps` (its full path on macOS).
    static func executable(of pid: pid_t) -> String? {
        let process = Process()
        process.executableURL = URL(filePath: "/bin/ps")
        process.arguments = ["-p", String(pid), "-o", "comm="]
        let out = Pipe()
        process.standardOutput = out
        process.standardError = FileHandle.nullDevice
        guard (try? process.run()) != nil else { return nil }
        let data = out.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        let path = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        return path.isEmpty ? nil : URL(filePath: path).resolvingSymlinksInPath().path
    }
}
