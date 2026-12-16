import Foundation

nonisolated struct PairedDevice: Decodable, Equatable, Sendable, Identifiable {
    let keyId: String
    let name: String
    let createdAt: Date
    let lastUsedAt: Date?
    let current: Bool

    var id: String { keyId }
}

nonisolated struct IrohStatus: Decodable, Equatable, Sendable {
    struct Connections: Decodable, Equatable, Sendable {
        let direct: Int
        let relay: Int
    }

    let enabled: Bool
    let connections: Connections
    /// The endpoint's id (hex); nil with Iroh off.
    var endpointId: String? = nil
}

nonisolated struct Usage: Decodable, Equatable, Sendable {
    let month: String
    let spentUsd: Double
    /// The month's, the day's and the hour's caps (the day's and hour's 0: no cap).
    let caps: SpendCaps
    let exhausted: Bool
    /// The last 24 hours' and 60 minutes' spend.
    var daySpentUsd: Double = 0
    var hourSpentUsd: Double = 0
    /// Where the calls go, as the server names it (`usage { flightData }`).
    let flightData: FlightDataProvider

    /// "FlightAware", "Made-up flights": the server's name for the provider.
    var providerName: String { flightData.name }
    /// Whether the flights are made up (the fake: free, and no key to refuse).
    var madeUp: Bool { flightData.madeUp }
}

/// The caps every provider call is held to (GraphQL's `SpendCaps`).
nonisolated struct SpendCaps: Decodable, Equatable, Sendable {
    let monthlyCapUsd: Double
    var dailyCapUsd: Double = 0
    var hourlyCapUsd: Double = 0
}

/// A flight data provider as the server names it (GraphQL's
/// `FlightDataProvider`), so the app never writes a provider's name in.
nonisolated struct FlightDataProvider: Decodable, Equatable, Sendable {
    let id: String
    let name: String
    let madeUp: Bool
}

nonisolated struct TrackedFlight: Decodable, Equatable, Sendable {
    struct Airline: Decodable, Equatable, Sendable {
        let iata: String?
        let icao: String?
    }

    struct Airport: Decodable, Equatable, Sendable {
        /// Where it is: null for an airport the server knows only by its
        /// codes (one FlightAware's data was cleared for), never 0,0.
        struct Coordinates: Decodable, Equatable, Sendable {
            let latitude: Double
            let longitude: Double
        }

        let iata: String?
        let icao: String
        var coordinates: Coordinates? = nil

        init(iata: String?, icao: String, latitude: Double? = nil, longitude: Double? = nil) {
            self.iata = iata
            self.icao = icao
            if let latitude, let longitude {
                coordinates = Coordinates(latitude: latitude, longitude: longitude)
            }
        }

        var latitude: Double? { coordinates?.latitude }
        var longitude: Double? { coordinates?.longitude }
        var code: String { iata ?? icao }
    }

    struct Departure: Decodable, Equatable, Sendable {
        let scheduledOut: Date?
        let estimatedOut: Date?
        var actualOut: Date? = nil
        /// The origin's IANA zone, to tell its times in.
        var timeZone: String? = nil
    }

    struct Arrival: Decodable, Equatable, Sendable {
        var scheduledIn: Date? = nil
        var estimatedIn: Date? = nil
        var actualIn: Date? = nil
        var timeZone: String? = nil
    }

    struct Position: Decodable, Equatable, Sendable {
        let latitude: Double
        let longitude: Double
    }

    let id: String
    let number: String
    let airline: Airline
    let nextPollAt: Date?
    var origin: Airport? = nil
    var destination: Airport? = nil
    /// FlightPhase: SCHEDULED, DEPARTED, EN_ROUTE, LANDED, ARRIVED, CANCELLED, DIVERTED.
    var phase: String? = nil
    var departure: Departure? = nil
    var arrival: Arrival? = nil
    /// 0...1 while it's in the air.
    var progress: Double? = nil
    /// Where it was last seen, while in the air, if stored.
    var position: Position? = nil

    /// "UA 60" (or "UAL 60" for an airline with no IATA code).
    var name: String { "\(airline.iata ?? airline.icao ?? "") \(number)".trimmingCharacters(in: .whitespaces) }
}

