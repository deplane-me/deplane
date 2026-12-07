import AppKit
import SwiftUI

/// Deplane Server: the Deplane backend on a Mac that's left on, from the
/// menu bar (LSUIElement; in the Dock only while a window's open,
/// DockPresence). Launching it shows the pairing QR code until a phone has
/// paired; after that it starts quietly. AppKit's
/// own lifecycle: the menu is an NSStatusItem's NSMenu (StatusMenu.swift),
/// the windows NSWindows with SwiftUI inside (WindowPresenter).
@main
enum DeplaneServerApp {
    /// NSApplication's delegate is weak: this keeps it.
    private static let delegate = AppDelegate()

    static func main() {
        let app = NSApplication.shared
        app.delegate = delegate
        app.run()
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    let model = AppModel()
    lazy var windows = WindowPresenter(model: model)
    private(set) var statusMenu: StatusMenuController?

    /// Under XCTest the app is only the tests' host: it starts nothing.
    private var isTestHost: Bool {
        ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard !isTestHost else { return }
        let moved = ProcessInfo.processInfo.arguments.contains(MoveToApplications.relaunchArgument)
        if !moved, let other = otherCopies.first {
            // One server per Mac: the data has one owner.
            other.activate()
            NSApp.terminate(nil)
            return
        }
        // Opened from Downloads or the disk image: offer to move to
        // Applications, where Sparkle can update it. Moving quits this copy.
        if MoveToApplications.offerIfNeeded() { return }
        // TEMPORARY: Flights Server's folders, moved to Deplane Server's once (LegacyFolders).
        if NSRunningApplication.runningApplications(withBundleIdentifier: LegacyFolders.oldBundleID).isEmpty {
            LegacyFolders.move(
                LegacyFolders.pairs(home: FileManager.default.homeDirectoryForCurrentUser, to: model.paths))
        }
        statusMenu = StatusMenuController(
            model: model,
            showStatus: { [weak self] in self?.windows.showStatus(page: .overview) },
            showSettings: { [weak self] in self?.windows.showSettings() })
        Updater.openPage = { [weak self] in
            guard let model = self?.model, model.dashboardOpen else { return nil }
            return model.page
        }
        model.showPairingWindow = { [weak self] in self?.windows.showPairing() }
        model.closePairingWindow = { [weak self] in self?.windows.closePairing() }
        Task {
            // Just moved: the copy that moved it is quitting; wait for it
            // to let go of the data before starting the server.
            if moved { await waitForOtherCopiesToQuit() }
            model.launch()
            // Relaunched by an update with the window open: open it again.
            if let page = ReopenAfterUpdate.take() { windows.showStatus(page: page) }
            Updater.start()
        }
    }

    private var otherCopies: [NSRunningApplication] {
        NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "")
            .filter { $0 != .current }
    }

    /// Up to 20 s: the old copy stops its backend (SIGTERM) before it quits.
    private func waitForOtherCopiesToQuit() async {
        for _ in 0..<80 where !otherCopies.isEmpty {
            try? await Task.sleep(for: .milliseconds(250))
        }
    }

    /// deplane-server://status opens the Deplane Server window,
    /// deplane-server://pair the pairing window, deplane-server://settings
    /// its Settings page (`open deplane-server://status` from a terminal, or
    /// over SSH); in Debug builds deplane-server://gallery the design
    /// system's gallery (`?section=status`).
    func application(_ application: NSApplication, open urls: [URL]) {
        guard !isTestHost else { return }
        for url in urls where url.scheme == "deplane-server" {
            switch url.host() {
            case "status":
                let page = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
                    .first { $0.name == "page" }?.value.flatMap(DashboardPage.init(rawValue:))
                windows.showStatus(page: page)
            case "pair": model.userOpenedPairing()
            case "settings": windows.showSettings()
            #if DEBUG
                case "snapshot":
                    Snapshots.handle(
                        url, model: model, menu: statusMenu,
                        showStatus: { [weak self] page in self?.windows.showStatus(page: page) },
                        showGallery: { [weak self] section, dark in
                            self?.windows.showGallery(section: section, dark: dark)
                        })
                case "gallery":
                    let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
                    let value = { (name: String) in items.first { $0.name == name }?.value }
                    windows.showGallery(
                        section: value("section").flatMap(GallerySection.init(rawValue:)),
                        dark: value("appearance").map { $0 != "light" })
            #endif
            default: break
            }
        }
    }

    /// Quitting waits for the backend to stop (SIGTERM, then its exit), so
    /// PGlite closes its files and lets go of the lock.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard !isTestHost, model.supervisor.phase != .idle else { return .terminateNow }
        Task {
            await model.shutdown()
            sender.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }
}

/// The app's two windows, made with AppKit so the app can open them itself
/// (the pairing window at launch) and bring them to the front from the menu.
final class WindowPresenter: NSObject, NSWindowDelegate {
    private let model: AppModel
    private var pairingWindow: NSWindow?
    private var statusWindow: NSWindow?

