import SwiftUI

/// The sidebar's top, on every page: the app's icon and name, the same
/// verdict as Overview's in a word ("All normal", "iPhone not seen for 3
/// days") and its light. The line and an outline take the verdict's colour
/// when it isn't fine. Click to open Overview; the tooltip has the detail and
/// the version.
struct SidebarStatusCard: View {
    let model: AppModel
    /// Opens Overview, which says the same verdict at length.
    let open: () -> Void

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let verdict = model.verdict(now: context.date)
            let shape = RoundedRectangle(cornerRadius: Radius.row, style: .continuous)
            Button(action: open) {
                HStack(spacing: 10) {
                    AppIconImage(side: 34)
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Deplane Server")
                            .font(.system(size: 12.5, weight: .semibold))
                        // Grey while all's well; the verdict's colour when it isn't.
                        Text(verdict.title)
                            .font(.system(size: 11))
                            .foregroundStyle(lineStyle(verdict.tone))
                    }
                    .lineLimit(1)
                    Spacer(minLength: Space.xs)
                    ToneDot(tone: verdict.tone, size: 8, halo: true)
                }
                .padding(.vertical, Space.sm)
                .padding(.leading, Space.xs)
                .padding(.trailing, Space.md)
                .background(.quaternary.opacity(0.5), in: shape)
                .overlay {
                    if verdict.tone != .ok && verdict.tone != .neutral {
                        shape.strokeBorder(verdict.tone.color.opacity(0.35))
                    }
                }
                .contentShape(shape)
            }
            .buttonStyle(.plain)
            .help("\(verdict.detail)\n\nDeplane Server \(Updater.version)")
            .accessibilityElement(children: .combine)
            .accessibilityLabel("Deplane Server, \(verdict.title)")
            .accessibilityHint("Opens Overview")
        }
        .listRowInsets(EdgeInsets(top: Space.xs, leading: 0, bottom: Space.xs, trailing: 0))
        .selectionDisabled()
    }

    private func lineStyle(_ tone: Tone) -> AnyShapeStyle {
        tone == .ok ? AnyShapeStyle(.secondary) : AnyShapeStyle(tone.color)
    }
}

/// A tracked flight in the sidebar: "UA 1847" and a dot in its status's
/// tone, and under it "SFO–EWR · IN THE AIR".
struct SidebarFlightRow: View {
    let flight: TrackedFlight

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            let status = FlightLine.status(flight, now: context.date)
            Label {
                VStack(alignment: .leading, spacing: 1) {
                    Text(flight.name)
                        .font(Board.mono(12, .semibold))
                    Text("\(flight.origin?.code ?? "—")–\(flight.destination?.code ?? "—") · \(status.text)")
                        .font(Board.mono(10))
                        .foregroundStyle(.secondary)
                }
                .lineLimit(1)
            } icon: {
                ToneDot(tone: status.tone)
            }
            .help("\(flight.name), \(status.text.lowercased())")
        }
    }
}

/// A new build ready, at the window's bottom right: a sky-blue capsule
/// floating over the page (drawn, not the system's prominent button, which
/// greys out while the window isn't key). Click to install it now (Sparkle's
/// window); left alone, it installs when the app quits.
struct UpdateButton: View {
    let update: UpdateState.Available
    let install: () -> Void

    var body: some View {
        Button(action: install) {
            Label("Update", systemImage: "arrow.down.circle.fill")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(Board.bg)
                .padding(.horizontal, 14)
                .padding(.vertical, 7)
                .background(Board.sky, in: Capsule())
                .shadow(color: .black.opacity(0.35), radius: 8, y: 3)
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .help("Deplane Server \(update.version) (\(update.build)) is ready. Click to install it now.")
        .accessibilityLabel("Update to \(update.version), build \(update.build)")
    }
}

/// The sidebar's footer: Pair a Phone, and the gear for Settings.
struct SidebarFooter: View {
    let pairPhone: () -> Void
    let settings: () -> Void

    var body: some View {
        HStack(spacing: Space.sm) {
            Button("Pair a Phone…", systemImage: "qrcode", action: pairPhone)
                .help("Show a pairing code for another iPhone")
            Spacer()
            Button("Settings", systemImage: "gearshape", action: settings)
                .labelStyle(.iconOnly)
                .help("Settings")
        }
        .buttonStyle(.borderless)
        .foregroundStyle(.secondary)
        .padding(.horizontal, Space.lg)
        .padding(.vertical, 10)
        .overlay(alignment: .top) { Divider() }
    }
}