/// What the menu shows, in one GraphQL request (the Live data source: no
/// X-Flights-Mode header). Reads only: nothing here asks the provider.
nonisolated struct ServerStatus: Decodable, Equatable, Sendable {
    struct MyFlights: Decodable, Equatable, Sendable {
        let flights: [TrackedFlight]
    }

    struct Info: Decodable, Equatable, Sendable {
        /// The real provider a key turns on (FlightAware), even while the flights are made up.
        let realFlightData: FlightDataProvider
    }

    let myFlights: MyFlights
    let usage: Usage
    let pairedDevices: [PairedDevice]
    let iroh: IrohStatus
    var serverInfo: Info? = nil

    var flights: [TrackedFlight] { myFlights.flights }
    /// The provider whose key Settings takes, as the server names it.
    var keyProviderName: String? { serverInfo?.realFlightData.name }
    var phones: [PairedDevice] { PairedPhones.phones(pairedDevices) }
}

/// How FlightAware answered a key (`testFlightAwareKey`), and what Settings
/// shows for it.
nonisolated struct KeyTestResult: Decodable, Equatable, Sendable {
    /// ACCEPTED, REFUSED or UNREACHABLE.
    let outcome: String
    let httpStatus: Int?
    let message: String
    var monthCalls: Int? = nil
    var monthCostUsd: Double? = nil

    /// The tag's word and tone: green it works, red refused, amber anything else.
    var tag: (text: String, tone: Tone) {
        switch outcome {
        case "ACCEPTED": ("Key works", .ok)
        case "REFUSED": ("Refused (\(httpStatus.map(String.init) ?? "?"))", .broken)
        default:
            httpStatus.map { ("FlightAware answered \($0)", .late) } ?? ("Couldn't reach FlightAware", .late)
        }
    }

    /// The footer: the message, and the month's usage FlightAware counts.
    var detail: String {
        guard let calls = monthCalls, let cost = monthCostUsd else { return message }
        let dollars = cost.formatted(.currency(code: "USD").precision(.fractionLength(2...4)))
        let noun = calls == 1 ? "call" : "calls"
        return "\(message) This month FlightAware counts \(calls) \(noun) on it, \(dollars) "
            + "(its own count, updated every 10 minutes). The test was free."
    }
}

nonisolated enum ServerAPIError: Error, Equatable, LocalizedError {
    /// The key isn't (or is no longer) good: make a new one.
    case unauthenticated
    case http(Int)
    case graphql(String)

    var errorDescription: String? {
        switch self {
        case .unauthenticated: "The app's key for the server was refused."
        case .http(let status): "The server answered \(status)."
        case .graphql(let message): message
        }
    }
}

/// A GraphQL answer: `data`, or `errors` with each one's code.
nonisolated struct GraphQLEnvelope<T: Decodable>: Decodable {
    struct Failure: Decodable {
        struct Extensions: Decodable { let code: String? }
        let message: String
        let extensions: Extensions?
    }

    let data: T?
    let errors: [Failure]?
}

