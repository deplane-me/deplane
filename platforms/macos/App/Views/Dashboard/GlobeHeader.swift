import AppKit
import CoreLocation
import MapKit
import SwiftUI

/// The top of the Overview: the satellite globe, as the iPhone app's Home,
/// with the tracked flight that's in the air (or the next to leave) as a
/// great-circle route: solid white on the part flown, dotted on the rest, a
/// ring at each end, and the plane where it's estimated to be. Not
/// interactive: a snapshot of MapKit's 3D imagery (MKMapSnapshotter, which
/// the snapshot hook can draw, where a live MKMapView's Metal layer comes
/// out blank), with the route drawn over it by GlobeMath's projection. Darkened
/// towards the bottom into the board. The snapshots are kept
/// (`GlobeSnapshots`): the Overview is made again each time it's shown, and
/// shows the globe it had at once; the first one fades in from the board.
/// Without a snapshot (MapKit offline), a drawn globe: its limb filled dark
/// blue with a thin sky-blue rim. In light (Settings › Appearance), the
/// Earth is washed towards the paper and cut out of space, with a hairline
/// limb, and the route is in ink.
struct GlobeHeader: View {
    let flight: TrackedFlight?
    var height: CGFloat = 300

    /// The snapshot last loaded here, shown while another loads.
    @State private var snapshot: NSImage?
    @State private var shown: String?
    @State private var failed = false
    @Environment(\.colorScheme) private var colorScheme

    /// The image is this much taller than wide (so the Earth is wider than
    /// the header); the header shows it from just above the limb.
    private static let aspect: CGFloat = 1.1
    private static let space: CGFloat = 24

    var body: some View {
        GeometryReader { geometry in
            let width = max(1, geometry.size.width.rounded())
            let size = CGSize(width: width, height: (width * Self.aspect).rounded())
            let route = Route(flight: flight)
            let camera = route.camera(size: size)
            let key = "\(Int(size.width))/\(camera.latitude.rounded())/\(camera.longitude.rounded())"
            let image = GlobeSnapshots.shared.image(for: key) ?? snapshot ?? GlobeSnapshots.shared.latest
            ZStack(alignment: .topLeading) {
                if failed {
                    DrawnGlobe(camera: camera, size: size, light: light)
                } else if let image {
                    Image(nsImage: image)
                        .resizable()
                        .frame(width: size.width, height: size.height)
                        // Quiet, as the mock's night limb: desaturated and
                        // dimmed towards the Board, so a sunlit Earth doesn't
                        // outshine the board's words. In light, washed
                        // towards the paper, as an atlas's.
                        .saturation(light ? 0.7 : 0.55)
                        .overlay(Board.bg.opacity(light ? 0.6 : 0.5))
                        .clipShape(Self.clip(light: light, camera: camera, size: size))
                        .transition(.opacity)
                }
                if light {
                    // The limb as a hairline, so the Earth's edge reads on paper.
                    Self.earth(camera: camera, size: size).stroke(Board.line, lineWidth: 1)
                }
                if let route {
                    RouteOverlay(route: route, camera: camera, size: size, light: light)
                }
            }
            .frame(width: size.width, height: size.height, alignment: .topLeading)
            .offset(y: -top(route: route, camera: camera, size: size))
            .frame(width: width, height: height, alignment: .topLeading)
            .clipped()
            .animation(.easeOut(duration: 0.4), value: image == nil)
            .task(id: key) {
                guard shown != key, GlobeSnapshots.shared.image(for: key) == nil else {
                    shown = key
                    return
                }
                // Resizing: wait for the size to settle before asking MapKit.
                try? await Task.sleep(for: .milliseconds(shown == nil ? 0 : 400))
                guard !Task.isCancelled else { return }
                await load(camera: camera, size: size, key: key)
            }
        }
        .frame(height: height)
        .overlay(alignment: .bottom) {
            LinearGradient(colors: [Board.bg.opacity(0), Board.bg], startPoint: .top, endPoint: .bottom)
                .frame(height: 110)
        }
        .background(Board.bg)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityText)
    }

    private var light: Bool { colorScheme == .light }

    /// The Earth's outline from `camera`, in the image's coordinates.
    private static func earth(camera: GlobeCamera, size: CGSize) -> Path {
        var path = Path()
        path.addLines(GlobeMath.horizon(camera: camera, size: size))
        path.closeSubpath()
        return path
    }

    /// In light, space is the paper: the Earth alone. In dark, the whole
    /// image, space and all.
    private static func clip(light: Bool, camera: GlobeCamera, size: CGSize) -> Path {
        light ? earth(camera: camera, size: size) : Path(CGRect(origin: .zero, size: size))
    }

    /// Where the header starts in the image: just above the limb, or lower
    /// if that's what puts the route's middle `routeY` down the header (in
    /// the toolbar's clear, beside the next poll).
    private func top(route: Route?, camera: GlobeCamera, size: CGSize) -> CGFloat {
        let limb = GlobeMath.limbTop(camera: camera, size: size) - Self.space
        guard let route,
            let middle = GlobeMath.point(
                GlobeMath.along(route.origin, route.destination, fraction: 0.5), camera: camera, size: size)
        else { return max(0, limb) }
        return max(0, limb, middle.y - Self.routeY)
    }

    private static let routeY: CGFloat = 148

    private var accessibilityText: String {
        guard let flight, let origin = flight.origin, let destination = flight.destination else {
            return "The globe"
        }
        return "Globe showing \(flight.name) from \(origin.code) to \(destination.code)"
    }

    private func load(camera: GlobeCamera, size: CGSize, key: String) async {
        let options = MKMapSnapshotter.Options()
        options.size = size
        options.camera = MKMapCamera(
            lookingAtCenter: camera.center, fromDistance: camera.distance, pitch: camera.pitch, heading: 0)
        options.preferredConfiguration = MKImageryMapConfiguration(elevationStyle: .realistic)
        options.appearance = NSAppearance(named: .darkAqua)
        do {
            let result = try await MKMapSnapshotter(options: options).start()
            GlobeSnapshots.shared.store(result.image, for: key)
            snapshot = result.image
            shown = key
            failed = false
        } catch {
            failed = true
        }
    }
}

