import AppKit
import Foundation
import SwiftUI
import XCTest

@testable import DeplaneServer

/// The design system's logic (App/Design): tones, tag text, the board's
/// times and values, a cap's share, and what VoiceOver hears for a strip
/// and a route.
final class DesignTests: XCTestCase {
    func testTheServerStateMapsToABoardTone() {
        XCTAssertEqual(StatusTone.running.tone, .ok)
        XCTAssertEqual(StatusTone.busy.tone, .late)
        XCTAssertEqual(StatusTone.trouble.tone, .broken)
        XCTAssertEqual(StatusTone.stopped.tone, .neutral)
        // The menu's dot for a crash is the board's red.
        XCTAssertEqual(MenuText.state(.unavailable("no backend"), now: .now).tone.tone, .broken)
    }

    func testEveryToneHasItsOwnName() {
        let names = Tone.allCases.map(\.name)
        XCTAssertEqual(Set(names).count, Tone.allCases.count)
        XCTAssertEqual(Tone.air.name, "in the air")
    }

    func testTagsAreCapsWithSpaces() {
        XCTAssertEqual(BoardText.tag("monthly_cap"), "MONTHLY CAP")
        XCTAssertEqual(BoardText.tag("Monthly cap"), "MONTHLY CAP")
        XCTAssertEqual(BoardText.tag("  in   the air "), "IN THE AIR")
        XCTAssertEqual(BoardText.tag("25 min late"), "25 MIN LATE")
        XCTAssertEqual(BoardText.tag(""), "")
    }

    func testBoardTimesAreTwelveHourWithoutAMPM() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC") ?? .gmt
        let midnight = Date(timeIntervalSince1970: 1_794_700_800)  // 2026-11-15T00:00Z
        XCTAssertEqual(BoardText.time(midnight, calendar: calendar), "12:00")
        XCTAssertEqual(BoardText.time(midnight + 7 * 3_600 + 51 * 60, calendar: calendar), "7:51")
        XCTAssertEqual(BoardText.time(midnight + 12 * 3_600 + 5 * 60, calendar: calendar), "12:05")
        XCTAssertEqual(BoardText.time(midnight + 19 * 3_600 + 9 * 60, calendar: calendar), "7:09")
    }

    func testABlankValueIsTheBoardsDash() {
        XCTAssertEqual(BoardText.value(nil), "—")
        XCTAssertEqual(BoardText.value("  "), "—")
        XCTAssertEqual(BoardText.value("UA 60"), "UA 60")
    }

    func testACapsShareAndTone() {
        XCTAssertEqual(BoardText.capShare(spent: 1, cap: 0).tone, .neutral)
        XCTAssertEqual(BoardText.capShare(spent: 1, cap: 0).share, 0)
        XCTAssertEqual(BoardText.capShare(spent: 1, cap: 5).tone, .ok)
        XCTAssertEqual(BoardText.capShare(spent: 1, cap: 5).share, 0.2, accuracy: 0.0001)
        XCTAssertEqual(BoardText.capShare(spent: 4, cap: 5).tone, .late)
        XCTAssertEqual(BoardText.capShare(spent: 5, cap: 5).tone, .broken)
        XCTAssertEqual(BoardText.capShare(spent: 9, cap: 5).share, 1)
    }

    func testAStripSaysWhatItShows() {
        let days = [
            StripDay(id: "a", tone: .ok), StripDay(id: "b", tone: .ok), StripDay(id: "c", tone: .late),
            StripDay(id: "d", tone: .neutral),
        ]
        XCTAssertEqual(DayStrip.summary(days), "Of 4 days: 2 fine, 1 needs a look")
        XCTAssertEqual(DayStrip.summary([StripDay(id: "a", tone: .neutral)]), "No data yet")
    }

    func testARouteSaysHowMuchIsFlown() {
        XCTAssertEqual(RouteLine.description(origin: "EWR", destination: "SFO", flown: 0), "EWR to SFO")
        XCTAssertEqual(RouteLine.description(origin: "EWR", destination: "SFO", flown: 0.424), "EWR to SFO, 42% flown")
        XCTAssertEqual(RouteLine.description(origin: "EWR", destination: "SFO", flown: 1), "EWR to SFO, flown")
    }

    func testTheAppearanceSettingIsDarkUntilChanged() {
        XCTAssertEqual(AppearanceSetting(stored: nil), .dark)
        XCTAssertEqual(AppearanceSetting(stored: "sepia"), .dark)
        XCTAssertEqual(AppearanceSetting(stored: "light"), .light)
        XCTAssertEqual(AppearanceSetting(stored: "system"), .system)
        let defaults = UserDefaults(suiteName: "DesignTests.appearance") ?? .standard
        defaults.removeObject(forKey: AppearanceSetting.key)
        XCTAssertEqual(AppearanceSetting.current(in: defaults), .dark)
        defaults.set("light", forKey: AppearanceSetting.key)
        XCTAssertEqual(AppearanceSetting.current(in: defaults), .light)
        defaults.removeObject(forKey: AppearanceSetting.key)
    }

    func testTheAppearanceSettingMapsOntoTheWindowAndSwiftUI() {
        XCTAssertNil(AppearanceSetting.system.colorScheme)
        XCTAssertNil(AppearanceSetting.system.appearanceName)
        XCTAssertNil(AppearanceSetting.system.appearance)
        XCTAssertEqual(AppearanceSetting.light.colorScheme, .light)
        XCTAssertEqual(AppearanceSetting.light.appearanceName, .aqua)
        XCTAssertEqual(AppearanceSetting.light.appearance?.name, .aqua)
        XCTAssertEqual(AppearanceSetting.dark.colorScheme, .dark)
        XCTAssertEqual(AppearanceSetting.dark.appearanceName, .darkAqua)
        XCTAssertEqual(AppearanceSetting.dark.appearance?.name, .darkAqua)
        XCTAssertEqual(AppearanceSetting.allCases.map(\.title), ["System", "Light", "Dark"])
    }
}
