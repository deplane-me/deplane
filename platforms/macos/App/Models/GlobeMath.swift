import CoreGraphics
import CoreLocation
import Foundation

/// MapKit's camera over the globe: looking at `center` from `distance`
/// metres, tilted `pitch` degrees from straight down (heading north).
nonisolated struct GlobeCamera: Equatable, Sendable {
    var latitude: Double
    var longitude: Double
    var distance: Double
    var pitch: Double

    var center: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: latitude, longitude: longitude) }
}

/// Where places land on MKMapSnapshotter's satellite globe, so the Overview
/// can draw a route over the snapshot: a perspective view from the camera,
/// its focal length 1.868 times the image's height (measured on macOS 26
/// against the imagery's cities, as deplane-ios's MapProjection does on the
/// iPhone, where it's 1.89).
nonisolated enum GlobeMath {
    static let earth = 6_371_000.0
    static let focal = 1.868

    private typealias Vector = (x: Double, y: Double, z: Double)

    private static func unit(_ c: CLLocationCoordinate2D) -> Vector {
        let lat = c.latitude * .pi / 180
        let lon = c.longitude * .pi / 180
        return (cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat))
    }

    private static func dot(_ a: Vector, _ b: Vector) -> Double { a.x * b.x + a.y * b.y + a.z * b.z }
    private static func plus(_ a: Vector, _ b: Vector) -> Vector { (a.x + b.x, a.y + b.y, a.z + b.z) }
    private static func times(_ a: Vector, _ k: Double) -> Vector { (a.x * k, a.y * k, a.z * k) }

    /// The eye and its axes: right (east at the centre), up on the screen, forward.
    private static func frame(_ camera: GlobeCamera) -> (eye: Vector, right: Vector, up: Vector, forward: Vector) {
        let up = unit(camera.center)
        let lat = camera.latitude * .pi / 180
        let lon = camera.longitude * .pi / 180
        let east: Vector = (-sin(lon), cos(lon), 0)
        let north: Vector = (-sin(lat) * cos(lon), -sin(lat) * sin(lon), cos(lat))
        let pitch = camera.pitch * .pi / 180
        let back = plus(times(up, cos(pitch)), times(north, -sin(pitch)))
        let eye = plus(times(up, earth), times(back, camera.distance))
        let forward = times(back, -1)
        let screenUp = plus(times(north, cos(pitch)), times(up, sin(pitch)))
        return (eye, east, screenUp, forward)
    }

    /// Where `c` shows in an image of `size` from `camera`; nil behind the globe.
    static func point(_ c: CLLocationCoordinate2D, camera: GlobeCamera, size: CGSize) -> CGPoint? {
        let f = frame(camera)
        let u = unit(c)
        let p = times(u, earth)
        let toEye = plus(f.eye, times(p, -1))
        guard dot(u, toEye) > 0 else { return nil }
        let v = times(toEye, -1)
        let depth = dot(v, f.forward)
        guard depth > 0 else { return nil }
        let focal = focal * Double(size.height)
        return CGPoint(
            x: Double(size.width) / 2 + focal * dot(v, f.right) / depth,
            y: Double(size.height) / 2 - focal * dot(v, f.up) / depth)
    }

    /// The Earth's outline as the camera sees it (its horizon), for the
    /// drawn globe when there's no snapshot.
    static func horizon(camera: GlobeCamera, size: CGSize, samples: Int = 180) -> [CGPoint] {
        let f = frame(camera)
        let distance = dot(f.eye, f.eye).squareRoot()
        let axis = times(f.eye, 1 / distance)
        let centre = times(axis, earth * earth / distance)
        let radius = earth * (1 - earth * earth / (distance * distance)).squareRoot()
        // Two directions across the horizon's plane.
        let a = f.right
        let b = (
            axis.y * a.z - axis.z * a.y, axis.z * a.x - axis.x * a.z, axis.x * a.y - axis.y * a.x
        )
        let focal = focal * Double(size.height)
        return (0...samples).compactMap { index in
            let angle = Double(index) / Double(samples) * 2 * .pi
            let p = plus(centre, plus(times(a, radius * cos(angle)), times(b, radius * sin(angle))))
            let v = plus(p, times(f.eye, -1))
            let depth = dot(v, f.forward)
            guard depth > 0 else { return nil }
            return CGPoint(
                x: Double(size.width) / 2 + focal * dot(v, f.right) / depth,
                y: Double(size.height) / 2 - focal * dot(v, f.up) / depth)
        }
    }

    /// How far down the image the Earth's limb starts: the horizon's highest point.
    static func limbTop(camera: GlobeCamera, size: CGSize) -> CGFloat {
        horizon(camera: camera, size: size).map(\.y).min() ?? 0
    }

    // MARK: Routes

    /// The angle between two places, in radians.
    static func arc(_ a: CLLocationCoordinate2D, _ b: CLLocationCoordinate2D) -> Double {
        acos(min(1, max(-1, dot(unit(a), unit(b)))))
    }

    /// The place `fraction` of the way along the great circle from `a` to `b`.
    static func along(_ a: CLLocationCoordinate2D, _ b: CLLocationCoordinate2D, fraction: Double)
        -> CLLocationCoordinate2D
    {
        let angle = arc(a, b)
        guard angle > 1e-9 else { return a }
        let (ua, ub) = (unit(a), unit(b))
        let ka = sin((1 - fraction) * angle) / sin(angle)
        let kb = sin(fraction * angle) / sin(angle)
        let p = plus(times(ua, ka), times(ub, kb))
        return CLLocationCoordinate2D(
            latitude: atan2(p.z, (p.x * p.x + p.y * p.y).squareRoot()) * 180 / .pi,
            longitude: atan2(p.y, p.x) * 180 / .pi)
    }

    /// `count + 1` places along the great circle, both ends among them.
    static func greatCircle(_ a: CLLocationCoordinate2D, _ b: CLLocationCoordinate2D, count: Int = 96)
        -> [CLLocationCoordinate2D]
    {
        (0...count).map { along(a, b, fraction: Double($0) / Double(count)) }
    }

    // MARK: Framing

    /// The Overview's camera for a route: straight down from 20,000 km, at
    /// a place 36° south of the route's middle (or, for one too long to
    /// show, `focus`), so the middle sits under the Earth's limb near the
    /// top of the image, `across` of the way across it, clear of the
    /// verdict. (MapKit flattens a tilt from that far out, which the
    /// projection wouldn't follow, so no tilt.)
    static func camera(
        from a: CLLocationCoordinate2D, to b: CLLocationCoordinate2D, focus: CLLocationCoordinate2D? = nil,
        size: CGSize, across: Double = 0.8
    ) -> GlobeCamera {
        let middle = arc(a, b) > 0.9 ? (focus ?? along(a, b, fraction: 0.5)) : along(a, b, fraction: 0.5)
        let latitude = max(-80, min(80, middle.latitude - 36))
        var camera = GlobeCamera(latitude: latitude, longitude: middle.longitude, distance: 20_000_000, pitch: 0)
        // Moved west or east until the middle sits `across` the width (bisection).
        let target = Double(size.width) * across
        var low = -60.0
        var high = 60.0
        for _ in 0..<30 {
            let shift = (low + high) / 2
            camera.longitude = normalized(middle.longitude + shift)
            guard let x = point(middle, camera: camera, size: size)?.x else { break }
            // Moving the camera east moves the place west on the screen.
            if Double(x) > target { low = shift } else { high = shift }
        }
        return camera
    }

    static func normalized(_ longitude: Double) -> Double {
        var value = longitude.truncatingRemainder(dividingBy: 360)
        if value > 180 { value -= 360 }
        if value < -180 { value += 360 }
        return value
    }
}
