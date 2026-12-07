import Foundation

/// The Deplane Server window's pages, as its sidebar lists them.
nonisolated enum DashboardPage: String, CaseIterable, Identifiable, Hashable, Sendable {
    case overview, flights, spend, iphone, activity, logs, settings

    var id: String { rawValue }

    var title: String {
        switch self {
        case .overview: "Overview"
        case .flights: "Flights"
        case .spend: "Spend"
        case .iphone: "iPhone"
        case .activity: "Activity"
        case .logs: "Logs"
        case .settings: "Settings"
        }
    }

    var symbol: String {
        switch self {
        case .overview: "square.grid.2x2.fill"
        case .flights: "airplane"
        case .spend: "chart.line.uptrend.xyaxis"
        case .iphone: "iphone"
        case .activity: "waveform.path.ecg"
        case .logs: "doc.text"
        case .settings: "gearshape"
        }
    }

    /// The pages about the server itself, under their own heading.
    var isServer: Bool { self == .logs || self == .settings }
}

/// What the sidebar can select: a page, or one tracked flight (its id).
nonisolated enum SidebarItem: Hashable, Sendable {
    case page(DashboardPage)
    case flight(String)

    /// The sidebar's rows above Tracked flights, and under Server (Settings
    /// is the footer's gear).
    static let pages: [DashboardPage] = [.overview, .flights, .spend, .activity]
    static let server: [DashboardPage] = [.iphone, .logs]
}

/// One day of a status card's 30-day strip: its tone, and how tall (0...1).
nonisolated struct StripDay: Identifiable, Equatable, Sendable {
    /// YYYY-MM-DD.
    let id: String
    let tone: Tone
    var level: Double = 1
}

/// The Deplane Server window's history, in one GraphQL request beside the
/// menu's status: spend per day, the trail's daily sums and its latest
/// events (the backend's generic `dailyActivity` and `latestAuditEvents`).
nonisolated struct DashboardData: Decodable, Equatable, Sendable {
    struct Purpose: Decodable, Equatable, Sendable {
        let purpose: String
        let label: String
        let calls: Int
        let spentUsd: Double
    }

    struct SpendDay: Decodable, Equatable, Sendable {
        let date: String
        let calls: Int
        let spentUsd: Double
        var purposes: [Purpose] = []
    }

    struct FlightSpend: Decodable, Equatable, Sendable {
        let flightId: String?
        let name: String
        let calls: Int
        let spentUsd: Double
    }

    struct Refusal: Decodable, Equatable, Sendable {
        let reason: String
        let count: Int
    }

    struct History: Decodable, Equatable, Sendable {
        let projectedMonthUsd: Double
        let byDay: [SpendDay]
        var byFlight: [FlightSpend] = []
        var refusals: [Refusal] = []
    }

    struct ActivityDay: Decodable, Equatable, Sendable {
        let date: String
        let polls: Int
        let pollsRefused: Int
        let pollsFailed: Int
        let pushesSent: Int
        let pushesFailed: Int
        let clientEvents: Int
        let appOpens: Int
    }

    struct Event: Decodable, Equatable, Sendable, Identifiable {
        let id: String
        let at: Date
        let kind: String
        var flightId: String? = nil
        var deviceId: String? = nil
        let summary: String
        /// JSON text (not asked for in every list).
        var detail: String? = nil

        private var object: [String: Any] {
            guard let detail else { return [:] }
            return (try? JSONSerialization.jsonObject(with: Data(detail.utf8))) as? [String: Any] ?? [:]
        }

        func string(_ key: String) -> String? { object[key] as? String }
        func number(_ key: String) -> Double? { (object[key] as? NSNumber)?.doubleValue }
    }

    let usage: History
    let dailyActivity: [ActivityDay]
    /// The events the window tells in words (ActivityText), newest first.
    let latest: [Event]
    /// The last provider call: a key refused shows as its HTTP status.
    let lastCall: [Event]
    /// Every kind, newest first: the Activity page's table.
    let recent: [Event]

    /// The kinds the window's LATEST lines tell.
    static let toldKinds = [
        "poll.finished", "apns.attempt", "ingest", "flight.saved", "flight.removed", "pairing.redeemed",
        "client.app_opened",
    ]

    static var query: String {
        let kinds = toldKinds.map { "\"\($0)\"" }.joined(separator: ", ")
        return """
            query($tz: String!) { usage { projectedMonthUsd \
            byDay(days: 31, timeZone: $tz) { date calls spentUsd purposes { purpose label calls spentUsd } } \
            byFlight(limit: 50) { flightId name calls spentUsd } refusals { reason count } } \
            dailyActivity(days: 30, timeZone: $tz) { date polls pollsRefused pollsFailed pushesSent pushesFailed \
            clientEvents appOpens } \
            latest: latestAuditEvents(limit: 60, kinds: [\(kinds)]) { id at kind flightId deviceId summary detail } \
            lastCall: latestAuditEvents(limit: 1, kinds: ["provider.call"]) { id at kind summary detail } \
            recent: latestAuditEvents(limit: 200) { id at kind flightId deviceId summary } }
            """
    }

    /// The latest poll, however it ended.
    var lastPoll: Event? { latest.first { $0.kind == "poll.finished" } }
}

