import AppKit
import SwiftUI

/// Settings › Appearance: how the Deplane Server window and the pairing
/// window look. Dark by default, as the iPhone's board; Light uses the
/// board's light values (paper, ink and the darker status colours); System
/// follows the Mac. The menu bar menu always follows the Mac. Kept in
/// UserDefaults (`@AppStorage(AppearanceSetting.key)`).
nonisolated enum AppearanceSetting: String, CaseIterable, Identifiable, Sendable {
    case system, light, dark

    static let key = "appearance"
    /// Dark, so nothing changes for anyone who doesn't pick.
    static let fallback: AppearanceSetting = .dark

    var id: String { rawValue }

    var title: String {
        switch self {
        case .system: "System"
        case .light: "Light"
        case .dark: "Dark"
        }
    }

    /// The stored value, or Dark when there's none (or one this build
    /// doesn't know).
    init(stored: String?) {
        self = stored.flatMap(AppearanceSetting.init(rawValue:)) ?? .fallback
    }

    /// The setting in `defaults`.
    static func current(in defaults: UserDefaults = .standard) -> AppearanceSetting {
        AppearanceSetting(stored: defaults.string(forKey: key))
    }

    /// SwiftUI's preferred colour scheme: nil follows the Mac.
    var colorScheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }

    /// The window's appearance (`NSWindow.appearance`): nil follows the
    /// Mac. The board's colours (`Color.dynamic`), the title bar, the
    /// toolbar's glass and the sidebar all resolve by it.
    var appearanceName: NSAppearance.Name? {
        switch self {
        case .system: nil
        case .light: .aqua
        case .dark: .darkAqua
        }
    }

    var appearance: NSAppearance? {
        appearanceName.flatMap { NSAppearance(named: $0) }
    }
}
