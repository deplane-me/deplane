import Foundation

/// When the pairing window makes its next code: a minute before the one it
/// shows expires (codes last 10 minutes), so a phone never scans a dead one.
nonisolated enum RenewalPolicy {
    /// How long before expiry the next code is made.
    static let margin: TimeInterval = 60
    /// The soonest a renewal can come after now (a code that's nearly gone, a
    /// clock that's off): not a tight loop.
    static let minimumWait: TimeInterval = 5
    /// After a failure to make one, try again this soon.
    static let retryAfterFailure: TimeInterval = 5

    static func renewAt(expiresAt: Date, now: Date) -> Date {
        max(expiresAt.addingTimeInterval(-margin), now.addingTimeInterval(minimumWait))
    }

    /// The countdown under the code: "9:59", "0:05"; "0:00" once it's gone.
    static func countdown(to expiresAt: Date, now: Date) -> String {
        let seconds = max(0, Int(expiresAt.timeIntervalSince(now).rounded(.down)))
        return String(format: "%d:%02d", seconds / 60, seconds % 60)
    }
}

/// Whether to keep the Mac from idle sleep: while a tracked live flight is
/// due a poll soon (the backend's nextPollAt). A Mac that sleeps misses its
/// polls until it wakes. A closed laptop lid sleeps anyway.
nonisolated enum KeepAwakePolicy {
    /// How far ahead a poll keeps the Mac awake. Polls further apart than
    /// this (a flight days out) don't: the Mac can sleep between them.
    static let lookahead: TimeInterval = 30 * 60

    /// The soonest poll that keeps the Mac awake now, or nil to let it sleep.
    /// A poll that's overdue (in the past) counts: it's about to run.
    static func holdUntil(nextPolls: [Date?], now: Date) -> Date? {
        nextPolls.compactMap { $0 }
            .filter { $0.timeIntervalSince(now) <= lookahead }
            .min()
    }
}

/// The paired phones, from GraphQL's `pairedDevices`: every working key but
/// the app's own (the one asking, and any other the app made: `mac-app`).
nonisolated enum PairedPhones {
    static let appKeyName = "mac-app"

    static func phones(_ devices: [PairedDevice]) -> [PairedDevice] {
        devices.filter { !$0.current && $0.name != appKeyName }
    }

    /// What a phone is called: "phone: Dale's iPhone" is "Dale's iPhone".
    static func displayName(_ device: PairedDevice) -> String {
        let prefix = "phone: "
        return device.name.hasPrefix(prefix) ? String(device.name.dropFirst(prefix.count)) : device.name
    }

    /// The app's keys left by earlier runs, to revoke: `mac-app` keys but this one.
    static func staleAppKeys(_ devices: [PairedDevice]) -> [PairedDevice] {
        devices.filter { !$0.current && $0.name == appKeyName }
    }
}

/// How the phones reach the server over Iroh now, in words. The user only
/// ever hears of pairing: never "Iroh", a ticket or an endpoint.
nonisolated enum IrohPath {
    static func describe(_ iroh: IrohStatus?) -> String {
        guard let iroh, iroh.enabled else { return "Pairing is off" }
        let direct = iroh.connections.direct
        let relay = iroh.connections.relay
        switch (direct, relay) {
        case (0, 0): return "No phone connected now"
        case (_, 0): return direct == 1 ? "Paired · direct" : "\(direct) paired · direct"
        case (0, _): return relay == 1 ? "Paired · through a relay" : "\(relay) paired · through a relay"
        default: return "\(direct) direct, \(relay) through a relay"
        }
    }

    /// For the menu's info block: "1 direct", "1 relay", "1 direct, 2 relay", "None", "Off".
    static func brief(_ iroh: IrohStatus?) -> String {
        guard let iroh, iroh.enabled else { return "Off" }
        let parts = [(iroh.connections.direct, "direct"), (iroh.connections.relay, "relay")]
            .filter { $0.0 > 0 }
            .map { "\($0.0) \($0.1)" }
        return parts.isEmpty ? "None connected" : parts.joined(separator: ", ")
    }

    /// For "Paired with … · direct": the path just after a redeem.
    static func short(_ iroh: IrohStatus?) -> String? {
        guard let iroh, iroh.enabled else { return nil }
        if iroh.connections.direct > 0 { return "direct" }
        if iroh.connections.relay > 0 { return "through a relay" }
        return nil
    }
}
