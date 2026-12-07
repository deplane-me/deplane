import Foundation

/// How a backend process ended.
nonisolated struct ExitInfo: Equatable, Sendable {
    /// The exit status, or the signal's number when `signaled`.
    let status: Int32
    let signaled: Bool
    /// The last line it logged, to show why.
    let lastLine: String?

    var description: String {
        guard signaled else { return "exit status \(status)" }
        switch status {
        // The backend closes PGlite on SIGTERM, then ends by it.
        case SIGTERM: return "stopped by SIGTERM"
        case SIGKILL: return "killed (SIGKILL)"
        default: return "killed by signal \(status)"
        }
    }
}

/// Where the backend is in its life, as the menu shows it.
nonisolated enum BackendPhase: Equatable, Sendable {
    /// Not started yet.
    case idle
    case starting(attempt: Int)
    case running(port: Int)
    /// It stopped by itself (a crash) and starts again at `at`.
    case waitingToRestart(at: Date, attempt: Int, lastExit: ExitInfo)
    /// Asked to stop (SIGTERM sent), waiting for it to exit.
    case stopping
    case stopped
    /// It can't run at all (no backend in the app), so it isn't retried.
    case unavailable(String)

    var isRunning: Bool {
        if case .running = self { return true }
        return false
    }
}

/// How long to wait before starting a crashed backend again: 1 s, 2 s, 4 s,
/// … up to a minute. A run that lasted `healthyAfter` counts as healthy, so
/// its crash starts the count again.
nonisolated struct Backoff: Equatable, Sendable {
    var initial: TimeInterval = 1
    var maximum: TimeInterval = 60
    var healthyAfter: TimeInterval = 60

    /// The wait after the `failures`th crash in a row (1 for the first).
    func delay(failures: Int) -> TimeInterval {
        guard failures > 0 else { return 0 }
        let exponent = Double(min(failures - 1, 30))
        return min(maximum, initial * pow(2, exponent))
    }
}

/// The supervisor's decisions, without the process: what each event moves
/// the backend to and what to do about it. BackendSupervisor runs the effects.
nonisolated struct SupervisorMachine: Equatable, Sendable {
    enum Effect: Equatable, Sendable {
        case none
        /// Start the process.
        case launch
        /// Send SIGTERM (and SIGKILL after a while).
        case terminate
        /// Start it again after this long.
        case restart(after: TimeInterval)
    }

    var backoff = Backoff()
    /// How long a start may take to answer /health before it's killed.
    var startTimeout: TimeInterval = 90
    private(set) var phase: BackendPhase = .idle
    /// Crashes in a row (reset by a run that lasted `backoff.healthyAfter`).
    private(set) var failures = 0
    private(set) var attempts = 0
    private var launchedAt: Date?

    /// Start, or start again now (from a crash's wait, or after a stop).
    mutating func start(now: Date) -> Effect {
        switch phase {
        case .starting, .running, .stopping, .unavailable:
            return .none
        case .idle, .stopped, .waitingToRestart:
            attempts += 1
            phase = .starting(attempt: attempts)
            launchedAt = now
            return .launch
        }
    }

    /// /health answered: it's up.
    mutating func becameHealthy(port: Int) {
        if case .starting = phase {
            phase = .running(port: port)
        }
    }

    /// Whether a start has taken too long, and so should be killed (its exit then schedules the restart).
    mutating func checkStart(now: Date) -> Effect {
        guard case .starting = phase, let launchedAt,
            now.timeIntervalSince(launchedAt) >= startTimeout
        else { return .none }
        return .terminate
    }

    /// The process ended: stopped as asked, or crashed (start again, later).
    mutating func exited(_ exit: ExitInfo, now: Date) -> Effect {
        defer { launchedAt = nil }
        switch phase {
        case .stopping, .stopped:
            phase = .stopped
            return .none
        case .unavailable:
            return .none
        case .idle, .waitingToRestart:
            return .none
        case .starting, .running:
            let ran = launchedAt.map { now.timeIntervalSince($0) } ?? 0
            failures = ran >= backoff.healthyAfter ? 1 : failures + 1
            let delay = backoff.delay(failures: failures)
            phase = .waitingToRestart(
                at: now.addingTimeInterval(delay), attempt: attempts + 1, lastExit: exit)
            return .restart(after: delay)
        }
    }

    /// Stop (the app is quitting, or a restart with new settings).
    mutating func stop() -> Effect {
        switch phase {
        case .starting, .running:
            phase = .stopping
            return .terminate
        case .waitingToRestart, .idle:
            phase = .stopped
            return .none
        case .stopping, .stopped, .unavailable:
            return .none
        }
    }

    /// It can't run (no backend in the app): say why, and don't retry.
    mutating func unavailable(_ reason: String) {
        phase = .unavailable(reason)
    }

    /// A crash loop, for the menu: crashed at least 3 times in a row.
    var isCrashLooping: Bool { failures >= 3 }
}
