import AppKit
import Foundation
import Observation

/// The app: the backend's supervisor, the app's own key for its GraphQL, the
/// status the menu shows (read again whenever the server says something
/// changed, over its event stream: ServerEvents), the pairing window's model,
/// and keeping the Mac awake while a flight is due a poll.
@Observable
final class AppModel {
    let paths: Paths
    let log: LogSink
    let supervisor: BackendSupervisor
    let pairing: PairingController
    let settings: SettingsStore
    let cli: BackendCLI

    private(set) var status: ServerStatus?
    private(set) var statusError: String?
    /// The Deplane Server window's history (read only while it's open).
    private(set) var dashboard: DashboardData?
    /// When the status was last read.
    private(set) var refreshedAt: Date?
    /// The app's own record of the server's and the phone's days.
    let uptime: UptimeLog
    /// The window's page (the menu's header opens it on Overview).
    var page: DashboardPage = .overview
    /// The tracked flight the window shows (its id), picked in the sidebar;
    /// nil for the page alone.
    var flight: String?
    #if DEBUG
        /// The snapshot hook's `&keytest=<key>`: Settings' Test Key runs with it, to draw a result.
        var snapshotKeyTest: String?
    #endif
    /// Whether the Deplane Server window is open: its history is read only then.
    @ObservationIgnored var dashboardOpen = false
    /// The poll keeping the Mac awake, and its flight, while the assertion is held.
    private(set) var awakeFor: (flight: String, at: Date)?

    /// Opens the pairing window (WindowPresenter sets it).
    @ObservationIgnored var showPairingWindow: () -> Void = {}
    @ObservationIgnored var closePairingWindow: () -> Void = {}
    /// Whether the window was opened by the launch, not the menu, so a
    /// status showing a paired phone closes it again.
    @ObservationIgnored private var openedAtLaunch = false

    /// The app's key for the backend's GraphQL: made at each start with the
    /// CLI, held in memory only (README, "The app's key").
    @ObservationIgnored private var appKey: String?
    @ObservationIgnored private var revokedStaleKeys = false
    @ObservationIgnored private var refreshLoop: Task<Void, Never>?
    /// The server's GET /api/events: what changed, so the status is read again.
    @ObservationIgnored private let events = ServerEvents()
    /// A read is due shortly: the changes until then share it.
    @ObservationIgnored private var refreshPending = false
    @ObservationIgnored private let keepAwake = KeepAwake()

    init(paths: Paths = .standard, settings: SettingsStore = SettingsStore()) {
        self.paths = paths
        self.settings = settings
        log = LogSink(url: paths.backendLog)
        uptime = UptimeLog(url: paths.uptime)
        supervisor = BackendSupervisor(paths: paths, log: log)
        cli = BackendCLI(paths: paths)
        pairing = PairingController(cli: cli)
        pairing.api = { [weak self] in self?.api }
        pairing.serverIsRunning = { [weak self] in self?.supervisor.phase.isRunning ?? false }
        pairing.note = { [log] in log.note($0) }
        pairing.onPaired = { [weak self] _ in
            self?.settings.hasPairedBefore = true
            Task { await self?.refresh() }
        }
        supervisor.onRunning = { [weak self] _ in self?.backendRunning() }
        // Wherever the server is now: the port and the key change when it restarts.
        events.endpoint = { [weak self] in
            guard let api = self?.api else { return nil }
            return (api.base, api.key)
        }
        events.changed = { [weak self] in self?.refreshSoon() }
        events.unauthorized = { [weak self] in
            // A restored data folder: the key is gone, so make another.
            self?.appKey = nil
            self?.refreshSoon()
        }
        events.note = { [log] in log.note($0) }
    }

    var api: ServerAPI? {
        guard supervisor.phase.isRunning, let port = supervisor.port, let appKey else { return nil }
        return ServerAPI(port: port, key: appKey)
    }

