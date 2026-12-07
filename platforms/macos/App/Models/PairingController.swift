import Foundation
import Observation

/// The pairing window's model: makes a code with `cli pair --json`, shows it
/// until a minute before it expires and then makes the next (RenewalPolicy),
/// polls its status every 2 s, and says "Paired with …" once a phone has
/// redeemed it. It runs only while the window is open.
@Observable
final class PairingController {
    enum State: Equatable {
        /// The backend isn't up yet (or has stopped).
        case waitingForServer
        case making
        case showing(CreatedPairing)
        case paired(device: String, path: String?)
        case failed(String)
    }

    private(set) var state: State = .waitingForServer
    private(set) var isOpen = false

    var isPaired: Bool {
        if case .paired = state { return true }
        return false
    }

    @ObservationIgnored private let cli: BackendCLI
    /// The server's API with the app's key, when it has both.
    @ObservationIgnored var api: () -> ServerAPI? = { nil }
    @ObservationIgnored var serverIsRunning: () -> Bool = { false }
    /// Called once a phone has redeemed a code, with its name.
    @ObservationIgnored var onPaired: ((String) -> Void)?
    /// A line for the log (never the code itself).
    @ObservationIgnored var note: (String) -> Void = { _ in }
    @ObservationIgnored private var loop: Task<Void, Never>?

    /// How often the status is asked for while a code is shown.
    @ObservationIgnored var pollEvery: Duration = .seconds(2)

    init(cli: BackendCLI) {
        self.cli = cli
    }

    func open() {
        isOpen = true
        if case .showing = state { return }
        begin()
    }

    func close() {
        isOpen = false
        loop?.cancel()
        loop = nil
        if case .paired = state { state = .waitingForServer }
    }

    /// The backend is up (again): make a code if the window's waiting for one.
    func serverReady() {
        note("The server is up; the pairing window is \(isOpen ? "open" : "closed")")
        guard isOpen else { return }
        switch state {
        case .waitingForServer, .failed: begin()
        case .making, .showing, .paired: break
        }
    }

    /// From the paired state: a code for one more phone.
    func pairAnother() {
        state = .waitingForServer
        begin()
    }

    private func begin() {
        loop?.cancel()
        loop = Task { await run() }
    }

    private func run() async {
        while !Task.isCancelled {
            guard serverIsRunning() else {
                state = .waitingForServer
                return
            }
            if case .showing = state {} else { state = .making }
            let pairing: CreatedPairing
            do {
                pairing = try await cli.pair()
            } catch {
                guard !Task.isCancelled else { return }
                note("Couldn't make a pairing code: \(error.localizedDescription)")
                state = .failed(error.localizedDescription)
                try? await Task.sleep(for: .seconds(RenewalPolicy.retryAfterFailure))
                continue
            }
            guard !Task.isCancelled else { return }
            note("Showing pairing code \(pairing.id), until \(pairing.expiresAt.formatted(.iso8601))")
            state = .showing(pairing)
            let renewAt = RenewalPolicy.renewAt(expiresAt: pairing.expiresAt, now: .now)
            while !Task.isCancelled, Date.now < renewAt {
                try? await Task.sleep(for: pollEvery)
                guard !Task.isCancelled else { return }
                if let status = await status(of: pairing.id), status.redeemedAt != nil {
                    await paired(status.deviceName ?? "a phone")
                    return
                }
            }
        }
    }

    private func status(of id: String) async -> PairingStatus? {
        if let api = api(), let status = try? await api.pairing(id: id) {
            return status
        }
        // No key yet (or GraphQL failed): the CLI, which needs none.
        return try? await cli.status(id: id)
    }

    /// Shows the phone, and its path once Iroh has one: a phone starts on a
    /// relay and moves to a direct path when hole punching works.
    private func paired(_ device: String) async {
        state = .paired(device: device, path: nil)
        note("Pairing redeemed by \(device)")
        onPaired?(device)
        for _ in 0..<15 {
            if let iroh = try? await api()?.iroh() {
                state = .paired(device: device, path: IrohPath.short(iroh))
                if iroh.connections.direct > 0 { return }
            }
            try? await Task.sleep(for: pollEvery)
            guard !Task.isCancelled else { return }
        }
    }
}
