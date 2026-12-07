import Foundation

/// Where the app keeps things, and where the bundled backend is.
nonisolated struct Paths: Sendable {
    /// `~/Library/Application Support/Deplane`: the data and its backups.
    let support: URL
    /// `~/Library/Logs/Deplane`: backend.log and the rotated ones.
    let logs: URL
    /// `Contents/Resources/backend` in the app (scripts/bundle-backend.sh's folder).
    let bundle: URL

    static let standard = Paths(
        support: FileManager.default.homeDirectoryForCurrentUser
            .appending(path: "Library/Application Support/Deplane", directoryHint: .isDirectory),
        logs: FileManager.default.homeDirectoryForCurrentUser
            .appending(path: "Library/Logs/Deplane", directoryHint: .isDirectory),
        bundle: (Bundle.main.resourceURL ?? Bundle.main.bundleURL)
            .appending(path: "backend", directoryHint: .isDirectory)
    )

    /// PGLITE_DIR: the database, owned by one backend at a time (its lock file).
    var data: URL { support.appending(path: "data", directoryHint: .isDirectory) }
    /// Where PGlite mode puts its daily backups (its default: beside the data).
    var backups: URL { support.appending(path: "backups", directoryHint: .isDirectory) }
    var backendLog: URL { logs.appending(path: "backend.log") }
    /// The app's own record of when the server was up (UptimeLog).
    var uptime: URL { support.appending(path: "uptime.json") }
    var node: URL { bundle.appending(path: "bin/node") }
    /// The backend's own folder, its working directory (as the image's /app/backend).
    var backend: URL { bundle.appending(path: "backend", directoryHint: .isDirectory) }
    var main: URL { backend.appending(path: "dist/main.js") }
    /// Loaded before main.js (`node --import`), as the image does: telemetry,
    /// when Settings › Diagnostics names an endpoint; nothing otherwise.
    var tracing: URL { backend.appending(path: "dist/tracing.js") }
    var cli: URL { backend.appending(path: "dist/cli.js") }

    /// Whether the app was built with its backend (the build copies it in).
    var hasBundle: Bool {
        FileManager.default.isExecutableFile(atPath: node.path)
            && FileManager.default.fileExists(atPath: main.path)
    }
}

/// TEMPORARY (until no Mac has a Flights folder left): before it was Deplane
/// Server this app was Flights Server (bundle id `oldBundleID`), and kept its
/// data and logs in folders named Flights. Deplane Server's first launch
/// moves them to its own names, once: only while Flights Server isn't running
/// (its backend would still be writing there), and only where nothing is at
/// the new name yet. The FlightAware key in the Keychain isn't moved:
/// Settings asks for it again.
nonisolated enum LegacyFolders {
    static let oldBundleID = "com.dalejsalter.flights.server"

    /// Flights Server's folders under `home`, each with where `paths` keeps it now.
    static func pairs(home: URL, to paths: Paths) -> [(from: URL, to: URL)] {
        [
            (home.appending(path: "Library/Application Support/Flights", directoryHint: .isDirectory), paths.support),
            (home.appending(path: "Library/Logs/Flights", directoryHint: .isDirectory), paths.logs),
        ]
    }

    /// Moves each `from` that exists to its `to` that doesn't, and returns where they went.
    @discardableResult
    static func move(_ pairs: [(from: URL, to: URL)]) -> [URL] {
        let files = FileManager.default
        return pairs.compactMap { pair in
            guard files.fileExists(atPath: pair.from.path), !files.fileExists(atPath: pair.to.path) else {
                return nil
            }
            do {
                try files.createDirectory(
                    at: pair.to.deletingLastPathComponent(), withIntermediateDirectories: true)
                try files.moveItem(at: pair.from, to: pair.to)
                return pair.to
            } catch {
                return nil
            }
        }
    }
}
