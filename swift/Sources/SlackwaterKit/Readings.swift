// Slackwater — MIT. What the water is doing at an instant, read from a sampled
// current series and its events. Mirrors packages/engine/src/readings/{series,current}.ts.
import Foundation

/// The indices of the samples bracketing `time`: the last at or before it and the one after; nil outside the samples.
func bracket<T>(_ points: [T], at time: Date, _ instant: (T) -> Date) -> (lo: Int, hi: Int)? {
    var lo = 0, hi = points.count - 1
    guard hi >= 0, time >= instant(points[0]), time <= instant(points[hi]) else { return nil }
    while hi - lo > 1 {
        let mid = (lo + hi) / 2
        if instant(points[mid]) <= time { lo = mid } else { hi = mid }
    }
    return (lo, hi)
}

/// `value` at `time`, linearly interpolated between sorted samples; nil outside them.
func interpolate<T>(_ points: [T], at time: Date, _ instant: (T) -> Date, _ value: (T) -> Double) -> Double? {
    guard let pair = bracket(points, at: time, instant) else { return nil }
    let a = points[pair.lo], b = points[pair.hi]
    let span = instant(b).timeIntervalSince(instant(a))
    return span == 0 ? value(a) : value(a) + (value(b) - value(a)) * time.timeIntervalSince(instant(a)) / span
}

/// Whether two instants fall within one second, counted in whole milliseconds as the TypeScript engine's dates are.
func withinOneSecond(_ a: Date, _ b: Date) -> Bool {
    abs((a.timeIntervalSince1970 * 1000).rounded() - (b.timeIntervalSince1970 * 1000).rounded()) <= 1000
}

/// The full current vector at an instant.
public struct CurrentVector: Sendable, Equatable {
    public let magnitude: Double
    /// Predicted set in degrees true; nil at zero speed or when unknown.
    public let direction: Double?
    public init(magnitude: Double, direction: Double?) { self.magnitude = magnitude; self.direction = direction }
}

/// The phase of the tide a current reading falls in.
public enum CurrentState: Sendable, Equatable { case slack, maxFlood, maxEbb, minFlood, minEbb, flooding, ebbing }

/// The lead reading at an instant: phase, signed major-axis speed, and the full vector.
public struct CurrentReading: Sendable, Equatable {
    public let state: CurrentState
    public let speed: Double
    public let magnitude: Double
    /// Predicted set in degrees true; nil at zero speed or when unknown.
    public let direction: Double?
    public init(state: CurrentState, speed: Double, magnitude: Double, direction: Double?) {
        self.state = state; self.speed = speed; self.magnitude = magnitude; self.direction = direction
    }
}

/// The 16 compass points as abbreviations, clockwise from north.
public let compassPoints = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split(separator: " ").map(String.init)

/// The 16 compass points as spoken words, in the order of `compassPoints`.
public let spokenCompassPoints = [
    "north", "north-northeast", "northeast", "east-northeast",
    "east", "east-southeast", "southeast", "south-southeast",
    "south", "south-southwest", "southwest", "west-southwest",
    "west", "west-northwest", "northwest", "north-northwest",
]

/// The index into the compass point lists nearest a bearing in degrees; a non-finite bearing reads as north.
public func compassIndex(_ degrees: Double) -> Int {
    guard degrees.isFinite else { return 0 }
    // Rounds halves up, as JavaScript's Math.round does, so a bearing reads the same on every platform.
    let x = degrees.truncatingRemainder(dividingBy: 360) / 22.5
    let floor = x.rounded(.down)
    let nearest = Int(x - floor >= 0.5 ? floor + 1 : floor)
    return (nearest % 16 + 16) % 16
}

/// A bearing in degrees true as a 16-point compass abbreviation.
public func compassPoint(_ degrees: Double) -> String { compassPoints[compassIndex(degrees)] }

extension CurrentPoint {
    /// The magnitude a reading may trust, or nil for a one-axis sample whose set comes from the published bearings.
    /// A zero sample is a zero vector either way, and reads as one so a vector series can turn through it.
    fileprivate var knownMagnitude: Double? {
        !magnitudeIsKnown && direction == nil && magnitude == abs(speed) && magnitude != 0 ? nil : magnitude
    }
    fileprivate var isUnknownVector: Bool { magnitudeIsKnown && direction == nil && magnitude > 0 }
}

extension Array where Element == CurrentPoint {
    /// Signed speed at `time`, linearly interpolated; nil outside the series.
    public func speed(at time: Date) -> Double? { interpolate(self, at: time, \.time, \.speed) }

