import Foundation

/// Settings › Diagnostics: where the server sends its traces, logs and
/// metrics (docs/telemetry.md), as OpenTelemetry's OTLP. Off unless an
/// endpoint is typed (UserDefaults); with one, the backend is started with
/// `OTEL_EXPORTER_OTLP_ENDPOINT` and redacts keys, codes and tokens before
/// anything leaves.
nonisolated struct TelemetrySetting: Equatable, Sendable {
    /// The OTLP endpoint as typed: empty for off.
    var endpoint: String = ""

    /// What the backend is told: the endpoint, trimmed, when it'll do; nil for off.
    var otlpEndpoint: String? {
        let trimmed = Self.normalized(endpoint)
        return trimmed.isEmpty || Self.problem(trimmed) != nil ? nil : trimmed
    }

    /// The address trimmed, without a trailing slash.
    static func normalized(_ address: String) -> String {
        var trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        while trimmed.hasSuffix("/") { trimmed.removeLast() }
        return trimmed
    }

    /// What's wrong with an endpoint, as a sentence, or nil when it'll do
    /// (empty is fine: off). http or https, with a host: an OpenTelemetry
    /// Collector's `http://host:4318`, say.
    static func problem(_ address: String) -> String? {
        let trimmed = normalized(address)
        if trimmed.isEmpty { return nil }
        guard let url = URL(string: trimmed), let scheme = url.scheme?.lowercased(),
            scheme == "http" || scheme == "https", let host = url.host(), !host.isEmpty
        else {
            return "An endpoint is an http:// or https:// address, like http://collector.local:4318."
        }
        return nil
    }

    /// The environment the backend gets for it: nothing when off.
    var environment: [String: String] {
        guard let otlpEndpoint else { return [:] }
        return ["OTEL_EXPORTER_OTLP_ENDPOINT": otlpEndpoint]
    }
}
