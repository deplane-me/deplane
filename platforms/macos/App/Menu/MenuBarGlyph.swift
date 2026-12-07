import AppKit

/// The menu bar icon: the app icon's motif, a great-circle route. Solid arc
/// on the flown side, dashed on the rest, a ring at each end and the plane's
/// dot where they join. Drawn as a template image, so macOS tints it for a
/// light, dark or highlighted menu bar.
nonisolated enum MenuBarGlyph {
    enum Look: Equatable, Sendable {
        /// The server's up: the motif.
        case running
        /// Starting, stopping or stopped: dimmed, the dot hollow.
        case idle
        /// Crashed, waiting to restart, or can't run: dimmed, struck through.
        case trouble
    }

    static func look(for phase: BackendPhase) -> Look {
        switch phase {
        case .running: .running
        case .waitingToRestart, .unavailable: .trouble
        case .idle, .starting, .stopping, .stopped: .idle
        }
    }

    /// The icon at `side` points (18 in the menu bar), as a template image.
    static func image(_ look: Look, side: CGFloat = 18) -> NSImage {
        let image = NSImage(size: NSSize(width: side, height: side), flipped: true) { rect in
            draw(look, in: rect)
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = description(look)
        return image
    }

    static func description(_ look: Look) -> String {
        switch look {
        case .running: "Deplane Server: running"
        case .idle: "Deplane Server: not running"
        case .trouble: "Deplane Server: stopped by a problem"
        }
    }

    /// Draws in an 18 × 18 box, y down (the icon's own coordinates, scaled).
    private static func draw(_ look: Look, in rect: NSRect) {
        guard let context = NSGraphicsContext.current?.cgContext else { return }
        let scale = rect.width / 18
        context.saveGState()
        context.scaleBy(x: scale, y: scale)
        // Dimmed as a whole (one layer), so overlapping strokes don't darken.
        context.setAlpha(look == .running ? 1 : 0.5)
        context.beginTransparencyLayer(auxiliaryInfo: nil)
        NSColor.black.set()

        // As on the icon: low on the left, the plane past the top, the rest
        // of the route a short dashed run to the right.
        let start = NSPoint(x: 3, y: 14.6)
        let plane = NSPoint(x: 9.4, y: 4.6)
        let end = NSPoint(x: 15.8, y: 6)
        let ring: CGFloat = 1.45
        let dot: CGFloat = 1.6
        let line: CGFloat = 1.3

        // The flown arc, from the start ring's edge to the dot.
        let arc = NSBezierPath()
        arc.move(to: NSPoint(x: start.x + 0.55, y: start.y - ring - 0.05))
        arc.curve(to: plane, controlPoint1: NSPoint(x: 5, y: 9), controlPoint2: NSPoint(x: 6.8, y: 5.2))
        arc.lineWidth = line
        arc.lineCapStyle = .round
        arc.stroke()

        // The rest, dashed (two round dots): from the dot to the end ring.
        let rest = NSBezierPath()
        rest.move(to: NSPoint(x: plane.x + dot + 1, y: plane.y + 0.3))
        rest.line(to: NSPoint(x: end.x - ring - 0.8, y: end.y - 0.3))
        rest.lineWidth = line
        rest.lineCapStyle = .round
        rest.setLineDash([0, 1.5], count: 2, phase: 0)
        rest.stroke()

        // A ring at each end.
        for center in [start, end] {
            let circle = NSBezierPath(
                ovalIn: NSRect(x: center.x - ring, y: center.y - ring, width: ring * 2, height: ring * 2))
            circle.lineWidth = 1.1
            circle.stroke()
        }

        // The plane: a dot, hollow while the server isn't up.
        let planeDot = NSBezierPath(ovalIn: NSRect(x: plane.x - dot, y: plane.y - dot, width: dot * 2, height: dot * 2))
        planeDot.fill()
        if look != .running {
            // Hollow: the middle cleared, the arc's end with it.
            let inner = dot - 1
            context.setBlendMode(.clear)
            NSBezierPath(ovalIn: NSRect(x: plane.x - inner, y: plane.y - inner, width: inner * 2, height: inner * 2))
                .fill()
            context.setBlendMode(.normal)
        }

        context.endTransparencyLayer()

        if look == .trouble {
            // A slash, full strength over the dimmed motif, with a clear gap
            // either side so it reads at 18 pt.
            context.setAlpha(1)
            let slash = NSBezierPath()
            slash.move(to: NSPoint(x: 2.2, y: 2.2))
            slash.line(to: NSPoint(x: 15.8, y: 15.8))
            slash.lineCapStyle = .round
            context.setBlendMode(.clear)
            slash.lineWidth = 3
            slash.stroke()
            context.setBlendMode(.normal)
            slash.lineWidth = 1.2
            slash.stroke()
        }
        context.restoreGState()
    }
}