    init(model: AppModel) {
        self.model = model
        super.init()
        // Settings › Appearance, as it changes.
        NotificationCenter.default.addObserver(
            self, selector: #selector(defaultsChanged), name: UserDefaults.didChangeNotification, object: nil)
    }

    /// The two windows in Settings › Appearance (Dark unless it's changed).
    /// Set on the window, not only as SwiftUI's colour scheme, so its title
    /// bar, toolbar glass and sidebar match, and the board's colours resolve
    /// by it. The menu bar menu isn't one of them: it follows the Mac.
    private func applyAppearance() {
        // Any default changing calls this: only a different one is set.
        let setting = AppearanceSetting.current()
        for window in [statusWindow, pairingWindow].compactMap(\.self)
        where window.appearance?.name != setting.appearanceName {
            window.appearance = setting.appearance
        }
    }

    @objc private func defaultsChanged() {
        applyAppearance()
    }

    /// The Deplane Server window's, for the snapshot hook (its title is the page's).
    static let dashboardID = NSUserInterfaceItemIdentifier("deplane-server-dashboard")

    /// The Deplane Server window (DashboardView), on `page` when one's given.
    func showStatus(page: DashboardPage? = nil) {
        if let page {
            model.page = page
            model.flight = nil
        }
        let window = statusWindow ?? makeDashboardWindow()
        statusWindow = window
        model.dashboardOpen = true
        present(window)
        Task { await model.refresh() }
    }

    /// The sidebar and toolbar are SwiftUI's (NavigationSplitView and
    /// .toolbar, bridged into the window), the content under a transparent
    /// title bar, in Settings › Appearance.
    private func makeDashboardWindow() -> NSWindow {
        let hosting = NSHostingController(
            rootView: DashboardView(model: model) { [weak self] in self?.model.userOpenedPairing() })
        hosting.sceneBridgingOptions = [.title, .toolbars]
        let window = NSWindow(contentViewController: hosting)
        // The page's title from here on (DashboardView's navigationTitle).
        window.title = model.page.title
        window.identifier = Self.dashboardID
        window.styleMask = [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView]
        window.titlebarAppearsTransparent = true
        window.toolbarStyle = .unified
        window.appearance = AppearanceSetting.current().appearance
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.setContentSize(NSSize(width: 1140, height: 800))
        window.center()
        // Where it was left last time, if anywhere.
        window.setFrameAutosaveName("DeplaneServerDashboard")
        return window
    }

    func showPairing() {
        let window =
            pairingWindow
            ?? makeWindow(
                title: "Pair a Phone",
                root: PairingWindowRoot(model: model) { [weak self] in self?.closePairing() })
        pairingWindow = window
        // The board, in Settings › Appearance, as the Deplane Server window.
        applyAppearance()
        model.pairing.open()
        present(window)
    }

    func closePairing() {
        pairingWindow?.close()
    }

    /// Settings is the Deplane Server window's Settings page.
    func showSettings() {
        showStatus(page: .settings)
    }

    #if DEBUG
        /// The design system's gallery (App/Gallery), on `section` and in
        /// the board's dark or light values when they're given.
        func showGallery(section: GallerySection? = nil, dark: Bool? = nil) {
            if let section { gallery.section = section }
            if let dark { gallery.dark = dark }
            let window = galleryWindow ?? makeGalleryWindow()
            galleryWindow = window
            present(window)
        }

        private let gallery = GalleryModel()
        private var galleryWindow: NSWindow?
        static let galleryID = NSUserInterfaceItemIdentifier("deplane-server-gallery")

        private func makeGalleryWindow() -> NSWindow {
            let hosting = NSHostingController(rootView: GalleryView(model: gallery, app: model))
            hosting.sceneBridgingOptions = [.title, .toolbars]
            let window = NSWindow(contentViewController: hosting)
            // The section's from here on (GalleryView's navigationTitle).
            window.title = gallery.section.title
            window.identifier = Self.galleryID
            window.styleMask = [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView]
            window.titlebarAppearsTransparent = true
            window.toolbarStyle = .unified
            window.isReleasedWhenClosed = false
            window.delegate = self
            window.setContentSize(NSSize(width: 1040, height: 760))
            window.center()
            return window
        }
    #endif

    func windowWillClose(_ notification: Notification) {
        guard let window = notification.object as? NSWindow else { return }
        if window === pairingWindow {
            model.pairing.close()
        } else if window === statusWindow {
            // Its history isn't read while it's closed.
            model.dashboardOpen = false
        }
        DockPresence.update(windows: windows, closing: window)
    }

    /// The app's windows, for its place in the Dock (DockPresence).
    private var windows: [NSWindow?] {
        #if DEBUG
            [pairingWindow, statusWindow, galleryWindow]
        #else
            [pairingWindow, statusWindow]
        #endif
    }

    private func makeWindow(title: String, root: some View) -> NSWindow {
        let window = NSWindow(contentViewController: NSHostingController(rootView: root))
        window.title = title
        window.styleMask = [.titled, .closable]
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()
        return window
    }

    /// In the Dock while it's open, then to the front.
    private func present(_ window: NSWindow) {
        DockPresence.apply(.regular)
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
    }
}

/// The pairing view, watching the model (so the window follows the backend's phase).
private struct PairingWindowRoot: View {
    let model: AppModel
    let done: () -> Void

    @AppStorage(AppearanceSetting.key) private var appearance = AppearanceSetting.fallback

    var body: some View {
        PairingView(pairing: model.pairing, phase: model.supervisor.phase, done: done)
            .preferredColorScheme(appearance.colorScheme)
    }
}
