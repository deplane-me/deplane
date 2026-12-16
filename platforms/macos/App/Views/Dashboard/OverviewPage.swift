import SwiftUI

/// The Overview: the globe, the verdict and the next poll, four status
/// cards, the month's spend, and the tracked flights with the latest few
/// things that happened.
struct OverviewPage: View {
    let model: AppModel
    @State private var width: CGFloat = 900

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    VerdictRow(model: model, now: context.date)
                }
                .padding(.top, 66)
                .padding(.bottom, 6)
                if KeyGuide.needsSetup(model.settings.provider) {
                    KeySetupCard(liveFlights: model.status?.flights.count ?? 0) {
                        model.flight = nil
                        model.page = .settings
                    }
                }
                StatusCards(model: model)
                HStack(alignment: .top, spacing: Space.md) {
                    SpendPanel(model: model, chartHeight: 236)
                        .frame(width: max(320, (width - Space.md) * 0.545))
                    FlightsPanel(model: model)
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 20)
            .onGeometryChange(for: CGFloat.self) {
                $0.size.width - 40
            } action: {
                width = $0
            }
        }
        .background(alignment: .top) {
            GlobeHeader(flight: FlightLine.featured(model.status?.flights ?? []))
                .modifier(ExtendUnderSidebar())
                .ignoresSafeArea(edges: .top)
        }
        .background(Board.bg)
    }
}

/// While there's no FlightAware key: that Preview flights are free and made
/// up until then (or, with real flights saved, that they stopped), and Add a
/// Key…, which opens Settings,
/// whose FlightAware section (first) has the field and how to get one.
/// Gone once a key is saved; back after Remove.
struct KeySetupCard: View {
    /// The server's saved (live) flights: with any, the card says they stopped.
    var liveFlights = 0
    let addKey: () -> Void

    var body: some View {
        let copy = KeyGuide.setupCopy(liveFlights: liveFlights)
        HStack(alignment: .center, spacing: Space.md) {
            ToneDot(tone: .late)
            VStack(alignment: .leading, spacing: Space.xxs) {
                Text(copy.title)
                    .font(BoardFont.headline)
                    .foregroundStyle(Board.text)
                Text(copy.text)
                    .font(BoardFont.body)
                    .foregroundStyle(Board.dim)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .accessibilityElement(children: .combine)
            Spacer(minLength: Space.sm)
            Button("Add a Key…", action: addKey)
                .buttonStyle(.borderedProminent)
        }
        .boardPanel()
    }
}

/// The globe mirrored under the system sidebar's glass (macOS 26 and later).
private struct ExtendUnderSidebar: ViewModifier {
    func body(content: Content) -> some View {
        if #available(macOS 26.0, *) {
            content.backgroundExtensionEffect()
        } else {
            content
        }
    }
}

/// "All normal" and why, beside the next poll's countdown.
private struct VerdictRow: View {
    let model: AppModel
    let now: Date
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let verdict = model.verdict(now: now)
        HStack(alignment: .bottom, spacing: 28) {
            VerdictHeader(tone: verdict.tone, title: verdict.title, detail: verdict.detail)
                // Lifted off the globe: a glow of the board's own background.
                .shadow(color: Board.bg.opacity(colorScheme == .light ? 0.9 : 0.6), radius: 8)
            // Only while a poll is due: a lone "—" tile says nothing.
            if let next = Overview.nextPoll(model.status?.flights ?? []) {
                VStack(alignment: .leading, spacing: 6) {
                    Eyebrow("Next poll")
                    SplitFlap(text: Overview.countdown(to: next, now: now))
                }
                .accessibilityElement(children: .combine)
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - The cards

/// A status card: a figure (`StatValue`) over its 30 days.
private struct StatusCard<Strip: View>: View {
    let title: String
    let tone: Tone
    let value: String
    var words = false
    let note: String
    @ViewBuilder let strip: () -> Strip

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            StatValue(label: title, tone: tone, value: value, words: words, note: note)
            Spacer(minLength: 10)
            strip()
        }
        .frame(height: 118, alignment: .topLeading)
        .boardPanel()
    }
}

/// SERVER, POLLING, SPEND and IPHONE.
struct StatusCards: View {
    let model: AppModel

    var body: some View {
        TimelineView(.periodic(from: .now, by: 15)) { context in
            let now = context.date
            let activity = model.dashboard?.dailyActivity ?? []
            HStack(spacing: Space.md) {
                server(now: now)
                polling(activity, now: now)
                spend
                iphone(activity, now: now)
            }
        }
    }

