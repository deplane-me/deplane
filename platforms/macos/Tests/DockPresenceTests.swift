import AppKit
import XCTest

@testable import DeplaneServer

/// When Deplane Server is in the Dock (DockPresence): while one of its
/// windows is open or minimised, not while the last one closes.
@MainActor
final class DockPresenceTests: XCTestCase {
    private func window() -> NSWindow {
        let window = NSWindow(
            contentRect: NSRect(x: -10_000, y: -10_000, width: 100, height: 100), styleMask: [.titled],
            backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        return window
    }

    func testNoWindowOpenIsMenuBarOnly() {
        XCTAssertEqual(DockPresence.policy(windows: []), .accessory)
        XCTAssertEqual(DockPresence.policy(windows: [nil, nil]), .accessory)
        // Made but never shown, or shown and closed.
        XCTAssertEqual(DockPresence.policy(windows: [window()]), .accessory)
    }

    func testAnOpenWindowIsInTheDock() {
        let open = window()
        open.orderFront(nil)
        defer { open.orderOut(nil) }
        XCTAssertEqual(DockPresence.policy(windows: [nil, open, window()]), .regular)
    }

    /// The window that's closing is still visible as it goes; it doesn't count.
    func testTheLastWindowClosing() {
        let closing = window()
        closing.orderFront(nil)
        defer { closing.orderOut(nil) }
        XCTAssertEqual(DockPresence.policy(windows: [closing], closing: closing), .accessory)
        let other = window()
        other.orderFront(nil)
        defer { other.orderOut(nil) }
        XCTAssertEqual(DockPresence.policy(windows: [closing, other], closing: closing), .regular)
    }

    func testTheMenuBarHasQuitCloseAndPaste() {
        let items = DockPresence.mainMenu().items.flatMap { $0.submenu?.items ?? [] }
        let keys = Set(items.filter { $0.keyEquivalentModifierMask == .command }.map(\.keyEquivalent))
        XCTAssertTrue(keys.isSuperset(of: ["q", "w", "c", "v"]))
    }
}
