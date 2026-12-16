import Charts
import SwiftUI

/// SPEND: the flight data provider's month so far, added up day by day, a dashed
/// projection to the month's end, and the monthly cap as an amber rule.
struct SpendPanel: View {
    let model: AppModel
    var chartHeight: CGFloat = 300

    var body: some View {
        let now = Date.now
        let usage = model.status?.usage
        let spent = usage?.spentUsd ?? 0
        let cap = usage?.caps.monthlyCapUsd ?? 0
        let projected = SpendMath.projected(spent: spent, now: now)
        let headline = SpendMath.headline(spent: spent, cap: cap, projected: projected, now: now)
        VStack(alignment: .leading, spacing: 0) {
            // Whose bill it is, as the server names it; made-up flights say so below instead.
            SectionHeader("Spend", detail: usage.flatMap { $0.madeUp ? nil : $0.providerName })
            Text(usage == nil ? "Not known yet" : headline.text)
                .font(BoardFont.headline)
                .foregroundStyle(headline.overCap ? Board.amber : Board.text)
                .padding(.top, Space.xs)
            if usage?.madeUp == true {
                StatusTag(text: "Made-up flights, free", tone: .neutral, pill: true)
                    .help(
                        "Until you add \(Overview.keyName(model.status)), the server makes flights up, and they cost nothing."
                    )
                    .padding(.top, Space.sm)
            }
            SpendChart(
                points: SpendMath.cumulative(model.dashboard?.usage.byDay ?? [], now: now),
                daysInMonth: SpendMath.daysInMonth(now), cap: cap, projected: projected, now: now
            )
            .frame(height: chartHeight)
            .padding(.top, 18)
        }
        .frame(maxHeight: .infinity, alignment: .top)
        .boardPanel()
    }
}

struct SpendChart: View {
    let points: [SpendMath.Point]
    let daysInMonth: Int
    let cap: Double
    let projected: Double
    let now: Date

    private var today: SpendMath.Point { points.last ?? SpendMath.Point(day: 1, total: 0) }
    private var top: Double { max(cap, projected, today.total, 0.01) * 1.12 }

