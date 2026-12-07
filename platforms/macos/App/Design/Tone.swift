import Foundation

/// What a figure means, as its colour on the board (`Tone.color`, Theme.swift):
/// green ok, amber late or look at this (a cap near, a refusal), red broken,
/// sky in the air, grey nothing to say (or no data). Colour never means
/// anything else.
nonisolated enum Tone: CaseIterable, Equatable, Sendable {
    /// On time, up, connected (green).
    case ok
    /// Late, or look at this: a cap near or reached, a poll refused (amber).
    case late
    /// Broken: crashed, failed, cancelled (red).
    case broken
    /// In the air (sky blue).
    case air
    /// Nothing to say, or no data (grey).
    case neutral

    /// The tone in a word, for VoiceOver and the gallery.
    var name: String {
        switch self {
        case .ok: "fine"
        case .late: "needs a look"
        case .broken: "broken"
        case .air: "in the air"
        case .neutral: "no status"
        }
    }
}

extension StatusTone {
    /// The server's state as a board tone: running green, starting or
    /// stopping amber, crashed red, stopped grey (the menu's dot and the
    /// Logs page's).
    nonisolated var tone: Tone {
        switch self {
        case .running: .ok
        case .busy: .late
        case .trouble: .broken
        case .stopped: .neutral
        }
    }
}

/// The board's words: tags in caps, times as the board shows them.
nonisolated enum BoardText {
    /// A status tag's text: small caps, so "monthly_cap" and "Monthly cap"
    /// are both "MONTHLY CAP". Blank stays blank.
    static func tag(_ text: String) -> String {
        text.replacingOccurrences(of: "_", with: " ")
            .split(whereSeparator: \.isWhitespace)
            .joined(separator: " ")
            .uppercased()
    }

    /// "7:51": 12-hour, no AM/PM (the board's lines are today's).
    static func time(_ date: Date, calendar: Calendar = .current) -> String {
        let parts = calendar.dateComponents([.hour, .minute], from: date)
        let hour = (parts.hour ?? 0) % 12 == 0 ? 12 : (parts.hour ?? 0) % 12
        return String(format: "%d:%02d", hour, parts.minute ?? 0)
    }

    /// A value or the board's dash: "—" for nil or blank.
    static func value(_ text: String?) -> String {
        guard let text, !text.trimmingCharacters(in: .whitespaces).isEmpty else { return "—" }
        return text
    }

    /// The share of a cap spent, 0...1 (0 with no cap), and its tone: grey
    /// with no cap, ok under 80 %, late from 80 %, broken once reached.
    static func capShare(spent: Double, cap: Double) -> (share: Double, tone: Tone) {
        guard cap > 0 else { return (0, .neutral) }
        let share = min(1, max(0, spent / cap))
        return (share, spent >= cap ? .broken : share >= 0.8 ? .late : .ok)
    }
}
