import Foundation
import Observation

/// The update Sparkle has found and verified, for the window's Update
/// button; nil while the app is up to date.
@Observable
final class UpdateState {
    nonisolated struct Available: Equatable, Sendable {
        var version: String
        var build: String
    }

    var available: Available?
}