    var body: some View {
        Chart {
            ForEach(points, id: \.day) { point in
                AreaMark(x: .value("Day", point.day), y: .value("Spent", point.total), series: .value("Line", "Spent"))
                    .foregroundStyle(Board.text.opacity(0.07))
                    .interpolationMethod(.monotone)
                LineMark(x: .value("Day", point.day), y: .value("Spent", point.total), series: .value("Line", "Spent"))
                    .foregroundStyle(Board.text)
                    .lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round))
                    .interpolationMethod(.monotone)
                    .accessibilityLabel("\(point.day) \(monthName)")
                    .accessibilityValue("\(MenuText.money(point.total)) spent")
            }
            if today.day < daysInMonth {
                LineMark(
                    x: .value("Day", today.day), y: .value("Spent", today.total), series: .value("Line", "Projected")
                )
                .foregroundStyle(Board.dim)
                .lineStyle(StrokeStyle(lineWidth: 1.5, dash: [2, 4]))
                .accessibilityHidden(true)
                LineMark(
                    x: .value("Day", daysInMonth), y: .value("Spent", projected), series: .value("Line", "Projected")
                )
                .foregroundStyle(Board.dim)
                .lineStyle(StrokeStyle(lineWidth: 1.5, dash: [2, 4]))
                .accessibilityLabel("Projected at the month’s end")
                .accessibilityValue(MenuText.money(projected))
                // Labelled unless today's label would sit on it (the month's last days).
                if daysInMonth - today.day >= 5 {
                    PointMark(x: .value("Day", daysInMonth), y: .value("Spent", projected))
                        .symbolSize(0)
                        .annotation(position: .top, alignment: .trailing, spacing: 6) {
                            label("\(MenuText.money(projected)) projected", Board.dim)
                        }
                        .accessibilityHidden(true)
                }
            }
            PointMark(x: .value("Day", today.day), y: .value("Spent", today.total))
                .foregroundStyle(Board.text)
                .symbolSize(36)
                .annotation(
                    position: .top, alignment: daysInMonth - today.day < 5 ? .trailing : .leading, spacing: 8
                ) {
                    label("Today \(MenuText.money(today.total))", Board.text)
                }
                .accessibilityLabel("Today")
                .accessibilityValue("\(MenuText.money(today.total)) spent")
            if cap > 0 {
                RuleMark(y: .value("Cap", cap))
                    .foregroundStyle(Board.amber)
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 4]))
                    .annotation(position: .top, alignment: .trailing, spacing: 6) {
                        label("\(MenuText.money(cap)) monthly cap", Board.amber)
                    }
                    .accessibilityLabel("Monthly cap")
                    .accessibilityValue(MenuText.money(cap))
            }
        }
        .chartXScale(domain: 1...max(2, daysInMonth))
        .chartYScale(domain: 0...top)
        .chartXAxis {
            AxisMarks(values: [1, 15, daysInMonth]) { value in
                AxisValueLabel(anchor: anchor(value.as(Int.self))) {
                    if let day = value.as(Int.self) {
                        Text(day == 15 ? "15" : "\(day) \(monthName.prefix(3))".uppercased())
                            .font(BoardFont.axis)
                            .foregroundStyle(Board.faint)
                    }
                }
            }
        }
        .chartYAxis {
            AxisMarks(values: .automatic(desiredCount: 3)) { _ in
                AxisGridLine(stroke: StrokeStyle(lineWidth: 1)).foregroundStyle(Board.line)
            }
        }
        .chartLegend(.hidden)
        .accessibilityLabel("Spend this month")
    }

    private var monthName: String {
        now.formatted(Date.FormatStyle(locale: Locale(identifier: "en_US")).month(.wide))
    }

    private func anchor(_ day: Int?) -> UnitPoint {
        switch day {
        case 1: .topLeading
        case daysInMonth: .topTrailing
        default: .top
        }
    }

    private func label(_ text: String, _ color: Color) -> some View {
        Text(BoardText.tag(text))
            .font(BoardFont.tag)
            .tracking(1)
            .foregroundStyle(color)
            .fixedSize()
    }
}

/// The Spend page's daily bars: each day's spend by what it paid for.
struct SpendBars: View {
    let days: [DashboardData.SpendDay]

    var body: some View {
        Chart {
            ForEach(days, id: \.date) { day in
                ForEach(day.purposes, id: \.purpose) { purpose in
                    BarMark(x: .value("Day", short(day.date)), y: .value("Spent", purpose.spentUsd))
                        .foregroundStyle(by: .value("For", purpose.label))
                        .accessibilityLabel("\(day.date), \(purpose.label)")
                        .accessibilityValue(MenuText.money(purpose.spentUsd))
                }
            }
        }
        // Every day a place on the axis, spent on or not.
        .chartXScale(domain: days.map { short($0.date) })
        // Greys and the board's text: what it paid for isn't a status, so no colours.
        .chartForegroundStyleScale(range: Board.series)
        .chartXAxis {
            AxisMarks(values: days.enumerated().filter { $0.offset % 5 == 0 }.map { short($0.element.date) }) {
                value in
                AxisValueLabel {
                    if let text = value.as(String.self) {
                        Text(text).font(BoardFont.axis).foregroundStyle(Board.faint)
                    }
                }
            }
        }
        .chartYAxis {
            AxisMarks(position: .leading, values: .automatic(desiredCount: 3)) { value in
                AxisGridLine().foregroundStyle(Board.line)
                AxisValueLabel {
                    if let amount = value.as(Double.self) {
                        Text(MenuText.money(amount)).font(BoardFont.axis).foregroundStyle(Board.faint)
                    }
                }
            }
        }
        .chartLegend(position: .bottom, alignment: .leading)
        .accessibilityLabel("Spend per day by what it paid for")
    }

    /// "28 Nov".
    private func short(_ date: String) -> String {
        let parts = date.split(separator: "-")
        guard parts.count == 3, let month = Int(parts[1]), let day = Int(parts[2]) else { return date }
        let names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        return "\(day) \(names[max(0, min(11, month - 1))])"
    }
}