/// The globe's snapshots, by size and camera, for the app's life: the
/// Overview's GlobeHeader is made again whenever the page is shown, and
/// shows the one it had straight away instead of loading it again. A few
/// are kept (window sizes, the route's camera moving), the oldest dropped.
final class GlobeSnapshots {
    static let shared = GlobeSnapshots()

    private let limit: Int
    private var images: [String: NSImage] = [:]
    /// Keys, the most recently used last.
    private var order: [String] = []

    init(limit: Int = 6) {
        self.limit = limit
    }

    func image(for key: String) -> NSImage? {
        guard let image = images[key] else { return nil }
        touch(key)
        return image
    }

    /// The last one stored or shown, for a header that has none of its own yet.
    var latest: NSImage? {
        order.last.flatMap { images[$0] }
    }

    func store(_ image: NSImage, for key: String) {
        images[key] = image
        touch(key)
        while order.count > limit {
            images[order.removeFirst()] = nil
        }
    }

    private func touch(_ key: String) {
        order.removeAll { $0 == key }
        order.append(key)
    }
}

/// The route to draw: its ends, its codes, and where the plane is.
struct Route {
    let origin: CLLocationCoordinate2D
    let destination: CLLocationCoordinate2D
    let originCode: String
    let destinationCode: String
    /// The part flown, 0...1 (0 before it leaves: no plane drawn).
    let flown: Double

    init?(flight: TrackedFlight?) {
        guard let flight, let from = flight.origin, let to = flight.destination,
            let fromLat = from.latitude, let fromLon = from.longitude, let toLat = to.latitude,
            let toLon = to.longitude
        else { return nil }
        origin = CLLocationCoordinate2D(latitude: fromLat, longitude: fromLon)
        destination = CLLocationCoordinate2D(latitude: toLat, longitude: toLon)
        originCode = from.code
        destinationCode = to.code
        flown = FlightLine.flown(flight)
    }

    /// The plane, while it's in the air.
    var plane: CLLocationCoordinate2D? {
        flown > 0 && flown < 1 ? GlobeMath.along(origin, destination, fraction: flown) : nil
    }

    func camera(size: CGSize) -> GlobeCamera {
        // A long route frames the plane (or its start), rounded so it isn't
        // asked for again with every move.
        let focus = (plane ?? origin)
        let rounded = CLLocationCoordinate2D(
            latitude: (focus.latitude / 3).rounded() * 3, longitude: (focus.longitude / 3).rounded() * 3)
        return GlobeMath.camera(from: origin, to: destination, focus: rounded, size: size)
    }
}

extension Optional where Wrapped == Route {
    /// No flight: the Americas, from the same height.
    func camera(size: CGSize) -> GlobeCamera {
        switch self {
        case .some(let route): route.camera(size: size)
        case .none:
            GlobeMath.camera(
                from: CLLocationCoordinate2D(latitude: 40.7, longitude: -74),
                to: CLLocationCoordinate2D(latitude: 37.6, longitude: -122.4), size: size)
        }
    }
}

