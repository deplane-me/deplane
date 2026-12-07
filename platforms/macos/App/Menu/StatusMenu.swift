import AppKit
import Observation
import SwiftUI

/// The menu bar item and its menu: a native NSMenu (macOS 26 draws it as
/// glass). The header and the info block are SwiftUI views in
/// their items (MenuViews.swift), watching the model, so they stay current
/// while the menu's open; the rest are plain items, rebuilt each time the
/// menu opens (menuNeedsUpdate).
final class StatusMenuController: NSObject, NSMenuDelegate {
    private let model: AppModel
    private let showStatus: () -> Void
    private let showSettings: () -> Void
    private let statusItem: NSStatusItem
    let menu = NSMenu()
    private lazy var headerItem = viewItem(
        MenuItemHostView(onClick: { [weak self] in self?.showStatus() }) { [model] highlight in
            MenuHeaderView(model: model, highlight: highlight)
        }, title: "Deplane Server")
    private lazy var infoItem = viewItem(MenuItemHostView { [model] _ in MenuInfoView(model: model) }, title: "Info")

    init(model: AppModel, showStatus: @escaping () -> Void, showSettings: @escaping () -> Void) {
        self.model = model
        self.showStatus = showStatus
        self.showSettings = showSettings
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        super.init()
        menu.delegate = self
        menu.autoenablesItems = false
        statusItem.menu = menu
        statusItem.button?.toolTip = "Deplane Server"
        followPhase()
        rebuild()
    }

    /// The status item's button (the snapshot hook clicks it).
    var button: NSStatusBarButton? { statusItem.button }

    /// The icon follows the backend's phase.
    private func followPhase() {
        let look = withObservationTracking {
            MenuBarGlyph.look(for: model.supervisor.phase)
        } onChange: { [weak self] in
            Task { @MainActor in self?.followPhase() }
        }
        statusItem.button?.image = MenuBarGlyph.image(look)
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        rebuild()
    }

    private func rebuild() {
        menu.removeAllItems()
        menu.addItem(headerItem)
        menu.addItem(.separator())
        menu.addItem(infoItem)
        if let awake = model.awakeFor {
            let item = NSMenuItem(
                title: MenuText.awake(flight: awake.flight, at: awake.at, now: .now), action: nil, keyEquivalent: "")
            item.image = NSImage(systemSymbolName: "sun.max", accessibilityDescription: nil)
            item.isEnabled = false
            menu.addItem(item)
        }
        menu.addItem(.separator())
        menu.addItem(item("Pair a Phone…", #selector(pair)))
        menu.addItem(item("About Deplane Server", #selector(about)))
        if Updater.available {
            menu.addItem(item("Check for Updates…", #selector(checkForUpdates)))
        }
        menu.addItem(item("Settings…", #selector(settings), key: ","))
        menu.addItem(.separator())
        menu.addItem(item("Quit Deplane Server", #selector(quit), key: "q"))
    }

    private func viewItem(_ view: NSView, title: String) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.view = view
        return item
    }

    private func item(_ title: String, _ action: Selector, key: String = "") -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
        item.target = self
        return item
    }

    @objc private func pair() { model.userOpenedPairing() }
    @objc private func about() { AboutInfo.show() }
    @objc private func checkForUpdates() { Updater.checkNow() }
    @objc private func settings() { showSettings() }
    @objc private func quit() { NSApp.terminate(nil) }
}
