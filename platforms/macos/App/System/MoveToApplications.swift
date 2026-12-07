import AppKit
import Darwin

/// Opened from anywhere but Applications (usually straight from Downloads or
/// the disk image), Deplane Server offers to move itself there and open
/// again. Sparkle can't update an app run from where it
/// was downloaded: macOS runs a quarantined app from a hidden read-only copy
/// ("app translocation"), so there's nothing to replace. Release builds only;
/// a "Don't ask again" tick is remembered.
enum MoveToApplications {
    private static let declinedKey = "moveToApplicationsDeclined"
    static let destination = URL(filePath: "/Applications/Deplane Server.app", directoryHint: .isDirectory)
    /// Passed to the moved copy: it waits for this one to quit instead of
    /// handing over to it as a second server would (AppDelegate).
    static let relaunchArgument = "-moved-to-applications"

    /// Asks, and moves if you say so. True when the app is moving and this
    /// copy is about to quit, so the launch should stop here.
    static func offerIfNeeded() -> Bool {
        #if DEBUG
            return false
        #else
            let here = originalLocation(of: Bundle.main.bundleURL)
            guard !isInApplications(here), !UserDefaults.standard.bool(forKey: declinedKey) else { return false }
            NSApp.activate()
            let alert = NSAlert()
            alert.messageText = "Move Deplane Server to your Applications folder?"
            alert.informativeText =
                "Deplane Server can only keep itself up to date from Applications. It’ll move there and open again; your flights, pairing and settings come with it."
            alert.addButton(withTitle: "Move to Applications")
            alert.addButton(withTitle: "Not now")
            alert.showsSuppressionButton = true
            alert.suppressionButton?.title = "Don’t ask again"
            let answer = alert.runModal()
            if alert.suppressionButton?.state == .on {
                UserDefaults.standard.set(true, forKey: declinedKey)
            }
            guard answer == .alertFirstButtonReturn else { return false }
            do {
                try move(from: here)
                return true
            } catch {
                let failed = NSAlert()
                failed.messageText = "Deplane Server couldn’t move itself"
                failed.informativeText =
                    "Quit Deplane Server, drag it into your Applications folder, and open it from there. (\(error.localizedDescription))"
                failed.runModal()
                return false
            }
        #endif
    }

    static func isInApplications(_ url: URL) -> Bool {
        let path = url.standardizedFileURL.path(percentEncoded: false)
        let home = FileManager.default.homeDirectoryForCurrentUser.path(percentEncoded: false)
        return path.hasPrefix("/Applications/")
            || path.hasPrefix(home + (home.hasSuffix("/") ? "" : "/") + "Applications/")
    }

    /// Copies the app (from where you put it, not macOS's hidden copy) into
    /// Applications, replacing an older one there (to the Bin), clears the
    /// download quarantine so it isn't translocated again, puts the old copy
    /// in the Bin (unless it's on the read-only disk image), and opens the
    /// moved one; this one then quits.
    private static func move(from source: URL) throws {
        let files = FileManager.default
        if files.fileExists(atPath: destination.path(percentEncoded: false)) {
            try files.trashItem(at: destination, resultingItemURL: nil)
        }
        try files.copyItem(at: source, to: destination)
        let xattr = Process()
        xattr.executableURL = URL(filePath: "/usr/bin/xattr")
        xattr.arguments = ["-dr", "com.apple.quarantine", destination.path(percentEncoded: false)]
        try? xattr.run()
        xattr.waitUntilExit()
        try? files.trashItem(at: source, resultingItemURL: nil)

        let config = NSWorkspace.OpenConfiguration()
        config.createsNewApplicationInstance = true
        config.arguments = [relaunchArgument]
        NSWorkspace.shared.openApplication(
            at: destination, configuration: config, completionHandler: quitAfterOpening)
    }

    /// NSWorkspace calls this off the main thread: it must not be main-actor isolated.
    private nonisolated static func quitAfterOpening(_ app: NSRunningApplication?, _ error: (any Error)?) {
        Task { @MainActor in NSApp.terminate(nil) }
    }

    /// Where the app really is: the hidden translocated copy's original
    /// (Security's SecTranslocate functions, looked up at run time), or the
    /// URL itself when it isn't translocated.
    static func originalLocation(of url: URL) -> URL {
        typealias IsTranslocated =
            @convention(c) (CFURL, UnsafeMutablePointer<DarwinBoolean>, UnsafeMutablePointer<Unmanaged<CFError>?>?)
            -> DarwinBoolean
        typealias Original = @convention(c) (CFURL, UnsafeMutablePointer<Unmanaged<CFError>?>?) -> Unmanaged<CFURL>?
        guard let security = dlopen("/System/Library/Frameworks/Security.framework/Security", RTLD_LAZY),
            let isSymbol = dlsym(security, "SecTranslocateIsTranslocatedURL"),
            let originalSymbol = dlsym(security, "SecTranslocateCreateOriginalPathForURL")
        else { return url }
        let isTranslocated = unsafeBitCast(isSymbol, to: IsTranslocated.self)
        let original = unsafeBitCast(originalSymbol, to: Original.self)
        var translocated: DarwinBoolean = false
        guard isTranslocated(url as CFURL, &translocated, nil).boolValue, translocated.boolValue,
            let real = original(url as CFURL, nil)?.takeRetainedValue()
        else { return url }
        return real as URL
    }
}
