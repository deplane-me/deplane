import AppKit
import Sparkle

/// Keeps Deplane Server up to date with Sparkle. It checks the public
/// appcast (Info.plist `SUFeedURL`, https://deplane.me/mac/appcast.xml,
/// whose entries point at this repo's GitHub Releases: README, "Releasing")
/// every hour and installs new builds in the background; updates are signed
/// with the EdDSA key whose public half is `SUPublicEDKey`, so only builds
/// signed with its private half install. Release builds only: a Debug build
/// never starts it.
enum Updater {
    private static var controller: SPUStandardUpdaterController?
    /// What Sparkle found.
    private static let delegate = UpdateDelegate()
    /// The update waiting, for the window's Update button.
    static let state = UpdateState()

    /// Starts checking on schedule. Called once the app has launched.
    static func start() {
        #if !DEBUG
            guard controller == nil else { return }
            controller = SPUStandardUpdaterController(
                startingUpdater: true, updaterDelegate: delegate, userDriverDelegate: nil)
        #endif
    }

    /// The Deplane Server window's page while it's open, nil while it's
    /// closed (AppDelegate sets it): what to reopen after an update relaunches.
    static var openPage: () -> DashboardPage? = { nil }

    /// "Check for updates…": checks now and shows what it finds.
    static func checkNow() {
        start()
        NSApp.activate()
        controller?.checkForUpdates(nil)
    }

    /// Whether "Check for updates…" can do anything (not in Debug builds).
    static var available: Bool {
        #if DEBUG
            false
        #else
            true
        #endif
    }

    /// Sparkle's answers: a valid update shows the Update button, none hides
    /// it.
    nonisolated final class UpdateDelegate: NSObject, SPUUpdaterDelegate {
        func updater(_ updater: SPUUpdater, didFindValidUpdate item: SUAppcastItem) {
            let found = UpdateState.Available(version: item.displayVersionString, build: item.versionString)
            Task { @MainActor in Updater.state.available = found }
        }

        /// Install and Relaunch: the new copy starts from the menu bar, so
        /// the window's page is noted for it to open again (ReopenAfterUpdate).
        /// Sparkle calls this on the main thread.
        func updaterWillRelaunchApplication(_ updater: SPUUpdater) {
            MainActor.assumeIsolated {
                ReopenAfterUpdate.remember(Updater.openPage())
            }
        }

        func updaterDidNotFindUpdate(_ updater: SPUUpdater, error: any Error) {
            Task { @MainActor in Updater.state.available = nil }
        }
    }

    /// The running build, for the menu: "0.1.0 (202611291136)".
    static var version: String {
        let info = Bundle.main.infoDictionary ?? [:]
        let short = info["CFBundleShortVersionString"] as? String ?? "?"
        let build = info["CFBundleVersion"] as? String ?? "?"
        return "\(short) (\(build))"
    }
}

/// The Deplane Server window across an update's relaunch: its page noted
/// as the old copy quits, opened again (once) by the new one. Nothing noted
/// when the window was closed, so a quiet update stays quiet.
nonisolated enum ReopenAfterUpdate {
    static let key = "reopenPageAfterUpdate"

    static func remember(_ page: DashboardPage?, in defaults: UserDefaults = .standard) {
        if let page {
            defaults.set(page.rawValue, forKey: key)
        } else {
            defaults.removeObject(forKey: key)
        }
    }

    /// The page noted, if any, and forgets it.
    static func take(from defaults: UserDefaults = .standard) -> DashboardPage? {
        defer { defaults.removeObject(forKey: key) }
        return defaults.string(forKey: key).flatMap(DashboardPage.init(rawValue:))
    }
}
