// Slackwater — MIT. Subordinate tide stations.
import Foundation

public enum SubordinateTideCurveError: Error, Equatable {
    case invalidWindow
    case outsideWindow
}

/// A prepared subordinate tide height evaluator for an inclusive time window.
public struct SubordinateTideCurve: Sendable {
    fileprivate let from: Date
    fileprivate let to: Date
    fileprivate let filtered: [TideExtreme]
    fileprivate let raw: [TideExtreme]

    /// Height in metres, equal to the first sample of a one-second timeline starting at `at`.
    public func height(at: Date) throws(SubordinateTideCurveError) -> Double {
        guard at >= from && at <= to else { throw .outsideWindow }
        let end = at.addingTimeInterval(1)
        let items = makeTimeline(from: at, to: end, step: 1).items
        let knots = tideKnots(first: items.first!, last: items.last!) { from, to, prominence in
            let turns = prominence == 0 ? raw : filtered
            let lower = turns.firstIndexAfter { $0.time < from }
            let upper = turns.firstIndexAfter { $0.time <= to }
            return Array(turns[lower..<upper])
        }
        return halfCosineCurve(through: knots, on: [items[0]])[0].value
    }
}

/// A subordinate tide station: no constituents of its own. NOAA publishes time
/// corrections and a height correction against a reference station's highs and
/// lows; the curve between two corrected extremes is a half-cosine, which is how
/// NOAA draws it too. Accuracy is a different class from a harmonic station's.
public struct SubordinateTideStation: Sendable {
    public enum HeightOffset: Sendable {
        /// Multiply the reference height above chart datum.
        case ratio(high: Double, low: Double)
        /// Add metres to the reference height.
        case fixed(high: Double, low: Double)
    }

    let reference: Station
    public let highTimeOffset: TimeInterval
    public let lowTimeOffset: TimeInterval
    public let height: HeightOffset

    public init(reference: Station, highTimeOffset: TimeInterval, lowTimeOffset: TimeInterval, height: HeightOffset) {
        self.reference = reference
        self.highTimeOffset = highTimeOffset
        self.lowTimeOffset = lowTimeOffset
        self.height = height
    }

    /// The reference's extremes, time-shifted and height-corrected. Sorted, because
    /// unequal high/low offsets can reorder neighbours.
    public func extremes(from: Date, to: Date) -> [TideExtreme] {
        extremes(from: from, to: to, prominenceThreshold: 0.01)
    }

    private func extremes(from: Date, to: Date, prominenceThreshold: Double) -> [TideExtreme] {
        let pad = max(abs(highTimeOffset), abs(lowTimeOffset)) + 3600
        return reference.extremes(from: from.addingTimeInterval(-pad), to: to.addingTimeInterval(pad),
                                  prominenceThreshold: prominenceThreshold)
            .map(correct)
            .filter { $0.time >= from && $0.time <= to }
            .sorted { $0.time < $1.time }
    }

    private func correct(_ e: TideExtreme) -> TideExtreme {
        let isHigh = e.kind == .high
        let time = e.time.addingTimeInterval(isHigh ? highTimeOffset : lowTimeOffset)
        let h: Double
        switch height {
        case .ratio(let high, let low): h = e.height * (isHigh ? high : low)
        case .fixed(let high, let low): h = e.height + (isHigh ? high : low)
        }
        return TideExtreme(time: time, height: h, kind: e.kind)
    }

    /// Height series (metres) on the same floored/ceiled timeline as `Station.heights`.
    public func heights(from: Date, to: Date, step: TimeInterval = 600) -> [TidePoint] {
        curve(from: from, to: to, step: step).map { TidePoint(time: $0.time, height: $0.height) }
    }

    /// dh/dt (metres/hour) on the same timeline as `heights`.
    public func rates(from: Date, to: Date, step: TimeInterval = 600) -> [TideRatePoint] {
        curve(from: from, to: to, step: step).map { TideRatePoint(time: $0.time, rate: $0.rate) }
    }

    /// Find turning points for repeated height readings from `from` through `to`.
    public func curve(from: Date, to: Date) throws(SubordinateTideCurveError) -> SubordinateTideCurve {
        guard from <= to, timelineBounds(from: from, to: to.addingTimeInterval(1), step: 1) != nil
        else { throw .invalidWindow }
        let first = makeTimeline(from: from, to: from, step: 1).items.first!
        let last = makeTimeline(from: to, to: to.addingTimeInterval(1), step: 1).items.last!
        let reach = tideReaches.last!
        return SubordinateTideCurve(from: from, to: to,
                                    filtered: extremes(from: first.addingTimeInterval(-reach),
                                                       to: last.addingTimeInterval(reach)),
                                    raw: rawTurns(around: first, last, query: extremes))
    }