    func launch() {
        supervisor.provider = settings.provider
        supervisor.push = settings.push
        supervisor.telemetry = settings.telemetry
        supervisor.start()
        if !settings.hasPairedBefore {
            openedAtLaunch = true
            showPairingWindow()
        }
        uptime.tick(up: false, phone: false)
        events.start()
        refreshLoop = Task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(15))
                // The event stream says when to read; this only in case it
                // missed something: once a minute.
                if refreshedAt.map({ Date.now.timeIntervalSince($0) >= 60 }) ?? true {
                    await refresh()
                }
                let connections = status?.iroh.connections
                uptime.tick(
                    up: supervisor.phase.isRunning, phone: (connections?.direct ?? 0) + (connections?.relay ?? 0) > 0)
            }
        }
    }

    /// Before the app quits: the backend stopped and waited for.
    func shutdown() async {
        refreshLoop?.cancel()
        events.stop()
        uptime.tick(up: supervisor.phase.isRunning, phone: false)
        uptime.save()
        pairing.close()
        keepAwake.set(false, reason: "")
        await supervisor.stop()
        log.close()
    }

    /// New settings: the backend started again with them.
    func applySettings() async {
        supervisor.provider = settings.provider
        supervisor.push = settings.push
        supervisor.telemetry = settings.telemetry
        await supervisor.restart()
    }

    func restartServer() async {
        await supervisor.restart()
    }

    func userOpenedPairing() {
        openedAtLaunch = false
        showPairingWindow()
    }

    private func backendRunning() {
        Task {
            await refresh()
            pairing.serverReady()
        }
    }

    /// A read shortly, for a change the server told of: a burst of them is one read.
    private func refreshSoon() {
        guard !refreshPending else { return }
        refreshPending = true
        Task {
            try? await Task.sleep(for: .milliseconds(300))
            refreshPending = false
            await refresh()
        }
    }

    func refresh() async {
        guard supervisor.phase.isRunning, let port = supervisor.port else {
            status = nil
            update(awake: nil)
            return
        }
        if appKey == nil {
            do {
                appKey = try await cli.createAppKey()
                revokedStaleKeys = false
            } catch {
                statusError = error.localizedDescription
                return
            }
        }
        guard let key = appKey else { return }
        let api = ServerAPI(port: port, key: key)
        do {
            let status = try await api.status()
            self.status = status
            refreshedAt = .now
            statusError = nil
            if dashboardOpen {
                // The window's history; a failure leaves the last one (the status is what matters).
                if let data = try? await api.dashboard(timeZone: TimeZone.current.identifier) {
                    dashboard = data
                }
            }
            update(awake: status)
            await revokeStaleKeys(status, api: api)
            if status.phones.isEmpty {
                if settings.hasPairedBefore {
                    // Every phone was revoked: show a code again.
                    settings.hasPairedBefore = false
                    if !pairing.isOpen {
                        openedAtLaunch = true
                        showPairingWindow()
                    } else if pairing.isPaired {
                        pairing.pairAnother()
                    }
                }
            } else {
                settings.hasPairedBefore = true
                if openedAtLaunch {
                    openedAtLaunch = false
                    // Opened at launch before the app knew a phone was paired
                    // (data from before, a new install of the app): not needed.
                    // Left open when it's showing the pairing just made.
                    if pairing.isOpen, !pairing.isPaired { closePairingWindow() }
                }
            }
        } catch ServerAPIError.unauthenticated {
            // The data was replaced (a restore), so the key is gone: make another next time.
            appKey = nil
            statusError = nil
        } catch {
            statusError = error.localizedDescription
        }
    }

    /// The keys earlier runs made for themselves, revoked once per key.
    private func revokeStaleKeys(_ status: ServerStatus, api: ServerAPI) async {
        guard !revokedStaleKeys else { return }
        revokedStaleKeys = true
        for stale in PairedPhones.staleAppKeys(status.pairedDevices) {
            try? await api.revoke(keyId: stale.keyId)
        }
    }

    private func update(awake status: ServerStatus?) {
        let flights = status?.flights ?? []
        let until = KeepAwakePolicy.holdUntil(nextPolls: flights.map(\.nextPollAt), now: .now)
        if let until, let flight = flights.first(where: { $0.nextPollAt == until }) {
            awakeFor = (flight.name, until)
            keepAwake.set(true, reason: "Deplane Server: \(flight.name) is due a poll")
        } else {
            awakeFor = nil
            keepAwake.set(false, reason: "")
        }
    }

    /// When a paired phone last reached the server: its key's last use (to
    /// the minute), or the latest thing it reported, whichever is later.
    var phoneSeen: Date? {
        let used = status?.phones.compactMap(\.lastUsedAt).max()
        let reported = dashboard?.latest.first { $0.kind.hasPrefix("client.") }?.at
        return [used, reported].compactMap { $0 }.max()
    }

    /// The Overview's verdict now.
    func verdict(now: Date) -> Verdict {
        Overview.verdict(
            VerdictInput(
                phase: supervisor.phase, crashLooping: supervisor.machine.isCrashLooping, status: status,
                data: dashboard, phoneSeen: phoneSeen, now: now))
    }

    // MARK: - Folders

    func openDataFolder() {
        try? FileManager.default.createDirectory(at: paths.support, withIntermediateDirectories: true)
        NSWorkspace.shared.open(paths.support)
    }

    func openLogs() {
        try? FileManager.default.createDirectory(at: paths.logs, withIntermediateDirectories: true)
        if FileManager.default.fileExists(atPath: paths.backendLog.path) {
            NSWorkspace.shared.activateFileViewerSelecting([paths.backendLog])
        } else {
            NSWorkspace.shared.open(paths.logs)
        }
    }

    // MARK: - Phones

    /// Revokes a paired phone's key (the status window's Revoke), then
    /// refreshes: revoking the last one shows the pairing window again.
    func revoke(_ phone: PairedDevice) async throws {
        guard let api else { throw ServerAPIError.graphql("The server isn’t running.") }
        try await api.revoke(keyId: phone.keyId)
        await refresh()
    }

    // MARK: - FlightAware key

    /// Settings' Test Key: the typed key (not saved), or the server's own
    /// when nil. A free call; the key isn't kept.
    func testFlightAwareKey(_ key: String?) async throws -> KeyTestResult {
        guard let api else { throw ServerAPIError.graphql("The server isn’t running.") }
        return try await api.testFlightAwareKey(key)
    }

    // MARK: - Pushes

    /// Settings › Notifications' status line: the server's `pushSettings`
    /// now, or why there's none (it degrades: a backend from before the push
    /// relay doesn't have the query).
    func pushStatus() async -> PushCheck {
        guard let api else { return PushCheck(line: .serverDown) }
        do {
            let status = try await api.pushSettings()
            return PushCheck(line: PushStatusLine.from(status), status: status)
        } catch {
            return PushCheck(line: PushStatusLine.from(error))
        }
    }

    /// Settings › Notifications' Send a Test: the test alert to every phone
    /// the server notifies, the way its pushes go; how each went.
    func sendTestNotifications() async throws -> [TestNotificationResult] {
        guard let api else { throw ServerAPIError.graphql("The server isn’t running.") }
        return try await api.sendTestNotifications()
    }
}