    /// The current vector at `time`, interpolated through bearings; nil outside the series.
    /// A scalar sample with no direction takes `flood` or `ebb` by its sign.
    public func vector(at time: Date, flood: Double?, ebb: Double?) -> CurrentVector? {
        guard let speed = speed(at: time), let pair = bracket(self, at: time, \.time) else { return nil }
        func vector(_ magnitude: Double, _ direction: Double?) -> CurrentVector {
            CurrentVector(magnitude: magnitude, direction: magnitude > 1e-9 ? direction : nil)
        }
        let a = self[pair.lo], b = self[pair.hi]
        let span = b.time.timeIntervalSince(a.time)
        let mix = span == 0 ? 0 : time.timeIntervalSince(a.time) / span
        if mix == 0 || mix == 1 {
            let p = mix == 0 ? a : b
            guard let magnitude = p.knownMagnitude else { return vector(abs(speed), speed >= 0 ? flood : ebb) }
            return vector(magnitude, p.direction)
        }
        if a.isUnknownVector || b.isUnknownVector {
            let am = a.knownMagnitude ?? abs(a.speed), bm = b.knownMagnitude ?? abs(b.speed)
            return vector(am + (bm - am) * mix, nil)
        }
        // Scalar phase bearings need not be reciprocal; their reversal must not synthesize crossflow.
        let axialReversal = !a.magnitudeIsKnown && !b.magnitudeIsKnown && a.knownMagnitude == abs(a.speed) && b.knownMagnitude == abs(b.speed) && a.speed * b.speed < 0
        guard let am = a.knownMagnitude, let bm = b.knownMagnitude, !axialReversal else {
            let direction = axialReversal ? ((speed >= 0) == (a.speed >= 0) ? a : b).direction : speed >= 0 ? flood : ebb
            return vector(abs(speed), direction)
        }
        if (am != 0 && a.direction == nil) || (bm != 0 && b.direction == nil) {
            return CurrentVector(magnitude: am + (bm - am) * mix, direction: nil)
        }
        // Interpolate vectors so north crossings and opposing flows retain their physical meaning.
        let radians = Double.pi / 180
        let ad = (a.direction ?? 0) * radians, bd = (b.direction ?? 0) * radians
        let x = am * sin(ad) * (1 - mix) + bm * sin(bd) * mix
        let y = am * cos(ad) * (1 - mix) + bm * cos(bd) * mix
        let bearing = (atan2(x, y) / radians).truncatingRemainder(dividingBy: 360)
        return vector(hypot(x, y), (bearing + 360).truncatingRemainder(dividingBy: 360))
    }
}

private func hasIndependentSpeed(_ point: CurrentPoint) -> Bool {
    (point.magnitudeIsKnown && point.magnitude > 0) || point.magnitude > abs(point.speed) + 1e-9
}

private func rotaryAt(_ points: [CurrentPoint], time: Date) -> Bool {
    guard let first = points.first, let last = points.last else { return false }
    let clamped = min(max(time, first.time), last.time)
    guard let pair = bracket(points, at: clamped, \.time) else { return false }
    let a = points[pair.lo], b = points[pair.hi]
    let relevant = a.time == clamped ? [a] : b.time == clamped ? [b] : [a, b]
    return relevant.contains(where: hasIndependentSpeed)
}

/// The lead reading at `time`: slack or extremum within a second of an event, otherwise the flooding or ebbing phase.
public func readCurrent(at time: Date, timeline: [CurrentPoint], events: [CurrentEvent],
                        flood: Double?, ebb: Double?) -> CurrentReading? {
    guard let speed = timeline.speed(at: time),
          let vector = timeline.vector(at: time, flood: flood, ebb: ebb) else { return nil }
    let state: CurrentState
    if events.contains(where: { $0.kind == .slack && withinOneSecond($0.time, time) &&
        ($0.verifiedZero || !rotaryAt(timeline, time: $0.time) || (timeline.vector(at: $0.time, flood: flood, ebb: ebb)?.magnitude ?? .infinity) < 1e-9) }) {
        state = .slack
    } else if let event = events.first(where: { $0.kind != .slack && withinOneSecond($0.time, time) }) {
        switch event.kind {
        case .maxFlood: state = .maxFlood
        case .maxEbb: state = .maxEbb
        case .minFlood: state = .minFlood
        case .minEbb: state = .minEbb
        case .slack: state = .slack
        }
    } else {
        state = speed >= 0 ? .flooding : .ebbing
    }
    return CurrentReading(state: state, speed: speed, magnitude: vector.magnitude, direction: vector.direction)
}

extension Array where Element == CurrentEvent {
    /// One kind's maxima as unsigned speeds, so floods rank against floods and ebbs against ebbs.
    public func maxSpeeds(_ kind: CurrentEventKind) -> [Double] { filter { $0.kind.isMaximum && $0.kind == kind }.map { abs($0.speed) } }
}