    private func curve(from: Date, to: Date, step: TimeInterval) -> [(time: Date, height: Double, rate: Double)] {
        let items = makeTimeline(from: from, to: to, step: step).items
        guard let first = items.first, let last = items.last else { return [] }
        let knots = tideKnots(first: first, last: last, query: extremes)
        return halfCosineCurve(through: knots, on: items)
            .map { (time: $0.time, height: $0.value, rate: $0.rate) }
    }
}

/// How far past a timeline to look for the tides its curve runs between. Most are within 15 h,
/// but where a diurnal tide weakens, neighbours can be over 21 h apart. Tides further apart than
/// the last reach have the reference's smaller turns drawn between them.
private let tideReaches = [15.0 * 3600, 36.0 * 3600]
/// How far to look for the turns of a slower tide: a year, the slowest cycle (SA) in the catalog.
private let maxTurnReach = 366.0 * 86_400

private typealias TurnQuery = (_ from: Date, _ to: Date, _ prominence: Double) -> [TideExtreme]

/// The tides around `first...last`, with every turn of the reference added wherever tides are more
/// than 36 h apart. Turns under the threshold must not stand in for a tide within reach: the high and
/// low corrections can move such a pair far apart. Each gap is decided by its own length, so every
/// request draws it the same way.
private func tideKnots(first: Date, last: Date, query: TurnQuery) -> [(time: Date, value: Double)] {
    var tides: [TideExtreme] = []
    for reach in tideReaches {
        tides = query(first.addingTimeInterval(-reach), last.addingTimeInterval(reach), 0.01)
        if tides.surround(first, last), !zip(tides, tides.dropFirst()).contains(where: isWideGap) {
            return tides.map { ($0.time, $0.height) }
        }
    }
    let turns = rawTurns(around: first, last, query: query)
    guard let start = tides.first, let end = tides.last else { return turns.map { ($0.time, $0.height) } }
    var knots = turns.filter { $0.time < start.time }
    for (tide, next) in zip(tides, tides.dropFirst()) {
        knots.append(tide)
        if isWideGap(tide, next) { knots += turns.filter { $0.time > tide.time && $0.time < next.time } }
    }
    knots.append(end)
    knots += turns.filter { $0.time > end.time }
    return knots.map { ($0.time, $0.height) }
}

private func isWideGap(_ tide: TideExtreme, _ next: TideExtreme) -> Bool {
    next.time.timeIntervalSince(tide.time) > tideReaches.last!
}

private func rawTurns(around first: Date, _ last: Date, query: TurnQuery) -> [TideExtreme] {
    var reach = tideReaches.last!
    while true {
        let turns = query(first.addingTimeInterval(-reach), last.addingTimeInterval(reach), 0)
        if turns.surround(first, last) || reach == maxTurnReach { return turns }
        reach = min(reach * 2, maxTurnReach)
    }
}

private extension Array where Element == TideExtreme {
    func surround(_ start: Date, _ end: Date) -> Bool {
        count >= 2 && first!.time <= start && last!.time >= end
    }

    func firstIndexAfter(_ precedes: (TideExtreme) -> Bool) -> Int {
        var lower = startIndex, upper = endIndex
        while lower < upper {
            let middle = lower + (upper - lower) / 2
            if precedes(self[middle]) { lower = middle + 1 } else { upper = middle }
        }
        return lower
    }
}

/// Half-cosine between each pair of neighbouring knots: v(t) = mid + half·cos(π·u),
/// u = (t − t₁)/(t₂ − t₁). It is how NOAA draws a subordinate's curve too. Outside
/// the bracketed span (a caller's knots don't reach, or there are none that do) the
/// nearest knot's value holds flat. `rate` is dv/dt per hour, zero where clamped.
func halfCosineCurve(through knots: [(time: Date, value: Double)], on items: [Date])
    -> [(time: Date, value: Double, rate: Double)] {
    guard knots.count >= 2 else { return items.map { ($0, knots.first?.value ?? 0, 0) } }
    var i = 0
    return items.map { t in
        let s = t.timeIntervalSince1970
        while i + 2 < knots.count && knots[i + 1].time.timeIntervalSince1970 <= s { i += 1 }
        let t1 = knots[i].time.timeIntervalSince1970, t2 = knots[i + 1].time.timeIntervalSince1970
        let v1 = knots[i].value, v2 = knots[i + 1].value
        let u = min(1, max(0, (s - t1) / (t2 - t1)))
        let mid = (v1 + v2) / 2, half = (v1 - v2) / 2
        let clamped = s < t1 || s > t2
        return (t, mid + half * cos(.pi * u),
                clamped ? 0 : -half * .pi / (t2 - t1) * sin(.pi * u) * 3600)
    }
}
