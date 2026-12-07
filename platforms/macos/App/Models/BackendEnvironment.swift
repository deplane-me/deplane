import Foundation
import SystemConfiguration

/// What the backend is told about FlightAware: the key (Keychain) and the
/// spend caps (Settings). Without a key it runs on the fake provider.
nonisolated struct ProviderSettings: Equatable, Sendable {
    var flightAwareKey: String?
    var monthlyCapUSD: Double = 5
    var dailyCapUSD: Double = 2
    var hourlyCapUSD: Double = 0.5

    /// What's wrong with the caps, as a sentence, or nil when they'll do
    /// (backend/src/env.ts: the month's must be above 0; 0 turns the others off).
    var problem: String? {
        if !(monthlyCapUSD > 0) { return "The monthly cap must be more than $0." }
        if dailyCapUSD < 0 || hourlyCapUSD < 0 { return "Caps can't be negative (0 turns one off)." }
        return nil
    }

    var hasKey: Bool { !(flightAwareKey ?? "").trimmingCharacters(in: .whitespaces).isEmpty }
}

/// Who the backend says it is in serverInfo (SERVERS-CONTRACT.md): this Mac's
/// computer name ("Dale's MacBook Air", at most 60 characters, as the
/// backend takes it) and the app's build.
nonisolated struct ServerIdentity: Equatable, Sendable {
    var name: String?
    var build: String

    static var thisMac: ServerIdentity {
        let named = SCDynamicStoreCopyComputerName(nil, nil) as String?
        let computer = named ?? Host.current().localizedName
        let info = Bundle.main.infoDictionary ?? [:]
        let short = info["CFBundleShortVersionString"] as? String ?? "?"
        let number = info["CFBundleVersion"] as? String ?? "?"
        return ServerIdentity(name: trimmed(computer), build: "\(short) (\(number))")
    }

    /// Spaces trimmed and cut to 60 characters; nil when nothing's left.
    static func trimmed(_ name: String?) -> String? {
        let name = String((name ?? "").trimmingCharacters(in: .whitespacesAndNewlines).prefix(60))
            .trimmingCharacters(in: .whitespaces)
        return name.isEmpty ? nil : name
    }
}

/// The backend's environment, as the app starts it: PGlite in the app's
/// folder, a localhost port, Iroh on, no first-start code in a log nobody
/// reads (the app shows pairing codes itself), no web page (the app has its
/// own window), the provider's settings, and where pushes go.
nonisolated enum BackendEnvironment {
    static func make(
        paths: Paths, port: Int, provider: ProviderSettings,
        inherited: [String: String] = ProcessInfo.processInfo.environment,
        server: ServerIdentity = .thisMac,
        push: PushSetting = PushSetting(),
        telemetry: TelemetrySetting = TelemetrySetting()
    ) -> [String: String] {
        // Only what a process needs from the app's own (no DYLD_ or Xcode's).
        var env = inherited.filter { ["HOME", "USER", "LOGNAME", "TMPDIR", "LANG"].contains($0.key) }
        env["PATH"] = "/usr/bin:/bin:/usr/sbin:/sbin"
        env["NODE_ENV"] = "production"
        env["DATABASE"] = "pglite"
        env["PGLITE_DIR"] = paths.data.path
        env["PGLITE_BACKUP_DIR"] = paths.backups.path
        env["PORT"] = String(port)
        // This Mac only: the phone comes in over Iroh, never the LAN.
        env["HOST"] = "127.0.0.1"
        env["IROH"] = "on"
        env["PAIRING_BOOTSTRAP"] = "off"
        // No web status page: the app has its own window (DashboardView), and
        // the bundle has no frontend/dist.
        env["WEB_UI"] = "off"
        // No web UI, so no request without a key: every client here has one.
        env["OPEN_ACCESS"] = "off"
        // What the phone calls this server in its list (serverInfo): this
        // Mac's name, and the app's build as its version.
        env["PLATFORM"] = "macos"
        if let name = server.name { env["SERVER_NAME"] = name }
        env["IMAGE"] = server.build
        env["AEROAPI_MONTHLY_CAP_USD"] = number(provider.monthlyCapUSD)
        env["AEROAPI_DAILY_CAP_USD"] = number(provider.dailyCapUSD)
        env["AEROAPI_HOURLY_CAP_USD"] = number(provider.hourlyCapUSD)
        if provider.hasKey, let key = provider.flightAwareKey {
            env["FLIGHT_PROVIDER"] = "aeroapi"
            env["AEROAPI_KEY"] = key.trimmingCharacters(in: .whitespaces)
        } else {
            env["FLIGHT_PROVIDER"] = "fake"
        }
        // Pushes through a relay (ours, or your own), never an APNs key: one
        // can't ship in the app (PUSH-RELAY-CONTRACT.md).
        if let relay = push.relayURL {
            env["PUSH"] = "relay"
            env["PUSH_RELAY_URL"] = relay
        } else {
            env["PUSH"] = "off"
        }
        // Traces, logs and metrics to the endpoint in Settings › Diagnostics,
        // if any (docs/telemetry.md); nothing is sent without one.
        env.merge(telemetry.environment) { _, new in new }
        return env
    }

    /// The CLI's: the same data folder (it reaches the running server through
    /// PGLITE_DIR/server.json), and nothing about the provider or pushes.
    static func cli(paths: Paths, inherited: [String: String] = ProcessInfo.processInfo.environment)
        -> [String: String]
    {
        var env = make(
            paths: paths, port: 0, provider: ProviderSettings(), inherited: inherited,
            push: PushSetting(choice: .off))
        env.removeValue(forKey: "PORT")
        return env
    }

    private static func number(_ value: Double) -> String {
        value.rounded() == value ? String(Int(value)) : String(value)
    }
}
