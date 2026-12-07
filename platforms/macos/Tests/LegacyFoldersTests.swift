import Foundation
import XCTest

@testable import DeplaneServer

/// Flights Server's folders, moved once to Deplane Server's (LegacyFolders).
final class LegacyFoldersTests: XCTestCase {
    private var home = URL(filePath: "/")

    override func setUpWithError() throws {
        home = FileManager.default.temporaryDirectory.appending(path: "legacy-folders-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: home, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try FileManager.default.removeItem(at: home)
    }

    private var paths: Paths {
        Paths(
            support: home.appending(path: "Library/Application Support/Deplane", directoryHint: .isDirectory),
            logs: home.appending(path: "Library/Logs/Deplane", directoryHint: .isDirectory),
            bundle: URL(filePath: "/App/backend"))
    }

    private func write(_ path: String, _ text: String) throws {
        let url = home.appending(path: path)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(text.utf8).write(to: url)
    }

    private func read(_ url: URL) throws -> String {
        String(decoding: try Data(contentsOf: url), as: UTF8.self)
    }

    func testTheOldDataAndLogsMoveToTheNewNames() throws {
        try write("Library/Application Support/Flights/data/PG_VERSION", "17")
        try write("Library/Logs/Flights/backend.log", "started")

        let moved = LegacyFolders.move(LegacyFolders.pairs(home: home, to: paths))

        XCTAssertEqual(moved, [paths.support, paths.logs])
        XCTAssertEqual(try read(paths.data.appending(path: "PG_VERSION")), "17")
        XCTAssertEqual(try read(paths.backendLog), "started")
        XCTAssertFalse(FileManager.default.fileExists(atPath: home.appending(path: "Library/Logs/Flights").path))
    }

    func testANewFolderAlreadyThereIsLeftAlone() throws {
        try write("Library/Application Support/Flights/data/PG_VERSION", "old")
        try write("Library/Application Support/Deplane/data/PG_VERSION", "new")

        XCTAssertEqual(LegacyFolders.move(LegacyFolders.pairs(home: home, to: paths)), [])
        XCTAssertEqual(try read(paths.data.appending(path: "PG_VERSION")), "new")
    }

    func testNothingToMoveMovesNothing() {
        XCTAssertEqual(LegacyFolders.move(LegacyFolders.pairs(home: home, to: paths)), [])
    }
}
