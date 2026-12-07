import SwiftUI

/// Settings' Test Key, under the FlightAware key: asks FlightAware's free
/// usage endpoint, through the server (`testFlightAwareKey`), whether it
/// takes the key typed in the field (saved or not) or the saved one. The
/// answer is a status tag, the server's sentence under it as the footer.
struct KeyTestSection: View {
    let model: AppModel
    /// The key typed in the field, not saved; nil to test the saved one.
    let typedKey: String?
    @State private var testing = false
    @State private var result: KeyTestResult?
    @State private var failure: String?

    private var key: String? { typedKey?.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var hasKey: Bool { key.map { !$0.isEmpty } ?? model.settings.provider.hasKey }

    var body: some View {
        Section {
            LabeledContent("Test the key") {
                HStack(spacing: Space.sm) {
                    if testing {
                        ProgressView().controlSize(.small)
                    } else if let result {
                        StatusTag(text: result.tag.text, tone: result.tag.tone)
                    } else if failure != nil {
                        StatusTag(text: "Not tested", tone: .late)
                    }
                    Button("Test Key", action: test)
                        .buttonStyle(.bordered)
                        .disabled(!hasKey || testing || model.api == nil)
                }
            }
        } footer: {
            Text(footer).font(BoardFont.note).foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
        }
        .onChange(of: typedKey) {
            result = nil
            failure = nil
        }
        #if DEBUG
            .task(id: model.snapshotKeyTest) {
                guard let key = model.snapshotKeyTest else { return }
                model.snapshotKeyTest = nil
                run(key)
            }
        #endif
    }

    private var footer: String {
        if let result { return result.detail }
        if let failure { return failure }
        if model.api == nil { return "Start the server to test the key." }
        return
            "Asks FlightAware whether it takes the key, on its free usage call. Nothing is saved, and it costs nothing."
    }

    private func test() { run(typedKey == nil ? nil : key) }

    private func run(_ key: String?) {
        testing = true
        result = nil
        failure = nil
        Task {
            do {
                result = try await model.testFlightAwareKey(key)
            } catch {
                failure = error.localizedDescription
            }
            testing = false
        }
    }
}
