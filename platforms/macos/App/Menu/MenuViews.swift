import AppKit
import Observation
import SwiftUI

/// The menu's width: the custom items set it, the plain items follow.
let menuWidth: CGFloat = 340

/// Whether a custom menu item is highlighted (the pointer's on it), for its SwiftUI view.
@Observable
final class MenuHighlight {
    var isOn = false
}

/// The menu's first item: the app icon, "Deplane Server", the
/// state with its dot (`ToneDot`, the board's colours in the menu's
/// appearance), and a chevron that opens the Deplane Server window. The
/// text is the menu's own (system font and colours), as a native item's.
struct MenuHeaderView: View {
    let model: AppModel
    let highlight: MenuHighlight

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let state = MenuText.state(model.supervisor.phase, now: context.date)
            HStack(spacing: 10) {
                AppIconImage(side: 32)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Deplane Server")
                        .font(.system(size: 13, weight: .semibold))
                    HStack(spacing: 5) {
                        ToneDot(tone: state.tone.tone, size: 7)
                        Text(state.text)
                            .font(.system(size: 11))
                            .foregroundStyle(
                                highlight.isOn ? AnyShapeStyle(.white.opacity(0.85)) : AnyShapeStyle(.secondary))
                    }
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(highlight.isOn ? AnyShapeStyle(.white) : AnyShapeStyle(.secondary))
            }
            .foregroundStyle(highlight.isOn ? AnyShapeStyle(.white) : AnyShapeStyle(.primary))
            .padding(.horizontal, 9)
            .padding(.vertical, 6)
            .background {
                if highlight.isOn {
                    RoundedRectangle(cornerRadius: Radius.row, style: .continuous).fill(Color.accentColor)
                }
            }
            .padding(.horizontal, 5)
            .padding(.vertical, 2)
            .frame(width: menuWidth)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .accessibilityHint("Opens the Deplane Server window")
    }
}

/// The menu's info block: grey labels, primary values, two
/// columns, and a button that copies a plain-text summary.
struct MenuInfoView: View {
    let model: AppModel
    @State private var copied = false

    var body: some View {
        let rows = MenuText.infoRows(status: model.status, version: Updater.version)
        HStack(alignment: .top, spacing: 8) {
            Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 3) {
                ForEach(rows) { row in
                    GridRow {
                        Text(row.label).foregroundStyle(.secondary)
                        // Figures line up as the board's do; the menu's own
                        // text colours, so it reads on its glass either way.
                        Text(row.value).foregroundStyle(.primary).monospacedDigit().lineLimit(1)
                            .truncationMode(.tail)
                    }
                }
            }
            .font(.system(size: 11))
            Spacer(minLength: 0)
            Button {
                copy()
            } label: {
                Image(systemName: copied ? "checkmark" : "doc.on.doc")
                    .font(.system(size: 11))
                    .frame(width: 22, height: 22)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .foregroundStyle(.secondary)
            .help("Copy the version, the server’s state and the pairing ID")
            .accessibilityLabel(copied ? "Copied" : "Copy summary")
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 4)
        .frame(width: menuWidth, alignment: .leading)
    }

    private func copy() {
        let text = MenuText.summary(
            version: Updater.version, phase: model.supervisor.phase, iroh: model.status?.iroh, now: .now)
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        copied = true
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            copied = false
        }
    }
}

/// The app's icon, already rounded (platforms/macos/icon/make-icon.py).
struct AppIconImage: View {
    let side: CGFloat

    var body: some View {
        Image(nsImage: NSApp.applicationIconImage ?? NSImage())
            .resizable()
            .interpolation(.high)
            .frame(width: side, height: side)
            .accessibilityHidden(true)
    }
}

/// A SwiftUI view as a menu item's view, the menu's width and the view's
/// height. One that's given `onClick` highlights under the pointer as a
/// plain item does (AppKit redraws an item's view when its highlight
/// changes) and closes the menu when clicked.
final class MenuItemHostView: NSView {
    let highlight: MenuHighlight
    private let onClick: (() -> Void)?
    private let hosting: NSView

    init<Content: View>(onClick: (() -> Void)? = nil, @ViewBuilder content: (MenuHighlight) -> Content) {
        let highlight = MenuHighlight()
        self.highlight = highlight
        self.onClick = onClick
        let hosting = NSHostingView(rootView: content(highlight))
        self.hosting = hosting
        let height = max(hosting.fittingSize.height, 1)
        super.init(frame: NSRect(x: 0, y: 0, width: menuWidth, height: height))
        hosting.frame = bounds
        hosting.autoresizingMask = [.width, .height]
        addSubview(hosting)
        setAccessibilityElement(onClick != nil)
        if onClick != nil { setAccessibilityRole(.menuItem) }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override func draw(_ dirtyRect: NSRect) {
        // Only in a menu (not when the snapshot hook draws it on its own).
        guard let item = enclosingMenuItem else { return }
        let on = onClick != nil && item.isHighlighted
        if highlight.isOn != on { highlight.isOn = on }
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        // The menu closed (or opened): no highlight left over for next time.
        if highlight.isOn { highlight.isOn = false }
    }

    override func mouseUp(with event: NSEvent) {
        guard let onClick else {
            super.mouseUp(with: event)
            return
        }
        enclosingMenuItem?.menu?.cancelTracking()
        highlight.isOn = false
        onClick()
    }

    override func accessibilityPerformPress() -> Bool {
        guard let onClick else { return false }
        enclosingMenuItem?.menu?.cancelTracking()
        onClick()
        return true
    }
}
