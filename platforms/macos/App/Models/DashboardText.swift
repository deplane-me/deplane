import Foundation

// MARK: - Spend

/// The spend chart's numbers: the month so far, day by day, added up, and
/// where it ends if it goes on as it has.
nonisolated enum SpendMath {
    struct Point: Equatable, Sendable {
        /// The day of the month, 1-based.
        let day: Int
        /// Spent by the end of that day (today: so far).
        let total: Double
    }

    /// The month's days to today, each with the month's spend by its end,
    /// from the backend's per-day spend (YYYY-MM-DD, local days).
    static func cumulative(_ days: [DashboardData.SpendDay], now: Date, calendar: Calendar = .current) -> [Point] {
        let month = DayKey.of(now, calendar: calendar).prefix(7)
        let today = calendar.component(.day, from: now)
        let byDay = Dictionary(
            days.filter { $0.date.hasPrefix(month) }.map { (Int($0.date.suffix(2)) ?? 0, $0.spentUsd) },
            uniquingKeysWith: +)
        var total = 0.0
        return (1...max(1, today)).map { day in
            total += byDay[day] ?? 0
            return Point(day: day, total: total)
        }
    }

    /// The days in `now`'s month.
    static func daysInMonth(_ now: Date, calendar: Calendar = .current) -> Int {
        calendar.range(of: .day, in: .month, for: now)?.count ?? 30
    }

    /// The month's spend if it goes on as it has, as the backend works it
    /// out (Usage.projectedMonthUsd): what's spent over the time the month
    /// has run (at least an hour), times the month's length. The month is
    /// the cap's, in UTC.
    static func projected(spent: Double, now: Date) -> Double {
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC") ?? .gmt
        guard let month = utc.dateInterval(of: .month, for: now) else { return spent }
        let elapsed = max(now.timeIntervalSince(month.start), 3_600)
        return spent * month.duration / min(elapsed, month.duration)
    }

    /// "$1.84 of $5.00 · on track to finish November at $4.10", or that it
    /// would reach the cap first.
    static func headline(spent: Double, cap: Double, projected: Double, now: Date, calendar: Calendar = .current)
        -> (text: String, overCap: Bool)
    {
        let month = now.formatted(Date.FormatStyle(calendar: calendar).month(.wide))
        let start = "\(MenuText.money(spent)) of \(MenuText.money(cap))"
        if cap > 0, spent >= cap { return ("\(start) · the cap is reached", true) }
        if cap > 0, projected > cap {
            return ("\(start) · on pace to reach the cap before \(month) ends", true)
        }
        return ("\(start) · on track to finish \(month) at \(MenuText.money(projected))", false)
    }
}

// MARK: - Flights

/// A tracked flight's row, as the iPhone app's: the status tag on the right
/// and the part of the route flown.
nonisolated enum FlightLine {
    /// "IN THE AIR" (sky), "25 MIN LATE" (amber), "CANCELLED" (red),
    /// "LANDED", else the day it leaves, "SAT 12 DEC" (grey).
    static func status(_ flight: TrackedFlight, now: Date) -> (text: String, tone: Tone) {
        switch flight.phase {
        case "DEPARTED", "EN_ROUTE": return ("IN THE AIR", .air)
        case "CANCELLED": return ("CANCELLED", .broken)
        case "DIVERTED": return ("DIVERTED", .late)
        case "LANDED", "ARRIVED": return ("LANDED", .neutral)
        default: break
        }
        if let late = minutesLate(flight), late >= 5 { return ("\(late) MIN LATE", .late) }
        guard let leaves = flight.departure?.scheduledOut else { return ("SCHEDULED", .neutral) }
        // Leaving within the day and not late: on time (green); further out, just its day.
        if leaves.timeIntervalSince(now) < 86_400 { return ("ON TIME", .ok) }
        var style = Date.FormatStyle(locale: Locale(identifier: "en_GB")).weekday(.abbreviated).day().month(
            .abbreviated)
        style.timeZone = flight.departure?.timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
        return (leaves.formatted(style).replacingOccurrences(of: ",", with: "").uppercased(), .neutral)
    }

    /// How late it leaves, by its estimate (before it has).
    static func minutesLate(_ flight: TrackedFlight) -> Int? {
        guard let scheduled = flight.departure?.scheduledOut, let estimated = flight.departure?.estimatedOut else {
            return nil
        }
        return Int((estimated.timeIntervalSince(scheduled) / 60).rounded())
    }

    /// The part of the route flown, 0...1.
    static func flown(_ flight: TrackedFlight) -> Double {
        switch flight.phase {
        case "LANDED", "ARRIVED": 1
        case "DEPARTED", "EN_ROUTE": min(1, max(0, flight.progress ?? 0))
        default: 0
        }
    }

    /// The line under it: "next 7:55 PM", "next Fri 9 AM", "polling now", "not polling".
    static func nextPoll(_ flight: TrackedFlight, now: Date, calendar: Calendar = .current) -> String {
        guard let at = flight.nextPollAt else { return "not polling" }
        if at <= now { return "polling now" }
        var time = Date.FormatStyle(date: .omitted, time: .shortened, locale: Locale(identifier: "en_US"))
        time.timeZone = calendar.timeZone
        let clock = at.formatted(time).replacingOccurrences(of: "\u{202F}", with: " ")
            .replacingOccurrences(of: ":00 ", with: " ")
        if at.timeIntervalSince(now) < 3_600 {
            return "next in \(max(1, Int(at.timeIntervalSince(now) / 60))) min"
        }
        if calendar.isDate(at, inSameDayAs: now) { return "next \(clock)" }
        var day = Date.FormatStyle(locale: Locale(identifier: "en_US")).weekday(.abbreviated)
        day.timeZone = calendar.timeZone
        return "next \(at.formatted(day)) \(clock)"
    }

    /// The flight to draw on the globe: the first in the air, else the next to leave.
    static func featured(_ flights: [TrackedFlight]) -> TrackedFlight? {
        let drawable = flights.filter { $0.origin?.latitude != nil && $0.destination?.latitude != nil }
        if let flying = drawable.first(where: { flown($0) > 0 && flown($0) < 1 || $0.phase == "EN_ROUTE" }) {
            return flying
        }
        return drawable.first { !["LANDED", "ARRIVED", "CANCELLED"].contains($0.phase ?? "") } ?? drawable.first
    }
}

