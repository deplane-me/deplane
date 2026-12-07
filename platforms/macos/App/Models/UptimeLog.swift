import Foundation
import Observation

/// What the app saw of the server and the phone, day by day (local days),
/// for the Overview's SERVER and IPHONE cards: kept by the app itself, not
/// the backend, which can't know when it was down. A small JSON file in
/// Application Support (`uptime.json`), the last 60 days.
nonisolated struct UptimeHistory: Codable, Equatable, Sendable {
    struct Day: Codable, Equatable, Sendable {
        /// Seconds the app was running and wanted the server up.
        var watched: Double = 0
        /// Seconds of those it answered.
        var up: Double = 0
        /// A phone was connected over Iroh at some point.
        var phoneSeen = false
    }

    /// By YYYY-MM-DD.
    var days: [String: Day] = [:]

    /// The longest gap one record may cover: longer (the Mac asleep, the app
    /// stopped) isn't counted at all, rather than as down.
    static let maxGap: TimeInterval = 120
    static let keepDays = 60

    /// The time from `from` to `to`, up or not, split at local midnights.
    mutating func record(up: Bool, from: Date, to: Date, calendar: Calendar = .current) {
        guard to > from, to.timeIntervalSince(from) <= Self.maxGap else { return }
        var start = from
        while start < to {
            let midnight = calendar.nextDate(
                after: start, matching: DateComponents(hour: 0, minute: 0, second: 0), matchingPolicy: .nextTime)
            let end = min(to, midnight ?? to)
            let key = DayKey.of(start, calendar: calendar)
            var day = days[key] ?? Day()
            let seconds = end.timeIntervalSince(start)
            day.watched += seconds
            if up { day.up += seconds }
            days[key] = day
            start = end
        }
    }

    /// A phone was connected on `at`'s day.
    mutating func phoneSeen(at: Date, calendar: Calendar = .current) {
        days[DayKey.of(at, calendar: calendar), default: Day()].phoneSeen = true
    }

    /// Only the last `keepDays` days.
    mutating func prune(now: Date, calendar: Calendar = .current) {
        let keep = Set(Overview.days(Self.keepDays, to: now, calendar: calendar))
        days = days.filter { keep.contains($0.key) }
    }

    /// The share of the watched time it was up over the last `count` days;
    /// nil with nothing watched.
    func uptime(days count: Int, now: Date, calendar: Calendar = .current) -> Double? {
        let keys = Overview.days(count, to: now, calendar: calendar)
        let watched = keys.reduce(0) { $0 + (days[$1]?.watched ?? 0) }
        guard watched > 0 else { return nil }
        let up = keys.reduce(0) { $0 + (days[$1]?.up ?? 0) }
        return up / watched
    }

    /// The SERVER card's strip: green a day it was up (99.5% of the time
    /// the app watched), amber mostly (90%), red less, grey not watched.
    func strip(days count: Int, now: Date, calendar: Calendar = .current) -> [StripDay] {
        Overview.days(count, to: now, calendar: calendar).map { key in
            guard let day = days[key], day.watched > 0 else { return StripDay(id: key, tone: .neutral) }
            let share = day.up / day.watched
            let tone: Tone = share >= 0.995 ? .ok : share >= 0.9 ? .late : .broken
            return StripDay(id: key, tone: tone)
        }
    }

    /// The days a phone was seen.
    var phoneDays: Set<String> { Set(days.filter { $0.value.phoneSeen }.map(\.key)) }
}

/// The history on disk, recorded at each of the app's ticks.
@Observable
final class UptimeLog {
    @ObservationIgnored private let url: URL
    private(set) var history: UptimeHistory
    @ObservationIgnored private var lastTick: Date?
    @ObservationIgnored private var lastSave = Date.distantPast

    init(url: URL) {
        self.url = url
        history =
            (try? Data(contentsOf: url)).flatMap { try? JSONDecoder().decode(UptimeHistory.self, from: $0) }
            ?? UptimeHistory()
    }

    /// Since the last tick the server was `up` (or not); a phone `phone` connected.
    func tick(up: Bool, phone: Bool, now: Date = .now) {
        if let lastTick { history.record(up: up, from: lastTick, to: now) }
        if phone { history.phoneSeen(at: now) }
        lastTick = now
        if now.timeIntervalSince(lastSave) >= 60 { save(now: now) }
    }

    /// Writes it (at most once a minute from ticks; at quitting, always).
    func save(now: Date = .now) {
        lastSave = now
        history.prune(now: now)
        try? FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? JSONEncoder().encode(history).write(to: url, options: .atomic)
    }
}
