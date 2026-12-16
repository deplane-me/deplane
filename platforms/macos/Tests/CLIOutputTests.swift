import Foundation
import XCTest

@testable import DeplaneServer

/// The shapes `cli pair --json` and `cli pairing status --json` print
/// (backend/src/pairing/output.ts), and GraphQL's answers.
final class CLIOutputTests: XCTestCase {
    func testAPairingCode() throws {
        let stdout = Data(
            """
            {"id":"6f1c","code":"K7QM-3XPD-9T4B","link":"deplane://pair?code=K7QM-3XPD-9T4B&ticket=endpointabc","ticket":"endpointabc","url":null,"expiresAt":"2026-11-29T17:10:00Z"}

            """.utf8)
        let pairing = try CLIOutput.decode(CreatedPairing.self, from: stdout)
        XCTAssertEqual(pairing.id, "6f1c")
        XCTAssertEqual(pairing.code, "K7QM-3XPD-9T4B")
        XCTAssertEqual(pairing.ticket, "endpointabc")
        XCTAssertNil(pairing.url)
        XCTAssertEqual(pairing.expiresAt, Date(timeIntervalSince1970: 1_795_972_200))
    }

    func testAStatusWaitingAndRedeemed() throws {
        let waiting = try CLIOutput.decode(
            PairingStatus.self,
            from: Data(#"{"id":"a","expiresAt":"2026-11-29T17:10:00Z","redeemedAt":null,"deviceName":null}"#.utf8))
        XCTAssertNil(waiting.redeemedAt)
        let redeemed = try CLIOutput.decode(
            PairingStatus.self,
            from: Data(
                #"{"id":"a","expiresAt":"2026-11-29T17:10:00Z","redeemedAt":"2026-11-29T17:01:02.345Z","deviceName":"Dale’s iPhone"}"#
                    .utf8))
        XCTAssertEqual(redeemed.deviceName, "Dale’s iPhone")
        XCTAssertNotNil(redeemed.redeemedAt)
    }

    func testOnlyTheLastLineCounts() throws {
        // Anything a library printed before the answer is ignored.
        let stdout = Data(
            "a notice\n{\"id\":\"a\",\"expiresAt\":\"2026-11-29T17:10:00Z\",\"redeemedAt\":null,\"deviceName\":null}\n"
                .utf8)
        XCTAssertEqual(try CLIOutput.decode(PairingStatus.self, from: stdout).id, "a")
    }

    func testAFailureIsThrownWithItsSentence() {
        let stdout = Data(#"{"error":"NOT_FOUND","message":"There's no pairing code with the id x."}"#.utf8)
        XCTAssertThrowsError(try CLIOutput.decode(PairingStatus.self, from: stdout)) { error in
            XCTAssertEqual(
                error as? CLIFailure, CLIFailure(error: "NOT_FOUND", message: "There's no pairing code with the id x."))
        }
        XCTAssertThrowsError(try CLIOutput.decode(PairingStatus.self, from: Data())) { error in
            XCTAssertEqual((error as? CLIFailure)?.error, "NO_OUTPUT")
        }
        XCTAssertThrowsError(try CLIOutput.decode(PairingStatus.self, from: Data("{\"id\":1}".utf8))) { error in
            XCTAssertEqual((error as? CLIFailure)?.error, "BAD_OUTPUT")
        }
    }

    func testTheAppsKey() throws {
        XCTAssertEqual(try CLIOutput.apiKey(from: Data("sk_abc123\n".utf8)), "sk_abc123")
        XCTAssertThrowsError(try CLIOutput.apiKey(from: Data("Usage: cli api-keys …\n".utf8)))
    }

    func testTheStatusQueryAnswer() throws {
        let body = Data(
            """
            {"data":{"myFlights":{"flights":[{"id":"UAL60-KSFO-2026-11-29","number":"60","airline":{"iata":"UA","icao":"UAL"},"nextPollAt":"2026-11-29T17:05:00.000Z",
            "origin":{"iata":"SFO","icao":"KSFO"},"destination":{"iata":null,"icao":"EGLL"},"phase":"EN_ROUTE",
            "departure":{"scheduledOut":"2026-11-29T16:00:00.000Z","estimatedOut":null}}]},
            "usage":{"month":"2026-11","spentUsd":0.42,"caps":{"monthlyCapUsd":5,"dailyCapUsd":2,"hourlyCapUsd":0},
            "exhausted":false,"daySpentUsd":0.2,"hourSpentUsd":0.05,"flightData":{"id":"aeroapi","name":"FlightAware","madeUp":false}},
            "serverInfo":{"realFlightData":{"id":"aeroapi","name":"FlightAware","madeUp":false}},
            "pairedDevices":[{"keyId":"k1","name":"mac-app","createdAt":"2026-11-29T16:00:00.000Z","lastUsedAt":null,"current":true},
            {"keyId":"k0","name":"mac-app","createdAt":"2026-11-28T16:00:00.000Z","lastUsedAt":null,"current":false},
            {"keyId":"k2","name":"phone: Dale’s iPhone","createdAt":"2026-11-29T16:01:00.000Z","lastUsedAt":"2026-11-29T16:02:00.000Z","current":false}],
            "iroh":{"enabled":true,"endpointId":"0123456789abcdef0123","connections":{"direct":1,"relay":0}}}}
            """.utf8)
        let status = try ServerAPI.decode(ServerStatus.self, data: body, status: 200)
        XCTAssertEqual(status.flights.map(\.name), ["UA 60"])
        XCTAssertEqual(status.flights.map(MenuText.flightTitle), ["UA 60 · SFO → EGLL"])
        XCTAssertEqual(MenuText.phase(status.flights[0].phase), "En route")
        XCTAssertEqual(status.usage.flightData.id, "aeroapi")
        XCTAssertEqual(status.usage.providerName, "FlightAware")
        XCTAssertFalse(status.usage.madeUp)
        XCTAssertEqual(status.keyProviderName, "FlightAware")
        XCTAssertEqual(MenuText.spent(status.usage.daySpentUsd, cap: status.usage.caps.dailyCapUsd), "$0.20 of $2.00")
        XCTAssertEqual(
            MenuText.spent(status.usage.hourSpentUsd, cap: status.usage.caps.hourlyCapUsd), "$0.05 (no cap)")
        XCTAssertEqual(status.iroh.endpointId, "0123456789abcdef0123")
        XCTAssertEqual(status.phones.map(\.keyId), ["k2"])
        XCTAssertEqual(PairedPhones.displayName(status.phones[0]), "Dale’s iPhone")
        XCTAssertEqual(PairedPhones.staleAppKeys(status.pairedDevices).map(\.keyId), ["k0"])
        XCTAssertEqual(MenuText.phones(status.phones), "Paired: Dale’s iPhone")
        XCTAssertEqual(IrohPath.describe(status.iroh), "Paired · direct")
        XCTAssertEqual(IrohPath.short(status.iroh), "direct")
    }

    func testGraphQLErrors() {
        XCTAssertThrowsError(try ServerAPI.decode(ServerStatus.self, data: Data(), status: 401)) { error in
            XCTAssertEqual(error as? ServerAPIError, .unauthenticated)
        }
        let refused = Data(#"{"errors":[{"message":"no","extensions":{"code":"UNAUTHENTICATED"}}]}"#.utf8)
        XCTAssertThrowsError(try ServerAPI.decode(ServerStatus.self, data: refused, status: 200)) { error in
            XCTAssertEqual(error as? ServerAPIError, .unauthenticated)
        }
        let other = Data(#"{"errors":[{"message":"Something broke"}],"data":null}"#.utf8)
        XCTAssertThrowsError(try ServerAPI.decode(ServerStatus.self, data: other, status: 200)) { error in
            XCTAssertEqual(error as? ServerAPIError, .graphql("Something broke"))
        }
    }

    func testNoPhoneYetIsOnlyTheAppsOwnKeys() {
        let app = PairedDevice(keyId: "a", name: "mac-app", createdAt: .now, lastUsedAt: nil, current: true)
        let old = PairedDevice(keyId: "b", name: "mac-app", createdAt: .now, lastUsedAt: nil, current: false)
        XCTAssertTrue(PairedPhones.phones([app, old]).isEmpty)
        XCTAssertEqual(MenuText.phones([]), "No phone paired yet")
    }

    func testIrohPaths() {
        let on = { (direct: Int, relay: Int) in
            IrohStatus(enabled: true, connections: .init(direct: direct, relay: relay))
        }
        XCTAssertEqual(IrohPath.describe(nil), "Pairing is off")
        XCTAssertEqual(IrohPath.describe(on(0, 0)), "No phone connected now")
        XCTAssertEqual(IrohPath.describe(on(0, 1)), "Paired · through a relay")
        XCTAssertEqual(IrohPath.describe(on(2, 1)), "2 direct, 1 through a relay")
        XCTAssertEqual(IrohPath.short(on(0, 1)), "through a relay")
        XCTAssertNil(IrohPath.short(on(0, 0)))
    }
}