/// The route over the globe, projected as MapKit draws the imagery.
private struct RouteOverlay: View {
    let route: Route
    let camera: GlobeCamera
    let size: CGSize
    /// On the light globe the line is the board's ink, over a paper casing.
    var light = false

    var body: some View {
        Canvas { context, _ in
            let ink: Color = light ? Board.text : .white
            let casing: Color = light ? Board.bg.opacity(0.8) : .black.opacity(0.45)
            let samples = 120
            let cut = Int((route.flown * Double(samples)).rounded())
            let path = GlobeMath.greatCircle(route.origin, route.destination, count: samples)
            let points = path.map { GlobeMath.point($0, camera: camera, size: size) }
            let flownPath = line(Array(points[0...cut]))
            let rest = line(Array(points[cut...]))
            // The rest: white dots on a faint dark casing, as the iPhone's map.
            context.stroke(
                rest, with: .color(ink.opacity(0.85)),
                style: StrokeStyle(lineWidth: 2, lineCap: .round, dash: [0.1, 6]))
            // The part flown: solid, over its casing.
            if cut > 0 {
                context.stroke(flownPath, with: .color(casing), lineWidth: 4.5)
                context.stroke(flownPath, with: .color(ink), style: StrokeStyle(lineWidth: 2, lineCap: .round))
            }
            for (place, code) in [(route.origin, route.originCode), (route.destination, route.destinationCode)] {
                guard let p = GlobeMath.point(place, camera: camera, size: size) else { continue }
                let ring = Path(ellipseIn: CGRect(x: p.x - 5, y: p.y - 5, width: 10, height: 10))
                context.fill(ring, with: .color(Board.bg))
                context.stroke(ring, with: .color(ink), lineWidth: 2)
                context.draw(
                    Text(code).font(Board.mono(11, .bold)).foregroundColor(ink),
                    at: CGPoint(x: p.x, y: p.y + 17))
            }
            if let plane = route.plane, let p = GlobeMath.point(plane, camera: camera, size: size) {
                context.fill(
                    Path(ellipseIn: CGRect(x: p.x - 13, y: p.y - 13, width: 26, height: 26)),
                    with: .color(Board.sky.opacity(0.25)))
                context.fill(
                    Path(ellipseIn: CGRect(x: p.x - 6, y: p.y - 6, width: 12, height: 12)),
                    with: .color(Board.sky))
                context.stroke(
                    Path(ellipseIn: CGRect(x: p.x - 6, y: p.y - 6, width: 12, height: 12)),
                    with: .color(.white.opacity(0.9)), lineWidth: 1.5)
            }
        }
        .frame(width: size.width, height: size.height)
        .allowsHitTesting(false)
    }

    /// Consecutive visible points joined; a gap where the line goes behind the globe.
    private func line(_ points: [CGPoint?]) -> Path {
        var path = Path()
        var open = false
        for point in points {
            guard let point else {
                open = false
                continue
            }
            if open { path.addLine(to: point) } else { path.move(to: point) }
            open = true
        }
        return path
    }
}

/// The globe drawn, when there's no snapshot: the Earth's limb from the
/// same camera, a dark blue fill and a thin sky-blue rim, on black (in
/// light, a pale blue-grey on the paper).
private struct DrawnGlobe: View {
    let camera: GlobeCamera
    let size: CGSize
    var light = false

    private var fill: [Color] {
        light
            ? [Color(hex: 0xDCE6F0), Color(hex: 0xCBD8E5), Color(hex: 0xBFCDDC)]
            : [Color(hex: 0x20466E), Color(hex: 0x142C47), Color(hex: 0x0D1828)]
    }

    var body: some View {
        Canvas { context, _ in
            let horizon = GlobeMath.horizon(camera: camera, size: size)
            guard let first = horizon.first else { return }
            var earth = Path()
            earth.move(to: first)
            for point in horizon.dropFirst() { earth.addLine(to: point) }
            earth.closeSubpath()
            let bounds = earth.boundingRect
            context.fill(
                earth,
                with: .radialGradient(
                    Gradient(colors: fill),
                    center: CGPoint(x: bounds.midX, y: bounds.maxY), startRadius: 0,
                    endRadius: max(bounds.width, bounds.height) * 0.7))
            context.stroke(earth, with: .color(Board.sky.opacity(0.45)), lineWidth: 1.5)
        }
        .frame(width: size.width, height: size.height)
        .background(light ? Board.bg : Color.black)
    }
}
