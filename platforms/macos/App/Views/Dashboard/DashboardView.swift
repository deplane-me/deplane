import SwiftUI

/// The Deplane Server window: a sidebar (the system's, with the server's
/// status card on top, the tracked flights as rows, and Pair a Phone and
/// Settings in its footer) and the toolbar are the only glass; the pages are
/// the Board, solid panels on near-black (or paper, in Settings › Appearance).
struct DashboardView: View {
    @Bindable var model: AppModel
    let pairPhone: () -> Void
    /// Settings › Appearance (the window's own is set to match, WindowPresenter).
    @AppStorage(AppearanceSetting.key) private var appearance = AppearanceSetting.fallback

    var body: some View {
        NavigationSplitView {
            List(selection: selection) {
                Section {
                    SidebarStatusCard(model: model) { selection.wrappedValue = .page(.overview) }
                }
                Section {
                    ForEach(SidebarItem.pages) { page in
                        row(page)
                    }
                }
                Section("Tracked flights") {
                    if let flights = model.status?.flights {
                        if flights.isEmpty {
                            Text("None yet. Save one on your iPhone.")
                                .font(.system(size: 11))
                                .foregroundStyle(.secondary)
                        }
                        ForEach(flights, id: \.id) { flight in
                            SidebarFlightRow(flight: flight)
                                .tag(SidebarItem.flight(flight.id))
                        }
                    }
                }
                Section("Server") {
                    ForEach(SidebarItem.server) { page in
                        row(page)
                    }
                }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                SidebarFooter(pairPhone: pairPhone, settings: { selection.wrappedValue = .page(.settings) })
            }
            .navigationSplitViewColumnWidth(min: 210, ideal: 240, max: 300)
        } detail: {
            page
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Board.bg)
                .overlay(alignment: .bottomTrailing) {
                    if let update = Updater.state.available {
                        UpdateButton(update: update, install: Updater.checkNow)
                            .padding(Space.lg)
                            .transition(.scale(scale: 0.8).combined(with: .opacity))
                    }
                }
                .animation(.snappy, value: Updater.state.available)
                .navigationTitle(shownFlight?.name ?? model.page.title)
                .navigationSubtitle(subtitle)
        }
        .preferredColorScheme(appearance.colorScheme)
        .frame(minWidth: 940, minHeight: 640)
    }

    private var selection: Binding<SidebarItem?> {
        Binding(
            get: { model.flight.map(SidebarItem.flight) ?? .page(model.page) },
            set: { item in
                switch item {
                case .page(let page):
                    model.page = page
                    model.flight = nil
                case .flight(let id):
                    model.page = .flights
                    model.flight = id
                case nil: break
                }
            })
    }

    /// The flight picked in the sidebar, while it's still tracked.
    private var shownFlight: TrackedFlight? {
        guard let id = model.flight else { return nil }
        return model.status?.flights.first { $0.id == id }
    }

    private func row(_ page: DashboardPage) -> some View {
        Label(page.title, systemImage: page.symbol)
            .badge(badge(page))
            .tag(SidebarItem.page(page))
    }

    private func badge(_ page: DashboardPage) -> Int {
        switch page {
        case .flights: model.status?.flights.count ?? 0
        case .iphone: model.status?.phones.count ?? 0
        default: 0
        }
    }

    /// "0.1.0 · up 3 d 4 h".
    private var subtitle: String {
        let version = Updater.version
        guard let since = model.supervisor.runningSince, model.supervisor.phase.isRunning else {
            return "\(version) · \(MenuText.state(model.supervisor.phase, now: .now).text.lowercased())"
        }
        return "\(version) · up \(MenuText.uptime(since: since, now: .now))"
    }

    @ViewBuilder private var page: some View {
        switch model.page {
        case .overview: OverviewPage(model: model)
        case .flights:
            if let flight = shownFlight {
                FlightPage(model: model, flight: flight)
            } else {
                FlightsPage(model: model)
            }
        case .spend: SpendPage(model: model)
        case .iphone: PhonePage(model: model, pairPhone: pairPhone)
        case .activity: ActivityPage(model: model)
        case .logs: LogsPage(model: model)
        case .settings: SettingsPage(model: model)
        }
    }
}
