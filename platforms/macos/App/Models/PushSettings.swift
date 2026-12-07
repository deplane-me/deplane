import Foundation

/// Where the server's pushes (alerts and Live Activity updates) go, as
/// Settings › Notifications chooses (PUSH-RELAY-CONTRACT.md): Deplane's own
/// push relay, the default, which the App Store iPhone app needs; your own
/// relay (`relay/` in the repo, run with your own APNs key) for an iPhone
/// app you build and sign yourself; or off.
nonisolated enum PushChoice: String, CaseIterable, Identifiable, Sendable {
    case ours
    case own
    case off

    var id: String { rawValue }

    /// The picker's words.
    var title: String {
        switch self {
        case .ours: "Deplane push relay (ours)"
        case .own: "Your own relay"
        case .off: "Off"
        }
    }

    /// What it means, for the section's footer (the contract's wording).
    var explanation: String {
        switch self {
        case .ours:
            "The App Store Deplane app only receives notifications sent through our relay. Nothing but the notification passes through it; it keeps nothing."
        case .own:
            "For an iPhone app you build and sign yourself: Apple only delivers to an app from the key of the team that signed it. Run relay/ (in the Deplane repo) with your key, and put its address here."
        case .off: "No notifications or Live Activity updates."
        }
    }
}

/// The push choice and your own relay's address (UserDefaults), and what the
/// backend is told: `PUSH=relay` with `PUSH_RELAY_URL`, or `PUSH=off`.
nonisolated struct PushSetting: Equatable, Sendable {
    /// Deplane's own push relay: the backend's OUR_PUSH_RELAY_URL
    /// (backend/src/push), public at relay.deplane.me (relay/README.md).
    static let ourRelayURL = "https://relay.deplane.me"

    var choice: PushChoice = .ours
    /// Your own relay's address, as typed (used with `.own`).
    var ownRelayURL: String = ""

    /// The relay the backend sends through, or nil for none (off, or your
    /// own relay without a good address: the backend refuses PUSH=relay
    /// without one, so it's off until there is).
    var relayURL: String? {
        switch choice {
        case .ours: Self.ourRelayURL
        case .own: Self.problem(ownRelayURL) == nil ? Self.normalized(ownRelayURL) : nil
        case .off: nil
        }
    }

    /// What's wrong with a relay's address, as a sentence, or nil when it'll
    /// do: https, or http only for this Mac (localhost, 127.0.0.1, ::1).
    static func problem(_ address: String) -> String? {
        let trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return "Enter your relay's address." }
        guard let url = URL(string: trimmed), let scheme = url.scheme?.lowercased(),
            let host = url.host(percentEncoded: false), !host.isEmpty
        else { return "That isn't a web address (https://relay.example.com)." }
        if url.query != nil || url.fragment != nil { return "Just the relay's address, with no ? or #." }
        switch scheme {
        case "https": return nil
        case "http":
            return ["localhost", "127.0.0.1", "::1"].contains(host.lowercased())
                ? nil : "Use https (http only for a relay on this Mac)."
        default: return "Use https (http only for a relay on this Mac)."
        }
    }

    /// The address trimmed, without a trailing slash (the backend adds `/v1/push`).
    static func normalized(_ address: String) -> String {
        var trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        while trimmed.hasSuffix("/") { trimmed.removeLast() }
        return trimmed
    }
}

/// The server's `pushSettings` (PUSH-RELAY-CONTRACT.md §2): how it sends
/// pushes now, and, through a relay, the relay's /health just now.
nonisolated struct PushStatus: Decodable, Equatable, Sendable {
    struct Relay: Decodable, Equatable, Sendable {
        let reachable: Bool
        let servesTopic: Bool
        let topics: [String]
        var version: String? = nil
        var error: String? = nil
    }

    /// OFF, APNS or RELAY.
    let mode: String
    /// The bundle id pushes go to (APNS_TOPIC).
    let topic: String
    var relayUrl: String? = nil
    var ours: Bool = false
    var relay: Relay? = nil
    /// The phones a test would go to: notifications on, a token, this server
    /// not silenced (nil from a backend before Send a Test).
    var notifiableDevices: Int? = nil

    static let query = """
        { pushSettings { mode topic relayUrl ours relay { reachable servesTopic topics version error } \
        notifiableDevices } }
        """
}

/// Settings › Notifications' check: the status line, and the answer it's
/// from (nil when there's none), which Send a Test reads.
nonisolated struct PushCheck: Equatable, Sendable {
    let line: PushStatusLine
    var status: PushStatus? = nil
}

/// One phone's test, as `sendTestNotifications` answers it.
nonisolated struct TestNotificationResult: Decodable, Equatable, Sendable {
    let deviceId: String
    var name: String? = nil
    let sent: Bool
    /// APNs' (or the relay's) reason when it wasn't sent: BadDeviceToken, …
    var reason: String? = nil

    static let mutation = "mutation { sendTestNotifications { deviceId name sent reason } }"
}

