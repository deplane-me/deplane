import Foundation
import XCTest

@testable import DeplaneServer

/// The window across an update's relaunch (App/System/Updater.swift).
final class ReopenAfterUpdateTests: XCTestCase {
    private func defaults() -> UserDefaults {
        let name = "ReopenAfterUpdateTests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name) ?? .standard
        defaults.removePersistentDomain(forName: name)
        return defaults
    }

    func testAnOpenWindowReopensOnItsPageOnce() {
        let defaults = defaults()
        ReopenAfterUpdate.remember(.spend, in: defaults)
        XCTAssertEqual(ReopenAfterUpdate.take(from: defaults), .spend)
        XCTAssertNil(ReopenAfterUpdate.take(from: defaults), "a later launch opened it again")
    }

    func testAClosedWindowStaysClosed() {
        let defaults = defaults()
        ReopenAfterUpdate.remember(.overview, in: defaults)
        ReopenAfterUpdate.remember(nil, in: defaults)
        XCTAssertNil(ReopenAfterUpdate.take(from: defaults))
    }

    func testAnUnknownPageIsDropped() {
        let defaults = defaults()
        defaults.set("gone", forKey: ReopenAfterUpdate.key)
        XCTAssertNil(ReopenAfterUpdate.take(from: defaults))
        XCTAssertNil(defaults.string(forKey: ReopenAfterUpdate.key))
    }
}
