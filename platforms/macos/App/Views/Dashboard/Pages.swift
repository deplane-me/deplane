import AppKit
import SwiftUI

/// What a page says when it has nothing to show: why (the server's down,
/// or its status hasn't come in yet).
private struct Unavailable: View {
    let model: AppModel

    var body: some View {
        EmptyState(
            symbol: model.supervisor.phase.isRunning ? "hourglass" : "bolt.horizontal.circle",
            message: model.statusError ?? (model.supervisor.phase.isRunning ? "Loading…" : "The server isn’t running."))
    }
}

// MARK: - Flights

/// Every tracked flight, each with what polling it has cost this month.
struct FlightsPage: View {
    let model: AppModel

    var body: some View {
        BoardPage {
            TimelineView(.periodic(from: .now, by: 15)) { context in
                BoardPanel("Tracked flights", detail: model.status.map { "\($0.flights.count)" }) {
                    if let flights = model.status?.flights {
                        if flights.isEmpty {
                            BoardRule()
                            EmptyState(
                                symbol: "airplane",
                                message:
                                    "No flights tracked. Save one in Deplane on your iPhone and it’s polled from here.")
                        }
                        ForEach(flights, id: \.id) { flight in
                            BoardRule()
                            FlightRow(flight: flight, now: context.date, detail: Self.cost(flight, model: model))
                        }
                    } else {
                        BoardRule()
                        Unavailable(model: model)
                    }
                    if let awake = model.awakeFor {
                        BoardRule()
                        Label(
                            MenuText.awake(flight: awake.flight, at: awake.at, now: context.date),
                            systemImage: "sun.max"
                        )
                        .font(BoardFont.note)
                        .foregroundStyle(Board.dim)
                        .padding(.top, Space.md)
                    }
                }
            }
            if let flights = model.dashboard?.usage.byFlight, !flights.isEmpty {
                BoardPanel("This month by flight", detail: "\(flights.count)") {
                    Grid(alignment: .leading, horizontalSpacing: Space.lg, verticalSpacing: 0) {
                        ForEach(Array(flights.enumerated()), id: \.offset) { _, row in
                            BoardRule().gridCellColumns(3)
                            GridRow {
                                Text(row.name).font(BoardFont.code).foregroundStyle(Board.text)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                Text("\(row.calls) calls").font(BoardFont.time).foregroundStyle(Board.dim)
                                    .gridColumnAlignment(.trailing)
                                Text(MenuText.money(row.spentUsd))
                                    .font(Board.mono(12, .semibold))
                                    .foregroundStyle(Board.text)
                                    .frame(minWidth: 70, alignment: .trailing)
                                    .gridColumnAlignment(.trailing)
                            }
                            .padding(.vertical, Space.sm)
                        }
                    }
                }
            }
        }
    }

    /// "Leaves Sat 28 Nov 5:05 PM · 14 calls, $0.07 this month".
    static func cost(_ flight: TrackedFlight, model: AppModel) -> String {
        let row = model.dashboard?.usage.byFlight.first { $0.flightId == flight.id }
        let spend = row.map { "\($0.calls) calls, \(MenuText.money($0.spentUsd)) this month" } ?? "no calls yet"
        guard let out = flight.departure?.estimatedOut ?? flight.departure?.scheduledOut else { return spend }
        return "leaves \(out.formatted(date: .abbreviated, time: .shortened)) · \(spend)"
    }
}

// MARK: - A flight

/// One tracked flight, picked in the sidebar: its row with what it cost,
/// and what the server did for it lately.
struct FlightPage: View {
    let model: AppModel
    let flight: TrackedFlight

    var body: some View {
        BoardPage {
            TimelineView(.periodic(from: .now, by: 15)) { context in
                BoardPanel("Flight") {
                    BoardRule()
                    FlightRow(flight: flight, now: context.date, detail: FlightsPage.cost(flight, model: model))
                }
            }
            let flights = model.status?.flights ?? []
            let events = (model.dashboard?.latest ?? []).filter { $0.flightId == flight.id }
            let lines = ActivityText.lines(events, flights: flights, count: 30)
            BoardPanel("Latest", detail: lines.isEmpty ? nil : "\(lines.count)") {
                if lines.isEmpty {
                    BoardRule()
                    EmptyState(symbol: "clock", message: "Nothing lately. Its polls and pushes show here.")
                }
                ForEach(lines) { line in
                    BoardRule()
                    ActivityRow(line: line)
                }
            }
        }
    }
}