// MARK: - Activity

/// One of the Overview's LATEST lines: when, what in a plain sentence, and
/// what it cost or took.
nonisolated struct ActivityLine: Identifiable, Equatable, Sendable {
    let id: String
    let at: Date
    let text: String
    let trailing: String
    var tone: Tone = .neutral
}

nonisolated enum ActivityText {
    /// The flight's name as the window shows it: a tracked one's "UA 2012",
    /// else from its id ("UAL2012-KEWR-2026-11-27" → "UAL 2012").
    static func flightName(_ id: String?, flights: [TrackedFlight]) -> String {
        guard let id else { return "A flight" }
        if let flight = flights.first(where: { $0.id == id }) { return flight.name }
        let ident = id.split(separator: "-").first.map(String.init) ?? id
        guard let digit = ident.firstIndex(where: \.isNumber), digit != ident.startIndex else { return ident }
        return "\(ident[..<digit]) \(ident[digit...])"
    }

    /// An event in words, or nil for one not worth a line (an ingest that told nothing).
    static func line(_ event: DashboardData.Event, flights: [TrackedFlight]) -> ActivityLine? {
        let name = flightName(event.flightId, flights: flights)
        let make = { (text: String, trailing: String, tone: Tone) in
            ActivityLine(id: event.id, at: event.at, text: text, trailing: trailing, tone: tone)
        }
        switch event.kind {
        case "poll.finished":
            let cost = event.number("costUsd") ?? 0
            let price = cost > 0 ? money(cost) : "free"
            switch event.string("outcome") {
            case "ok": return make("\(name) polled", price, .neutral)
            case "not found": return make("\(name) polled: not found yet", price, .neutral)
            case "refused": return make("\(name) poll held back by a cap", "refused", .late)
            default: return make("\(name) poll failed", "failed", .broken)
            }
        case "apns.attempt":
            let what =
                switch event.string("push") {
                case "alert": "Alert"
                case "start": "Live Activity started"
                case "end": "Live Activity ended"
                default: "Live Activity updated"
                }
            let took = event.number("durationMs").map { seconds($0 / 1_000) } ?? ""
            switch event.string("result") {
            case "sent": return make(what == "Alert" ? "\(name): alert sent" : "\(name): \(what)", took, .neutral)
            case "retry": return make("\(name): push will be retried", "retry", .late)
            default: return make("\(name): push not delivered", event.string("result") ?? "failed", .broken)
            }
        case "ingest":
            // "2 field(s) differ (poll), 1 reported: Gate changed from G98 to G94"
            guard let told = event.summary.range(of: "reported: ") else { return nil }
            return make("\(name): \(event.summary[told.upperBound...])", "", .neutral)
        case "flight.saved": return make("\(name) saved", "", .neutral)
        case "flight.removed": return make("\(name) taken off", "", .neutral)
        case "pairing.redeemed": return make("An iPhone paired", "", .ok)
        case "client.app_opened": return make("Deplane opened on the iPhone", "", .neutral)
        default: return nil
        }
    }

    /// The latest `count` lines worth telling.
    static func lines(_ events: [DashboardData.Event], flights: [TrackedFlight], count: Int) -> [ActivityLine] {
        Array(events.lazy.compactMap { line($0, flights: flights) }.prefix(count))
    }

    /// "$0.005", "$0.12": cents with as many places as a call's price has.
    static func money(_ value: Double) -> String {
        let places = value < 0.01 ? 3 : 2
        return value.formatted(
            .currency(code: "USD").precision(.fractionLength(places)).locale(Locale(identifier: "en_US")))
    }

    /// "0.1 s", "2 s".
    static func seconds(_ value: Double) -> String {
        value < 10
            ? "\(value.formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "en_US")))) s"
            : "\(Int(value.rounded())) s"
    }
}
