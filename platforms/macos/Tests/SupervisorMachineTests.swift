import Foundation
import XCTest

@testable import DeplaneServer

final class SupervisorMachineTests: XCTestCase {
    private let start = Date(timeIntervalSince1970: 1_800_000_000)
    private let crash = ExitInfo(status: 1, signaled: false, lastLine: "boom")

    func testBackoffDoublesUpToAMinute() {
        let backoff = Backoff()
        XCTAssertEqual(backoff.delay(failures: 0), 0)
        XCTAssertEqual((1...8).map { backoff.delay(failures: $0) }, [1, 2, 4, 8, 16, 32, 60, 60])
        XCTAssertEqual(backoff.delay(failures: 1000), 60)
    }

    func testStartsThenRunsWhenHealthy() {
        var machine = SupervisorMachine()
        XCTAssertEqual(machine.start(now: start), .launch)
        XCTAssertEqual(machine.phase, .starting(attempt: 1))
        // A second start while it's starting does nothing.
        XCTAssertEqual(machine.start(now: start), .none)
        machine.becameHealthy(port: 4000)
        XCTAssertEqual(machine.phase, .running(port: 4000))
    }

    func testACrashRestartsWithGrowingWaits() {
        var machine = SupervisorMachine()
        var now = start
        var waits: [TimeInterval] = []
        for _ in 0..<4 {
            _ = machine.start(now: now)
            now += 2
            if case .restart(let after) = machine.exited(crash, now: now) { waits.append(after) }
            now += 100
        }
        XCTAssertEqual(waits, [1, 2, 4, 8])
        XCTAssertTrue(machine.isCrashLooping)
        guard case .waitingToRestart(let at, let attempt, let exit) = machine.phase else {
            return XCTFail("expected a wait, got \(machine.phase)")
        }
        XCTAssertEqual(attempt, 5)
        XCTAssertEqual(exit, crash)
        XCTAssertEqual(at, start + 3 * 102 + 2 + 8)
    }

    func testALongRunResetsTheBackoff() {
        var machine = SupervisorMachine()
        _ = machine.start(now: start)
        _ = machine.exited(crash, now: start + 1)
        _ = machine.start(now: start + 10)
        _ = machine.exited(crash, now: start + 11)
        XCTAssertEqual(machine.failures, 2)
        _ = machine.start(now: start + 20)
        machine.becameHealthy(port: 1)
        // Up for an hour, then a crash: the first in a row again.
        XCTAssertEqual(machine.exited(crash, now: start + 3620), .restart(after: 1))
        XCTAssertEqual(machine.failures, 1)
        XCTAssertFalse(machine.isCrashLooping)
    }

    func testStoppingWaitsForTheExitAndDoesNotRestart() {
        var machine = SupervisorMachine()
        _ = machine.start(now: start)
        machine.becameHealthy(port: 1)
        XCTAssertEqual(machine.stop(), .terminate)
        XCTAssertEqual(machine.phase, .stopping)
        XCTAssertEqual(machine.exited(ExitInfo(status: 0, signaled: false, lastLine: nil), now: start + 5), .none)
        XCTAssertEqual(machine.phase, .stopped)
        // And it starts again when asked (a restart).
        XCTAssertEqual(machine.start(now: start + 6), .launch)
    }

    func testStoppingDuringACrashWaitCancelsTheRestart() {
        var machine = SupervisorMachine()
        _ = machine.start(now: start)
        _ = machine.exited(crash, now: start + 1)
        XCTAssertEqual(machine.stop(), .none)
        XCTAssertEqual(machine.phase, .stopped)
    }

    func testAStartThatNeverAnswersIsKilled() {
        var machine = SupervisorMachine()
        _ = machine.start(now: start)
        XCTAssertEqual(machine.checkStart(now: start + 30), .none)
        XCTAssertEqual(machine.checkStart(now: start + 90), .terminate)
        // Its exit then counts as a crash.
        XCTAssertEqual(machine.exited(crash, now: start + 91), .restart(after: 1))
    }

    func testUnavailableIsNotRetried() {
        var machine = SupervisorMachine()
        machine.unavailable("no backend")
        XCTAssertEqual(machine.start(now: start), .none)
        XCTAssertEqual(machine.phase, .unavailable("no backend"))
    }

    func testHowItEnded() {
        XCTAssertEqual(ExitInfo(status: 15, signaled: true, lastLine: nil).description, "stopped by SIGTERM")
        XCTAssertEqual(ExitInfo(status: 9, signaled: true, lastLine: nil).description, "killed (SIGKILL)")
        XCTAssertEqual(ExitInfo(status: 6, signaled: true, lastLine: nil).description, "killed by signal 6")
    }

    func testMenuLines() {
        let wait = BackendPhase.waitingToRestart(at: start + 8, attempt: 3, lastExit: crash)
        XCTAssertEqual(MenuText.state(wait, now: start), ServerState(text: "Restarting in 8 s", tone: .trouble))
        XCTAssertEqual(MenuText.trouble(wait, crashLooping: false), "Crashed (exit status 1)")
        XCTAssertEqual(MenuText.trouble(wait, crashLooping: true), "Keeps crashing (exit status 1)")
        XCTAssertEqual(MenuText.state(.running(port: 4123), now: start), ServerState(text: "Running", tone: .running))
        XCTAssertNil(MenuText.trouble(.running(port: 4123), crashLooping: false))
        XCTAssertEqual(MenuText.flights(1), "1 flight tracked")
        XCTAssertEqual(MenuText.flights(3), "3 flights tracked")
        let usage = Usage(
            month: "2026-11", spentUsd: 0.42, caps: SpendCaps(monthlyCapUsd: 5), exhausted: false,
            flightData: FlightDataProvider(id: "fake", name: "Made-up flights", madeUp: true))
        XCTAssertEqual(MenuText.spend(usage), "This month: $0.42 of $5.00")
    }
}