// MARK: - The verdict

/// The Overview's headline: a dot, a few words saying what's wrong (or that
/// nothing is), and one plain sentence.
nonisolated struct Verdict: Equatable, Sendable {
    let tone: Tone
    let title: String
    let detail: String
}

/// Everything the verdict is worked out from.
nonisolated struct VerdictInput: Sendable {
    var phase: BackendPhase
    var crashLooping = false
    var status: ServerStatus?
    var data: DashboardData?
    /// When a paired phone last reached the server.
    var phoneSeen: Date?
    var now: Date
}

nonisolated enum Overview {
    /// A phone unseen this long is worth saying so.
    static let phoneQuiet: TimeInterval = 3 * 86_400

    static func verdict(_ input: VerdictInput) -> Verdict {
        let now = input.now
        switch input.phase {
        case .idle, .starting:
            return Verdict(
                tone: .late, title: "Server starting", detail: "It answers your iPhone in a moment.")
        case .waitingToRestart(let at, _, let exit):
            let wait = max(0, Int(at.timeIntervalSince(now).rounded(.up)))
            return Verdict(
                tone: .broken, title: input.crashLooping ? "Server keeps crashing" : "Server restarting",
                detail: "It stopped (\(exit.description)) and starts again in \(wait) s. The log says why.")
        case .stopping:
            return Verdict(tone: .late, title: "Server stopping", detail: "It’s closing its data cleanly.")
        case .stopped:
            return Verdict(
                tone: .neutral, title: "Server stopped",
                detail: "Your iPhone can’t reach it until it starts again.")
        case .unavailable(let reason):
            return Verdict(tone: .broken, title: "Server can’t run", detail: reason)
        case .running:
            break
        }
        guard let status = input.status else {
            return Verdict(tone: .neutral, title: "Checking…", detail: "Reading the server’s status.")
        }
        let usage = status.usage
        if !usage.madeUp, let call = input.data?.lastCall.first,
            let http = call.number("httpStatus"), http == 401 || http == 403
        {
            let name = usage.providerName
            return Verdict(
                tone: .broken, title: "\(name) key refused",
                detail:
                    "\(name) turned the key down (\(Int(http))). Check it in Settings: until then flights aren’t polled."
            )
        }
        if usage.exhausted {
            return Verdict(
                tone: .late, title: "Monthly cap reached",
                detail:
                    "\(MenuText.money(usage.spentUsd)) spent: only stored flight data is served until the month starts over. Raise the cap in Settings."
            )
        }
        if status.phones.isEmpty {
            return Verdict(
                tone: .late, title: "No iPhone paired",
                detail: "Pair your iPhone to follow your flights from this server.")
        }
        if let seen = input.phoneSeen, now.timeIntervalSince(seen) >= phoneQuiet {
            let days = Int(now.timeIntervalSince(seen) / 86_400)
            return Verdict(
                tone: .late, title: "iPhone not seen for \(days) days",
                detail:
                    "The server is fine; your iPhone hasn’t reached it since \(seen.formatted(date: .abbreviated, time: .omitted))."
            )
        }
        if let poll = input.data?.lastPoll, let outcome = poll.string("outcome"),
            outcome == "failed" || outcome == "error"
        {
            let why = poll.string("message").map { ": \($0)" } ?? "."
            return Verdict(tone: .late, title: "Polls failing", detail: "The last poll failed\(why)")
        }
        return Verdict(tone: .ok, title: "All normal", detail: allNormal(input))
    }

    /// "The server, live flight data, pushes and your iPhone are all working. Last poll 2 min ago."
    static func allNormal(_ input: VerdictInput) -> String {
        let live = input.status.map { !$0.usage.madeUp } ?? false
        let pushed = input.data?.dailyActivity.contains { $0.pushesSent > 0 } ?? false
        var parts = ["The server"]
        if live { parts.append("live flight data") }
        if pushed { parts.append("pushes") }
        parts.append("your iPhone")
        let list =
            parts.count == 2
            ? "\(parts[0]) and \(parts[1]) are working."
            : "\(parts.dropLast().joined(separator: ", ")) and \(parts[parts.count - 1]) are all working."
        var sentence = list
        if !live { sentence += " Flights are made up (and free) until you add \(keyName(input.status))." }
        if let poll = input.data?.lastPoll {
            sentence += " Last poll \(ago(poll.at, now: input.now))."
        }
        return sentence
    }

    /// "a FlightAware key", named by the server; "a key in Settings" when it hasn't said.
    static func keyName(_ status: ServerStatus?) -> String {
        status?.keyProviderName.map { "a \($0) key" } ?? "a key in Settings"
    }

    /// "40 s ago", "2 min ago", "3 h ago", "2 days ago"; "just now" under 5 s.
    static func ago(_ date: Date, now: Date) -> String {
        let seconds = max(0, Int(now.timeIntervalSince(date)))
        if seconds < 5 { return "just now" }
        if seconds < 60 { return "\(seconds) s ago" }
        if seconds < 3_600 { return "\(seconds / 60) min ago" }
        if seconds < 86_400 { return "\(seconds / 3_600) h ago" }
        let days = seconds / 86_400
        return days == 1 ? "1 day ago" : "\(days) days ago"
    }

    // MARK: The next poll

    /// The soonest poll still to come among the flights (or due now).
    static func nextPoll(_ flights: [TrackedFlight]) -> Date? {
        flights.compactMap(\.nextPollAt).min()
    }

    /// The split-flap countdown: "02:42" under an hour, "3:05:12" under a
    /// day, "2D 04H" further, "NOW" when due, "—" with nothing planned.
    static func countdown(to at: Date?, now: Date) -> String {
        guard let at else { return "—" }
        let seconds = Int(at.timeIntervalSince(now).rounded(.up))
        if seconds <= 0 { return "NOW" }
        let (h, m, s) = (seconds / 3_600, seconds / 60 % 60, seconds % 60)
        func two(_ n: Int) -> String { n < 10 ? "0\(n)" : "\(n)" }
        if h == 0 { return "\(two(m)):\(two(s))" }
        if h < 24 { return "\(h):\(two(m)):\(two(s))" }
        return "\(h / 24)D \(two(h % 24))H"
    }

    // MARK: The cards

    /// "100%", "99.4%" (rounded down, so 100% is only ever all of it), "—" with no data.
    static func percent(_ fraction: Double?) -> String {
        guard let fraction else { return "—" }
        if fraction >= 1 { return "100%" }
        let tenths = (fraction * 1_000).rounded(.down) / 10
        return "\(tenths.formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "en_US"))))%"
    }

    /// The polling card's strip: each day's polls as a height against the
    /// busiest day's, amber with a refusal, red with a failure.
    static func pollStrip(_ days: [DashboardData.ActivityDay]) -> [StripDay] {
        let most = max(1, days.map(\.polls).max() ?? 1)
        return days.map { day in
            let tone: Tone =
                day.pollsFailed > 0 ? .broken : day.pollsRefused > 0 ? .late : day.polls > 0 ? .ok : .neutral
            return StripDay(id: day.date, tone: tone, level: max(0.2, Double(day.polls) / Double(most)))
        }
    }

    /// The iPhone card's strip: green the days the phone reached the
    /// server (the app's own record, or anything the phone reported), grey
    /// the rest.
    static func phoneStrip(dates: [String], seen: Set<String>, reported: [DashboardData.ActivityDay]) -> [StripDay] {
        let reportedDays = Set(reported.filter { $0.clientEvents > 0 }.map(\.date))
        return dates.map { StripDay(id: $0, tone: seen.contains($0) || reportedDays.contains($0) ? .ok : .neutral) }
    }

    /// The last `count` local days to `now`'s, oldest first, as YYYY-MM-DD.
    static func days(_ count: Int, to now: Date, calendar: Calendar = .current) -> [String] {
        (0..<count).reversed().compactMap { back in
            calendar.date(byAdding: .day, value: -back, to: now).map { DayKey.of($0, calendar: calendar) }
        }
    }
}

/// A local day's key, YYYY-MM-DD, as the backend's byDay and dailyActivity give them.
nonisolated enum DayKey {
    static func of(_ date: Date, calendar: Calendar = .current) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        let (y, m, d) = (parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
        return String(format: "%04d-%02d-%02d", y, m, d)
    }
}
