#if DEBUG
    import AppKit
    import Charts
    import Observation
    import SwiftUI

    /// The gallery's sections, as its sidebar lists them.
    nonisolated enum GallerySection: String, CaseIterable, Identifiable, Hashable, Sendable {
        case colours, type, spacing, status, panels, figures, flights, rows, empty, controls, charts, menu

        var id: String { rawValue }

        var title: String {
            switch self {
            case .colours: "Colours"
            case .type: "Type"
            case .spacing: "Spacing & radii"
            case .status: "Status"
            case .panels: "Panels"
            case .figures: "Figures"
            case .flights: "Flights"
            case .rows: "Rows"
            case .empty: "Empty states"
            case .controls: "System controls"
            case .charts: "Charts"
            case .menu: "Menu parts"
            }
        }

        var symbol: String {
            switch self {
            case .colours: "paintpalette"
            case .type: "textformat"
            case .spacing: "ruler"
            case .status: "circle.fill"
            case .panels: "rectangle.on.rectangle"
            case .figures: "number"
            case .flights: "airplane"
            case .rows: "list.bullet"
            case .empty: "tray"
            case .controls: "switch.2"
            case .charts: "chart.bar.xaxis"
            case .menu: "menubar.rectangle"
            }
        }

        /// The board's own parts; then the system's, as the board uses them.
        var isSystem: Bool { self == .controls || self == .charts || self == .menu }
    }

    /// The gallery window's state: its section and appearance.
    @Observable
    final class GalleryModel {
        var section: GallerySection = .colours
        var dark = true
    }

    /// Every token and component in every state, as deplane-ios's gallery:
    /// build and judge a part here before a page depends on it. Debug
    /// builds only: `open deplane-server://gallery` (`?section=status`), or
    /// the snapshot hook's `&page=gallery&section=…`. The sidebar and the
    /// toolbar are the system's, as the Deplane Server window's.
    struct GalleryView: View {
        @Bindable var model: GalleryModel
        let app: AppModel

        var body: some View {
            NavigationSplitView {
                List(selection: selection) {
                    Section("The board") {
                        ForEach(GallerySection.allCases.filter { !$0.isSystem }) { row($0) }
                    }
                    Section("The system's, on the board") {
                        ForEach(GallerySection.allCases.filter(\.isSystem)) { row($0) }
                    }
                }
                .navigationSplitViewColumnWidth(min: 180, ideal: 210, max: 280)
            } detail: {
                ScrollView {
                    VStack(alignment: .leading, spacing: Space.xxl) {
                        GallerySectionContent(section: model.section, app: app)
                    }
                    .padding(Space.xl)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .background(Board.bg)
                .navigationTitle(model.section.title)
                .navigationSubtitle("Gallery")
            }
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Picker("Appearance", selection: $model.dark) {
                        Text("Dark").tag(true)
                        Text("Light").tag(false)
                    }
                    .pickerStyle(.segmented)
                    .help("The board's dark values (the windows') or its light ones (a light menu's)")
                }
            }
            // The window's own appearance, as the Deplane Server window's
            // (dynamic colours in Charts resolve by it, not by SwiftUI's
            // colour scheme).
            .background(WindowAppearance(dark: model.dark))
            .frame(minWidth: 900, minHeight: 600)
        }

        private var selection: Binding<GallerySection?> {
            Binding(get: { model.section }, set: { if let section = $0 { model.section = section } })
        }

        private func row(_ section: GallerySection) -> some View {
            Label(section.title, systemImage: section.symbol).tag(section)
        }
    }

    /// Sets the window's appearance: dark or light aqua.
    private struct WindowAppearance: NSViewRepresentable {
        let dark: Bool

        func makeNSView(context: Context) -> NSView { NSView() }

        func updateNSView(_ view: NSView, context: Context) {
            let appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
            // Next turn: the view's in its window by then.
            Task { view.window?.appearance = appearance }
        }
    }

    private struct GallerySectionContent: View {
        let section: GallerySection
        let app: AppModel

        var body: some View {
            switch section {
            case .colours: GalleryColours()
            case .type: GalleryType()
            case .spacing: GallerySpacing()
            case .status: GalleryStatus()
            case .panels: GalleryPanels()
            case .figures: GalleryFigures()
            case .flights: GalleryFlights()
            case .rows: GalleryRows()
            case .empty: GalleryEmpty()
            case .controls: GalleryControls()
            case .charts: GalleryCharts()
            case .menu: GalleryMenu(app: app)
            }
        }
    }

    /// A labelled group: its name in an eyebrow, and what it's for.
    private struct Group2<Content: View>: View {
        let title: String
        var note: String? = nil
        @ViewBuilder let content: () -> Content

        init(_ title: String, note: String? = nil, @ViewBuilder content: @escaping () -> Content) {
            self.title = title
            self.note = note
            self.content = content
        }

        var body: some View {
            VStack(alignment: .leading, spacing: Space.md) {
                VStack(alignment: .leading, spacing: Space.xs) {
                    Eyebrow(title)
                    if let note {
                        Text(note).font(BoardFont.note).foregroundStyle(Board.faint)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                content()
            }
        }
    }

    // MARK: - Sample data

    private enum Sample {
        static let now = Date.now

        static func flight(
            _ number: String, _ from: String, _ to: String, phase: String, progress: Double? = nil,
            leaves: TimeInterval = 3_600, late: TimeInterval = 0, nextPoll: TimeInterval? = 120
        ) -> TrackedFlight {
            TrackedFlight(
                id: "UAL\(number)-K\(from)-2026-11-30", number: number, airline: .init(iata: "UA", icao: "UAL"),
                nextPollAt: nextPoll.map { now.addingTimeInterval($0) },
                origin: .init(iata: from, icao: "K\(from)"), destination: .init(iata: to, icao: "K\(to)"),
                phase: phase,
                departure: .init(
                    scheduledOut: now.addingTimeInterval(leaves), estimatedOut: now.addingTimeInterval(leaves + late)),
                progress: progress)
        }

        static let flights = [
            flight("2012", "EWR", "SFO", phase: "EN_ROUTE", progress: 0.42, leaves: -9_000),
            flight("60", "EWR", "LAX", phase: "SCHEDULED", leaves: 5_400, late: 1_500, nextPoll: 900),
            flight("1", "SFO", "SIN", phase: "SCHEDULED", leaves: 4 * 86_400, nextPoll: 3 * 86_400),
            flight("915", "IAD", "LHR", phase: "CANCELLED", leaves: 7_200, nextPoll: nil),
            flight("88", "ORD", "EWR", phase: "LANDED", leaves: -20_000, nextPoll: nil),
        ]

        static let lines = [
            ActivityLine(id: "1", at: now.addingTimeInterval(-60), text: "UA 2012 polled", trailing: "$0.005"),
            ActivityLine(
                id: "2", at: now.addingTimeInterval(-600), text: "UA 60: departure 25 min later",
                trailing: "", tone: .late),
            ActivityLine(
                id: "3", at: now.addingTimeInterval(-900), text: "UA 60 poll held back by a cap", trailing: "refused",
                tone: .late),
            ActivityLine(id: "4", at: now.addingTimeInterval(-3_600), text: "UA 2012: alert sent", trailing: "0.4 s"),
        ]

        /// 30 days: mostly fine, a late day, a broken one, a few with no data.
        static let strip: [StripDay] = (0..<30).map { day in
            let tone: Tone =
                day < 4 ? .neutral : day == 12 ? .broken : day == 19 || day == 25 ? .late : .ok
            return StripDay(id: "d\(day)", tone: tone, level: tone == .ok ? 0.35 + Double(day % 7) / 10 : 0.8)
        }

        static let empty: [StripDay] = (0..<30).map { StripDay(id: "e\($0)", tone: .neutral) }

        static let spendPoints: [SpendMath.Point] = (1...30).map {
            SpendMath.Point(day: $0, total: Double($0) * 0.061 + ($0 > 12 ? 0.3 : 0))
        }

        static let spendDays: [DashboardData.SpendDay] = (1...14).map { day in
            let date = String(format: "2026-11-%02d", day)
            let tracking = 0.04 + Double(day % 5) * 0.02
            let search = day % 3 == 0 ? 0.03 : 0.01
            return DashboardData.SpendDay(
                date: date, calls: 12, spentUsd: tracking + search,
                purposes: [
                    .init(purpose: "track", label: "Tracking", calls: 10, spentUsd: tracking),
                    .init(purpose: "search", label: "Searches", calls: 2, spentUsd: search),
                ])
        }
    }

    // MARK: - Sections

    private struct Swatch: View {
        let color: Color
        let name: String
        let hex: String

        var body: some View {
            VStack(alignment: .leading, spacing: Space.xs) {
                RoundedRectangle(cornerRadius: Radius.row, style: .continuous)
                    .fill(color)
                    .frame(height: 48)
                    .overlay(
                        RoundedRectangle(cornerRadius: Radius.row, style: .continuous).strokeBorder(Board.line))
                Text(name).font(BoardFont.code).foregroundStyle(Board.text)
                Text(hex).font(BoardFont.small).foregroundStyle(Board.faint)
            }
        }
    }

    private struct SwatchGrid: View {
        let items: [(Color, String, String)]

        var body: some View {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Space.md), count: 5), spacing: Space.lg)
            {
                ForEach(items.indices, id: \.self) { i in
                    Swatch(color: items[i].0, name: items[i].1, hex: items[i].2)
                }
            }
        }
    }

    private struct GalleryColours: View {
        var body: some View {
            Group2("Surfaces and ink", note: "Board.bg under everything; panels on it; raised for controls and tags.") {
                SwatchGrid(items: [
                    (Board.bg, "bg", "0A0C0F / F4F5F7"), (Board.panel, "panel", "15181D / FFFFFF"),
                    (Board.raised, "raised", "20242B / E8EBEF"), (Board.line, "line", "262B33 / DEE2E8"),
                    (Board.onFill, "onFill", "0A0C0F / FFFFFF"),
                    (Board.text, "text", "F2F4F7 / 14171C"), (Board.dim, "dim", "8B93A0 / 5D6571"),
                    (Board.faint, "faint", "5A626E / 8A919C"),
                ])
            }
            Group2("Tones", note: "Colour only means status: Tone.color.") {
                SwatchGrid(items: [
                    (Tone.ok.color, "ok · green", "34C77B / 178A52"),
                    (Tone.late.color, "late · amber", "F5B83D / B87A08"),
                    (Tone.broken.color, "broken · red", "FF6B5E / CF3A2E"),
                    (Tone.air.color, "air · sky", "6FB7FF / 2B78CC"),
                    (Tone.neutral.color, "neutral · faint", "5A626E / 8A919C"),
                ])
            }
            Group2("Series", note: "A chart's series that aren't a status (what spend paid for): greys.") {
                HStack(spacing: Space.sm) {
                    ForEach(Board.series.indices, id: \.self) { i in
                        RoundedRectangle(cornerRadius: Radius.tile).fill(Board.series[i]).frame(width: 56, height: 24)
                    }
                }
            }
        }
    }

    private struct GalleryType: View {
        private let roles: [(String, Font, String)] = [
            ("hero", BoardFont.hero, "All normal"),
            ("headline", BoardFont.headline, "$1.84 of $5.00 · on track to finish November at $4.10"),
            ("body", BoardFont.body, "Pair your iPhone to follow your flights from this server."),
            ("note", BoardFont.note, "up the last 30 days"),
            ("value", BoardFont.value, "$1.84  100%  412"),
            ("valueWords", BoardFont.valueWords, "Connected"),
            ("display", BoardFont.display, "0VP3-D1KR-V0NB"),
            ("code", BoardFont.code, "UA 2012  EWR  SFO"),
            ("time", BoardFont.time, "7:51  $0.005  next in 2 min"),
            ("small", BoardFont.small, "Pairing ID 1eec2ca3…a754"),
            ("axis", BoardFont.axis, "1 NOV  15  30 NOV"),
        ]

        var body: some View {
            Group2("Roles", note: "BoardFont. Numbers, codes, times and money in SF Mono; words in SF.") {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(roles.indices, id: \.self) { i in
                        if i > 0 { BoardRule() }
                        HStack(alignment: .firstTextBaseline, spacing: Space.lg) {
                            Text(roles[i].0).font(BoardFont.small).foregroundStyle(Board.faint)
                                .frame(width: 90, alignment: .leading)
                            Text(roles[i].2).font(roles[i].1).foregroundStyle(Board.text).lineLimit(1)
                        }
                        .padding(.vertical, Space.sm)
                    }
                }
                .boardPanel()
            }
            Group2("Eyebrow and tag", note: "Mono caps, tracked: a label (eyebrow, 1.5) and a status word (tag, 1).") {
                HStack(spacing: Space.xl) {
                    Eyebrow("Tracked flights")
                    Eyebrow("Next poll", color: Board.faint)
                    StatusTag(text: "In the air", tone: .air, dot: false)
                }
            }
        }
    }

    private struct GallerySpacing: View {
        private let steps: [(String, CGFloat)] = [
            ("xxs", Space.xxs), ("xs", Space.xs), ("sm", Space.sm), ("md", Space.md), ("lg", Space.lg),
            ("xl", Space.xl), ("xxl", Space.xxl),
        ]

        var body: some View {
            Group2("Space", note: "The 4 pt grid. Panels 14 apart, 20 from the page's edge; rows' padding sm.") {
                VStack(alignment: .leading, spacing: Space.sm) {
                    ForEach(steps, id: \.0) { step in
                        HStack(spacing: Space.md) {
                            Text("\(step.0) \(Int(step.1))").font(BoardFont.time).foregroundStyle(Board.dim)
                                .frame(width: 70, alignment: .leading)
                            Rectangle().fill(Board.sky).frame(width: step.1 * 4, height: 10)
                        }
                    }
                }
            }
            Group2("Radius", note: "tile 4 (a flap), row 8 (a highlight, a plate), panel 14.") {
                HStack(spacing: Space.lg) {
                    ForEach([("tile", Radius.tile), ("row", Radius.row), ("panel", Radius.panel)], id: \.0) { r in
                        VStack(spacing: Space.xs) {
                            RoundedRectangle(cornerRadius: r.1, style: .continuous)
                                .fill(Board.panel)
                                .overlay(
                                    RoundedRectangle(cornerRadius: r.1, style: .continuous).strokeBorder(Board.line)
                                )
                                .frame(width: 96, height: 64)
                            Text("\(r.0) \(Int(r.1))").font(BoardFont.small).foregroundStyle(Board.dim)
                        }
                    }
                }
            }
        }
    }

    private struct GalleryStatus: View {
        var body: some View {
            Group2("ToneDot", note: "A dot in a tone; with a halo, the verdict's.") {
                HStack(spacing: Space.xl) {
                    ForEach(Tone.allCases, id: \.self) { tone in
                        VStack(spacing: Space.sm) {
                            ToneDot(tone: tone)
                            ToneDot(tone: tone, size: 12, halo: true)
                            Text(tone.name).font(BoardFont.small).foregroundStyle(Board.faint)
                        }
                    }
                }
            }
            Group2("StatusTag", note: "A dot and a word in the tone's ink; pill for a row's or header's one status.") {
                VStack(alignment: .leading, spacing: Space.md) {
                    HStack(spacing: Space.lg) {
                        StatusTag(text: "On time", tone: .ok)
                        StatusTag(text: "25 min late", tone: .late)
                        StatusTag(text: "Cancelled", tone: .broken)
                        StatusTag(text: "In the air", tone: .air)
                        StatusTag(text: "Sat 12 Dec", tone: .neutral)
                    }
                    HStack(spacing: Space.sm) {
                        StatusTag(text: "On time", tone: .ok, pill: true)
                        StatusTag(text: "25 min late", tone: .late, pill: true)
                        StatusTag(text: "Cancelled", tone: .broken, pill: true)
                        StatusTag(text: "In the air", tone: .air, pill: true)
                        StatusTag(text: "Made-up flights, free", tone: .neutral, pill: true)
                    }
                }
            }
            Group2("VerdictHeader", note: "The Overview's verdict and why.") {
                VStack(alignment: .leading, spacing: Space.xl) {
                    VerdictHeader(
                        tone: .ok, title: "All normal", detail: "Polling 2 flights; the iPhone was here 3 min ago.")
                    VerdictHeader(
                        tone: .late, title: "No iPhone paired",
                        detail: "Pair your iPhone to follow your flights from this server.")
                    VerdictHeader(
                        tone: .broken, title: "Server crashed", detail: "It starts again in 4 s (exit 1).")
                }
            }
        }
    }

    private struct GalleryPanels: View {
        var body: some View {
            Group2("BoardPanel", note: "Content on the board: solid, a hairline, 14 pt corners. Never glass.") {
                HStack(alignment: .top, spacing: Space.md) {
                    BoardPanel("Tracked flights", detail: "3") {
                        BoardRule()
                        Text("A panel with a count.").font(BoardFont.body).foregroundStyle(Board.dim)
                            .padding(.vertical, Space.md)
                    }
                    BoardPanel("Paired phones") {
                        Button("Pair a Phone…", systemImage: "qrcode") {}.buttonStyle(.bordered)
                    } content: {
                        BoardRule()
                        Text("A panel with its action on the right.").font(BoardFont.body).foregroundStyle(Board.dim)
                            .padding(.vertical, Space.md)
                    }
                }
            }
            Group2("SectionHeader and BoardRule", note: "A panel's head, then hairlines between its rows.") {
                VStack(alignment: .leading, spacing: 0) {
                    SectionHeader("Latest", detail: "4 today")
                    BoardRule()
                    Text("row").font(BoardFont.body).foregroundStyle(Board.dim).padding(.vertical, Space.sm)
                    BoardRule()
                    Text("row").font(BoardFont.body).foregroundStyle(Board.dim).padding(.vertical, Space.sm)
                }
                .boardPanel()
                .frame(maxWidth: 420)
            }
        }
    }

    private struct GalleryFigures: View {
        var body: some View {
            Group2("StatValue", note: "A figure: label with its dot, the value in mono (or words), a note.") {
                HStack(alignment: .top, spacing: Space.md) {
                    StatValue(label: "Server", tone: .ok, value: "100%", note: "up the last 30 days").boardPanel()
                    StatValue(label: "Spend", tone: .late, value: "$4.21", note: "of $5.00 this month").boardPanel()
                    StatValue(
                        label: "iPhone", tone: .neutral, value: "Not connected", words: true, note: "not seen yet"
                    )
                    .boardPanel()
                    StatValue(label: "Refused", value: "0", note: "every call went out").boardPanel()
                }
            }
            Group2("SplitFlap", note: "The board's one flourish, for short text only: the next poll's countdown.") {
                HStack(spacing: Space.xl) {
                    SplitFlap(text: "04:59")
                    SplitFlap(text: "1:02:15")
                }
            }
            Group2("DayStrip", note: "30 days: each day's height in its tone; no data a full grey bar.") {
                VStack(alignment: .leading, spacing: Space.md) {
                    DayStrip(days: Sample.strip)
                    DayStrip(days: Sample.strip, height: 34)
                    DayStrip(days: Sample.empty)
                }
                .boardPanel()
                .frame(maxWidth: 420)
            }
            Group2("CapGauge", note: "The system's linear capacity gauge: ink, amber from 80 %, red reached.") {
                VStack(alignment: .leading, spacing: Space.md) {
                    CapGauge(spent: 1.2, cap: 5)
                    CapGauge(spent: 4.2, cap: 5)
                    CapGauge(spent: 5, cap: 5)
                    CapGauge(spent: 0.4, cap: 0)
                }
                .boardPanel()
                .frame(maxWidth: 420)
            }
        }
    }

    private struct GalleryFlights: View {
        var body: some View {
            Group2("RouteLine", note: "The codes in mono; sky for the part flown.") {
                VStack(alignment: .leading, spacing: Space.md) {
                    RouteLine(origin: "EWR", destination: "SFO", flown: 0)
                    RouteLine(origin: "EWR", destination: "SFO", flown: 0.42)
                    RouteLine(origin: "EWR", destination: "SFO", flown: 1)
                }
                .frame(maxWidth: 320)
            }
            Group2("FlightRow", note: "A tracked flight: number, route, status tag and next poll; cost under it.") {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(Sample.flights.enumerated()), id: \.offset) { index, flight in
                        if index > 0 { BoardRule() }
                        FlightRow(
                            flight: flight, now: Sample.now,
                            detail: index == 1 ? "leaves 30 Nov 2026 at 5:05 PM · 14 calls, $0.07 this month" : nil)
                    }
                }
                .boardPanel()
                .frame(maxWidth: 560)
            }
        }
    }

    private struct GalleryRows: View {
        var body: some View {
            Group2("ActivityRow", note: "When, what in a sentence (news in its tone), what it cost or took.") {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Sample.lines) { line in
                        if line.id != Sample.lines.first?.id { BoardRule() }
                        ActivityRow(line: line)
                    }
                }
                .boardPanel()
                .frame(maxWidth: 560)
            }
            Group2("KeyValueRow", note: "A label and its value on a panel: words, mono, a tone, or a control.") {
                VStack(alignment: .leading, spacing: 0) {
                    KeyValueRow("Now", value: "Direct to Dale’s iPhone", tone: .ok)
                    BoardRule()
                    KeyValueRow("Pairing ID", value: "1eec2ca3…a754", mono: true)
                    BoardRule()
                    KeyValueRow("Last crash", value: "30 Nov 2026 at 9:12 AM, exit 1")
                    BoardRule()
                    KeyValueRow("Data") {
                        Button {
                        } label: {
                            Label("~/Library/Application Support/Deplane", systemImage: "folder").font(BoardFont.time)
                        }
                        .buttonStyle(.link)
                    }
                }
                .boardPanel()
                .frame(maxWidth: 560)
            }
        }
    }

    private struct GalleryEmpty: View {
        var body: some View {
            Group2("EmptyState", note: "On a panel, in the content's place: a sentence and the one action.") {
                VStack(alignment: .leading, spacing: 0) {
                    SectionHeader("Tracked flights", detail: "0")
                    BoardRule()
                    EmptyState(
                        symbol: "airplane",
                        message: "No flights tracked. Save one in Deplane on your iPhone and it’s polled from here.")
                }
                .boardPanel()
                .frame(maxWidth: 560)
                VStack(alignment: .leading, spacing: 0) {
                    SectionHeader("Paired phones")
                    BoardRule()
                    EmptyState(symbol: "iphone", message: "No phone paired yet. Pair one to follow your flights.") {
                        Button("Pair a Phone…", systemImage: "qrcode") {}.buttonStyle(.borderedProminent)
                    }
                }
                .boardPanel()
                .frame(maxWidth: 560)
            }
            Group2("KeySetupCard", note: "The Overview's lead with no FlightAware key: Add a Key… opens Settings.") {
                KeySetupCard {}
                    .frame(maxWidth: 700)
                KeySetupCard(liveFlights: 2) {}
                    .frame(maxWidth: 700)
            }
            Group2(
                "KeyGuideCard",
                note: "A step of the website's key guide (Settings); dashed until its screenshot loads."
            ) {
                KeyGuideCard(
                    number: 1,
                    step: KeyGuideStep(
                        title: "A step's title",
                        text: "A sentence or two saying what to do, as the website's guide.json has it.",
                        image: nil, imageAlt: "What the screenshot shows",
                        link: .init(label: "Open the page", href: KeyGuide.pageURL.absoluteString))
                )
                .frame(maxWidth: 300)
            }
            Group2("ContentUnavailableView", note: "The system's, for a whole page with nothing (Activity's table).") {
                ContentUnavailableView(
                    "Nothing yet", systemImage: "waveform.path.ecg",
                    description: Text("Polls, pushes and pairing show here as they happen.")
                )
                .frame(height: 200)
                .boardPanel()
                .frame(maxWidth: 560)
            }
        }
    }

    private struct GalleryControls: View {
        @State private var on = true
        @State private var choice = 0
        @State private var text = ""
        @State private var secret = ""
        @State private var amount = 5.0

        var body: some View {
            Group2(
                "Buttons",
                note:
                    "The system's styles, never a custom background. Glass only in the toolbar; bordered on panels, one bordered prominent per panel at most."
            ) {
                VStack(alignment: .leading, spacing: Space.md) {
                    HStack(spacing: Space.md) {
                        Button("Pair a Phone…", systemImage: "qrcode") {}.buttonStyle(.bordered)
                        Button("Save and Restart Server") {}.buttonStyle(.borderedProminent)
                        Button("Revoke…", role: .destructive) {}.buttonStyle(.bordered)
                        Button("Disabled") {}.buttonStyle(.bordered).disabled(true)
                        Button("Show in Finder") {}.buttonStyle(.link)
                    }
                    if #available(macOS 26.0, *) {
                        HStack(spacing: Space.md) {
                            Button("Pair a Phone", systemImage: "qrcode") {}.buttonStyle(.glass)
                            Button("Refresh", systemImage: "arrow.clockwise") {}.buttonStyle(.glassProminent)
                            Text("toolbar only").font(BoardFont.note).foregroundStyle(Board.faint)
                        }
                    }
                }
                .boardPanel()
            }
            Group2("A settings form", note: "Form with .formStyle(.grouped): sections, footers, LabeledContent.") {
                Form {
                    Section {
                        Toggle("Start at login", isOn: $on)
                        Picker("Data source", selection: $choice) {
                            Text("Preview").tag(0)
                            Text("Live").tag(1)
                        }
                        LabeledContent("AeroAPI key") {
                            SecureField("Key", text: $secret, prompt: Text("Paste your key")).labelsHidden()
                                .frame(maxWidth: 200)
                        }
                        LabeledContent("Each month") {
                            TextField("Each month", value: $amount, format: .number).labelsHidden()
                                .multilineTextAlignment(.trailing).font(Board.mono(13)).frame(width: 80)
                        }
                    } header: {
                        Text("Section")
                    } footer: {
                        Text("A footer says what the section does.").font(BoardFont.note).foregroundStyle(.secondary)
                    }
                }
                .formStyle(.grouped)
                .scrollContentBackground(.hidden)
                .scrollDisabled(true)
                .frame(maxWidth: 560, minHeight: 280)
            }
            Group2("Progress", note: "ProgressView, as the system draws it.") {
                HStack(spacing: Space.xl) {
                    ProgressView()
                    ProgressView().controlSize(.small)
                    ProgressView(value: 0.4).frame(width: 200)
                    Label("Keeping this Mac awake for UA 60", systemImage: "sun.max")
                        .font(BoardFont.note).foregroundStyle(Board.dim)
                }
                .boardPanel()
            }
        }
    }

    private struct GalleryCharts: View {
        var body: some View {
            Group2("SpendChart", note: "Swift Charts: the month added up, a dashed projection, the cap in amber.") {
                SpendChart(
                    points: Array(Sample.spendPoints.prefix(18)), daysInMonth: 30, cap: 5, projected: 2.4,
                    now: Sample.now
                )
                .frame(height: 220)
                .boardPanel()
            }
            Group2("SpendBars", note: "Each day by what it paid for, in the board's greys (Board.series).") {
                SpendBars(days: Sample.spendDays)
                    .frame(height: 200)
                    .boardPanel()
            }
        }
    }

    private struct GalleryMenu: View {
        let app: AppModel

        var body: some View {
            Group2(
                "The menu's custom items",
                note:
                    "The native NSMenu's header and info block: the menu's own font and colours, the board's tone in the dot, figures in monospaced digits."
            ) {
                VStack(alignment: .leading, spacing: Space.sm) {
                    MenuHeaderView(model: app, highlight: MenuHighlight())
                    MenuInfoView(model: app)
                }
                .padding(.vertical, Space.sm)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: Radius.panel, style: .continuous))
                .frame(width: menuWidth)
            }
            Group2("The state's dot", note: "StatusTone.tone: running ok, busy late, trouble broken, stopped neutral.")
            {
                HStack(spacing: Space.xl) {
                    ForEach(
                        [
                            (StatusTone.running, "Running"), (.busy, "Starting"), (.trouble, "Crashed"),
                            (.stopped, "Stopped"),
                        ],
                        id: \.1
                    ) { state in
                        HStack(spacing: 5) {
                            ToneDot(tone: state.0.tone, size: 7)
                            Text(state.1).font(.system(size: 11)).foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
    }
#endif
