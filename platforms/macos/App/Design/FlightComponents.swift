import SwiftUI

// The board's flight parts, after deplane-ios's FlightComponents: a route
// with the part flown, a tracked flight's row, a line of what happened.

/// ORIGIN ━━━━──── DEST: the codes in mono, the line between them sky blue
/// for the part flown (0...1), raised grey for the rest.
struct RouteLine: View {
    let origin: String
    let destination: String
    let flown: Double

    var body: some View {
        HStack(spacing: 7) {
            Text(origin).font(BoardFont.code).foregroundStyle(Board.text)
            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    Capsule().fill(Board.raised)
                    Capsule().fill(Board.sky).frame(width: geometry.size.width * min(1, max(0, flown)))
                }
            }
            .frame(height: 2)
            .frame(minWidth: 30)
            Text(destination).font(BoardFont.code).foregroundStyle(Board.text)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(RouteLine.description(origin: origin, destination: destination, flown: flown))
    }

    /// "EWR to SFO, 40% flown"; just the ends before it leaves.
    nonisolated static func description(origin: String, destination: String, flown: Double) -> String {
        let ends = "\(origin) to \(destination)"
        guard flown > 0 else { return ends }
        guard flown < 1 else { return "\(ends), flown" }
        return "\(ends), \(Int((flown * 100).rounded()))% flown"
    }
}

/// UA 2012   EWR ━━━━──── SFO        IN THE AIR / next in 2 min.
/// The number, the route, and on the right the status tag over the next
/// poll; `detail` (what tracking it has cost) under it all.
struct FlightRow: View {
    let flight: TrackedFlight
    let now: Date
    var detail: String? = nil

    var body: some View {
        let status = FlightLine.status(flight, now: now)
        VStack(alignment: .leading, spacing: Space.xs) {
            HStack(spacing: 10) {
                Text(flight.name)
                    .font(BoardFont.code)
                    .foregroundStyle(Board.text)
                    .frame(width: 76, alignment: .leading)
                    .lineLimit(1)
                RouteLine(
                    origin: flight.origin?.code ?? "—", destination: flight.destination?.code ?? "—",
                    flown: FlightLine.flown(flight))
                VStack(alignment: .trailing, spacing: 2) {
                    StatusTag(text: status.text, tone: status.tone, dot: false)
                    Text(FlightLine.nextPoll(flight, now: now))
                        .font(BoardFont.small)
                        .foregroundStyle(Board.faint)
                }
                .lineLimit(1)
                .frame(width: 124, alignment: .trailing)
            }
            if let detail {
                Text(detail).font(BoardFont.small).foregroundStyle(Board.dim).lineLimit(1)
            }
        }
        .padding(.vertical, 10)
        .accessibilityElement(children: .combine)
    }
}

/// 7:51   UA 2012 polled                $0.005: when, what in a sentence
/// (in its tone's ink when it's news), and what it cost or took.
struct ActivityRow: View {
    let line: ActivityLine

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(BoardText.time(line.at))
                .font(BoardFont.time)
                .foregroundStyle(Board.faint)
                .frame(width: 52, alignment: .leading)
            Text(line.text)
                .font(BoardFont.body)
                .foregroundStyle(line.tone == .neutral ? Board.text : line.tone.color)
                .lineLimit(1)
                .truncationMode(.tail)
            Spacer(minLength: Space.sm)
            Text(line.trailing)
                .font(BoardFont.time)
                .foregroundStyle(Board.faint)
        }
        .padding(.vertical, 7)
        .accessibilityElement(children: .combine)
    }
}

/// How much of a cap is spent: the system's linear capacity gauge, in ink
/// while it's fine and in its tone's colour from 80 % (`BoardText.capShare`).
struct CapGauge: View {
    let spent: Double
    let cap: Double
    /// A reached cap the server reports, whatever the sums say.
    var exhausted = false

    var body: some View {
        let (share, tone) = BoardText.capShare(spent: spent, cap: cap)
        let shown: Tone = exhausted ? .broken : tone
        Gauge(value: exhausted ? 1 : share) {
            EmptyView()
        }
        .gaugeStyle(.linearCapacity)
        .tint(shown == .ok || shown == .neutral ? Board.text : shown.color)
        .labelsHidden()
        .accessibilityLabel(cap > 0 ? "\(Int((share * 100).rounded()))% of the cap" : "No cap")
    }
}
