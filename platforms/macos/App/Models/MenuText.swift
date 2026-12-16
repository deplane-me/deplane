import Foundation

/// How the server is doing, as the status dot's colour.
nonisolated enum StatusTone: Equatable, Sendable {
    /// Up and answering (green).
    case running
    /// Starting or stopping (yellow).
    case busy
    /// Crashed, waiting to start again, or can't run (red).
    case trouble
    /// Stopped as asked (grey).
    case stopped
}

/// The server's state in a word or two, beside the status dot.
nonisolated struct ServerState: Equatable, Sendable {
    let text: String
    let tone: StatusTone
}

/// A row of the menu's info block: a grey label and its value.
nonisolated struct InfoRow: Equatable, Sendable, Identifiable {
    let label: String
    let value: String

    var id: String { label }
}

/// The menu's and the status window's words, as plain functions so they can
/// be tested.
nonisolated enum MenuText {
    // MARK: The server

    /// "Running", "Starting…", "Restarting in 8 s", "Stopped".
    static func state(_ phase: BackendPhase, now: Date) -> ServerState {
        switch phase {
        case .idle, .starting: ServerState(text: "Starting…", tone: .busy)
        case .running: ServerState(text: "Running", tone: .running)
        case .waitingToRestart(let at, _, _):
            ServerState(text: "Restarting in \(max(0, Int(at.timeIntervalSince(now).rounded(.up)))) s", tone: .trouble)
        case .stopping: ServerState(text: "Stopping…", tone: .busy)
        case .stopped: ServerState(text: "Stopped", tone: .stopped)
        case .unavailable: ServerState(text: "Can’t run", tone: .trouble)
        }
    }

    /// Why it isn't running, when it crashed or can't run: "Crashed (exit status 1)".
    static func trouble(_ phase: BackendPhase, crashLooping: Bool) -> String? {
        switch phase {
        case .waitingToRestart(_, _, let exit):
            "\(crashLooping ? "Keeps crashing" : "Crashed") (\(exit.description))"
        case .unavailable(let reason): reason
        default: nil
        }
    }

    /// How long it's been up: "45 s", "12 min", "3 h 5 min", "2 d 4 h".
    static func uptime(since: Date, now: Date) -> String {
        let seconds = max(0, Int(now.timeIntervalSince(since)))
        let minutes = seconds / 60
        let hours = minutes / 60
        let days = hours / 24
        if days > 0 { return hours % 24 == 0 ? "\(days) d" : "\(days) d \(hours % 24) h" }
        if hours > 0 { return minutes % 60 == 0 ? "\(hours) h" : "\(hours) h \(minutes % 60) min" }
        if minutes > 0 { return "\(minutes) min" }
        return "\(seconds) s"
    }

    // MARK: The info block

    /// The menu's info block: Flights, This month, Phones, Iroh and
    /// Version. Without a status yet (starting, stopped), a dash for each.
    static func infoRows(status: ServerStatus?, version: String) -> [InfoRow] {
        let dash = "—"
        return [
            InfoRow(label: "Flights", value: status.map { tracked($0.flights.count) } ?? dash),
            InfoRow(label: "This month", value: status.map { spent($0.usage) } ?? dash),
            InfoRow(label: "Phones", value: status.map { phoneNames($0.phones) } ?? dash),
            InfoRow(label: "Pairing", value: status.map { IrohPath.brief($0.iroh) } ?? dash),
            InfoRow(label: "Version", value: version),
        ]
    }

    /// "None tracked", "1 tracked", "3 tracked".
    static func tracked(_ count: Int) -> String {
        count == 0 ? "None tracked" : "\(count) tracked"
    }

    /// "$0.42 of $5.00", and ", cap reached" once it is.
    static func spent(_ usage: Usage) -> String {
        let text = "\(money(usage.spentUsd)) of \(money(usage.caps.monthlyCapUsd))"
        return usage.exhausted ? "\(text), cap reached" : text
    }

    /// A window's spend against its cap: "$0.12 of $2.00", or "$0.12 (no cap)" for a cap of 0.
    static func spent(_ spent: Double, cap: Double) -> String {
        cap > 0 ? "\(money(spent)) of \(money(cap))" : "\(money(spent)) (no cap)"
    }

    /// "None paired", "Dale’s iPhone", "Dale’s iPhone, iPad", "3 paired".
    static func phoneNames(_ phones: [PairedDevice]) -> String {
        switch phones.count {
        case 0: "None paired"
        case 1, 2: phones.map(PairedPhones.displayName).joined(separator: ", ")
        default: "\(phones.count) paired"
        }
    }

    /// What the copy button copies: the build, the backend's state, and the
    /// Iroh endpoint, as plain text for a bug report or a chat.
    static func summary(version: String, phase: BackendPhase, iroh: IrohStatus?, now: Date) -> String {
        var lines = ["Deplane Server \(version)"]
        if case .running(let port) = phase {
            lines.append("Server: running on 127.0.0.1:\(port)")
        } else {
            lines.append("Server: \(state(phase, now: now).text.lowercased())")
        }
        // The Iroh endpoint id, by the name the user knows: pairing.
        if let id = iroh?.endpointId {
            lines.append("Pairing ID: \(id)")
        } else {
            lines.append("Pairing ID: \(iroh == nil ? "unknown" : "off")")
        }
        return lines.joined(separator: "\n")
    }

    /// A long id in short: "a1b2c3d4…e5f6".
    static func shortID(_ id: String) -> String {
        id.count > 14 ? "\(id.prefix(8))…\(id.suffix(4))" : id
    }

    // MARK: Flights

    /// When a tracked flight is polled next: "Polls at 12:00 PM", "Polls now",
    /// "Polls Tue 9:05 AM" (another day), "Not polling" (none planned).
    static func nextPoll(_ at: Date?, now: Date, calendar: Calendar = .current, locale: Locale = .current)
        -> String
    {
        guard let at else { return "Not polling" }
        if at <= now { return "Polls now" }
        var time = Date.FormatStyle(date: .omitted, time: .shortened, locale: locale, calendar: calendar)
        time.timeZone = calendar.timeZone
        // ICU puts a narrow no-break space before AM/PM: a plain one reads the same.
        let clock = at.formatted(time).replacingOccurrences(of: "\u{202F}", with: " ")
        if calendar.isDate(at, inSameDayAs: now) { return "Polls at \(clock)" }
        let day = Date.FormatStyle(locale: locale, calendar: calendar, timeZone: calendar.timeZone).weekday(
            .abbreviated)
        return "Polls \(at.formatted(day)) \(clock)"
    }

    /// "UA 2109 · SFO → EWR".
    static func flightTitle(_ flight: TrackedFlight) -> String {
        guard let origin = flight.origin, let destination = flight.destination else { return flight.name }
        return "\(flight.name) · \(origin.code) → \(destination.code)"
    }

    /// The phase in words: "Scheduled", "En route", "Landed".
    static func phase(_ phase: String?) -> String? {
        guard let phase, !phase.isEmpty else { return nil }
        return phase.replacingOccurrences(of: "_", with: " ").lowercased().capitalizedFirst
    }

    // MARK: Lines

    static func flights(_ count: Int) -> String {
        switch count {
        case 0: "No flights tracked"
        case 1: "1 flight tracked"
        default: "\(count) flights tracked"
        }
    }

    static func spend(_ usage: Usage) -> String {
        "This month: \(spent(usage))"
    }

    static func phones(_ phones: [PairedDevice]) -> String {
        switch phones.count {
        case 0: "No phone paired yet"
        case 1: "Paired: \(PairedPhones.displayName(phones[0]))"
        default: "Paired: \(phones.count) phones"
        }
    }

    /// "Keeping the Mac awake: UA 2109 polls at 12:00 PM".
    static func awake(flight: String, at: Date, now: Date) -> String {
        let time = at <= now ? "now" : "at \(at.formatted(date: .omitted, time: .shortened))"
        return "Keeping the Mac awake: \(flight) polls \(time)"
    }

    static func money(_ value: Double) -> String {
        value.formatted(.currency(code: "USD").locale(Locale(identifier: "en_US")))
    }
}

extension String {
    nonisolated fileprivate var capitalizedFirst: String {
        prefix(1).uppercased() + dropFirst()
    }
}