/// The default full-speed threshold for slack windows, in knots.
public let defaultSlackThreshold = 0.5

/// A span of workable water around one or more slacks.
public struct SlackWindow: Sendable, Equatable {
    public let start: Date
    public let end: Date
    public init(start: Date, end: Date) { self.start = start; self.end = end }
}

/// Where the straight line between one sample inside the ±`threshold` band and one outside it crosses the band's edge.
/// Signed, so a pair either side of a reversal crosses on the outside sample's side rather than at a mirrored speed.
private func bandCrossing(_ a: CurrentPoint, _ b: CurrentPoint, threshold: Double) -> Date {
    let outside = abs(a.speed) > threshold ? a.speed : b.speed
    let edge = outside > 0 ? threshold : -threshold
    let f = (edge - a.speed) / (b.speed - a.speed)
    return a.time.addingTimeInterval(b.time.timeIntervalSince(a.time) * f)
}

/// The workable window around a slack: where full current speed stays within `threshold`, clamped to the series and widened to hold the slack.
/// Nil for a slack outside the series, between two out-of-band samples of one sign, or at a threshold at or below zero.
public func slackWindow(_ points: [CurrentPoint], around slack: Date, threshold: Double) -> SlackWindow? {
    if points.contains(where: { ($0.magnitudeIsKnown && $0.magnitude > 0) || $0.magnitude > abs($0.speed) + 1e-9 }) {
        return rotaryWindows(points, threshold: threshold).first { $0.start <= slack && slack <= $0.end }
    }
    guard threshold > 0, let first = points.first, let last = points.last,
          slack >= first.time, slack <= last.time else { return nil }
    let i = points.lastIndex(where: { $0.time <= slack }) ?? 0
    let k: Int
    if abs(points[i].speed) <= threshold { k = i }
    else if i + 1 < points.count, abs(points[i + 1].speed) <= threshold { k = i + 1 }
    else if i + 1 < points.count, (points[i].speed > 0) != (points[i + 1].speed > 0) {
        // A reversal between two out-of-band samples crosses the band along the straight segment of signed speed.
        let a = points[i], b = points[i + 1]
        let span = abs(a.speed) + abs(b.speed), dt = b.time.timeIntervalSince(a.time)
        return SlackWindow(start: min(a.time.addingTimeInterval(dt * (abs(a.speed) - threshold) / span), slack),
                           end: max(a.time.addingTimeInterval(dt * (abs(a.speed) + threshold) / span), slack))
    }
    else { return nil }
    var start = first.time
    var a = k
    while a > 0 {
        if abs(points[a - 1].speed) > threshold { start = bandCrossing(points[a - 1], points[a], threshold: threshold); break }
        a -= 1
    }
    var end = last.time
    var b = k
    while b < points.count - 1 {
        if abs(points[b + 1].speed) > threshold { end = bandCrossing(points[b], points[b + 1], threshold: threshold); break }
        b += 1
    }
    return SlackWindow(start: min(start, slack), end: max(end, slack))
}

/// Windows in chronological order merged into runs: a window joins the run before it when it starts at or before that run ends.
public func mergeWindows(_ windows: [SlackWindow]) -> [SlackWindow] {
    var runs: [SlackWindow] = []
    for w in windows {
        if let last = runs.last, w.start <= last.end {
            runs[runs.count - 1] = SlackWindow(start: last.start, end: max(last.end, w.end))
        } else {
            runs.append(w)
        }
    }
    return runs
}

private func rotaryWindows(_ points: [CurrentPoint], threshold: Double) -> [SlackWindow] {
    guard threshold > 0, let first = points.first else { return [] }
    if points.count == 1 { return first.magnitude <= threshold ? [SlackWindow(start: first.time, end: first.time)] : [] }
    var windows: [SlackWindow] = []
    for i in 0..<(points.count - 1) {
        let pair = [points[i], points[i + 1]], start = pair[0].time
        let duration = pair[1].time.timeIntervalSince(start)
        guard duration > 0 else { continue }
        func speed(_ f: Double) -> Double { pair.vector(at: start.addingTimeInterval(duration * f), flood: nil, ebb: nil)!.magnitude }
        let q0 = pow(speed(0), 2), qm = pow(speed(0.5), 2), q1 = pow(speed(1), 2)
        let a = 2 * (q0 + q1 - 2 * qm), b = q1 - q0 - a
        let mid = a > 1e-15 ? max(0, min(1, -b / (2 * a))) : (q0 <= q1 ? 0 : 1)
        guard speed(mid) <= threshold else { continue }
        func edge(_ left: Double, _ right: Double, insideAtRight: Bool) -> Double {
            var lo = left, hi = right
            for _ in 0..<32 {
                let f = (lo + hi) / 2
                if (speed(f) <= threshold) == insideAtRight { hi = f } else { lo = f }
            }
            return (lo + hi) / 2
        }
        let left = speed(0) <= threshold ? 0 : edge(0, mid, insideAtRight: true)
        let right = speed(1) <= threshold ? 1 : edge(mid, 1, insideAtRight: false)
        let next = SlackWindow(start: start.addingTimeInterval(duration * left), end: start.addingTimeInterval(duration * right))
        if let previous = windows.last, next.start <= previous.end {
            windows[windows.count - 1] = SlackWindow(start: previous.start, end: max(previous.end, next.end))
        } else { windows.append(next) }
    }
    return windows
}

