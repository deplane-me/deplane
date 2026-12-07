import Foundation
import Observation

/// What Settings changes: the caps and where pushes go (UserDefaults), the
/// FlightAware key (Keychain), and whether a phone has ever paired (so a later launch starts
/// quietly in the menu bar instead of opening the pairing window).
@Observable
final class SettingsStore {
    @ObservationIgnored private let defaults: UserDefaults

    var monthlyCapUSD: Double { didSet { defaults.set(monthlyCapUSD, forKey: Keys.monthly) } }
    var dailyCapUSD: Double { didSet { defaults.set(dailyCapUSD, forKey: Keys.daily) } }
    var hourlyCapUSD: Double { didSet { defaults.set(hourlyCapUSD, forKey: Keys.hourly) } }
    var hasPairedBefore: Bool { didSet { defaults.set(hasPairedBefore, forKey: Keys.paired) } }
    /// Where pushes go (Settings › Notifications): ours unless changed.
    var push: PushSetting {
        didSet {
            defaults.set(push.choice.rawValue, forKey: Keys.pushChoice)
            defaults.set(push.ownRelayURL, forKey: Keys.pushRelay)
        }
    }
    /// Where traces, logs and metrics go (Settings › Diagnostics): nowhere unless set.
    var telemetry: TelemetrySetting {
        didSet { defaults.set(telemetry.endpoint, forKey: Keys.otlpEndpoint) }
    }
    private(set) var flightAwareKey: String?

    private enum Keys {
        static let monthly = "monthlyCapUSD"
        static let daily = "dailyCapUSD"
        static let hourly = "hourlyCapUSD"
        static let paired = "hasPairedBefore"
        static let pushChoice = "pushChoice"
        static let pushRelay = "pushRelayURL"
        static let otlpEndpoint = "otlpEndpoint"
    }

    init(defaults: UserDefaults = .standard, readKeychain: Bool = true) {
        self.defaults = defaults
        let fallback = ProviderSettings()
        monthlyCapUSD = defaults.object(forKey: Keys.monthly) as? Double ?? fallback.monthlyCapUSD
        dailyCapUSD = defaults.object(forKey: Keys.daily) as? Double ?? fallback.dailyCapUSD
        hourlyCapUSD = defaults.object(forKey: Keys.hourly) as? Double ?? fallback.hourlyCapUSD
        hasPairedBefore = defaults.bool(forKey: Keys.paired)
        push = PushSetting(
            choice: defaults.string(forKey: Keys.pushChoice).flatMap(PushChoice.init(rawValue:)) ?? .ours,
            ownRelayURL: defaults.string(forKey: Keys.pushRelay) ?? "")
        telemetry = TelemetrySetting(endpoint: defaults.string(forKey: Keys.otlpEndpoint) ?? "")
        flightAwareKey = readKeychain ? Keychain.read(Keychain.flightAwareAccount) : nil
    }

    var provider: ProviderSettings {
        ProviderSettings(
            flightAwareKey: flightAwareKey, monthlyCapUSD: monthlyCapUSD, dailyCapUSD: dailyCapUSD,
            hourlyCapUSD: hourlyCapUSD)
    }

    /// Saves the key in the Keychain; false if the Keychain refused it.
    func saveKey(_ key: String) -> Bool {
        let trimmed = key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, Keychain.save(trimmed, for: Keychain.flightAwareAccount) else { return false }
        flightAwareKey = trimmed
        return true
    }

    func removeKey() {
        Keychain.delete(Keychain.flightAwareAccount)
        flightAwareKey = nil
    }
}
