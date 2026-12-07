import Foundation
import XCTest

@testable import DeplaneServer

/// How to get a FlightAware key: the website's guide.json (version 1), read
/// while there's no key; anything else, and Settings shows one line and the
/// website's page. Nothing of the guide's is in the app.
final class KeyGuideTests: XCTestCase {
    /// The shape of https://deplane.me/flightaware/guide.json (made-up words).
    private let guideJSON = #"""
        {
          "version": 1,
          "title": "Get a key",
          "summary": "A few steps.",
          "url": "https://deplane.me/flightaware/",
          "steps": [
            {
              "title": "One",
              "text": "Do this.",
              "image": "https://deplane.me/flightaware/1-account.png",
              "imageAlt": "A form",
              "link": { "label": "Open it", "href": "https://example.com/one" }
            },
            { "title": "Two", "text": "Then this." }
          ],
          "notes": ["A note."]
        }
        """#

    func testTheGuideIsTheWebsitesAndItsPageIsBesideIt() {
        XCTAssertEqual(KeyGuide.guideURL.absoluteString, "https://deplane.me/flightaware/guide.json")
        XCTAssertEqual(KeyGuide.pageURL.absoluteString, "https://deplane.me/flightaware/")
    }

    func testGuideJSONDecodesItsStepsNotesAndPage() throws {
        let guide = try XCTUnwrap(KeyGuide.decode(Data(guideJSON.utf8)))
        XCTAssertEqual(guide.title, "Get a key")
        XCTAssertEqual(guide.steps.map(\.title), ["One", "Two"])
        XCTAssertEqual(guide.notes, ["A note."])
        XCTAssertEqual(guide.pageURL.absoluteString, "https://deplane.me/flightaware/")
        let first = guide.steps[0]
        XCTAssertEqual(first.imageURL?.absoluteString, "https://deplane.me/flightaware/1-account.png")
        XCTAssertEqual(first.shows, "A form")
        XCTAssertEqual(first.linkURL?.absoluteString, "https://example.com/one")
        // A step with no screenshot or link: the dashed box, captioned with its title, and no link.
        let second = guide.steps[1]
        XCTAssertNil(second.imageURL)
        XCTAssertEqual(second.shows, "Two")
        XCTAssertNil(second.linkURL)
    }

    func testAnythingButVersionOneIsNoGuide() {
        let newer = guideJSON.replacingOccurrences(of: #""version": 1"#, with: #""version": 2"#)
        XCTAssertNil(KeyGuide.decode(Data(newer.utf8)))
        XCTAssertNil(KeyGuide.decode(Data("not json".utf8)))
        XCTAssertNil(KeyGuide.decode(Data(#"{"version":1,"title":"","summary":"","url":"","steps":[]}"#.utf8)))
    }

    @MainActor
    func testTheLoaderReadsOnceAndTriesAgainOnlyAfterAFailure() async throws {
        let guide = try XCTUnwrap(KeyGuide.decode(Data(guideJSON.utf8)))
        let answers = Answers([nil, guide, nil])
        let loader = KeyGuideLoader(read: { await answers.next() })
        XCTAssertEqual(loader.state, .loading)
        await loader.load()
        XCTAssertEqual(loader.state, .unavailable)
        await loader.load()
        XCTAssertEqual(loader.state, .loaded(guide))
        await loader.load()
        XCTAssertEqual(loader.state, .loaded(guide))
        let asked = await answers.asked
        XCTAssertEqual(asked, 2)
    }

    func testTheFallbackSaysWhatAKeyIsFor() {
        XCTAssertEqual(
            KeyGuide.fallbackText, "A FlightAware key gives you real flights: about 10 minutes on FlightAware's site.")
    }

    func testTheOverviewLeadsWithTheSetupCardOnlyWithoutAKey() {
        XCTAssertTrue(KeyGuide.needsSetup(ProviderSettings()))
        XCTAssertTrue(KeyGuide.needsSetup(ProviderSettings(flightAwareKey: "  ")))
        XCTAssertFalse(KeyGuide.needsSetup(ProviderSettings(flightAwareKey: "a-key-of-sixteen-chars")))
    }

    func testTheSetupCardSaysWhatTheWebUIsOverviewSays() {
        let fresh = KeyGuide.setupCopy(liveFlights: 0)
        XCTAssertEqual(fresh.title, "Add a FlightAware key for real flights")
        XCTAssertEqual(fresh.text, "Until then, flights are Preview flights: made up, and free.")
        let one = KeyGuide.setupCopy(liveFlights: 1)
        XCTAssertEqual(one.title, "Add a FlightAware key to start real flights again")
        XCTAssertEqual(
            one.text, "Your 1 real flight stopped updating, and picks up where it left off once there\u{2019}s a key.")
        XCTAssertEqual(
            KeyGuide.setupCopy(liveFlights: 2).text,
            "Your 2 real flights stopped updating, and pick up where they left off once there\u{2019}s a key.")
    }

    func testSettingsSaysWhatThePersonalPlanIncludesFreeAndThatTheCapsStopPolling() {
        XCTAssertTrue(KeyGuide.freeUseText.contains("$5 of free use every month"))
        XCTAssertTrue(KeyGuide.freeUseText.contains("spend caps stop polling at the limits you set"))
    }

    func testRemovingTheKeySaysRealFlightsStopForPreviewFlights() {
        XCTAssertTrue(KeyGuide.removeKeyText.contains("real flights stop updating"))
        XCTAssertTrue(KeyGuide.removeKeyText.contains("made-up Preview flights"))
    }
}

/// Answers in turn, counting the asks.
private actor Answers {
    private var answers: [KeyGuideDocument?]
    private(set) var asked = 0

    init(_ answers: [KeyGuideDocument?]) { self.answers = answers }

    func next() -> KeyGuideDocument? {
        asked += 1
        return answers.isEmpty ? nil : answers.removeFirst()
    }
}