    private func server(now: Date) -> some View {
        let share = model.uptime.history.uptime(days: 30, now: now)
        let tone: Tone =
            !model.supervisor.phase.isRunning ? .broken : (share ?? 1) >= 0.995 ? .ok : .late
        return StatusCard(
            title: "Server", tone: tone, value: Overview.percent(share),
            note: share == nil ? "no record yet" : "up the last 30 days"
        ) {
            DayStrip(days: model.uptime.history.strip(days: 30, now: now))
        }
    }

    private func polling(_ days: [DashboardData.ActivityDay], now: Date) -> some View {
        let month = String(DayKey.of(now).prefix(7))
        let thisMonth = days.filter { $0.date.hasPrefix(month) }
        let polls = thisMonth.reduce(0) { $0 + $1.polls }
        let refused = thisMonth.reduce(0) { $0 + $1.pollsRefused }
        let failedToday = days.last.map { $0.pollsFailed > 0 } ?? false
        let tone: Tone = failedToday || refused > 0 ? .late : .ok
        return StatusCard(
            title: "Polling", tone: model.dashboard == nil ? .neutral : tone,
            value: model.dashboard == nil ? "—" : "\(polls)",
            note: "polls this month · \(refused) refused"
        ) {
            DayStrip(days: Overview.pollStrip(days))
        }
    }

    private var spend: some View {
        let usage = model.status?.usage
        let cap = usage?.caps.monthlyCapUsd ?? 0
        let tone: Tone =
            usage.map {
                $0.exhausted
                    ? .broken : cap > 0 ? BoardText.capShare(spent: $0.spentUsd, cap: cap).tone : .ok
            } ?? .neutral
        return StatusCard(
            title: "Spend", tone: tone,
            value: usage.map { MenuText.money($0.spentUsd) } ?? "—",
            note: usage.map { _ in "of \(MenuText.money(cap)) this month" } ?? "not known yet"
        ) {
            CapGauge(spent: usage?.spentUsd ?? 0, cap: cap, exhausted: usage?.exhausted ?? false)
                .padding(.bottom, 6)
        }
    }

    private func iphone(_ days: [DashboardData.ActivityDay], now: Date) -> some View {
        let connections = model.status?.iroh.connections
        let direct = connections?.direct ?? 0
        let relay = connections?.relay ?? 0
        let connected = direct + relay > 0
        let seen = model.phoneSeen
        let quiet = seen.map { now.timeIntervalSince($0) >= Overview.phoneQuiet } ?? true
        let phones = model.status?.phones ?? []
        var parts: [String] = []
        if connected { parts.append(direct > 0 ? "direct" : "through a relay") }
        if let seen { parts.append("seen \(Overview.ago(seen, now: now))") }
        if phones.isEmpty && model.status != nil { parts = ["no phone paired"] }
        let tone: Tone = connected ? .ok : phones.isEmpty || quiet ? .late : .neutral
        return StatusCard(
            title: "iPhone", tone: model.status == nil ? .neutral : tone,
            value: connected ? "Connected" : "Not connected", words: true,
            note: parts.isEmpty ? "not seen yet" : parts.joined(separator: " · ")
        ) {
            DayStrip(
                days: Overview.phoneStrip(
                    dates: Overview.days(30, to: now), seen: model.uptime.history.phoneDays, reported: days))
        }
    }
}

// MARK: - Flights

/// TRACKED FLIGHTS, as the iPhone's rows, then the LATEST few things.
struct FlightsPanel: View {
    let model: AppModel
    var latest = 3

    var body: some View {
        TimelineView(.periodic(from: .now, by: 15)) { context in
            let flights = model.status?.flights ?? []
            VStack(alignment: .leading, spacing: 0) {
                SectionHeader("Tracked flights", detail: "\(flights.count)")
                    .padding(.bottom, Space.sm)
                if flights.isEmpty {
                    BoardRule()
                    EmptyState(
                        symbol: "airplane",
                        message: "No flights tracked. Save one in Deplane on your iPhone and it’s polled from here.")
                }
                ForEach(flights, id: \.id) { flight in
                    BoardRule()
                    FlightRow(flight: flight, now: context.date)
                }
                let lines = ActivityText.lines(model.dashboard?.latest ?? [], flights: flights, count: latest)
                if !lines.isEmpty {
                    SectionHeader("Latest").padding(.top, 18).padding(.bottom, Space.xs)
                    ForEach(lines) { line in
                        BoardRule()
                        ActivityRow(line: line)
                    }
                }
                Spacer(minLength: 0)
            }
        }
        .frame(maxHeight: .infinity, alignment: .top)
        .boardPanel()
    }
}
