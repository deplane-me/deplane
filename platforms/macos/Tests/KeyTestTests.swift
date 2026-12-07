import Foundation
import XCTest

@testable import DeplaneServer

/// Settings' Test Key: the server's answer, decoded, as a tag and a footer.
final class KeyTestTests: XCTestCase {
    private func answer(_ json: String) throws -> KeyTestResult {
        let body = Data(#"{"data":{"testFlightAwareKey":\#(json)}}"#.utf8)
        struct Answer: Decodable { let testFlightAwareKey: KeyTestResult }
        return try ServerAPI.decode(Answer.self, data: body, status: 200).testFlightAwareKey
    }

    func testAKeyThatWorksIsGreenWithTheMonthsUsage() throws {
        let result = try answer(
            #"{"ok":true,"outcome":"ACCEPTED","httpStatus":200,"message":"FlightAware accepted the key.","monthCalls":42,"monthCostUsd":0.215}"#
        )
        XCTAssertEqual(result.tag.text, "Key works")
        XCTAssertEqual(result.tag.tone, .ok)
        XCTAssertTrue(result.detail.hasPrefix("FlightAware accepted the key. This month FlightAware counts 42 calls"))
        XCTAssertTrue(result.detail.contains("0.215"))
    }

    func testARefusedKeyIsRedWithItsStatus() throws {
        let result = try answer(
            #"{"ok":false,"outcome":"REFUSED","httpStatus":401,"message":"FlightAware refused the key (401).","monthCalls":null,"monthCostUsd":null}"#
        )
        XCTAssertEqual(result.tag.text, "Refused (401)")
        XCTAssertEqual(result.tag.tone, .broken)
        XCTAssertEqual(result.detail, "FlightAware refused the key (401).")
    }

    func testNoAnswerIsAmber() throws {
        let result = try answer(
            #"{"ok":false,"outcome":"UNREACHABLE","httpStatus":null,"message":"Couldn’t reach FlightAware: fetch failed","monthCalls":null,"monthCostUsd":null}"#
        )
        XCTAssertEqual(result.tag.text, "Couldn't reach FlightAware")
        XCTAssertEqual(result.tag.tone, .late)
        let busy = try answer(
            #"{"ok":false,"outcome":"UNREACHABLE","httpStatus":503,"message":"Couldn’t reach FlightAware: it answered 503.","monthCalls":null,"monthCostUsd":null}"#
        )
        XCTAssertEqual(busy.tag.text, "FlightAware answered 503")
        XCTAssertEqual(busy.tag.tone, .late)
    }
}
