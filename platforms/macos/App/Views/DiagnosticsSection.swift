import SwiftUI

/// Settings › Diagnostics: an OpenTelemetry endpoint for the server's traces,
/// logs and metrics (docs/telemetry.md), off until one is typed. Saved by
/// restarting the server, as the caps and pushes are.
struct DiagnosticsSection: View {
    let model: AppModel
    @State private var endpoint: String
    @State private var applying = false

    init(model: AppModel) {
        self.model = model
        _endpoint = State(initialValue: model.settings.telemetry.endpoint)
    }

    private var edited: TelemetrySetting { TelemetrySetting(endpoint: TelemetrySetting.normalized(endpoint)) }
    private var problem: String? { TelemetrySetting.problem(endpoint) }
    private var changed: Bool { edited != model.settings.telemetry }

    var body: some View {
        Section {
            LabeledContent("OpenTelemetry endpoint") {
                TextField(
                    "OpenTelemetry endpoint", text: $endpoint, prompt: Text("Off: http://collector.local:4318")
                )
                .labelsHidden()
                .font(Board.mono(13))
                .frame(maxWidth: 260)
            }
            if changed || applying {
                LabeledContent {
                    Button(applying ? "Restarting…" : "Save and Restart Server", action: save)
                        .buttonStyle(.borderedProminent)
                        .disabled(problem != nil || applying)
                } label: {
                    if let problem {
                        Text(problem).foregroundStyle(Board.red)
                    }
                }
            }
        } header: {
            Text("Diagnostics")
        } footer: {
            Text(
                "Off unless set. With an endpoint (an OpenTelemetry Collector, say), the server sends its traces, logs and metrics there over OTLP, and only there, with keys, codes and tokens left out. For people who run their own monitoring."
            )
            .font(BoardFont.note).foregroundStyle(.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func save() {
        model.settings.telemetry = edited
        endpoint = model.settings.telemetry.endpoint
        applying = true
        Task {
            await model.applySettings()
            applying = false
        }
    }
}
