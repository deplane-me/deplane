import SwiftUI

// The board's generic parts. Every one is in the gallery (Debug builds:
// `open deplane-server://gallery`), in each state. The flight parts are in
// FlightComponents.swift. What the system already has (Form, Table, Toggle,
// Picker, Gauge, ProgressView, Label, the system button styles) is used as
// it is: these are only what the board needs that it doesn't.

// MARK: - Type

/// Small tracked caps in mono: a panel's or a figure's label.
struct Eyebrow: View {
    let text: String
    var color: Color = Board.dim

    init(_ text: String, color: Color = Board.dim) {
        self.text = text
        self.color = color
    }

    var body: some View {
        Text(text.uppercased())
            .font(BoardFont.eyebrow)
            .tracking(1.5)
            .foregroundStyle(color)
            .lineLimit(1)
            .accessibilityAddTraits(.isHeader)
    }
}

/// A panel's head: its eyebrow, and on the right a count, a note or a control.
struct SectionHeader<Accessory: View>: View {
    let title: String
    @ViewBuilder let accessory: () -> Accessory

    init(_ title: String, @ViewBuilder accessory: @escaping () -> Accessory) {
        self.title = title
        self.accessory = accessory
    }

    var body: some View {
        HStack(alignment: .center, spacing: Space.sm) {
            Eyebrow(title)
            Spacer(minLength: Space.sm)
            accessory()
        }
        .frame(minHeight: 22)
    }
}

extension SectionHeader where Accessory == SectionDetail {
    /// The eyebrow and, on the right, a count or a note in faint mono ("3").
    init(_ title: String, detail: String? = nil) {
        self.init(title) { SectionDetail(text: detail) }
    }
}

/// A section header's count or note.
struct SectionDetail: View {
    let text: String?

    var body: some View {
        if let text {
            Text(text).font(BoardFont.small).foregroundStyle(Board.faint).lineLimit(1)
        }
    }
}

// MARK: - Status

/// A dot in a tone's colour; with a halo, the verdict's larger dot.
struct ToneDot: View {
    let tone: Tone
    var size: CGFloat = 7
    var halo = false

    var body: some View {
        Circle()
            .fill(tone.color)
            .frame(width: size, height: size)
            .padding(halo ? size / 3 : 0)
            .background {
                if halo { Circle().fill(tone.color.opacity(0.18)) }
            }
            .accessibilityHidden(true)
    }
}

/// Status as a dot and a word ("IN THE AIR", "25 MIN LATE"), the word in
/// its tone's ink. `pill` puts it on a capsule tinted in the tone, for a
/// row's or a header's one status.
struct StatusTag: View {
    let text: String
    let tone: Tone
    var dot = true
    var pill = false

    var body: some View {
        HStack(spacing: 5) {
            if dot { ToneDot(tone: tone, size: 6) }
            Text(BoardText.tag(text))
                .font(BoardFont.tag)
                .tracking(1)
                .foregroundStyle(tone.ink)
                .lineLimit(1)
        }
        .padding(.horizontal, pill ? Space.sm : 0)
        .padding(.vertical, pill ? 3 : 0)
        .background {
            if pill { Capsule().fill(tone == .neutral ? Board.raised : tone.color.opacity(0.16)) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(text.lowercased())
    }
}

/// A figure: its label with the tone's dot, the value large in mono (or in
/// words), a note under it.
struct StatValue: View {
    let label: String
    var tone: Tone? = nil
    let value: String
    var words = false
    var note: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: Space.sm) {
                if let tone { ToneDot(tone: tone) }
                Eyebrow(label)
            }
            Text(value)
                .font(words ? BoardFont.valueWords : BoardFont.value)
                .foregroundStyle(Board.text)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .padding(.top, 10)
            if let note {
                Text(note)
                    .font(BoardFont.note)
                    .foregroundStyle(Board.dim)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .padding(.top, 3)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([label, value, note].compactMap(\.self).joined(separator: ", "))
    }
}

/// The page's verdict: the tone's dot with its halo, the title large, and
/// a sentence of why.
struct VerdictHeader: View {
    let tone: Tone
    let title: String
    let detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: Space.sm) {
            HStack(spacing: Space.md) {
                ToneDot(tone: tone, size: 12, halo: true)
                Text(title)
                    .font(BoardFont.hero)
                    .tracking(-0.6)
                    .foregroundStyle(Board.text)
            }
            Text(detail)
                .font(BoardFont.body)
                .foregroundStyle(Board.dim)
                .frame(maxWidth: 440, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Panels

/// Content on the board: a solid panel, a hairline border, 14 pt corners.
/// Never glass: glass is the window's navigation only.
struct BoardPanelStyle: ViewModifier {
    var padding = EdgeInsets(top: 14, leading: Space.lg, bottom: 14, trailing: Space.lg)

    func body(content: Content) -> some View {
        content
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .topLeading)
            .background(Board.panel, in: RoundedRectangle(cornerRadius: Radius.panel, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Radius.panel, style: .continuous)
                    .strokeBorder(Board.line, lineWidth: 1))
    }
}

extension View {
    /// This view on a board panel.
    func boardPanel() -> some View { modifier(BoardPanelStyle()) }
}

/// A board panel with its section header: the eyebrow, and a count, a note
/// or a control on the right.
struct BoardPanel<Accessory: View, Content: View>: View {
    let title: String
    @ViewBuilder let accessory: () -> Accessory
    @ViewBuilder let content: () -> Content

    init(
        _ title: String, @ViewBuilder accessory: @escaping () -> Accessory,
        @ViewBuilder content: @escaping () -> Content
    ) {
        self.title = title
        self.accessory = accessory
        self.content = content
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionHeader(title, accessory: accessory)
                .padding(.bottom, Space.sm)
            content()
        }
        .boardPanel()
    }
}

extension BoardPanel where Accessory == SectionDetail {
    init(_ title: String, detail: String? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.init(title, accessory: { SectionDetail(text: detail) }, content: content)
    }
}

/// The hairline between a panel's rows.
struct BoardRule: View {
    var body: some View {
        Rectangle().fill(Board.line).frame(height: 1).accessibilityHidden(true)
    }
}

/// A page's scrolling column of board panels on the board's near-black,
/// under a hard top edge: scrolled, the panels go under the toolbar's solid
/// edge rather than showing through its clear.
struct BoardPage<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) { content() }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Board.bg)
        .modifier(HardTopEdge())
    }
}

