import SwiftUI

/// Settings › Notifications: where the server's pushes go (Deplane's own
/// relay, your own relay, or off; PUSH-RELAY-CONTRACT.md), saved by
/// restarting the server as the caps are, and the status of the relay the
/// server uses now, from its `pushSettings` (a status tag, its sentence under),
/// and Send a Test: the test alert to every phone it notifies, the way its
/// pushes really go (PushTest).
struct NotificationsSection: View {
    let model: AppModel
    @State private var choice: PushChoice
    @State private var address: String
    @State private var line: PushStatusLine?
    @State private var status: PushStatus?
    @State private var checking = false
    @State private var applying = false
    @State private var testing = false
    @State private var coolingDown = false
    @State private var tested: PushTestLine?

    init(model: AppModel) {
        self.model = model
        _choice = State(initialValue: model.settings.push.choice)
        _address = State(initialValue: model.settings.push.ownRelayURL)
    }

    private var edited: PushSetting {
        PushSetting(
            choice: choice,
            ownRelayURL: choice == .own ? PushSetting.normalized(address) : model.settings.push.ownRelayURL)
    }

    private var problem: String? { choice == .own ? PushSetting.problem(address) : nil }

    private var changed: Bool { edited != model.settings.push }

    var body: some View {
        Section {
            Picker("Send through", selection: $choice) {
                ForEach(PushChoice.allCases) { choice in
                    Text(choice.title).tag(choice)
                }
            }
            if choice == .own {
                LabeledContent("Relay address") {
                    TextField("Relay address", text: $address, prompt: Text("https://relay.example.com"))
                        .labelsHidden()
                        .font(Board.mono(13))
                        .frame(maxWidth: 260)
                }
            }
            // Only once something's changed (or while it's being applied).
            if changed || applying {
                LabeledContent {
                    Button(applying ? "Restarting…" : "Save and Restart Server", action: save)
                        .buttonStyle(.borderedProminent)
                        .disabled(problem != nil || applying)
                } label: {
                    if let problem, !address.isEmpty {
                        Text(problem).foregroundStyle(Board.red)
                    }
                }
            }
            LabeledContent("Status") {
                HStack(spacing: Space.sm) {
                    if checking {
                        ProgressView().controlSize(.small)
                    } else if let line {
                        StatusTag(text: line.tag, tone: line.tone)
                    }
                    Button("Check Again") { Task { await check() } }
                        .buttonStyle(.bordered)
                        .disabled(checking || model.api == nil)
                }
            }
            if let line {
                Text(line.detail).font(BoardFont.note).foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            testRow
        } header: {
            Text("Notifications")
        } footer: {
            VStack(alignment: .leading, spacing: Space.sm) {
                note(choice.explanation)
                note(other)
            }
        }
        // Whenever the server (re)starts: a new port, or none.
        .task(id: model.api?.base) { await check() }
    }

    /// The other half of "ours or yours", whichever is picked.
    private var other: String {
        switch choice {
        case .ours:
            "Built and signed your own iPhone app? Choose Your own relay and point it at your own relay (relay/ in the Deplane repo)."
        case .own, .off:
            "The App Store Deplane app needs Deplane push relay (ours)."
        }
    }

    private func note(_ text: String) -> some View {
        Text(text).font(BoardFont.note).foregroundStyle(.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }

    /// Send a Test, with why it can't go (or what it does) beside it, and how the last one went under.
    @ViewBuilder private var testRow: some View {
        let block = checking ? "Checking…" : PushTest.block(status)
        LabeledContent {
            Button(testing ? "Sending…" : "Send a Test", action: sendTest)
                .buttonStyle(.bordered)
                .disabled(block != nil || testing || coolingDown)
        } label: {
            Text(block ?? PushTest.about(status?.notifiableDevices ?? 0))
                .font(BoardFont.note).foregroundStyle(.secondary)
        }
        if let tested {
            HStack(spacing: Space.sm) {
                ToneDot(tone: tested.tone)
                Text(tested.text).font(BoardFont.note)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func check() async {
        checking = true
        let check = await model.pushStatus()
        line = check.line
        status = check.status
        checking = false
    }

    private func sendTest() {
        testing = true
        coolingDown = true
        tested = nil
        Task {
            do {
                tested = PushTest.line(try await model.sendTestNotifications())
            } catch {
                tested = PushTest.line(error)
            }
            testing = false
            try? await Task.sleep(for: PushTest.cooldown)
            coolingDown = false
        }
    }

    private func save() {
        model.settings.push = edited
        address = model.settings.push.ownRelayURL
        applying = true
        Task {
            await model.applySettings()
            applying = false
        }
    }
}
