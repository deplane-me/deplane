import AppKit
import Foundation
import XCTest

@testable import DeplaneServer

/// The menu's header, info block and copy text, and the status window's words.
final class MenuTextTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private let crash = ExitInfo(status: 1, signaled: false, lastLine: nil)

    private func phone(_ name: String, id: String = UUID().uuidString) -> PairedDevice {
        PairedDevice(keyId: id, name: name, createdAt: now, lastUsedAt: nil, current: false)
    }

    private func status(
        flights: Int = 0, phones: [PairedDevice] = [], iroh: IrohStatus? = nil, spent: Double = 0.42
    ) -> ServerStatus {
        let flight = { (index: Int) in
            TrackedFlight(
                id: "f\(index)", number: "\(index)", airline: .init(iata: "UA", icao: "UAL"), nextPollAt: nil)
        }
        return ServerStatus(
            myFlights: .init(flights: (0..<flights).map(flight)),
            usage: Usage(
                month: "2026-11", spentUsd: spent, caps: SpendCaps(monthlyCapUsd: 5), exhausted: spent >= 5,
                flightData: FlightDataProvider(id: "fake", name: "Made-up flights", madeUp: true)),
            pairedDevices: phones,
            iroh: iroh ?? IrohStatus(enabled: true, connections: .init(direct: 1, relay: 0)))
    }

    // MARK: The header

    func testTheHeadersState() {
        XCTAssertEqual(MenuText.state(.idle, now: now), ServerState(text: "Starting…", tone: .busy))
        XCTAssertEqual(MenuText.state(.starting(attempt: 2), now: now), ServerState(text: "Starting…", tone: .busy))
        XCTAssertEqual(MenuText.state(.running(port: 1), now: now), ServerState(text: "Running", tone: .running))
        XCTAssertEqual(
            MenuText.state(.waitingToRestart(at: now + 3.2, attempt: 2, lastExit: crash), now: now),
            ServerState(text: "Restarting in 4 s", tone: .trouble))
        XCTAssertEqual(MenuText.state(.stopping, now: now), ServerState(text: "Stopping…", tone: .busy))
        XCTAssertEqual(MenuText.state(.stopped, now: now), ServerState(text: "Stopped", tone: .stopped))
        XCTAssertEqual(MenuText.state(.unavailable("no backend"), now: now).tone, .trouble)
        XCTAssertEqual(MenuText.trouble(.unavailable("no backend"), crashLooping: false), "no backend")
    }

    func testTheUptime() {
        XCTAssertEqual(MenuText.uptime(since: now - 45, now: now), "45 s")
        XCTAssertEqual(MenuText.uptime(since: now - 12 * 60 - 5, now: now), "12 min")
        XCTAssertEqual(MenuText.uptime(since: now - 3 * 3600, now: now), "3 h")
        XCTAssertEqual(MenuText.uptime(since: now - (3 * 3600 + 5 * 60), now: now), "3 h 5 min")
        XCTAssertEqual(MenuText.uptime(since: now - (2 * 86400 + 4 * 3600 + 59), now: now), "2 d 4 h")
        XCTAssertEqual(MenuText.uptime(since: now + 5, now: now), "0 s")
    }

    // MARK: The info block

    func testTheInfoRows() {
        let rows = MenuText.infoRows(
            status: status(flights: 2, phones: [phone("phone: Dale’s iPhone")]), version: "0.1.0 (7)")
        XCTAssertEqual(rows.map(\.label), ["Flights", "This month", "Phones", "Pairing", "Version"])
        XCTAssertEqual(rows.map(\.value), ["2 tracked", "$0.42 of $5.00", "Dale’s iPhone", "1 direct", "0.1.0 (7)"])
    }

    func testTheInfoRowsWithoutAStatus() {
        let rows = MenuText.infoRows(status: nil, version: "0.1.0 (7)")
        XCTAssertEqual(rows.map(\.value), ["—", "—", "—", "—", "0.1.0 (7)"])
    }

    func testTheInfoRowsValues() {
        XCTAssertEqual(MenuText.tracked(0), "None tracked")
        XCTAssertEqual(MenuText.tracked(1), "1 tracked")
        XCTAssertEqual(MenuText.spent(status(spent: 5).usage), "$5.00 of $5.00, cap reached")
        XCTAssertEqual(MenuText.phoneNames([]), "None paired")
        XCTAssertEqual(MenuText.phoneNames([phone("phone: A"), phone("B")]), "A, B")
        XCTAssertEqual(MenuText.phoneNames([phone("A"), phone("B"), phone("C")]), "3 paired")
        let on = { (direct: Int, relay: Int) in
            IrohStatus(enabled: true, connections: .init(direct: direct, relay: relay))
        }
        XCTAssertEqual(IrohPath.brief(nil), "Off")
        XCTAssertEqual(IrohPath.brief(IrohStatus(enabled: false, connections: .init(direct: 0, relay: 0))), "Off")
        XCTAssertEqual(IrohPath.brief(on(0, 0)), "None connected")
        XCTAssertEqual(IrohPath.brief(on(0, 2)), "2 relay")
        XCTAssertEqual(IrohPath.brief(on(1, 1)), "1 direct, 1 relay")
    }

    // MARK: The copy button

    func testTheSummary() {
        let iroh = IrohStatus(enabled: true, connections: .init(direct: 0, relay: 0), endpointId: "abc123")
        XCTAssertEqual(
            MenuText.summary(version: "0.1.0 (7)", phase: .running(port: 4123), iroh: iroh, now: now),
            "Deplane Server 0.1.0 (7)\nServer: running on 127.0.0.1:4123\nPairing ID: abc123")
        XCTAssertEqual(
            MenuText.summary(version: "0.1.0 (7)", phase: .stopped, iroh: nil, now: now),
            "Deplane Server 0.1.0 (7)\nServer: stopped\nPairing ID: unknown")
        let off = IrohStatus(enabled: false, connections: .init(direct: 0, relay: 0))
        XCTAssertEqual(
            MenuText.summary(version: "1", phase: .starting(attempt: 1), iroh: off, now: now),
            "Deplane Server 1\nServer: starting…\nPairing ID: off")
    }

    func testTheShortID() {
        XCTAssertEqual(MenuText.shortID("0123456789abcdef0123456789abcdef"), "01234567…cdef")
        XCTAssertEqual(MenuText.shortID("short"), "short")
    }

    // MARK: The status window

    func testTheNextPoll() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/New_York") ?? .gmt
        let locale = Locale(identifier: "en_US")
        // 1_800_000_000 is Fri 15 Jan 2027, 03:00 in New York.
        XCTAssertEqual(MenuText.nextPoll(nil, now: now, calendar: calendar, locale: locale), "Not polling")
        XCTAssertEqual(MenuText.nextPoll(now - 1, now: now, calendar: calendar, locale: locale), "Polls now")
        XCTAssertEqual(
            MenuText.nextPoll(now + 9 * 3600, now: now, calendar: calendar, locale: locale), "Polls at 12:00 PM")
        XCTAssertEqual(
            MenuText.nextPoll(now + 24 * 3600 + 5 * 60, now: now, calendar: calendar, locale: locale),
            "Polls Sat 3:05 AM")
    }

    func testAFlightsTitleAndPhase() {
        let bare = TrackedFlight(id: "x", number: "2109", airline: .init(iata: nil, icao: "UAL"), nextPollAt: nil)
        XCTAssertEqual(MenuText.flightTitle(bare), "UAL 2109")
        XCTAssertNil(MenuText.phase(nil))
        XCTAssertEqual(MenuText.phase("SCHEDULED"), "Scheduled")
        XCTAssertEqual(
            MenuText.awake(flight: "UA 2109", at: now - 1, now: now), "Keeping the Mac awake: UA 2109 polls now")
    }

    // MARK: The menu bar icon

    func testTheIconFollowsThePhase() {
        XCTAssertEqual(MenuBarGlyph.look(for: .running(port: 1)), .running)
        XCTAssertEqual(MenuBarGlyph.look(for: .starting(attempt: 1)), .idle)
        XCTAssertEqual(MenuBarGlyph.look(for: .stopped), .idle)
        XCTAssertEqual(MenuBarGlyph.look(for: .waitingToRestart(at: now, attempt: 2, lastExit: crash)), .trouble)
        XCTAssertEqual(MenuBarGlyph.look(for: .unavailable("x")), .trouble)
        let image = MenuBarGlyph.image(.running)
        XCTAssertTrue(image.isTemplate)
        XCTAssertEqual(image.size, NSSize(width: 18, height: 18))
    }
}