// MARK: - Spend

/// The month's spend larger, the day's and hour's caps, and each day's spend by what it paid for.
struct SpendPage: View {
    let model: AppModel

    var body: some View {
        BoardPage {
            SpendPanel(model: model, chartHeight: 340)
            if let usage = model.status?.usage {
                HStack(alignment: .top, spacing: Space.md) {
                    window("Last 24 hours", usage.daySpentUsd, cap: usage.caps.dailyCapUsd)
                    window("Last 60 minutes", usage.hourSpentUsd, cap: usage.caps.hourlyCapUsd)
                    refusals
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            BoardPanel("Each day, by what it paid for") {
                SpendBars(days: model.dashboard?.usage.byDay ?? [])
                    .frame(height: 220)
                    .padding(.top, Space.xs)
            }
        }
    }

    private func window(_ title: String, _ spent: Double, cap: Double) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            StatValue(
                label: title, tone: BoardText.capShare(spent: spent, cap: cap).tone, value: MenuText.money(spent),
                note: cap > 0 ? "of \(MenuText.money(cap)) allowed" : "no cap")
            Spacer(minLength: Space.md)
            if cap > 0 { CapGauge(spent: spent, cap: cap) }
        }
        .frame(maxHeight: .infinity, alignment: .topLeading)
        .boardPanel()
    }

    private var refusals: some View {
        let rows = model.dashboard?.usage.refusals ?? []
        let total = rows.reduce(0) { $0 + $1.count }
        return StatValue(
            label: "Refused this month", tone: total > 0 ? .late : .ok, value: "\(total)",
            note: rows.isEmpty
                ? "every call went out"
                : rows.map { "\($0.count) \(BoardText.tag($0.reason).lowercased())" }.joined(separator: " · ")
        )
        .frame(maxHeight: .infinity, alignment: .topLeading)
        .boardPanel()
    }
}

// MARK: - iPhone

/// The paired phones (Revoke…, Pair a Phone…), how they're connected, and the days they reached the server.
struct PhonePage: View {
    let model: AppModel
    let pairPhone: () -> Void
    @State private var revoking: PairedDevice?
    @State private var revokeError: String?

    var body: some View {
        BoardPage {
            BoardPanel("Paired phones") {
                if model.status?.phones.isEmpty == false {
                    Button("Pair a Phone…", systemImage: "qrcode", action: pairPhone)
                        .buttonStyle(.bordered)
                }
            } content: {
                if let phones = model.status?.phones {
                    if phones.isEmpty {
                        BoardRule()
                        EmptyState(symbol: "iphone", message: "No phone paired yet. Pair one to follow your flights.") {
                            Button("Pair a Phone…", systemImage: "qrcode", action: pairPhone)
                                .buttonStyle(.borderedProminent)
                        }
                    }
                    ForEach(phones) { phone in
                        BoardRule()
                        HStack(spacing: Space.md) {
                            Image(systemName: "iphone")
                                .font(.system(size: 16))
                                .foregroundStyle(Board.dim)
                                .frame(width: 24)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(PairedPhones.displayName(phone))
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(Board.text)
                                Text(detail(phone)).font(BoardFont.note).foregroundStyle(Board.dim)
                            }
                            Spacer()
                            Button("Revoke…", role: .destructive) { revoking = phone }
                                .buttonStyle(.bordered)
                        }
                        .padding(.vertical, 10)
                    }
                } else {
                    BoardRule()
                    Unavailable(model: model)
                }
                if let revokeError {
                    Text(revokeError).font(BoardFont.note).foregroundStyle(Board.red).padding(.top, Space.sm)
                }
            }
            BoardPanel("Connection") {
                BoardRule()
                KeyValueRow(
                    "Now", value: model.status.map { IrohPath.describe($0.iroh) } ?? "—",
                    tone: connectionTone)
                // No endpoint id here: to the user it's just pairing (Copy Summary has the pairing ID).
                SectionHeader("The last 30 days").padding(.top, Space.md).padding(.bottom, Space.sm)
                DayStrip(
                    days: Overview.phoneStrip(
                        dates: Overview.days(30, to: .now), seen: model.uptime.history.phoneDays,
                        reported: model.dashboard?.dailyActivity ?? []),
                    height: 34)
                Text("Green: a day the phone reached this server. Grey: it didn’t, or the app wasn’t running.")
                    .font(BoardFont.note)
                    .foregroundStyle(Board.faint)
                    .padding(.top, Space.sm)
            }
        }
        .confirmationDialog(
            revoking.map { "Revoke \(PairedPhones.displayName($0))?" } ?? "",
            isPresented: Binding(get: { revoking != nil }, set: { if !$0 { revoking = nil } }),
            presenting: revoking
        ) { phone in
            Button("Revoke", role: .destructive) { revoke(phone) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("The phone stops reaching this server at once. Pair it again to use it.")
        }
    }

