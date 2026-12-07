import Foundation
import Observation

/// How to get a FlightAware key: the website's guide
/// (https://deplane.me/flightaware/), read from its guide.json while there's
/// no key, as the web UI reads it (frontend/src/components/setup/guide.ts;
/// docs/flightaware-key.md has the format). Its words, links and screenshots
/// are the website's alone, so they change without a release. Settings shows
/// it (KeyGuideSection); when it can't be read, one line and the page.
nonisolated struct KeyGuideDocument: Decodable, Equatable, Sendable {
    let version: Int
    let title: String
    let summary: String
    /// The website's page for the guide.
    let url: String
    let steps: [KeyGuideStep]
    let notes: [String]

    enum CodingKeys: String, CodingKey { case version, title, summary, url, steps, notes }

    init(version: Int, title: String, summary: String, url: String, steps: [KeyGuideStep], notes: [String]) {
        self.version = version
        self.title = title
        self.summary = summary
        self.url = url
        self.steps = steps
        self.notes = notes
    }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        version = try container.decode(Int.self, forKey: .version)
        title = try container.decode(String.self, forKey: .title)
        summary = try container.decode(String.self, forKey: .summary)
        url = try container.decode(String.self, forKey: .url)
        steps = try container.decode([KeyGuideStep].self, forKey: .steps)
        notes = try container.decodeIfPresent([String].self, forKey: .notes) ?? []
    }

    /// The page, as a URL (the website's own when guide.json's doesn't read).
    var pageURL: URL { URL(string: url) ?? KeyGuide.pageURL }
}

nonisolated struct KeyGuideStep: Decodable, Equatable, Sendable {
    nonisolated struct Link: Decodable, Equatable, Sendable {
        let label: String
        let href: String
    }

    let title: String
    let text: String
    /// The screenshot's absolute URL on the website.
    let image: String?
    /// What the screenshot shows: its accessibility label, and the placeholder's caption.
    let imageAlt: String?
    let link: Link?

    /// The screenshot, if guide.json names one.
    var imageURL: URL? { image.flatMap(URL.init(string:)) }

    /// What the screenshot shows (the title, when guide.json doesn't say).
    var shows: String { imageAlt ?? title }

    /// Where the link goes, if it has one.
    var linkURL: URL? { link.flatMap { URL(string: $0.href) } }
}

nonisolated enum KeyGuide {
    /// The website's guide, version 1. The one place the Mac app names it.
    /// (A literal that always parses; the fallback only spares a force unwrap.)
    static let guideURL =
        URL(string: "https://deplane.me/flightaware/guide.json") ?? URL(filePath: "/flightaware/guide.json")

    /// The website's page for the guide, beside guide.json: the fallback's button.
    static let pageURL = guideURL.deletingLastPathComponent()

    /// The one version of guide.json this app reads.
    static let version = 1

    /// What Settings says when the guide can't be read.
    static let fallbackText = "A FlightAware key gives you real flights: about 10 minutes on FlightAware's site."

    /// Settings' Remove Key, what follows: the app passes the server only the
    /// Keychain's key, so there's none to fall back to.
    static let removeKeyText =
        "Your real flights stop updating, and the server falls back to made-up Preview flights until you add a key again. The server restarts without it."

    /// Settings' FlightAware footer, quietly: what AeroAPI's Personal plan
    /// includes free. FlightAware's figure (flightaware.com/commercial/aeroapi,
    /// checked December 2026: "up to $5 free per month"); the web UI says the
    /// same (frontend/src/components/setup/guide.ts, FREE_USE).
    static let freeUseText =
        "AeroAPI's Personal plan includes $5 of free use every month, plenty for one person following many flights; the spend caps stop polling at the limits you set."

    /// The Overview's setup card while there's no key (KeySetupCard): its
    /// title and one sentence; with real flights saved, that they stopped.
    /// The web UI's Overview says the same (frontend/src/model/setup-copy.ts,
    /// keyPrompt).
    static func setupCopy(liveFlights: Int) -> (title: String, text: String) {
        guard liveFlights > 0 else {
            return (
                "Add a FlightAware key for real flights",
                "Until then, flights are Preview flights: made up, and free."
            )
        }
        let one = liveFlights == 1
        return (
            "Add a FlightAware key to start real flights again",
            "Your \(liveFlights) real flight\(one ? "" : "s") stopped updating, and \(one ? "picks" : "pick") up where \(one ? "it" : "they") left off once there\u{2019}s a key."
        )
    }

    /// Whether the Overview leads with the setup card: no key in the Keychain.
    static func needsSetup(_ provider: ProviderSettings) -> Bool { !provider.hasKey }

    /// guide.json, if it reads and is a version this app knows; nil otherwise (the fallback shows).
    static func decode(_ data: Data) -> KeyGuideDocument? {
        guard let guide = try? JSONDecoder().decode(KeyGuideDocument.self, from: data),
            guide.version == version, !guide.steps.isEmpty
        else { return nil }
        return guide
    }

    /// guide.json from the website, or nil when it can't be read (offline, an error, another version).
    static func fetch(session: URLSession = .shared) async -> KeyGuideDocument? {
        var request = URLRequest(url: guideURL, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 15)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        guard let (data, response) = try? await session.data(for: request),
            (response as? HTTPURLResponse)?.statusCode == 200
        else { return nil }
        return decode(data)
    }
}

/// The guide, read once while the app runs: Settings asks for it each time it
/// shows with no key, and only a failed read is tried again.
@Observable
final class KeyGuideLoader {
    enum State: Equatable {
        case loading
        case loaded(KeyGuideDocument)
        case unavailable
    }

    static let shared = KeyGuideLoader()

    private(set) var state: State = .loading
    private let read: @Sendable () async -> KeyGuideDocument?

    init(
        state: State = .loading,
        read: @escaping @Sendable () async -> KeyGuideDocument? = { await KeyGuide.fetch() }
    ) {
        self.state = state
        self.read = read
    }

    /// Reads the guide unless it's already read.
    func load() async {
        if case .loaded = state { return }
        state = await read().map(State.loaded) ?? .unavailable
    }
}
