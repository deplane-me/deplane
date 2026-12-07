import AppKit
import XCTest

@testable import DeplaneServer

/// The globe's kept snapshots (GlobeSnapshots): the Overview shows the one
/// it had when it comes back, and only a few are kept.
@MainActor
final class GlobeSnapshotsTests: XCTestCase {
    private func image() -> NSImage {
        NSImage(size: NSSize(width: 1, height: 1))
    }

    func testAKeptSnapshotComesBack() {
        let snapshots = GlobeSnapshots()
        XCTAssertNil(snapshots.image(for: "900/25/-98"))
        XCTAssertNil(snapshots.latest)
        let globe = image()
        snapshots.store(globe, for: "900/25/-98")
        XCTAssertIdentical(snapshots.image(for: "900/25/-98"), globe)
        XCTAssertNil(snapshots.image(for: "1100/25/-98"))
        XCTAssertIdentical(snapshots.latest, globe)
    }

    func testTheLeastRecentlyUsedGoesFirst() {
        let snapshots = GlobeSnapshots(limit: 2)
        let first = image()
        let second = image()
        snapshots.store(first, for: "a")
        snapshots.store(second, for: "b")
        // Shown again: now the most recent.
        XCTAssertIdentical(snapshots.image(for: "a"), first)
        XCTAssertIdentical(snapshots.latest, first)
        snapshots.store(image(), for: "c")
        XCTAssertNil(snapshots.image(for: "b"))
        XCTAssertIdentical(snapshots.image(for: "a"), first)
    }
}
