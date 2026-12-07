#if DEBUG
    import AppKit
    import SwiftUI

    /// Debug builds only: PNGs of the app's own windows and menu, for the
    /// README and PRs, without Screen Recording permission (which a Mac
    /// reached over SSH doesn't give `screencapture`). The app draws them
    /// itself. `open 'deplane-server://snapshot?dir=/tmp/shots&name=x'` and:
    ///
    /// - nothing more: x.png of every visible window, the frontmost first
    ///   (`open deplane-server://status` first for the Deplane Server window);
    /// - `&menu=1`: opens the menu bar menu and draws it as it's shown;
    /// - `&part=header`, `&part=info`: the menu's header or info block alone,
    ///   on the menu's material;
    /// - `&part=icon`: the menu bar icon's looks, large and at 1x and 2x, on
    ///   a light and a dark backdrop;
    /// - `&page=overview` (or `flights`, `spend`, `iphone`, `activity`,
    ///   `logs`, `settings`): opens the Deplane Server window on that page
    ///   and draws it after `&wait=` seconds (4: its data and the globe's
    ///   snapshot come in first); on `settings`, `&keytest=<key>` runs Test
    ///   Key on that key first (a bogus one: it's in the URL); `&update=<build>`
    ///   shows the Update button as if that build were waiting;
    /// - `&page=gallery&section=status` (or another `GallerySection`): the
    ///   design system's gallery on that section, after `&wait=` (2).
    ///
    /// `&appearance=dark` (or `light`, or `system`) switches the app's
    /// appearance and Settings › Appearance first (and stays switched until
    /// the next snapshot says otherwise: the setting is saved).
    enum Snapshots {
        /// The menu being drawn, to close once it has been.
        private static var trackingMenu: NSMenu?

        static func handle(
            _ url: URL, model: AppModel, menu: StatusMenuController?, showStatus: @escaping (DashboardPage) -> Void,
            showGallery: @escaping (GallerySection?, Bool?) -> Void
        ) {
            let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
            let value = { (name: String) in items.first { $0.name == name }?.value }
            let folder = URL(filePath: value("dir") ?? NSTemporaryDirectory(), directoryHint: .isDirectory)
            let name = value("name") ?? "shot"
            let file = folder.appending(path: "\(name).png")
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            switch value("appearance") {
            case "dark": NSApp.appearance = NSAppearance(named: .darkAqua)
            case "light": NSApp.appearance = NSAppearance(named: .aqua)
            case "system": NSApp.appearance = nil
            default: break
            }
            // The windows follow Settings › Appearance, so that's switched too.
            if let setting = value("appearance").flatMap(AppearanceSetting.init(rawValue:)) {
                UserDefaults.standard.set(setting.rawValue, forKey: AppearanceSetting.key)
            }
            // The gallery, on a section: opened, then drawn alone.
            if value("page") == "gallery" {
                showGallery(
                    value("section").flatMap(GallerySection.init(rawValue:)),
                    value("appearance").map { $0 != "light" })
                Task {
                    try? await Task.sleep(for: .seconds(Double(value("wait") ?? "") ?? 2))
                    if let window = NSApp.windows.first(where: {
                        $0.isVisible && $0.identifier == WindowPresenter.galleryID
                    }) {
                        writeComposited(window, to: file)
                    }
                }
                return
            }
            // The Deplane Server window on a page: opened, given time for its
            // data and the globe's snapshot, then drawn alone.
            if let page = value("page").flatMap(DashboardPage.init(rawValue:)) {
                showStatus(page)
                // `&flight=<id>`: that tracked flight's page, as the sidebar picks it.
                if let flight = value("flight") { model.flight = flight }
                // `&keytest=<key>`: Settings' Test Key runs on that key (a bogus one: it's in the URL).
                if let key = value("keytest") { model.snapshotKeyTest = key }
                // `&update=<build>`: the Update button, as if Sparkle had found that build.
                if let build = value("update") {
                    Updater.state.available = UpdateState.Available(version: "0.1.0", build: build)
                }
                Task {
                    try? await Task.sleep(for: .seconds(Double(value("wait") ?? "") ?? 4))
                    if let window = NSApp.windows.first(where: {
                        $0.isVisible && $0.identifier == WindowPresenter.dashboardID
                    }) {
                        // `&scroll=<points>`: the page scrolled down that far first.
                        if let points = value("scroll").flatMap(Double.init), let view = window.contentView {
                            scrollPage(in: view, by: points)
                            try? await Task.sleep(for: .milliseconds(600))
                        }
                        writeComposited(window, to: file)
                    }
                }
                return
            }
            // A moment for SwiftUI to draw in the new appearance.
            Task {
                try? await Task.sleep(for: .milliseconds(600))
                switch (value("menu"), value("part")) {
                case (.some, _): snapshotMenu(button: menu?.button, to: file)
                case (_, "header"):
                    writeOnMenuMaterial(
                        MenuItemHostView(onClick: {}) { MenuHeaderView(model: model, highlight: $0) }, to: file)
                case (_, "header-highlighted"):
                    writeOnMenuMaterial(
                        MenuItemHostView(onClick: {}) { MenuHeaderView(model: model, highlight: $0) }, to: file,
                        highlighted: true)
                case (_, "info"):
                    writeOnMenuMaterial(MenuItemHostView { _ in MenuInfoView(model: model) }, to: file)
                case (_, "icon"): writeIcons(to: file)
                default: writeWindows(folder: folder, name: name)
                }
            }
        }

        /// The page's scroll view (the tallest that scrolls up and down, not
        /// the sidebar's), scrolled `points` down.
        private static func scrollPage(in view: NSView, by points: Double) {
            func scrollViews(_ view: NSView) -> [NSScrollView] {
                (view as? NSScrollView).map { [$0] } ?? view.subviews.flatMap(scrollViews)
            }
            let page = scrollViews(view)
                .filter { ($0.documentView?.frame.height ?? 0) > $0.contentView.bounds.height }
                .max { $0.frame.maxX < $1.frame.maxX }
            guard let page, let document = page.documentView else { return }
            let origin = page.contentView.bounds.origin
            page.contentView.scroll(to: NSPoint(x: origin.x, y: origin.y + (document.isFlipped ? points : -points)))
            page.reflectScrolledClipView(page.contentView)
        }

        private static func writeWindows(folder: URL, name: String) {
            let windows = NSApp.orderedWindows.filter { $0.isVisible && $0.contentView != nil && $0.title != "" }
            for (index, window) in windows.enumerated() {
                let file = index == 0 ? "\(name).png" : "\(name)-\(index + 1).png"
                write(window, to: folder.appending(path: file))
            }
        }

        /// The window as drawn, title bar included (its frame view's).
        private static func write(_ window: NSWindow, to file: URL) {
            guard let view = window.contentView?.superview ?? window.contentView else { return }
            write(view, to: file)
        }

        /// The window as the window server composited it: glass, the
        /// sidebar and SwiftUI's GPU-drawn content included, which
        /// cacheDisplay leaves blank. CGWindowListCreateImage (unavailable to
        /// Swift since macOS 15, so looked up) gives an app its own windows
        /// without Screen Recording permission.
        private static func writeComposited(_ window: NSWindow, to file: URL) {
            typealias Capture = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
            guard let symbol = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImage") else {
                return write(window, to: file)
            }
            let capture = unsafeBitCast(symbol, to: Capture.self)
            // optionIncludingWindow; boundsIgnoreFraming | bestResolution.
            guard
                let image = capture(.null, 1 << 3, UInt32(window.windowNumber), 1 << 0 | 1 << 3)?
                    .takeRetainedValue()
            else { return write(window, to: file) }
            let rep = NSBitmapImageRep(cgImage: image)
            try? rep.representation(using: .png, properties: [:])?.write(to: file)
        }

        private static func write(_ view: NSView, to file: URL) {
            guard let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { return }
            view.cacheDisplay(in: view.bounds, to: rep)
            try? rep.representation(using: .png, properties: [:])?.write(to: file)
        }

        /// A menu item's view on the menu's own material, in an offscreen
        /// window (cacheDisplay can't draw the blur behind a real menu, so
        /// this is the material's fallback colour).
        private static func writeOnMenuMaterial(_ item: MenuItemHostView, to file: URL, highlighted: Bool = false) {
            let padding: CGFloat = 6
            let size = NSSize(width: item.frame.width, height: item.frame.height + padding * 2)
            let backdrop = NSVisualEffectView(frame: NSRect(origin: .zero, size: size))
            backdrop.material = .menu
            backdrop.state = .active
            backdrop.blendingMode = .behindWindow
            item.frame.origin = NSPoint(x: 0, y: padding)
            backdrop.addSubview(item)
            let window = NSWindow(
                contentRect: NSRect(origin: NSPoint(x: -10_000, y: -10_000), size: size), styleMask: .borderless,
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = backdrop
            window.orderFrontRegardless()
            // As the pointer would (after the window's in place: moving into
            // one clears the highlight).
            item.highlight.isOn = highlighted
            Task {
                try? await Task.sleep(for: .milliseconds(400))
                write(backdrop, to: file)
                window.orderOut(nil)
            }
        }

        /// The menu bar icon's three looks: large (×6), then at 18 pt, 1x and
        /// 2x, black on light and white on dark, as a menu bar tints it.
        private static func writeIcons(to file: URL) {
            let looks: [MenuBarGlyph.Look] = [.running, .idle, .trouble]
            let large: CGFloat = 108
            let cell = large + 24
            let width = cell * CGFloat(looks.count)
            let rowHeight = cell + 40
            let size = NSSize(width: width, height: rowHeight * 2)
            guard
                let rep = NSBitmapImageRep(
                    bitmapDataPlanes: nil, pixelsWide: Int(size.width) * 2, pixelsHigh: Int(size.height) * 2,
                    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)
            else { return }
            rep.size = size
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
            for (row, dark) in [false, true].enumerated() {
                let top = size.height - rowHeight * CGFloat(row + 1)
                (dark ? NSColor(white: 0.12, alpha: 1) : NSColor(white: 0.96, alpha: 1)).setFill()
                NSRect(x: 0, y: top, width: width, height: rowHeight).fill()
                let ink = dark ? NSColor.white : NSColor.black
                for (column, look) in looks.enumerated() {
                    let x = CGFloat(column) * cell + 12
                    tinted(MenuBarGlyph.image(look, side: large), ink)
                        .draw(in: NSRect(x: x, y: top + 40, width: large, height: large))
                    // As in the menu bar: 18 pt at 1x (pixels doubled here) and 2x.
                    tinted(MenuBarGlyph.image(look, side: 18), ink)
                        .draw(in: NSRect(x: x, y: top + 10, width: 18, height: 18))
                    tinted(MenuBarGlyph.image(look, side: 18), ink)
                        .draw(in: NSRect(x: x + 30, y: top + 10, width: 18, height: 18))
                }
            }
            NSGraphicsContext.restoreGraphicsState()
            try? rep.representation(using: .png, properties: [:])?.write(to: file)
        }

        /// A template image in one colour, as the menu bar draws it.
        private static func tinted(_ image: NSImage, _ color: NSColor) -> NSImage {
            NSImage(size: image.size, flipped: false) { rect in
                image.draw(in: rect)
                color.set()
                rect.fill(using: .sourceAtop)
                return true
            }
        }

        /// Opens the status item's menu, draws its window once it's up, and closes it.
        private static func snapshotMenu(button: NSStatusBarButton?, to file: URL) {
            guard let button else { return }
            let observer = ObserverBox()
            observer.token = NotificationCenter.default.addObserver(
                forName: NSMenu.didBeginTrackingNotification, object: nil, queue: .main
            ) { note in
                // queue: .main, so on the main thread; the menu tracks in
                // its own run loop mode, so the timer runs in .common.
                let menu = MenuBox(menu: note.object as? NSMenu)
                MainActor.assumeIsolated {
                    trackingMenu = menu.menu
                }
                let timer = Timer(timeInterval: 1.5, repeats: false) { _ in
                    MainActor.assumeIsolated {
                        let menus = NSApp.windows.filter {
                            $0.isVisible && $0.level.rawValue >= NSWindow.Level.popUpMenu.rawValue
                        }
                        if let window = menus.max(by: { $0.frame.height < $1.frame.height }) {
                            write(window, to: file)
                        }
                        trackingMenu?.cancelTracking()
                        trackingMenu = nil
                    }
                }
                RunLoop.main.add(timer, forMode: .common)
                if let token = observer.token { NotificationCenter.default.removeObserver(token) }
            }
            DispatchQueue.main.async { button.performClick(nil) }
        }
    }

    /// The observer's token, removed by its own first call.
    nonisolated private final class ObserverBox: @unchecked Sendable {
        var token: NSObjectProtocol?
    }

    /// The menu, carried out of the notification's closure.
    nonisolated private struct MenuBox: @unchecked Sendable {
        weak var menu: NSMenu?
    }
#endif