    /// Green while a phone is connected; otherwise it says nothing.
    private var connectionTone: Tone? {
        guard let connections = model.status?.iroh.connections else { return nil }
        return connections.direct + connections.relay > 0 ? .ok : nil
    }

    private func detail(_ phone: PairedDevice) -> String {
        let paired = "Paired \(phone.createdAt.formatted(date: .abbreviated, time: .omitted))"
        guard let used = phone.lastUsedAt else { return paired }
        return "\(paired) · last used \(Overview.ago(used, now: .now))"
    }

    private func revoke(_ phone: PairedDevice) {
        revokeError = nil
        Task {
            do {
                try await model.revoke(phone)
            } catch {
                revokeError = "Couldn’t revoke it: \(error.localizedDescription)"
            }
        }
    }
}

// MARK: - Activity

/// The audit trail's latest events, as the system's table.
struct ActivityPage: View {
    let model: AppModel

    var body: some View {
        let flights = model.status?.flights ?? []
        Table(model.dashboard?.recent ?? []) {
            TableColumn("Time") { event in
                Text(event.at.formatted(.dateTime.month(.abbreviated).day().hour().minute().second()))
                    .font(BoardFont.time)
                    .foregroundStyle(Board.dim)
            }
            .width(min: 180, ideal: 200, max: 230)
            TableColumn("Kind") { event in
                Text(event.kind).font(BoardFont.time).foregroundStyle(Board.text)
            }
            .width(min: 100, ideal: 130, max: 180)
            TableColumn("Flight") { event in
                Text(event.flightId == nil ? "" : ActivityText.flightName(event.flightId, flights: flights))
                    .font(Board.mono(12, .semibold))
                    .foregroundStyle(Board.text)
            }
            .width(min: 60, ideal: 80, max: 120)
            TableColumn("What happened") { event in
                Text(event.summary).font(BoardFont.body).foregroundStyle(Board.text).help(event.summary)
            }
        }
        // The board's near-black under the system's table, as every page.
        .scrollContentBackground(.hidden)
        .background(Board.bg)
        .modifier(HardTopEdge())
        .overlay {
            if model.dashboard == nil {
                ContentUnavailableView {
                    Label("No activity", systemImage: "waveform.path.ecg")
                } description: {
                    Text(
                        model.statusError
                            ?? (model.supervisor.phase.isRunning ? "Loading…" : "The server isn’t running."))
                }
            } else if model.dashboard?.recent.isEmpty == true {
                ContentUnavailableView(
                    "Nothing yet", systemImage: "waveform.path.ecg",
                    description: Text("Polls, pushes and pairing show here as they happen."))
            }
        }
    }
}

// MARK: - Logs

/// The server's state and its log's last lines; Open Logs shows the file.
struct LogsPage: View {
    let model: AppModel
    @State private var lines: [String] = []