/// A scroll view's top edge under the toolbar, solid: the toolbar's area is
/// the board's near-black, so what's scrolled up goes under it rather than
/// showing through the transparent title bar; and the system's hard edge
/// (macOS 26) for a table's pinned header.
struct HardTopEdge: ViewModifier {
    func body(content: Content) -> some View {
        styled(content)
            .overlay(alignment: .top) {
                Color.clear.frame(height: 0)
                    .background(Board.bg.ignoresSafeArea(edges: .top))
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
    }

    @ViewBuilder private func styled(_ content: Content) -> some View {
        if #available(macOS 26.0, *) {
            content.scrollEdgeEffectStyle(.hard, for: .top)
        } else {
            content
        }
    }
}

// MARK: - Rows

/// A label and its value on a panel's line: the label grey, the value in
/// ink (mono for numbers, ids and paths), or in a tone's ink.
struct KeyValueRow<Value: View>: View {
    let label: String
    @ViewBuilder let value: () -> Value

    init(_ label: String, @ViewBuilder value: @escaping () -> Value) {
        self.label = label
        self.value = value
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Space.md) {
            Text(label)
                .font(BoardFont.body)
                .foregroundStyle(Board.dim)
                .frame(minWidth: 110, alignment: .leading)
            Spacer(minLength: Space.sm)
            value()
                .multilineTextAlignment(.trailing)
        }
        .padding(.vertical, Space.sm)
        .accessibilityElement(children: .combine)
    }
}

extension KeyValueRow where Value == Text {
    init(_ label: String, value: String, mono: Bool = false, tone: Tone? = nil) {
        self.init(label) {
            Text(value)
                .font(mono ? BoardFont.time : BoardFont.body)
                .foregroundStyle(tone?.ink ?? Board.text)
        }
    }
}

/// Nothing to show: a sentence, what to do about it, and the one action
/// that does it if there is one. On a panel, in its place.
struct EmptyState<Action: View>: View {
    var symbol: String? = nil
    let message: String
    @ViewBuilder let action: () -> Action

    var body: some View {
        HStack(alignment: .center, spacing: Space.md) {
            if let symbol {
                Image(systemName: symbol)
                    .font(.system(size: 18))
                    .foregroundStyle(Board.faint)
                    .frame(width: 24)
                    .accessibilityHidden(true)
            }
            Text(message)
                .font(BoardFont.body)
                .foregroundStyle(Board.dim)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: Space.sm)
            action()
        }
        .padding(.vertical, Space.md)
    }
}

extension EmptyState where Action == EmptyView {
    init(symbol: String? = nil, message: String) {
        self.init(symbol: symbol, message: message) { EmptyView() }
    }
}

// MARK: - The board's flourish

/// Split-flap tiles, for short text only (the next poll's countdown, five
/// or six characters): one tile per character, a colon or space narrower
/// and bare.
struct SplitFlap: View {
    let text: String
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        HStack(spacing: 3) {
            ForEach(Array(text.enumerated()), id: \.offset) { _, character in
                if character == ":" || character == " " {
                    Text(String(character))
                        .font(Board.mono(16, .bold))
                        .foregroundStyle(Board.text)
                        .frame(width: 9)
                } else {
                    Text(String(character))
                        .font(Board.mono(16, .bold))
                        .foregroundStyle(Board.text)
                        .frame(width: 19, height: 28)
                        .background(Board.raised, in: RoundedRectangle(cornerRadius: Radius.tile, style: .continuous))
                        .overlay(Rectangle().fill(Board.bg.opacity(0.7)).frame(height: 1))
                        // A tile's edge: hard on the dark board, soft on paper.
                        .shadow(color: .black.opacity(colorScheme == .light ? 0.18 : 0.6), radius: 0, y: 1)
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(text)
    }
}

/// 30 days as bars: each day's height (0...1) in its tone; a day with no
/// data is a full raised grey bar.
struct DayStrip: View {
    let days: [StripDay]
    var height: CGFloat = 22

    var body: some View {
        HStack(alignment: .bottom, spacing: 2) {
            ForEach(days) { day in
                RoundedRectangle(cornerRadius: 1.5, style: .continuous)
                    .fill(day.tone == .neutral ? Board.raised : day.tone.color.opacity(0.85))
                    .frame(maxWidth: .infinity)
                    .frame(height: max(3, height * (day.tone == .neutral ? 1 : day.level)))
            }
        }
        .frame(height: height, alignment: .bottom)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(DayStrip.summary(days))
    }

    /// "12 of 30 days fine, 1 needs a look".
    nonisolated static func summary(_ days: [StripDay]) -> String {
        let counted = Tone.allCases.filter { $0 != .neutral }.compactMap { tone -> String? in
            let count = days.filter { $0.tone == tone }.count
            return count > 0 ? "\(count) \(tone.name)" : nil
        }
        guard !counted.isEmpty else { return "No data yet" }
        return "Of \(days.count) days: " + counted.joined(separator: ", ")
    }
}
