import Foundation
import XCTest

@testable import DeplaneServer

/// GET /api/events as the app reads it (App/Models/ServerEvents.swift): the
/// bytes into lines, the lines into events, and the waits between tries.
final class ServerEventsTests: XCTestCase {
    /// Every event a stream's text makes, fed a byte at a time as it comes.
    private func events(_ text: String, parser: inout SSEParser) -> [SSEEvent] {
        var lines = SSELineSplitter()
        var events: [SSEEvent] = []
        for byte in Array(text.utf8) {
            guard let line = lines.feed(byte) else { continue }
            if let event = parser.feed(line: line) { events.append(event) }
        }
        return events
    }

    private func events(_ text: String) -> [SSEEvent] {
        var parser = SSEParser()
        return events(text, parser: &parser)
    }

    func testTheServersStream() {
        var parser = SSEParser()
        let stream = """
            retry: 2000
            : connected

            event: changed
            data: {"topics":["audit","flights"]}

            : heartbeat


            """
        XCTAssertEqual(
            events(stream, parser: &parser),
            [SSEEvent(name: "changed", data: #"{"topics":["audit","flights"]}"#)])
        XCTAssertEqual(parser.retry, .milliseconds(2000))
        XCTAssertEqual(parser.comments, 2)
    }

    func testDataLinesJoinWithNewlines() {
        XCTAssertEqual(
            events("data: one\ndata:two\ndata\ndata:  three\n\n"),
            [SSEEvent(data: "one\ntwo\n\n three")])
    }

    func testAnEventIsSentOnlyByAnEmptyLine() {
        XCTAssertEqual(events("event: changed\ndata: x\n"), [])
        // An event with no data is none, and its name doesn't carry over.
        XCTAssertEqual(events("event: changed\n\ndata: x\n\n"), [SSEEvent(data: "x")])
    }

    func testCommentsAndUnknownFieldsAreIgnored() {
        XCTAssertEqual(events(": hi\nfoo: bar\ndata: x\n: there\n\n"), [SSEEvent(data: "x")])
    }

    func testIdAndABadRetry() {
        var parser = SSEParser()
        XCTAssertEqual(events("id: 7\nretry: soon\ndata: x\n\n", parser: &parser), [SSEEvent(data: "x", id: "7")])
        XCTAssertNil(parser.retry)
    }

    func testLinesEndInCRLFOrCRAlone() {
        XCTAssertEqual(
            events("event: changed\r\ndata: a\r\n\r\nevent: changed\rdata: b\r\r"),
            [SSEEvent(name: "changed", data: "a"), SSEEvent(name: "changed", data: "b")])
    }

    func testUTF8SplitAcrossBytes() {
        XCTAssertEqual(events("data: Dale’s iPhone\n\n"), [SSEEvent(data: "Dale’s iPhone")])
    }

    func testTheWaitDoublesToACapAndResetsOnConnecting() {
        var backoff = ReconnectBackoff()
        backoff.base = .seconds(2)
        XCTAssertEqual(
            (0..<7).map { _ in backoff.failed() },
            [.seconds(2), .seconds(4), .seconds(8), .seconds(16), .seconds(30), .seconds(30), .seconds(30)])
        XCTAssertEqual(backoff.failures, 7)
        backoff.connected()
        XCTAssertEqual(backoff.failures, 0)
        XCTAssertEqual(backoff.failed(), .seconds(2))
    }

    func testTheDefaultWaitIsASecond() {
        var backoff = ReconnectBackoff()
        XCTAssertEqual(backoff.failed(), .seconds(1))
        XCTAssertEqual(backoff.failed(), .seconds(2))
    }
}
