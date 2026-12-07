import AppKit
import SwiftUI

/// The Board look, the Deplane iPhone app's (deplane-ios App/Design/Theme.swift,
/// the same hex values): near-black (or paper), monospaced numbers you can
/// scan, status in the board's green, amber, red and sky blue. Every colour
/// follows the appearance it's drawn in: the Deplane Server windows' is
/// Settings › Appearance (`AppearanceSetting`, dark unless changed, as the
/// iPhone's board), the menu's parts follow the menu bar.
/// Colour only means something (`Tone`); glass is only the window's
/// navigation (the sidebar and the toolbar); content sits on solid panels.
/// See platforms/macos/DESIGN.md.
/// The hex values are in one place for the Mac and the web, design/tokens/
/// at the repo root, and come here through `BoardTokens`
/// (BoardTokens.generated.swift, written by `npm run tokens`).
nonisolated enum Board {
    static let bg = BoardTokens.bg
    static let panel = BoardTokens.panel
    static let raised = BoardTokens.raised
    static let line = BoardTokens.line
    static let text = BoardTokens.text
    static let dim = BoardTokens.dim
    static let faint = BoardTokens.faint
    static let green = BoardTokens.green
    static let amber = BoardTokens.amber
    static let red = BoardTokens.red
    /// In the air: the plane, the part of a route flown, the status.
    static let sky = BoardTokens.sky
    /// What's on a filled `text` control.
    static let onFill = BoardTokens.onFill

    /// A chart's series that aren't a status (what spend paid for): the
    /// board's inks, light to dark. Greys, because colour means status.
    static let series: [Color] = [text, dim, faint, BoardTokens.series4, raised]

    /// Times, codes, counts and money: everything you scan. SF Mono.
    static func mono(_ size: CGFloat, _ weight: Font.Weight = .medium) -> Font {
        .system(size: size, weight: weight, design: .monospaced)
    }
}

/// The board's type roles. Numbers, codes, times and money are SF Mono, so
/// columns line up; names and sentences are the system font.
nonisolated enum BoardFont {
    /// A panel's or a figure's label (`Eyebrow`): mono caps, tracked 1.5.
    static let eyebrow = Board.mono(10.5, .semibold)
    /// A status tag's word (`StatusTag`): mono caps, tracked 1.
    static let tag = Board.mono(10.5, .semibold)
    /// The page's verdict ("All normal").
    static let hero = Font.system(size: 30, weight: .bold)
    /// A panel's headline sentence.
    static let headline = Font.system(size: 15, weight: .semibold)
    /// Sentences and names.
    static let body = Font.system(size: 13)
    /// A note under a figure, a row's detail.
    static let note = Font.system(size: 12)
    /// A figure (`StatValue`): "$1.84", "100%", "412".
    static let value = Board.mono(22, .bold)
    /// A figure in words ("Connected"), the same size as `value`.
    static let valueWords = Font.system(size: 22, weight: .bold)
    /// The one large code: the pairing code.
    static let display = Board.mono(30, .semibold)
    /// A flight number or an airport code in a row: "UA 2012", "EWR".
    static let code = Board.mono(13, .bold)
    /// A time or an amount in a row: "7:51", "$0.005".
    static let time = Board.mono(12)
    /// Ids, paths, log lines.
    static let small = Board.mono(11)
    /// A chart's axis labels and its marks' notes ("15", "TODAY $0.42").
    static let axis = Board.mono(10)
}

/// The 4 pt grid, as deplane-ios.
nonisolated enum Space {
    static let xxs = BoardTokens.Space.xxs
    static let xs = BoardTokens.Space.xs
    static let sm = BoardTokens.Space.sm
    static let md = BoardTokens.Space.md
    static let lg = BoardTokens.Space.lg
    static let xl = BoardTokens.Space.xl
    static let xxl = BoardTokens.Space.xxl
}

nonisolated enum Radius {
    /// A split-flap tile, a day bar's cap.
    static let tile = BoardTokens.Radius.tile
    /// A highlighted row, a raised control, the QR code's plate.
    static let row = BoardTokens.Radius.row
    /// A board panel (`BoardPanel`).
    static let panel = BoardTokens.Radius.panel
}

nonisolated enum Motion {
    /// A value changing in place (a strip, a tag).
    static let medium = Animation.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.2)
}

extension Tone {
    /// The tone's colour on the board.
    nonisolated var color: Color {
        switch self {
        case .ok: Board.green
        case .late: Board.amber
        case .broken: Board.red
        case .air: Board.sky
        case .neutral: Board.faint
        }
    }

    /// A word or a value in the tone: its colour, or the board's grey dim
    /// for neutral (faint is for what's quieter still).
    nonisolated var ink: Color { self == .neutral ? Board.dim : color }
}

extension Color {
    /// A colour for each appearance. Nonisolated, so its provider isn't on
    /// the main actor: SwiftUI and AppKit resolve colours off the main
    /// thread too.
    nonisolated static func dynamic(dark: UInt32, light: UInt32) -> Color {
        Color(
            nsColor: NSColor(name: nil) { appearance in
                let isDark = appearance.bestMatch(from: [.darkAqua, .aqua, .vibrantDark, .vibrantLight]).map {
                    $0 == .darkAqua || $0 == .vibrantDark
                }
                return NSColor(hex: isDark == true ? dark : light)
            })
    }

    nonisolated init(hex: UInt32) {
        self.init(nsColor: NSColor(hex: hex))
    }
}

extension NSColor {
    nonisolated convenience init(hex: UInt32) {
        self.init(
            srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255,
            blue: CGFloat(hex & 255) / 255, alpha: 1)
    }
}
