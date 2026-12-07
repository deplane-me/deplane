import Foundation
import XCTest

@testable import DeplaneServer

/// Settings › Diagnostics: off unless an endpoint is set, and what the
/// backend is told when one is (docs/telemetry.md).
final class TelemetrySettingTests: XCTestCase {
    private func env(_ telemetry: TelemetrySetting) -> [String: String] {
        BackendEnvironment.make(
            paths: .standard, port: 1, provider: ProviderSettings(), inherited: [:],
            server: ServerIdentity(name: nil, build: "1"), telemetry: telemetry)
    }

    func testOffByDefault() {
        let env = env(TelemetrySetting())
        XCTAssertTrue(env.keys.filter { $0.hasPrefix("OTEL_") }.isEmpty)
    }

    func testAnEndpointIsPassedOn() {
        let env = env(TelemetrySetting(endpoint: "  http://collector.local:4318/  "))
        XCTAssertEqual(env["OTEL_EXPORTER_OTLP_ENDPOINT"], "http://collector.local:4318")
    }

    func testAnEndpointThatWontDoIsOff() {
        for address in ["collector.local:4318", "ftp://collector.local", "http://"] {
            XCTAssertNotNil(TelemetrySetting.problem(address), address)
            XCTAssertNil(env(TelemetrySetting(endpoint: address))["OTEL_EXPORTER_OTLP_ENDPOINT"], address)
        }
        XCTAssertNil(TelemetrySetting.problem(""))
        XCTAssertNil(TelemetrySetting.problem("https://otlp.example.com/otlp"))
    }

    func testTheInheritedEnvironmentsOTELIsNotPassedOn() {
        let env = BackendEnvironment.make(
            paths: .standard, port: 1, provider: ProviderSettings(),
            inherited: ["OTEL_EXPORTER_OTLP_ENDPOINT": "http://elsewhere:4318"],
            server: ServerIdentity(name: nil, build: "1"))
        XCTAssertNil(env["OTEL_EXPORTER_OTLP_ENDPOINT"])
    }

    func testTheServerLoadsTelemetryBeforeTheApp() {
        XCTAssertEqual(Paths.standard.tracing.lastPathComponent, "tracing.js")
        XCTAssertEqual(
            Paths.standard.tracing.deletingLastPathComponent(), Paths.standard.main.deletingLastPathComponent())
    }
}