/// A comfort-current window and the zero-current events it contains.
public struct CurrentWindow: Sendable, Equatable {
    public let start: Date; public let end: Date; public let slackTimes: [Date]
}

/// Measured windows with the actual slack moments falling inside each one.
public func currentWindows(_ points: [CurrentPoint], events: [CurrentEvent], threshold: Double) -> [CurrentWindow] {
    return slackRuns(points, events: events, threshold: threshold).map { window in
        let slacks = events.filter { event in
            event.kind == .slack && window.start <= event.time && event.time <= window.end &&
            readCurrent(at: event.time, timeline: points, events: [event], flood: nil, ebb: nil)?.state == .slack
        }.map(\.time)
        return CurrentWindow(start: window.start, end: window.end, slackTimes: slacks)
    }
}

/// Windows around slack events and qualifying minima, merged into runs; a slack with no window stays an exact instant.
public func slackRuns(_ points: [CurrentPoint], events: [CurrentEvent], threshold: Double) -> [SlackWindow] {
    guard let first = points.first?.time, let last = points.last?.time else { return [] }
    if points.contains(where: hasIndependentSpeed) {
        var sampledVectors: [Date: CurrentPoint] = [:]
        if !events.isEmpty {
            for point in points where point.direction != nil || point.speed == 0 {
                if sampledVectors[point.time] == nil { sampledVectors[point.time] = point }
            }
        }
        let extrema = events.compactMap { event -> CurrentPoint? in
            guard event.kind != .slack, event.time >= first, event.time <= last, !rotaryAt(points, time: event.time) else { return nil }
            guard let sample = sampledVectors[event.time] else { return CurrentPoint(time: event.time, speed: event.speed) }
            guard sample.speed != event.speed, sample.speed != 0, event.speed != 0, sample.speed.sign == event.speed.sign else { return nil }
            return CurrentPoint(time: event.time, speed: event.speed, magnitude: abs(event.speed), direction: sample.direction)
        }
        let times = Set(extrema.map(\.time))
        let augmented = (points.filter { !times.contains($0.time) } + extrema).sorted { $0.time < $1.time }
        var windows = rotaryWindows(augmented, threshold: threshold)
        for event in events where event.kind == .slack && event.time >= first && event.time <= last {
            if readCurrent(at: event.time, timeline: points, events: [event], flood: nil, ebb: nil)?.state == .slack &&
                !windows.contains(where: { $0.start <= event.time && event.time <= $0.end }) {
                windows.append(SlackWindow(start: event.time, end: event.time))
            }
        }
        return windows.sorted { $0.start < $1.start }
    }
    let extrema = events.filter { $0.kind != .slack && $0.time >= first && $0.time <= last }
    let times = Set(extrema.map(\.time))
    let augmented = (points.filter { !times.contains($0.time) } + extrema.map { CurrentPoint(time: $0.time, speed: $0.speed) }).sorted { $0.time < $1.time }
    var windows = events
        .filter { $0.time >= first && $0.time <= last && ($0.kind == .slack ||
            (threshold > 0 && ($0.kind == .minFlood || $0.kind == .minEbb) && abs($0.speed) <= threshold)) }
        .compactMap { event in
            let samples = event.kind == .slack ? points : augmented
            return slackWindow(samples, around: event.time, threshold: threshold)
                ?? (event.kind == .slack ? SlackWindow(start: event.time, end: event.time) : nil)
        }
    if threshold > 0 {
        for (index, point) in augmented.enumerated() where abs(point.speed) <= threshold && (index == 0 || abs(augmented[index - 1].speed) > threshold) {
            if let window = slackWindow(augmented, around: point.time, threshold: threshold) { windows.append(window) }
        }
    }
    return mergeWindows(windows.sorted { $0.start < $1.start })
}
