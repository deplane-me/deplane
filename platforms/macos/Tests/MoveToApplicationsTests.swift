import Foundation
import XCTest

@testable import DeplaneServer

/// Where Deplane Server counts as installed (MoveToApplications), so Sparkle can update it.
@MainActor
final class MoveToApplicationsTests: XCTestCase {
    func testApplicationsFoldersCount() {
        XCTAssertTrue(MoveToApplications.isInApplications(URL(filePath: "/Applications/Deplane Server.app")))
        let home = FileManager.default.homeDirectoryForCurrentUser
        XCTAssertTrue(MoveToApplications.isInApplications(home.appending(path: "Applications/Deplane Server.app")))
    }

    func testDownloadsDiskImagesAndTranslocationDoNot() {
        let home = FileManager.default.homeDirectoryForCurrentUser
        XCTAssertFalse(MoveToApplications.isInApplications(home.appending(path: "Downloads/Deplane Server.app")))
        XCTAssertFalse(MoveToApplications.isInApplications(URL(filePath: "/Volumes/Deplane Server/Deplane Server.app")))
        XCTAssertFalse(
            MoveToApplications.isInApplications(
                URL(filePath: "/private/var/folders/xy/T/AppTranslocation/ABC/d/Deplane Server.app")))
        XCTAssertFalse(MoveToApplications.isInApplications(URL(filePath: "/ApplicationsOld/Deplane Server.app")))
    }

    /// An app that isn't translocated is where it says it is.
    func testOriginalLocationOfAPlainPath() {
        let url = URL(filePath: "/Applications/Deplane Server.app")
        XCTAssertEqual(MoveToApplications.originalLocation(of: url), url)
    }
}
