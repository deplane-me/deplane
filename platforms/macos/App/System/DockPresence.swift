import AppKit

/// Deplane Server lives in the menu bar (LSUIElement), but while one of its
/// windows is open (minimised counts) it's a regular app: the app icon in
/// the Dock and in Cmd-Tab, and a menu bar of its own (Quit, Close Window,
/// Copy and Paste). Closing the last one puts it back in the menu bar only.
/// WindowPresenter calls `update` as its windows open and close.
enum DockPresence {
    /// `.regular` while one of `windows` is on screen or minimised, other
    /// than `closing` (a window that's closing is still visible).
    static func policy(windows: [NSWindow?], closing: NSWindow? = nil) -> NSApplication.ActivationPolicy {
        let open = windows.contains { window in
            guard let window, window !== closing else { return false }
            return window.isVisible || window.isMiniaturized
        }
        return open ? .regular : .accessory
    }

    static func update(windows: [NSWindow?], closing: NSWindow? = nil) {
        apply(policy(windows: windows, closing: closing))
    }

    /// `.regular` before a window opens, `.accessory` after the last closes.
    static func apply(_ policy: NSApplication.ActivationPolicy) {
        guard NSApp.activationPolicy() != policy else { return }
        if policy == .regular, NSApp.mainMenu == nil {
            NSApp.mainMenu = mainMenu()
        }
        NSApp.setActivationPolicy(policy)
        // An LSUIElement app turned regular can come up in the Dock with the
        // generic icon until it's told its own.
        if policy == .regular, let icon = NSImage(named: "AppIcon") {
            NSApp.applicationIconImage = icon
        }
    }

    /// The menu bar a regular app has: the app's menu, Edit (so a text
    /// field takes Cmd-V) and Window.
    static func mainMenu() -> NSMenu {
        let name = "Deplane Server"
        let app = NSMenu(title: name)
        // The version, and the commit it was built from (AboutInfo).
        app.addItem(
            withTitle: "About \(name)", action: #selector(AboutAction.showAbout(_:)), keyEquivalent: ""
        ).target = AboutAction.shared
        app.addItem(.separator())
        app.addItem(withTitle: "Hide \(name)", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let others = app.addItem(
            withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        others.keyEquivalentModifierMask = [.command, .option]
        app.addItem(
            withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "Quit \(name)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redo = edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")

        let window = NSMenu(title: "Window")
        window.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        window.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        window.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")

        let bar = NSMenu()
        for menu in [app, edit, window] {
            bar.addItem(withTitle: menu.title, action: nil, keyEquivalent: "").submenu = menu
        }
        NSApp.windowsMenu = window
        return bar
    }
}