/// Settings › Notifications' Send a Test: the iPhone's own test alert to
/// every phone this server notifies, the way its pushes really go (the
/// backend's PUSH: through the relay or straight to Apple), so it proves
/// server → relay → Apple → phone. When it can go, and its one-line result.
nonisolated enum PushTest {
    /// After a test, the button waits this long: the relay limits /v1/test.
    static let cooldown: Duration = .seconds(5)

    /// Why it can't go now, or nil when it can: no answer from the server,
    /// pushes off, a relay that doesn't answer, or no phone to send to.
    static func block(_ status: PushStatus?) -> String? {
        guard let status else { return "Start the server to send a test." }
        if status.mode == "OFF" { return "Pushes are off." }
        if status.mode == "RELAY", status.relay?.reachable != true { return "The relay isn't reachable." }
        if (status.notifiableDevices ?? 0) == 0 { return "No phones with notifications on." }
        return nil
    }

    /// What it does, when it can: "Sends a test notification to 2 phones."
    static func about(_ phones: Int) -> String {
        "Sends a test notification to \(phones == 1 ? "1 phone" : "\(phones) phones")."
    }

    /// One line for how each phone's went: "Sent to Dale's iPhone",
    /// "Dale's iPad: BadDeviceToken", or both, with a tone for the dot.
    static func line(_ results: [TestNotificationResult]) -> PushTestLine {
        if results.isEmpty { return PushTestLine(tone: .late, text: "No phones to send to.") }
        let name = { (result: TestNotificationResult) in result.name ?? "Unnamed phone" }
        let sent = results.filter(\.sent)
        let failed = results.filter { !$0.sent }
        var parts: [String] = []
        if !sent.isEmpty { parts.append("Sent to " + sent.map(name).joined(separator: ", ")) }
        parts += failed.map { "\(name($0)): \($0.reason ?? "not sent")" }
        let tone: Tone = failed.isEmpty ? .ok : sent.isEmpty ? .broken : .late
        return PushTestLine(tone: tone, text: parts.joined(separator: " · "))
    }

    /// No answer: the server refused it (pushes off, a Preview Server) or couldn't be asked.
    static func line(_ error: Error) -> PushTestLine {
        PushTestLine(tone: .broken, text: "Couldn't send: \(error.localizedDescription)")
    }
}

/// Send a Test's result: a dot and a line.
nonisolated struct PushTestLine: Equatable, Sendable {
    let tone: Tone
    let text: String
}

/// Settings › Notifications' status line: a tag and a sentence, from the
/// `pushSettings` answer, or from why there's none (a backend from before
/// the push relay doesn't have the query: that's said plainly, not as an error).
nonisolated struct PushStatusLine: Equatable, Sendable {
    let tag: String
    let tone: Tone
    let detail: String

    static func from(_ status: PushStatus) -> PushStatusLine {
        switch status.mode {
        case "OFF":
            return PushStatusLine(tag: "Off", tone: .neutral, detail: "The server sends no pushes.")
        case "APNS":
            return PushStatusLine(
                tag: "Direct to Apple", tone: .ok,
                detail: "The server signs pushes to \(status.topic) with its own key.")
        default:
            break
        }
        let name = status.ours ? "Our relay" : "Your relay"
        guard let relay = status.relay else {
            return PushStatusLine(tag: "Not checked", tone: .late, detail: "\(name) hasn't been checked yet.")
        }
        if !relay.reachable {
            let why = relay.error.map { ": \($0)" + ($0.hasSuffix(".") ? "" : ".") } ?? "."
            return PushStatusLine(
                tag: "Not reachable", tone: .broken, detail: "\(name) didn't answer\(why)")
        }
        if !relay.servesTopic {
            let serves = relay.topics.isEmpty ? "no app" : relay.topics.joined(separator: ", ")
            return PushStatusLine(
                tag: "Wrong app", tone: .late,
                detail: "\(name) doesn't serve \(status.topic) (it serves \(serves)), "
                    + "so it can't reach this server's iPhones.")
        }
        let version = relay.version.map { ", version \($0)" } ?? ""
        return PushStatusLine(
            tag: "Reachable", tone: .ok, detail: "\(name) answered and serves \(status.topic)\(version).")
    }

    /// No answer: a backend without the query yet, or another failure.
    static func from(_ error: Error) -> PushStatusLine {
        let message = error.localizedDescription
        // GraphQL's validation error for a field the schema doesn't have.
        if message.contains("Cannot query field") {
            return PushStatusLine(
                tag: "Not reported", tone: .neutral,
                detail: "This server doesn't report how it sends pushes yet. Update Deplane Server to see it here.")
        }
        return PushStatusLine(tag: "Unknown", tone: .late, detail: "Couldn't ask the server: \(message)")
    }

    static let serverDown = PushStatusLine(
        tag: "Not running", tone: .neutral, detail: "Start the server to check where its pushes go.")
}