/// The backend's GraphQL on localhost, with the app's own key.
nonisolated struct ServerAPI: Sendable {
    let port: Int
    let key: String
    var session: URLSession = .shared

    var base: URL { URL(string: "http://127.0.0.1:\(port)") ?? URL(filePath: "/") }

    static let statusQuery = """
        { myFlights { flights { id number airline { iata icao } nextPollAt \
        origin { iata icao coordinates { latitude longitude } } \
        destination { iata icao coordinates { latitude longitude } } phase \
        departure { scheduledOut estimatedOut actualOut timeZone } \
        arrival { scheduledIn estimatedIn actualIn timeZone } progress position { latitude longitude } } } \
        usage { month spentUsd caps { monthlyCapUsd dailyCapUsd hourlyCapUsd } exhausted \
        daySpentUsd hourSpentUsd flightData { id name madeUp } } \
        serverInfo { realFlightData { id name madeUp } } \
        pairedDevices { keyId name createdAt lastUsedAt current } \
        iroh { enabled endpointId connections { direct relay } } }
        """

    func status() async throws -> ServerStatus {
        try await query(Self.statusQuery, variables: [:], as: ServerStatus.self)
    }

    /// The Deplane Server window's history: spend per day, the trail's daily
    /// sums and latest events (Dashboard.swift). Reads only.
    func dashboard(timeZone: String) async throws -> DashboardData {
        try await query(DashboardData.query, variables: ["tz": timeZone], as: DashboardData.self)
    }

    func pairing(id: String) async throws -> PairingStatus? {
        struct Answer: Decodable { let pairing: PairingStatus? }
        let query = "query($id: ID!) { pairing(id: $id) { id expiresAt redeemedAt deviceName } }"
        return try await self.query(query, variables: ["id": id], as: Answer.self).pairing
    }

    func iroh() async throws -> IrohStatus {
        struct Answer: Decodable { let iroh: IrohStatus }
        let query = "{ iroh { enabled connections { direct relay } } }"
        return try await self.query(query, variables: [:], as: Answer.self).iroh
    }

    func revoke(keyId: String) async throws {
        struct Answer: Decodable { let revokePairedDevice: Bool }
        let query = "mutation($id: ID!) { revokePairedDevice(keyId: $id) }"
        _ = try await self.query(query, variables: ["id": keyId], as: Answer.self)
    }

    /// Settings' Test Key: FlightAware's free GET /account/usage with `key`
    /// (not saved), or the server's own key when nil.
    func testFlightAwareKey(_ key: String?) async throws -> KeyTestResult {
        struct Answer: Decodable { let testFlightAwareKey: KeyTestResult }
        let query = """
            mutation($key: String) { testFlightAwareKey(key: $key) { \
            outcome httpStatus message monthCalls monthCostUsd } }
            """
        let variables = key.map { ["key": $0] } ?? [:]
        return try await self.query(query, variables: variables, as: Answer.self, timeout: 20).testFlightAwareKey
    }

    /// Where the server's pushes go, and its relay's /health just now
    /// (Settings › Notifications). The server asks the relay, so give it time.
    func pushSettings() async throws -> PushStatus {
        struct Answer: Decodable { let pushSettings: PushStatus }
        return try await query(PushStatus.query, variables: [:], as: Answer.self, timeout: 15).pushSettings
    }

    /// Settings › Notifications' Send a Test: the test alert to every phone
    /// the server notifies, through its relay or to Apple; give it time.
    func sendTestNotifications() async throws -> [TestNotificationResult] {
        struct Answer: Decodable { let sendTestNotifications: [TestNotificationResult] }
        return try await query(TestNotificationResult.mutation, variables: [:], as: Answer.self, timeout: 30)
            .sendTestNotifications
    }

    func query<T: Decodable>(
        _ query: String, variables: [String: String], as: T.Type, timeout: TimeInterval = 10
    ) async throws -> T {
        var request = URLRequest(url: base.appending(path: "graphql"))
        request.httpMethod = "POST"
        request.timeoutInterval = timeout
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["query": query, "variables": variables])
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        return try Self.decode(T.self, data: data, status: status)
    }

    /// A GraphQL answer: its data, or the error it carries (a 401 as `unauthenticated`).
    static func decode<T: Decodable>(_ type: T.Type, data: Data, status: Int) throws -> T {
        if status == 401 { throw ServerAPIError.unauthenticated }
        let envelope: GraphQLEnvelope<T>
        do {
            envelope = try JSONDecoder.flights.decode(GraphQLEnvelope<T>.self, from: data)
        } catch {
            throw status == 200 ? error : ServerAPIError.http(status)
        }
        if let failure = envelope.errors?.first {
            if failure.extensions?.code == "UNAUTHENTICATED" { throw ServerAPIError.unauthenticated }
            throw ServerAPIError.graphql(failure.message)
        }
        guard let value = envelope.data else { throw ServerAPIError.http(status) }
        return value
    }

    /// Whether /health answers 200.
    func healthy() async -> Bool {
        var request = URLRequest(url: base.appending(path: "health"))
        request.timeoutInterval = 2
        guard let (_, response) = try? await session.data(for: request) else { return false }
        return (response as? HTTPURLResponse)?.statusCode == 200
    }
}
