import SwiftUI

/// Settings, the Deplane Server window's Settings page: the FlightAware key
/// (with no key, how to get one, from the website: KeyGuideSection; Remove asks first, and
/// brings the guide and the Overview's setup card back) and the spend caps and where pushes go (NotificationsSection; each applied
/// by restarting the server), the windows' appearance,
/// Start at login, and the data and log folders. The system's grouped form,
/// as System Settings:
/// sections with their explanation as the footer, values right-aligned.
struct SettingsView: View {
    let model: AppModel
    @State private var keyField = ""
    @State private var confirmingRemove = false
    @State private var monthly: Double
    @State private var daily: Double
    @State private var hourly: Double
    @State private var startAtLogin = LoginItem.isOn
    @State private var message: String?
    @State private var applying = false
    @AppStorage(AppearanceSetting.key) private var appearance = AppearanceSetting.fallback

    init(model: AppModel) {
        self.model = model
        _monthly = State(initialValue: model.settings.monthlyCapUSD)
        _daily = State(initialValue: model.settings.dailyCapUSD)
        _hourly = State(initialValue: model.settings.hourlyCapUSD)
    }

    private var caps: ProviderSettings {
        ProviderSettings(monthlyCapUSD: monthly, dailyCapUSD: daily, hourlyCapUSD: hourly)
    }

    var body: some View {
        Form {
            Section {
                if model.settings.provider.hasKey {
                    LabeledContent("AeroAPI key") {
                        HStack(spacing: Space.sm) {
                            StatusTag(text: "Saved in the Keychain", tone: .ok)
                            Button("Remove…") { confirmingRemove = true }
                        }
                    }
                    .confirmationDialog(
                        "Remove the FlightAware key?", isPresented: $confirmingRemove, titleVisibility: .visible
                    ) {
                        Button("Remove Key", role: .destructive) {
                            model.settings.removeKey()
                            apply()
                        }
                    } message: {
                        Text(KeyGuide.removeKeyText)
                    }
                } else {
                    LabeledContent("AeroAPI key") {
                        HStack(spacing: Space.sm) {
                            SecureField("AeroAPI key", text: $keyField, prompt: Text("Paste your key"))
                                .labelsHidden()
                                .frame(maxWidth: 220)
                            Button("Save") {
                                if model.settings.saveKey(keyField) {
                                    keyField = ""
                                    apply()
                                } else {
                                    message = "The Keychain didn't take the key."
                                }
                            }
                            .disabled(keyField.trimmingCharacters(in: .whitespaces).isEmpty)
                        }
                    }
                }
            } header: {
                Text("FlightAware")
            } footer: {
                footer(
                    (model.settings.provider.hasKey
                        ? "Live flights come from FlightAware, billed to your key, within the spend caps below."
                        : "With no key, the server makes flights up (free).") + " " + KeyGuide.freeUseText)
            }

            KeyTestSection(model: model, typedKey: model.settings.provider.hasKey ? nil : keyField)

            if !model.settings.provider.hasKey {
                KeyGuideSection()
            }

            Section {
                cap("Each month", $monthly)
                cap("Any 24 hours", $daily)
                cap("Any 60 minutes", $hourly)
                LabeledContent {
                    Button(applying ? "Restarting…" : "Save and Restart Server") {
                        model.settings.monthlyCapUSD = monthly
                        model.settings.dailyCapUSD = daily
                        model.settings.hourlyCapUSD = hourly
                        apply()
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(caps.problem != nil || applying || !capsChanged)
                } label: {
                    if let problem = caps.problem {
                        Text(problem).foregroundStyle(Board.red)
                    }
                }
            } header: {
                Text("Spend caps")
            } footer: {
                footer(
                    "What flight data may cost, in US dollars. 0 for none on the 24-hour and 60-minute caps. Saving restarts the server."
                )
            }

            Section {
                LabeledContent("Data source") {
                    Text("Chosen on each iPhone").foregroundStyle(.secondary)
                }
            } header: {
                Text("Live and Preview")
            } footer: {
                footer(
                    "Each iPhone picks its data source in the Deplane app: Live (real flights from FlightAware, billed) or Preview (made-up flights, free). The server answers both; Live has real flight data once there's a key above."
                )
            }

            NotificationsSection(model: model)

            Section {
                Picker("Appearance", selection: $appearance) {
                    ForEach(AppearanceSetting.allCases) { setting in
                        Text(setting.title).tag(setting)
                    }
                }
            } header: {
                Text("Window")
            } footer: {
                footer("This window and the pairing window. System follows your Mac; the menu bar menu always does.")
            }

            Section {
                Toggle("Start at login", isOn: $startAtLogin)
                    .onChange(of: startAtLogin) { _, on in
                        message = LoginItem.set(on)
                        startAtLogin = LoginItem.isOn || LoginItem.needsApproval
                        if LoginItem.needsApproval {
                            message = "Allow Deplane Server in System Settings › General › Login Items."
                            LoginItem.openSettings()
                        }
                    }
                LabeledContent("Data") {
                    Button("Show in Finder") { model.openDataFolder() }
                }
                LabeledContent("Logs") {
                    Button("Open Logs") { model.openLogs() }
                }
            } header: {
                Text("This Mac")
            } footer: {
                VStack(alignment: .leading, spacing: Space.sm) {
                    footer(
                        "While a tracked flight is due a poll, the server keeps this Mac from idle sleep. A closed laptop lid still sleeps it: a Mac mini or a desktop that's left on suits it best."
                    )
                    if let message {
                        Text(message).font(BoardFont.note).foregroundStyle(Board.text)
                    }
                }
            }

            // Last: for people who run their own monitoring.
            DiagnosticsSection(model: model)
        }
        .formStyle(.grouped)
    }

    /// A cap: its name, and the dollars right-aligned in mono.
    private func cap(_ title: String, _ value: Binding<Double>) -> some View {
        LabeledContent(title) {
            TextField(title, value: value, format: .number)
                .labelsHidden()
                .multilineTextAlignment(.trailing)
                .font(Board.mono(13))
                .frame(width: 80)
        }
    }

    private func footer(_ text: String) -> some View {
        Text(text).font(BoardFont.note).foregroundStyle(.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var capsChanged: Bool {
        monthly != model.settings.monthlyCapUSD || daily != model.settings.dailyCapUSD
            || hourly != model.settings.hourlyCapUSD
    }

    private func apply() {
        applying = true
        message = nil
        Task {
            await model.applySettings()
            applying = false
            message = "Saved. The server restarted with the new settings."
        }
    }
}
