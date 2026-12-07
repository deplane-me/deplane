import Foundation
import XCTest

@testable import DeplaneServer

final class PolicyTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    // MARK: Renewing the code

    func testANewCodeComesAMinuteBeforeExpiry() {
        // A fresh code (10 minutes): renewed after 9.
        XCTAssertEqual(RenewalPolicy.renewAt(expiresAt: now + 600, now: now), now + 540)
    }

    func testANearlyGoneCodeIsRenewedSoonButNotInATightLoop() {
        XCTAssertEqual(RenewalPolicy.renewAt(expiresAt: now + 30, now: now), now + 5)
        // Already expired (a clock that's off): still 5 s, not now.
        XCTAssertEqual(RenewalPolicy.renewAt(expiresAt: now - 100, now: now), now + 5)
    }

    func testTheRenewalAlwaysBeatsTheExpiry() {
        for lifetime in stride(from: 70.0, through: 3600, by: 37) {
            let renewAt = RenewalPolicy.renewAt(expiresAt: now + lifetime, now: now)
            XCTAssertLessThan(renewAt, now + lifetime)
            XCTAssertGreaterThan(renewAt, now)
        }
    }

    func testTheCountdown() {
        XCTAssertEqual(RenewalPolicy.countdown(to: now + 600, now: now), "10:00")
        XCTAssertEqual(RenewalPolicy.countdown(to: now + 65.7, now: now), "1:05")
        XCTAssertEqual(RenewalPolicy.countdown(to: now - 3, now: now), "0:00")
    }

    // MARK: Keeping the Mac awake

    func testAwakeWhileAPollIsDueSoon() {
        XCTAssertEqual(KeepAwakePolicy.holdUntil(nextPolls: [nil, now + 600, now + 120], now: now), now + 120)
        // Overdue counts: it's about to run.
        XCTAssertEqual(KeepAwakePolicy.holdUntil(nextPolls: [now - 10], now: now), now - 10)
    }

    func testAsleepWhenNothingIsDueSoon() {
        XCTAssertNil(KeepAwakePolicy.holdUntil(nextPolls: [], now: now))
        XCTAssertNil(KeepAwakePolicy.holdUntil(nextPolls: [nil, nil], now: now))
        XCTAssertNil(KeepAwakePolicy.holdUntil(nextPolls: [now + 31 * 60, now + 86400], now: now))
        XCTAssertEqual(KeepAwakePolicy.holdUntil(nextPolls: [now + 30 * 60], now: now), now + 30 * 60)
    }

    // MARK: The backend's environment

    func testTheEnvironmentWithoutAKey() {
        let paths = Paths(
            support: URL(filePath: "/Users/x/Library/Application Support/Deplane"),
            logs: URL(filePath: "/Users/x/Library/Logs/Deplane"),
            bundle: URL(filePath: "/Applications/Deplane Server.app/Contents/Resources/backend"))
        let env = BackendEnvironment.make(
            paths: paths, port: 41234, provider: ProviderSettings(),
            inherited: ["HOME": "/Users/x", "DYLD_INSERT_LIBRARIES": "x", "AEROAPI_KEY": "leak"])
        XCTAssertEqual(env["DATABASE"], "pglite")
        XCTAssertEqual(env["PGLITE_DIR"], "/Users/x/Library/Application Support/Deplane/data")
        XCTAssertEqual(env["PORT"], "41234")
        XCTAssertEqual(env["HOST"], "127.0.0.1")
        XCTAssertEqual(env["IROH"], "on")
        XCTAssertEqual(env["PAIRING_BOOTSTRAP"], "off")
        // No web page (the app's own window instead); WEB_ROOT would be refused with it.
        XCTAssertEqual(env["WEB_UI"], "off")
        XCTAssertNil(env["WEB_ROOT"])
        XCTAssertEqual(env["OPEN_ACCESS"], "off")
        XCTAssertEqual(BackendEnvironment.cli(paths: paths, inherited: [:])["WEB_UI"], "off")
        XCTAssertEqual(env["NODE_ENV"], "production")
        XCTAssertEqual(env["FLIGHT_PROVIDER"], "fake")
        XCTAssertEqual(env["AEROAPI_MONTHLY_CAP_USD"], "5")
        XCTAssertEqual(env["AEROAPI_HOURLY_CAP_USD"], "0.5")
        XCTAssertEqual(env["HOME"], "/Users/x")
        XCTAssertNil(env["DYLD_INSERT_LIBRARIES"])
        XCTAssertNil(env["AEROAPI_KEY"])
        XCTAssertNil(BackendEnvironment.cli(paths: paths, inherited: [:])["PORT"])
    }

    func testTheEnvironmentNamesTheServer() {
        let env = BackendEnvironment.make(
            paths: .standard, port: 1, provider: ProviderSettings(), inherited: [:],
            server: ServerIdentity(name: "Dale’s Mac Studio", build: "0.1.0 (202611301200)"))
        XCTAssertEqual(env["PLATFORM"], "macos")
        XCTAssertEqual(env["SERVER_NAME"], "Dale’s Mac Studio")
        XCTAssertEqual(env["IMAGE"], "0.1.0 (202611301200)")
        let unnamed = BackendEnvironment.make(
            paths: .standard, port: 1, provider: ProviderSettings(), inherited: [:],
            server: ServerIdentity(name: nil, build: "1"))
        XCTAssertNil(unnamed["SERVER_NAME"])
        XCTAssertEqual(ServerIdentity.trimmed("  Mac  "), "Mac")
        XCTAssertNil(ServerIdentity.trimmed("   "))
        XCTAssertEqual(ServerIdentity.trimmed(String(repeating: "a", count: 80))?.count, 60)
    }

    func testTheEnvironmentWithAKeyAndCaps() {
        let provider = ProviderSettings(
            flightAwareKey: " abc123 ", monthlyCapUSD: 12, dailyCapUSD: 0, hourlyCapUSD: 0.25)
        let env = BackendEnvironment.make(paths: .standard, port: 1, provider: provider, inherited: [:])
        XCTAssertEqual(env["FLIGHT_PROVIDER"], "aeroapi")
        XCTAssertEqual(env["AEROAPI_KEY"], "abc123")
        XCTAssertEqual(env["AEROAPI_MONTHLY_CAP_USD"], "12")
        XCTAssertEqual(env["AEROAPI_DAILY_CAP_USD"], "0")
        XCTAssertEqual(env["AEROAPI_HOURLY_CAP_USD"], "0.25")
    }

    func testCapsThatWontDo() {
        XCTAssertNil(ProviderSettings().problem)
        XCTAssertNotNil(ProviderSettings(monthlyCapUSD: 0).problem)
        XCTAssertNotNil(ProviderSettings(dailyCapUSD: -1).problem)
        XCTAssertFalse(ProviderSettings(flightAwareKey: "  ").hasKey)
    }

    // MARK: The log

    func testTheLogRotatesBySize() throws {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let sink = LogSink(url: folder.appending(path: "backend.log"), maxBytes: 100, keep: 2)
        for n in 0..<10 {
            sink.write(Data(String(repeating: "\(n)", count: 39).appending("\n").utf8))
        }
        sink.close()
        let names = try FileManager.default.contentsOfDirectory(atPath: folder.path).sorted()
        XCTAssertEqual(names, ["backend.1.log", "backend.2.log", "backend.log"])
        let newest = try String(contentsOf: folder.appending(path: "backend.log"), encoding: .utf8)
        XCTAssertTrue(newest.hasSuffix(String(repeating: "9", count: 39) + "\n"))
        XCTAssertLessThanOrEqual(newest.utf8.count, 100)
    }

    func testTheLastLineIsAJSONLogLinesMessage() {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let sink = LogSink(url: folder.appending(path: "backend.log"))
        sink.write(Data("{\"level\":50,\"msg\":\"/data is in use by process 12\"}\n\n".utf8))
        XCTAssertEqual(sink.lastLine, "/data is in use by process 12")
        sink.write(Data("plain words\n".utf8))
        XCTAssertEqual(sink.lastLine, "plain words")
        sink.close()
    }

    func testAFreePort() throws {
        let port = try XCTUnwrap(Ports.pick())
        XCTAssertGreaterThan(port, 1024)
        XCTAssertEqual(Ports.free(preferred: port), port)
    }
}