    var body: some View {
        BoardPage {
            TimelineView(.periodic(from: .now, by: 1)) { context in
                server(now: context.date)
            }
            BoardPanel("backend.log, newest first") {
                Button("Open Logs", systemImage: "doc.text.magnifyingglass") { model.openLogs() }
                    .buttonStyle(.bordered)
            } content: {
                BoardRule()
                ScrollView(.horizontal) {
                    Text(lines.isEmpty ? "Nothing logged yet." : lines.joined(separator: "\n"))
                        .font(BoardFont.small)
                        .foregroundStyle(Board.dim)
                        .lineSpacing(2)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, Space.md)
                }
            }
        }
        .task {
            while !Task.isCancelled {
                lines = LogTail.lines(of: model.paths.backendLog, count: 80).reversed()
                try? await Task.sleep(for: .seconds(5))
            }
        }
    }

    private func server(now: Date) -> some View {
        let supervisor = model.supervisor
        let state = MenuText.state(supervisor.phase, now: now)
        return BoardPanel("Server") {
            Button("Restart Server", systemImage: "arrow.clockwise") {
                Task { await model.restartServer() }
            }
            .buttonStyle(.bordered)
            .disabled(!canRestart)
        } content: {
            BoardRule()
            HStack(spacing: Space.sm) {
                ToneDot(tone: state.tone.tone, size: 9)
                Text(state.text).font(BoardFont.headline).foregroundStyle(Board.text)
            }
            .padding(.vertical, 10)
            .accessibilityElement(children: .combine)
            if let trouble = MenuText.trouble(supervisor.phase, crashLooping: supervisor.machine.isCrashLooping) {
                Text(trouble).font(BoardFont.note).foregroundStyle(Board.red).padding(.bottom, Space.sm)
            }
            if let since = supervisor.runningSince, supervisor.phase.isRunning {
                BoardRule()
                KeyValueRow(
                    "Up",
                    value:
                        "\(MenuText.uptime(since: since, now: now)), since \(since.formatted(date: .omitted, time: .shortened))",
                    mono: true)
            }
            if let crash = supervisor.lastCrash {
                BoardRule()
                KeyValueRow(
                    "Last crash",
                    value: "\(crash.at.formatted(date: .abbreviated, time: .shortened)), \(crash.exit.description)")
            }
            BoardRule()
            KeyValueRow("Data") {
                Button {
                    model.openDataFolder()
                } label: {
                    Label(abbreviated(model.paths.support.path), systemImage: "folder")
                        .font(BoardFont.time)
                }
                .buttonStyle(.link)
                .help("Show the data folder in the Finder")
            }
        }
    }

    private var canRestart: Bool {
        switch model.supervisor.phase {
        case .running, .waitingToRestart, .stopped: true
        default: false
        }
    }

    private func abbreviated(_ path: String) -> String {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        return path.hasPrefix(home) ? "~" + path.dropFirst(home.count) : path
    }
}

/// A file's last lines, from its last 64 KB.
nonisolated enum LogTail {
    static func lines(of url: URL, count: Int) -> [String] {
        guard let handle = try? FileHandle(forReadingFrom: url) else { return [] }
        defer { try? handle.close() }
        let size = (try? handle.seekToEnd()) ?? 0
        let start = size > 65_536 ? size - 65_536 : 0
        try? handle.seek(toOffset: start)
        let data = (try? handle.readToEnd()) ?? Data()
        var lines = String(decoding: data, as: UTF8.self).split(separator: "\n", omittingEmptySubsequences: true)
        if start > 0, !lines.isEmpty { lines.removeFirst() }
        return lines.suffix(count).map(String.init)
    }
}

// MARK: - Settings

/// Settings, on the page: the system's grouped form on the board, in a
/// readable column. (The menu's Settings… and deplane-server://settings
/// open this page.)
struct SettingsPage: View {
    let model: AppModel

    var body: some View {
        SettingsView(model: model)
            .scrollContentBackground(.hidden)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Board.bg)
            .modifier(HardTopEdge())
    }
}
