import Foundation
import XCTest

@testable import DeplaneServer

/// Settings › Notifications: what the backend is told for each choice, which
/// relay addresses will do, and the status line from `pushSettings`.
final class PushSettingsTests: XCTestCase {
    private func env(_ push: PushSetting) -> [String: String] {
        BackendEnvironment.make(
            paths: .standard, port: 1, provider: ProviderSettings(), inherited: [:],
            server: ServerIdentity(name: nil, build: "1"), push: push)
    }

    // MARK: The backend's environment

    func testOursIsTheDefault() {
        XCTAssertEqual(PushSetting().choice, .ours)
        let env = env(PushSetting())
        XCTAssertEqual(env["PUSH"], "relay")
        XCTAssertEqual(env["PUSH_RELAY_URL"], "https://relay.deplane.me")
        XCTAssertEqual(env["PUSH_RELAY_URL"], PushSetting.ourRelayURL)
        // Never an APNs key from the app.
        XCTAssertNil(env["APNS_KEY"])
    }

    func testYourOwnRelay() {
        let env = env(PushSetting(choice: .own, ownRelayURL: "  https://relay.example.com/  "))
        XCTAssertEqual(env["PUSH"], "relay")
        XCTAssertEqual(env["PUSH_RELAY_URL"], "https://relay.example.com")
        let local = self.env(PushSetting(choice: .own, ownRelayURL: "http://localhost:8080"))
        XCTAssertEqual(local["PUSH_RELAY_URL"], "http://localhost:8080")
    }

    func testYourOwnRelayWithoutAGoodAddressIsOff() {
        // The backend refuses PUSH=relay without an address: off, not a crash loop.
        for address in ["", "http://relay.example.com", "relay.example.com"] {
            let env = env(PushSetting(choice: .own, ownRelayURL: address))
            XCTAssertEqual(env["PUSH"], "off", address)
            XCTAssertNil(env["PUSH_RELAY_URL"], address)
        }
    }

    func testOff() {
        let env = env(PushSetting(choice: .off, ownRelayURL: "https://relay.example.com"))
        XCTAssertEqual(env["PUSH"], "off")
        XCTAssertNil(env["PUSH_RELAY_URL"])
    }

    func testTheCLIDoesntPush() {
        let env = BackendEnvironment.cli(paths: .standard, inherited: [:])
        XCTAssertEqual(env["PUSH"], "off")
        XCTAssertNil(env["PUSH_RELAY_URL"])
    }

    // MARK: A relay's address

    func testAddressesThatWillDo() {
        for address in [
            "https://relay.example.com", "https://relay.example.com:8443/", " https://push.example.org/base ",
            "http://localhost:8080", "http://127.0.0.1:8080", "http://[::1]:8080", "HTTPS://Relay.Example.com",
        ] {
            XCTAssertNil(PushSetting.problem(address), address)
        }
    }

    func testAddressesThatWont() {
        XCTAssertEqual(PushSetting.problem("  "), "Enter your relay's address.")
        for address in ["relay.example.com", "https://", "not a url", "mailto:x@example.com"] {
            XCTAssertNotNil(PushSetting.problem(address), address)
        }
        // http only for this Mac.
        XCTAssertEqual(
            PushSetting.problem("http://relay.example.com"), "Use https (http only for a relay on this Mac).")
        XCTAssertEqual(PushSetting.problem("http://10.0.0.5:8080"), "Use https (http only for a relay on this Mac).")
        XCTAssertNotNil(PushSetting.problem("ftp://relay.example.com"))
        XCTAssertNotNil(PushSetting.problem("https://relay.example.com/?x=1"))
    }

    func testTheAddressIsTrimmed() {
        XCTAssertEqual(PushSetting.normalized(" https://relay.example.com// "), "https://relay.example.com")
        XCTAssertEqual(PushSetting.normalized("https://relay.example.com/base"), "https://relay.example.com/base")
    }

    // MARK: The choice, saved

