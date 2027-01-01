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
        let knots = tideKnots(from: at, to: end, first: items.first!, last: items.last!) { from, to, prominence in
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
        let start = from.addingTimeInterval(-tidePad)
        let end = to.addingTimeInterval(1).addingTimeInterval(tidePad)
        return SubordinateTideCurve(from: from, to: to,
                                    filtered: extremes(from: start, to: end),
                                    raw: extremes(from: start, to: end, prominenceThreshold: 0))
    }

    private func curve(from: Date, to: Date, step: TimeInterval) -> [(time: Date, height: Double, rate: Double)] {
        let items = makeTimeline(from: from, to: to, step: step).items
        guard let first = items.first, let last = items.last else { return [] }
        let knots = tideKnots(from: from, to: to, first: first, last: last, query: extremes)
        return halfCosineCurve(through: knots, on: items)
            .map { (time: $0.time, height: $0.value, rate: $0.rate) }
    }
}

private let tidePad = 15.0 * 3600

private func tideKnots(from: Date, to: Date, first: Date, last: Date,
                       query: (Date, Date, Double) -> [TideExtreme]) -> [(time: Date, value: Double)] {
    let start = from.addingTimeInterval(-tidePad), end = to.addingTimeInterval(tidePad)
    var turns = query(start, end, 0.01)
    if turns.count < 2 || turns.first!.time > first || turns.last!.time < last {
        turns = query(start, end, 0)
    }
    return turns.map { ($0.time, $0.height) }
}

private extension Array where Element == TideExtreme {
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
