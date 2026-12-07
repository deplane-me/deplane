import AppKit
import XCTest

@testable import DeplaneServer

/// About Deplane Server's commit and credits (AboutInfo).
final class AboutInfoTests: XCTestCase {
    private let sha = "81a4937c0ffee1234567890abcdef1234567890a"

    func testTheCommitIsDeplaneCommitWhenItIsOne() {
        XCTAssertEqual(AboutInfo.commit(in: ["DeplaneCommit": sha]), sha)
        XCTAssertEqual(AboutInfo.commit(in: ["DeplaneCommit": "81A4937"]), "81a4937")
    }

    func testNoCommitWithoutOneOrWithSomethingElse() {
        XCTAssertNil(AboutInfo.commit(in: [:]))
        XCTAssertNil(AboutInfo.commit(in: ["DeplaneCommit": ""]))
        XCTAssertNil(AboutInfo.commit(in: ["DeplaneCommit": "$(DEPLANE_COMMIT)"]))
        XCTAssertNil(AboutInfo.commit(in: ["DeplaneCommit": "abc"]))
        XCTAssertNil(AboutInfo.commit(in: ["DeplaneCommit": "not-a-sha-at-all"]))
    }

    func testTheCreditsLinkTheCommit() throws {
        let credits = AboutInfo.credits(commit: sha)
        XCTAssertTrue(credits.string.hasPrefix("Commit 81a4937\n"))
        let at = (credits.string as NSString).range(of: "81a4937").location
        let link = try XCTUnwrap(credits.attribute(.link, at: at, effectiveRange: nil) as? URL)
        XCTAssertEqual(link.absoluteString, "https://github.com/deplane-me/deplane/commit/\(sha)")
        XCTAssertTrue(credits.string.contains("Updates install by themselves."))
    }

    func testTheCreditsWithoutACommitSayOnlyHowUpdatesCome() {
        let credits = AboutInfo.credits(commit: nil)
        XCTAssertFalse(credits.string.contains("Commit"))
        XCTAssertTrue(credits.string.hasPrefix("Updates install by themselves."))
    }
}