    @MainActor
    func testTheChoiceIsSaved() throws {
        let name = "PushSettingsTests-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name) }
        XCTAssertEqual(SettingsStore(defaults: defaults, readKeychain: false).push, PushSetting())
        SettingsStore(defaults: defaults, readKeychain: false).push = PushSetting(
            choice: .own, ownRelayURL: "https://relay.example.com")
        let again = SettingsStore(defaults: defaults, readKeychain: false).push
        XCTAssertEqual(again, PushSetting(choice: .own, ownRelayURL: "https://relay.example.com"))
    }

    // MARK: The status line

    private func status(_ json: String) throws -> PushStatus {
        struct Answer: Decodable { let pushSettings: PushStatus }
        let body = Data(#"{"data":{"pushSettings":\#(json)}}"#.utf8)
        return try ServerAPI.decode(Answer.self, data: body, status: 200).pushSettings
    }

    func testAReachableRelayIsGreen() throws {
        let line = PushStatusLine.from(
            try status(
                #"{"mode":"RELAY","topic":"me.deplane.app","relayUrl":"https://relay.deplane.me","ours":true,"relay":{"reachable":true,"servesTopic":true,"topics":["me.deplane.app"],"version":"7-abc","error":null}}"#
            ))
        XCTAssertEqual(line.tag, "Reachable")
        XCTAssertEqual(line.tone, .ok)
        XCTAssertEqual(line.detail, "Our relay answered and serves me.deplane.app, version 7-abc.")
    }

    func testAnUnreachableRelayIsRedWithItsError() throws {
        let line = PushStatusLine.from(
            try status(
                #"{"mode":"RELAY","topic":"me.deplane.app","relayUrl":"https://relay.example.com","ours":false,"relay":{"reachable":false,"servesTopic":false,"topics":[],"version":null,"error":"getaddrinfo ENOTFOUND relay.example.com"}}"#
            ))
        XCTAssertEqual(line.tag, "Not reachable")
        XCTAssertEqual(line.tone, .broken)
        XCTAssertEqual(line.detail, "Your relay didn't answer: getaddrinfo ENOTFOUND relay.example.com.")
    }

    func testARelayForAnotherAppIsAmber() throws {
        let line = PushStatusLine.from(
            try status(
                #"{"mode":"RELAY","topic":"com.example.myflights","relayUrl":"https://relay.deplane.me","ours":true,"relay":{"reachable":true,"servesTopic":false,"topics":["me.deplane.app"],"version":"7"}}"#
            ))
        XCTAssertEqual(line.tag, "Wrong app")
        XCTAssertEqual(line.tone, .late)
        XCTAssertTrue(
            line.detail.hasPrefix("Our relay doesn't serve com.example.myflights (it serves me.deplane.app)"))
    }

    func testOffIsGrey() throws {
        let line = PushStatusLine.from(
            try status(#"{"mode":"OFF","topic":"me.deplane.app","relayUrl":null,"ours":false,"relay":null}"#))
        XCTAssertEqual(line.tag, "Off")
        XCTAssertEqual(line.tone, .neutral)
    }

    func testABackendWithoutTheQuerySaysSoQuietly() {
        // What GraphQL answers for a field the schema doesn't have (a 400).
        let body = Data(
            #"{"errors":[{"message":"Cannot query field \"pushSettings\" on type \"Query\".","extensions":{"code":"GRAPHQL_VALIDATION_FAILED"}}]}"#
                .utf8)
        struct Answer: Decodable { let pushSettings: PushStatus }
        XCTAssertThrowsError(try ServerAPI.decode(Answer.self, data: body, status: 400)) { error in
            let line = PushStatusLine.from(error)
            XCTAssertEqual(line.tag, "Not reported")
            XCTAssertEqual(line.tone, .neutral)
        }
    }

    func testAnyOtherFailureIsAmber() {
        let line = PushStatusLine.from(ServerAPIError.http(502))
        XCTAssertEqual(line.tag, "Unknown")
        XCTAssertEqual(line.tone, .late)
        XCTAssertEqual(line.detail, "Couldn't ask the server: The server answered 502.")
    }

    // MARK: Send a Test

    private let reachable =
        #"{"mode":"RELAY","topic":"me.deplane.app","relayUrl":"https://relay.deplane.me","ours":true,"relay":{"reachable":true,"servesTopic":true,"topics":["me.deplane.app"],"version":"7-abc","error":null},"notifiableDevices":2}"#

    func testATestGoesWithAReachableRelayAndAPhone() throws {
        let status = try status(reachable)
        XCTAssertEqual(status.notifiableDevices, 2)
        XCTAssertNil(PushTest.block(status))
        XCTAssertEqual(PushTest.about(2), "Sends a test notification to 2 phones.")
        XCTAssertEqual(PushTest.about(1), "Sends a test notification to 1 phone.")
        // Straight to Apple with the server's own key: no relay to ask.
        XCTAssertNil(PushTest.block(PushStatus(mode: "APNS", topic: "com.example.mine", notifiableDevices: 1)))
    }

    func testATestCantGoWithPushesOffNoRelayOrNoPhones() throws {
        XCTAssertEqual(PushTest.block(nil), "Start the server to send a test.")
        XCTAssertEqual(
            PushTest.block(PushStatus(mode: "OFF", topic: "me.deplane.app", notifiableDevices: 1)),
            "Pushes are off.")
        let unreachable = PushStatus(
            mode: "RELAY", topic: "me.deplane.app", relayUrl: "https://relay.example.com",
            relay: .init(reachable: false, servesTopic: false, topics: [], error: "timeout"), notifiableDevices: 1)
        XCTAssertEqual(PushTest.block(unreachable), "The relay isn't reachable.")
        // Not checked yet counts as not reachable.
        XCTAssertEqual(
            PushTest.block(PushStatus(mode: "RELAY", topic: "me.deplane.app", notifiableDevices: 1)),
            "The relay isn't reachable.")
        var none = try status(reachable)
        none.notifiableDevices = 0
        XCTAssertEqual(PushTest.block(none), "No phones with notifications on.")
        // A backend from before Send a Test doesn't count them: nothing to send to.
        none.notifiableDevices = nil
        XCTAssertEqual(PushTest.block(none), "No phones with notifications on.")
    }

    func testTheResultIsOneLine() throws {
        struct Answer: Decodable { let sendTestNotifications: [TestNotificationResult] }
        let body = Data(
            #"{"data":{"sendTestNotifications":[{"deviceId":"1","name":"iPhone","sent":true,"reason":null},{"deviceId":"2","name":"iPad","sent":false,"reason":"BadDeviceToken"}]}}"#
                .utf8)
        let results = try ServerAPI.decode(Answer.self, data: body, status: 200).sendTestNotifications
        XCTAssertEqual(PushTest.line(Array(results.prefix(1))), PushTestLine(tone: .ok, text: "Sent to iPhone"))
        XCTAssertEqual(
            PushTest.line(Array(results.suffix(1))), PushTestLine(tone: .broken, text: "iPad: BadDeviceToken"))
        XCTAssertEqual(
            PushTest.line(results), PushTestLine(tone: .late, text: "Sent to iPhone · iPad: BadDeviceToken"))
        XCTAssertEqual(
            PushTest.line([TestNotificationResult(deviceId: "3", sent: true)]),
            PushTestLine(tone: .ok, text: "Sent to Unnamed phone"))
        XCTAssertEqual(PushTest.line([]), PushTestLine(tone: .late, text: "No phones to send to."))
    }

    func testARefusedTestSaysWhy() {
        let preview = "This is a Preview Server: real flights and settings are switched off."
        XCTAssertEqual(
            PushTest.line(ServerAPIError.graphql(preview)),
            PushTestLine(tone: .broken, text: "Couldn't send: \(preview)"))
    }
}
