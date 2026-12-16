import CoreLocation
import Foundation
import XCTest

@testable import DeplaneServer

/// The Deplane Server window's Overview: the verdict, the countdown, the
/// cards' figures and strips, the spend's projection, the flight rows and
/// the LATEST lines, and the globe's projection.
final class DashboardTests: XCTestCase {
    /// 2026-11-15T12:00:00Z.
    private let now = Date(timeIntervalSince1970: 1_794_744_000)
    private let crash = ExitInfo(status: 1, signaled: false, lastLine: nil)

    private var utc: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC") ?? .gmt
        return calendar
    }

    private let flightAware = FlightDataProvider(id: "aeroapi", name: "FlightAware", madeUp: false)
    private let madeUp = FlightDataProvider(id: "fake", name: "Made-up flights", madeUp: true)

    /// The server's status; `named` is the provider as the server names it (the real one by default).
    private func status(
        named: FlightDataProvider? = nil, exhausted: Bool = false, phones: Int = 1, info: Bool = true
    ) -> ServerStatus {
        let provider = named ?? flightAware
        return ServerStatus(
            myFlights: .init(flights: []),
            usage: Usage(
                month: "2026-11", spentUsd: exhausted ? 5 : 1.84, caps: SpendCaps(monthlyCapUsd: 5),
                exhausted: exhausted, flightData: provider),
            pairedDevices: (0..<phones).map {
                PairedDevice(
                    keyId: "k\($0)", name: "phone: Dale’s iPhone", createdAt: now, lastUsedAt: now, current: false)
            },
            iroh: IrohStatus(enabled: true, connections: .init(direct: 1, relay: 0)),
            serverInfo: info ? .init(realFlightData: flightAware) : nil)
    }

    private func event(_ kind: String, at: Date? = nil, flight: String? = nil, _ detail: String = "{}")
        -> DashboardData.Event
    {
        DashboardData.Event(
            id: UUID().uuidString, at: at ?? now, kind: kind, flightId: flight, summary: kind, detail: detail)
    }

    private func data(
        latest: [DashboardData.Event] = [], lastCall: [DashboardData.Event] = [], pushes: Int = 0
    ) -> DashboardData {
        DashboardData(
            usage: .init(projectedMonthUsd: 4.1, byDay: []),
            dailyActivity: [
                .init(
                    date: "2026-11-15", polls: 10, pollsRefused: 0, pollsFailed: 0, pushesSent: pushes, pushesFailed: 0,
                    clientEvents: 0, appOpens: 0)
            ],
            latest: latest, lastCall: lastCall, recent: [])
    }

    private func verdict(
        _ phase: BackendPhase = .running(port: 1), status: ServerStatus? = nil, data: DashboardData? = nil,
        seen: Date? = nil, crashLooping: Bool = false
    ) -> Verdict {
        Overview.verdict(
            VerdictInput(
                phase: phase, crashLooping: crashLooping, status: status ?? self.status(), data: data,
                phoneSeen: seen ?? now, now: now))
    }

    // MARK: The verdict

    func testAllNormalSaysWhatsWorkingAndTheLastPoll() {
        let poll = event("poll.finished", at: now - 120, #"{"outcome":"ok"}"#)
        let normal = verdict(data: data(latest: [poll], pushes: 3))
        XCTAssertEqual(normal.tone, .ok)
        XCTAssertEqual(normal.title, "All normal")
        XCTAssertEqual(
            normal.detail,
            "The server, live flight data, pushes and your iPhone are all working. Last poll 2 min ago.")
    }

    func testOnTheFakeProviderItSaysFlightsAreMadeUp() {
        let normal = verdict(status: status(named: madeUp), data: data())
        // The key's provider is named by the server (serverInfo.realFlightData).
        XCTAssertEqual(
            normal.detail,
            "The server and your iPhone are working. Flights are made up (and free) until you add a FlightAware key.")
        // A server that doesn't say: no name written in.
        XCTAssertEqual(
            verdict(status: status(named: madeUp, info: false), data: data()).detail,
            "The server and your iPhone are working. Flights are made up (and free) until you add a key in Settings.")
    }

    func testSaysWhatsWrong() {
        XCTAssertEqual(verdict(.starting(attempt: 1)).title, "Server starting")
        let waiting = BackendPhase.waitingToRestart(at: now + 4, attempt: 2, lastExit: crash)
        XCTAssertEqual(
            verdict(waiting),
            Verdict(
                tone: .broken, title: "Server restarting",
                detail: "It stopped (exit status 1) and starts again in 4 s. The log says why."))
        XCTAssertEqual(verdict(waiting, crashLooping: true).title, "Server keeps crashing")
        XCTAssertEqual(verdict(.unavailable("No backend")).tone, .broken)

        let refused = event("provider.call", #"{"httpStatus":401}"#)
        XCTAssertEqual(verdict(data: data(lastCall: [refused])).title, "FlightAware key refused")
        // The provider's name is the server's, whichever provider it is.
        let other = FlightDataProvider(id: "other", name: "Skyway", madeUp: false)
        XCTAssertEqual(
            verdict(status: status(named: other), data: data(lastCall: [refused])),
            Verdict(
                tone: .broken, title: "Skyway key refused",
                detail: "Skyway turned the key down (401). Check it in Settings: until then flights aren’t polled."))
        // A refused key on the fake provider can't be: it has none.
        XCTAssertEqual(verdict(status: status(named: madeUp), data: data(lastCall: [refused])).title, "All normal")

        XCTAssertEqual(verdict(status: status(exhausted: true)).title, "Monthly cap reached")
        XCTAssertEqual(verdict(status: status(phones: 0)).title, "No iPhone paired")
        XCTAssertEqual(verdict(seen: now - 3.5 * 86_400).title, "iPhone not seen for 3 days")
        XCTAssertEqual(verdict(seen: now - 2 * 86_400).title, "All normal")

        let failed = event("poll.finished", #"{"outcome":"failed","message":"FlightAware didn’t answer."}"#)
        XCTAssertEqual(
            verdict(data: data(latest: [failed])),
            Verdict(tone: .late, title: "Polls failing", detail: "The last poll failed: FlightAware didn’t answer."))
    }

    func testAgo() {
        XCTAssertEqual(Overview.ago(now - 2, now: now), "just now")
        XCTAssertEqual(Overview.ago(now - 40, now: now), "40 s ago")
        XCTAssertEqual(Overview.ago(now - 150, now: now), "2 min ago")
        XCTAssertEqual(Overview.ago(now - 3 * 3_600, now: now), "3 h ago")
        XCTAssertEqual(Overview.ago(now - 86_400, now: now), "1 day ago")
        XCTAssertEqual(Overview.ago(now - 3 * 86_400, now: now), "3 days ago")
    }

    // MARK: The countdown

    func testTheCountdown() {
        XCTAssertEqual(Overview.countdown(to: nil, now: now), "—")
        XCTAssertEqual(Overview.countdown(to: now - 5, now: now), "NOW")
        XCTAssertEqual(Overview.countdown(to: now + 162, now: now), "02:42")
        XCTAssertEqual(Overview.countdown(to: now + 0.2, now: now), "00:01")
        XCTAssertEqual(Overview.countdown(to: now + 3_600, now: now), "1:00:00")
        XCTAssertEqual(Overview.countdown(to: now + 3 * 3_600 + 5 * 60 + 12, now: now), "3:05:12")
        XCTAssertEqual(Overview.countdown(to: now + 2 * 86_400 + 4 * 3_600, now: now), "2D 04H")
    }

    func testTheNextPollIsTheSoonest() {
        let flight = { (at: Date?) in
            TrackedFlight(id: UUID().uuidString, number: "1", airline: .init(iata: "UA", icao: "UAL"), nextPollAt: at)
        }
        XCTAssertEqual(Overview.nextPoll([flight(now + 600), flight(nil), flight(now + 60)]), now + 60)
        XCTAssertNil(Overview.nextPoll([flight(nil)]))
    }

    // MARK: Uptime

    func testUptimeSplitsAtMidnightAndSkipsGaps() {
        var history = UptimeHistory()
        let midnight = Date(timeIntervalSince1970: 1_794_700_800)  // 2026-11-15T00:00:00Z
        history.record(up: true, from: midnight - 30, to: midnight + 30, calendar: utc)
        XCTAssertEqual(history.days["2026-11-14"]?.up, 30)
        XCTAssertEqual(history.days["2026-11-15"]?.up, 30)
        // The Mac asleep for an hour: not counted, up or down.
        history.record(up: false, from: midnight + 30, to: midnight + 3_630, calendar: utc)
        XCTAssertEqual(history.days["2026-11-15"]?.watched, 30)
        history.record(up: false, from: midnight + 30, to: midnight + 90, calendar: utc)
        XCTAssertEqual(history.days["2026-11-15"], UptimeHistory.Day(watched: 90, up: 30))
    }

    func testUptimeShareAndStrip() {
        var history = UptimeHistory()
        history.days["2026-11-15"] = .init(watched: 1_000, up: 1_000)
        history.days["2026-11-14"] = .init(watched: 1_000, up: 950)
        history.days["2026-11-13"] = .init(watched: 1_000, up: 500)
        let share = history.uptime(days: 30, now: now, calendar: utc)
        XCTAssertEqual(share ?? 0, 0.8166, accuracy: 0.001)
        XCTAssertEqual(Overview.percent(share), "81.6%")
        XCTAssertEqual(Overview.percent(0.99996), "99.9%")
        XCTAssertEqual(Overview.percent(1), "100%")
        XCTAssertEqual(Overview.percent(nil), "—")
        XCTAssertNil(UptimeHistory().uptime(days: 30, now: now, calendar: utc))

        let strip = history.strip(days: 4, now: now, calendar: utc)
        XCTAssertEqual(strip.map(\.id), ["2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15"])
        XCTAssertEqual(strip.map(\.tone), [.neutral, .broken, .late, .ok])
    }

    func testUptimeKeepsSixtyDays() {
        var history = UptimeHistory()
        history.days["2026-01-01"] = .init(watched: 1, up: 1)
        history.days["2026-11-15"] = .init(watched: 1, up: 1)
        history.prune(now: now, calendar: utc)
        XCTAssertEqual(Array(history.days.keys), ["2026-11-15"])
    }

    func testThePhoneStripIsTheDaysItWasSeen() {
        let days = Overview.days(3, to: now, calendar: utc)
        let reported = [
            DashboardData.ActivityDay(
                date: "2026-11-13", polls: 0, pollsRefused: 0, pollsFailed: 0, pushesSent: 0, pushesFailed: 0,
                clientEvents: 2, appOpens: 1)
        ]
        let strip = Overview.phoneStrip(dates: days, seen: ["2026-11-15"], reported: reported)
        XCTAssertEqual(strip.map(\.tone), [.ok, .neutral, .ok])
    }

    func testThePollStripScalesToTheBusiestDay() {
        let day = { (date: String, polls: Int, refused: Int, failed: Int) in
            DashboardData.ActivityDay(
                date: date, polls: polls, pollsRefused: refused, pollsFailed: failed, pushesSent: 0, pushesFailed: 0,
                clientEvents: 0, appOpens: 0)
        }
        let strip = Overview.pollStrip([day("a", 0, 0, 0), day("b", 10, 0, 0), day("c", 5, 1, 0), day("d", 4, 0, 1)])
        XCTAssertEqual(strip.map(\.tone), [.neutral, .ok, .late, .broken])
        XCTAssertEqual(strip.map(\.level), [0.2, 1, 0.5, 0.4])
    }

    // MARK: Spend

    func testTheProjectionIsTheBackendsLinearOne() {
        // Half of November (30 days) gone at noon on the 15th: 14.5 days.
        XCTAssertEqual(SpendMath.projected(spent: 1.45, now: now), 3, accuracy: 0.0001)
        // Under an hour into the month: an hour's data at least.
        let start = Date(timeIntervalSince1970: 1_793_491_200)  // 2026-11-01T00:00:00Z
        XCTAssertEqual(SpendMath.projected(spent: 0.01, now: start + 60), 0.01 * 720, accuracy: 0.0001)
    }

    func testTheMonthAddsUpDayByDay() {
        let days = [
            DashboardData.SpendDay(date: "2026-10-31", calls: 1, spentUsd: 9),
            DashboardData.SpendDay(date: "2026-11-01", calls: 1, spentUsd: 0.5),
            DashboardData.SpendDay(date: "2026-11-03", calls: 1, spentUsd: 0.25),
        ]
        let points = SpendMath.cumulative(days, now: now, calendar: utc)
        XCTAssertEqual(points.count, 15)
        XCTAssertEqual(points.prefix(4).map(\.total), [0.5, 0.5, 0.75, 0.75])
        XCTAssertEqual(points.last, SpendMath.Point(day: 15, total: 0.75))
        XCTAssertEqual(SpendMath.daysInMonth(now, calendar: utc), 30)
    }

    func testTheSpendHeadline() {
        XCTAssertEqual(
            SpendMath.headline(spent: 1.84, cap: 5, projected: 4.1, now: now, calendar: utc).text,
            "$1.84 of $5.00 · on track to finish November at $4.10")
        let over = SpendMath.headline(spent: 3, cap: 5, projected: 6.2, now: now, calendar: utc)
        XCTAssertEqual(over.text, "$3.00 of $5.00 · on pace to reach the cap before November ends")
        XCTAssertTrue(over.overCap)
        XCTAssertEqual(
            SpendMath.headline(spent: 5, cap: 5, projected: 10, now: now, calendar: utc).text,
            "$5.00 of $5.00 · the cap is reached")
    }

    // MARK: Flights

    private func flight(
        phase: String = "SCHEDULED", progress: Double? = nil, scheduled: Date? = nil, estimated: Date? = nil
    ) -> TrackedFlight {
        TrackedFlight(
            id: "UAL2012-KEWR-2026-11-15", number: "2012", airline: .init(iata: "UA", icao: "UAL"), nextPollAt: nil,
            origin: .init(iata: "EWR", icao: "KEWR", latitude: 40.69, longitude: -74.17),
            destination: .init(iata: "SFO", icao: "KSFO", latitude: 37.62, longitude: -122.37), phase: phase,
            departure: .init(scheduledOut: scheduled, estimatedOut: estimated, timeZone: "America/New_York"),
            progress: progress)
    }

    func testAFlightsStatusTag() {
        XCTAssertEqual(FlightLine.status(flight(phase: "EN_ROUTE"), now: now).text, "IN THE AIR")
        XCTAssertEqual(FlightLine.status(flight(phase: "EN_ROUTE"), now: now).tone, .air)
        let late = flight(scheduled: now + 3_600, estimated: now + 3_600 + 25 * 60)
        XCTAssertEqual(FlightLine.status(late, now: now).text, "25 MIN LATE")
        XCTAssertEqual(FlightLine.status(flight(scheduled: now + 3_600), now: now).text, "ON TIME")
        // 2026-12-12 14:00 UTC is a Saturday, 9 AM in Newark.
        let later = flight(scheduled: Date(timeIntervalSince1970: 1_797_084_000))
        XCTAssertEqual(FlightLine.status(later, now: now).text, "SAT 12 DEC")
        XCTAssertEqual(FlightLine.status(flight(phase: "CANCELLED"), now: now).tone, .broken)
    }

    func testThePartFlown() {
        XCTAssertEqual(FlightLine.flown(flight(phase: "EN_ROUTE", progress: 0.68)), 0.68)
        XCTAssertEqual(FlightLine.flown(flight(phase: "SCHEDULED", progress: 0.5)), 0)
        XCTAssertEqual(FlightLine.flown(flight(phase: "ARRIVED")), 1)
        XCTAssertEqual(
            FlightLine.featured([flight(phase: "ARRIVED"), flight(phase: "EN_ROUTE", progress: 0.2)])?.phase, "EN_ROUTE"
        )
    }

    func testTheLatestLines() {
        let flights = [flight()]
        let poll = event("poll.finished", flight: "UAL2012-KEWR-2026-11-15", #"{"outcome":"ok","costUsd":0.005}"#)
        XCTAssertEqual(ActivityText.line(poll, flights: flights)?.text, "UA 2012 polled")
        XCTAssertEqual(ActivityText.line(poll, flights: flights)?.trailing, "$0.005")
        let push = event(
            "apns.attempt", flight: "UAL60-KSFO-2026-11-15", #"{"push":"update","result":"sent","durationMs":120}"#)
        XCTAssertEqual(ActivityText.line(push, flights: flights)?.text, "UAL 60: Live Activity updated")
        XCTAssertEqual(ActivityText.line(push, flights: flights)?.trailing, "0.1 s")
        var gate = event("ingest", flight: "UAL60-KSFO-2026-11-15")
        gate = DashboardData.Event(
            id: "g", at: now, kind: "ingest", flightId: gate.flightId,
            summary: "2 field(s) differ (poll), 1 reported: Gate changed from G98 to G94")
        XCTAssertEqual(ActivityText.line(gate, flights: flights)?.text, "UAL 60: Gate changed from G98 to G94")
        let quiet = DashboardData.Event(id: "q", at: now, kind: "ingest", summary: "Unchanged (poll)")
        XCTAssertNil(ActivityText.line(quiet, flights: flights))
        XCTAssertEqual(ActivityText.lines([quiet, poll, push, poll], flights: flights, count: 2).count, 2)
    }

    // MARK: The globe

    func testTheGlobesProjection() {
        let size = CGSize(width: 1_400, height: 900)
        let camera = GlobeCamera(latitude: 25, longitude: -98, distance: 9_000_000, pitch: 40)
        // The centre shows in the middle; NYC up and to the right (measured on the snapshot: 1,007, 283).
        let middle = GlobeMath.point(camera.center, camera: camera, size: size)
        XCTAssertEqual(middle?.x ?? 0, 700, accuracy: 0.5)
        XCTAssertEqual(middle?.y ?? 0, 450, accuracy: 0.5)
        let newYork = GlobeMath.point(
            CLLocationCoordinate2D(latitude: 40.69, longitude: -74.17), camera: camera, size: size)
        XCTAssertEqual(newYork?.x ?? 0, 1_007, accuracy: 6)
        XCTAssertEqual(newYork?.y ?? 0, 283, accuracy: 6)
        // The other side of the Earth is hidden.
        XCTAssertNil(GlobeMath.point(CLLocationCoordinate2D(latitude: -25, longitude: 82), camera: camera, size: size))
    }

    func testTheGreatCircleAndTheFraming() {
        let ewr = CLLocationCoordinate2D(latitude: 40.69, longitude: -74.17)
        let sfo = CLLocationCoordinate2D(latitude: 37.62, longitude: -122.37)
        XCTAssertEqual(GlobeMath.along(ewr, sfo, fraction: 0).latitude, ewr.latitude, accuracy: 1e-6)
        XCTAssertEqual(GlobeMath.along(ewr, sfo, fraction: 1).longitude, sfo.longitude, accuracy: 1e-6)
        let size = CGSize(width: 1_000, height: 1_100)
        let camera = GlobeMath.camera(from: ewr, to: sfo, size: size)
        let middle = GlobeMath.point(GlobeMath.along(ewr, sfo, fraction: 0.5), camera: camera, size: size)
        XCTAssertEqual(middle?.x ?? 0, 800, accuracy: 2)
        // Straight down from 20,000 km the Earth is a circle 0.465 of the image's height across, centred:
        // its limb starts 0.035 of the way down, and the route's middle shows under it.
        let top = GlobeMath.limbTop(camera: camera, size: size)
        XCTAssertEqual(top, 1_100 * (0.5 - 1.868 * tan(asin(6_371.0 / 26_371))), accuracy: 1)
        XCTAssertGreaterThan(middle?.y ?? 0, top + 100)
    }

    // MARK: The query's answer

    func testDecodesTheWindowsHistory() throws {
        let json = """
            { "data": {
              "usage": { "projectedMonthUsd": 4.1, "byDay": [ { "date": "2026-11-15", "calls": 3, "spentUsd": 0.015,
                "purposes": [ { "purpose": "track", "label": "Tracking saved flights", "calls": 3, "spentUsd": 0.015 } ] } ],
                "byFlight": [ { "flightId": "UAL2012-KEWR-2026-11-15", "name": "UA 2012", "calls": 3, "spentUsd": 0.015 } ],
                "refusals": [] },
              "dailyActivity": [ { "date": "2026-11-15", "polls": 3, "pollsRefused": 0, "pollsFailed": 0,
                "pushesSent": 1, "pushesFailed": 0, "clientEvents": 2, "appOpens": 1 } ],
              "latest": [ { "id": "9", "at": "2026-11-15T11:58:00Z", "kind": "poll.finished",
                "flightId": "UAL2012-KEWR-2026-11-15", "deviceId": null, "summary": "Poll ok", "detail": "{\\"outcome\\":\\"ok\\"}" } ],
              "lastCall": [],
              "recent": [ { "id": "9", "at": "2026-11-15T11:58:00Z", "kind": "poll.finished", "flightId": null,
                "deviceId": null, "summary": "Poll ok" } ]
            } }
            """
        let data = try ServerAPI.decode(DashboardData.self, data: Data(json.utf8), status: 200)
        XCTAssertEqual(data.usage.byDay.first?.purposes.first?.label, "Tracking saved flights")
        XCTAssertEqual(data.lastPoll?.string("outcome"), "ok")
        XCTAssertNil(data.recent.first?.detail)
        XCTAssertTrue(DashboardData.query.contains("dailyActivity(days: 30"))
    }
}
