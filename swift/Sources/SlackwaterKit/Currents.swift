// Slackwater — MIT. Tidal current prediction: velocity, maxima, minima, and slack.
// Extrema reuse Extremes.findExtremes slope-zeros; sign and high/low distinguish
// maximum flow from same-sign minima. Slack is a velocity zero crossing.
import Foundation

private let slackToleranceHours = 1.0 / 3600  // 1 second

struct RawSlack { let hour: Double; let time: Date; let speed: Double }

/// Root of f in [a, b] where f(a), f(b) have opposite signs. Bisection to a second.
private func bisectZero(_ a0: Double, _ b0: Double, _ fa0: Double, _ params: [PreparedParam],
                        _ f: (Double, [PreparedParam]) -> Double = evalH) -> Double {
    var a = a0, b = b0, fa = fa0
    while true {
        let mid = (a + b) / 2
        if b - a < slackToleranceHours { return mid }
        let fMid = f(mid, params)
        if fMid == 0 { return mid }
        if fa > 0 ? fMid > 0 : fMid < 0 { a = mid; fa = fMid } else { b = mid }
    }
}

/// Slack instants (velocity value-zeros) in the UTC day starting at `dayStart`
/// (epoch seconds), with `params` anchored at its midnight and `previous` the
/// day before's. Brackets are a quarter period of the fastest constituent, as
/// `turningPoints` uses for extremes. Where v keeps its sign across a bracket
/// but turns toward zero inside it, the turn is found and, if v crosses zero
/// there, both crossings are: a current that barely reverses can cross twice
/// within minutes. Like `turningPoints`, this sees one turn per bracket; a
/// bracket holding more than one is missed (slackwater#362). The
/// first bracket opens on the previous day's v and v' at midnight, so a
/// crossing the two days' parameters put on opposite sides of midnight is found
/// once, at midnight, and one the previous day found before midnight is not
/// found again.
func daySlacks(dayStart: Double, params: [PreparedParam], previous: [PreparedParam]) -> [RawSlack] {
    var maxSpeed = 0.0
    for p in params where p.w > maxSpeed { maxSpeed = p.w }
    if maxSpeed == 0 { return [] }

    let bracket = Double.pi / (2 * maxSpeed)
    var roots: [Double] = []
    var tPrev = 0.0
    var vPrev = evalH(24, previous), dPrev = evalHPrime(24, previous)
    var tNext = bracket
    while true {
        let tBound = min(tNext, 24)
        let vNext = evalH(tBound, params), dNext = evalHPrime(tBound, params)
        if vPrev != 0 && vNext != 0 {
            if vPrev > 0 ? vNext < 0 : vNext > 0 {
                roots.append(bisectZero(tPrev, tBound, vPrev, params))
            } else if dPrev != 0 && dNext != 0 && (vPrev > 0 ? dPrev < 0 && dNext > 0 : dPrev > 0 && dNext < 0) {
                // v turns toward zero inside the bracket; a turn past zero is two crossings.
                let tTurn = bisectZero(tPrev, tBound, dPrev, params, evalHPrime)
                let vTurn = evalH(tTurn, params)
                if vTurn != 0 && (vPrev > 0 ? vTurn < 0 : vTurn > 0) {
                    roots.append(bisectZero(tPrev, tTurn, vPrev, params))
                    roots.append(bisectZero(tTurn, tBound, vTurn, params))
                }
            }
        }
        if tBound >= 24 { break }
        tPrev = tBound
        vPrev = vNext
        dPrev = dNext
        tNext += bracket
    }
    return roots.map {
        RawSlack(hour: $0, time: Date(timeIntervalSince1970: dayStart + $0 * 3600), speed: evalH($0, params))
    }
}

public struct CurrentPoint: Sendable {
    public let time: Date; public let speed: Double
    public let magnitude: Double
    /// True when the full current speed is known independently of signed axis speed.
    public let magnitudeIsKnown: Bool
    /// Degrees true in [0, 360), or nil at zero magnitude or when unknown.
    public let direction: Double?
    // Public init so a consumer can synthesize a series (a derived gate's
    // schematic curve has no harmonic station to predict from).
    public init(time: Date, speed: Double, magnitude: Double? = nil, direction: Double? = nil, magnitudeIsKnown: Bool = false) {
        self.time = time; self.speed = speed
        self.magnitude = magnitude ?? abs(speed); self.magnitudeIsKnown = magnitudeIsKnown; self.direction = direction
    }
}

private func currentBearing(_ value: Double) -> Double {
    (value.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
}

private func axialDirection(_ speed: Double, flood: Double?, ebb: Double?) -> Double? {
    guard speed.isFinite, speed != 0, let bearing = speed > 0 ? flood : ebb, bearing.isFinite else { return nil }
    return currentBearing(bearing)
}
public enum CurrentEventKind: Sendable {
    case slack, maxFlood, maxEbb, minFlood, minEbb
    public var isMaximum: Bool { self == .maxFlood || self == .maxEbb }
    public var isFlood: Bool { self == .maxFlood || self == .minFlood }
}
public struct CurrentEvent: Sendable {
    public let time: Date; public let speed: Double; public let kind: CurrentEventKind
    public let verifiedZero: Bool
    public init(time: Date, speed: Double, kind: CurrentEventKind, verifiedZero: Bool = false) {
        self.time = time; self.speed = speed; self.kind = kind; self.verifiedZero = verifiedZero
    }
}

/// A harmonic current station. Same constituent math as `Station`; the prediction
/// is signed major-axis velocity (knots) — positive = flood, negative = ebb.
public struct CurrentStation: Sendable {
    let constituents: [StationConstituent]
    let minorConstituents: [StationConstituent]?
    let catalog: Catalog
    let azimuth: Double?
    private let floodBearing: Double?
    private let ebbBearing: Double?
    /// Numeric phase properties retain the zero placeholder; timeline directions preserve missing bearings.
    public var floodDirection: Double { floodBearing ?? 0 }
    public var ebbDirection: Double { ebbBearing ?? 0 }

    /// - floodDirection: Published flood bearing in degrees true, or nil when unknown.
    /// - ebbDirection: Published ebb bearing in degrees true, or nil when unknown.
    /// - minorConstituents: Minor-axis amplitudes in knots and Greenwich phases in degrees.
    /// - minorMeanFlow: Constant cross-axis flow in knots.
    /// - azimuth: Major-axis azimuth, degrees true; defaults to floodDirection.
    /// - offset: NOAA `majorMeanSpeed` (mean flow, knots) as the Z₀ term.
    public init(constituents inputs: [HarmonicConstituent],
                floodDirection: Double? = nil, ebbDirection: Double? = nil, offset: Double = 0,
                minorConstituents: [HarmonicConstituent]? = nil, minorMeanFlow: Double = 0,
                azimuth: Double? = nil) {
        self.init(constituents: inputs, floodDirection: floodDirection, ebbDirection: ebbDirection,
                  offset: offset, minorConstituents: minorConstituents, minorMeanFlow: minorMeanFlow,
                  azimuth: azimuth, catalog: .shared)
    }

    /// Predicts with `definitions` added to the catalog, or replacing catalog entries of
    /// the same name. Throws `ConstituentDefinitionError` for an invalid definition.
    public init(constituents inputs: [HarmonicConstituent],
                floodDirection: Double? = nil, ebbDirection: Double? = nil, offset: Double = 0,
                minorConstituents: [HarmonicConstituent]? = nil, minorMeanFlow: Double = 0,
                azimuth: Double? = nil, definitions: [ConstituentDefinition]) throws {
        self.init(constituents: inputs, floodDirection: floodDirection, ebbDirection: ebbDirection,
                  offset: offset, minorConstituents: minorConstituents, minorMeanFlow: minorMeanFlow,
                  azimuth: azimuth, catalog: try Catalog.shared.with(definitions))
    }

    /// Predicts with `nodeCorrections`, and with any `definitions` added to the catalog. Throws
    /// `NodeCorrectionsError` for an invalid latitude or a line t_tide names differently.
    public init(constituents inputs: [HarmonicConstituent],
                floodDirection: Double? = nil, ebbDirection: Double? = nil, offset: Double = 0,
                minorConstituents: [HarmonicConstituent]? = nil, minorMeanFlow: Double = 0,
                azimuth: Double? = nil, definitions: [ConstituentDefinition] = [],
                nodeCorrections: NodeCorrections) throws {
        let catalog = try Catalog.shared.with(definitions)
            .corrected(with: nodeCorrections, names: (inputs + (minorConstituents ?? [])).map(\.name))
        self.init(constituents: inputs, floodDirection: floodDirection, ebbDirection: ebbDirection,
                  offset: offset, minorConstituents: minorConstituents, minorMeanFlow: minorMeanFlow,
                  azimuth: azimuth, catalog: catalog)
    }

    init(constituents inputs: [HarmonicConstituent], floodDirection: Double?, ebbDirection: Double?,
         offset: Double, minorConstituents: [HarmonicConstituent]?, minorMeanFlow: Double,
         azimuth: Double?, catalog cat: Catalog) {
        let d2r = Double.pi / 180
        self.catalog = cat
        self.floodBearing = floodDirection
        self.ebbBearing = ebbDirection
        self.azimuth = azimuth ?? floodDirection
        func prepare(_ inputs: [HarmonicConstituent], mean: Double) -> [StationConstituent] {
            var cs = inputs
                .filter { cat.contains($0.name) }
                .map { StationConstituent(name: $0.name, amplitude: $0.amplitude, phase: d2r * $0.phase) }
            if mean != 0 { cs.append(StationConstituent(name: "Z0", amplitude: mean, phase: 0)) }
            return cs
        }
        self.constituents = prepare(inputs, mean: offset)
        let minor = prepare(minorConstituents ?? [], mean: minorMeanFlow)
        self.minorConstituents = minor.contains { $0.amplitude != 0 } ? minor : nil
    }

    /// Signed major-axis velocity series (knots), sampled every `step` seconds.
    public func speeds(from: Date, to: Date, step: TimeInterval = 600) -> [CurrentPoint] {
        let timeline = makeTimeline(from: from, to: to, step: step)
        guard let first = timeline.items.first else { return [] }
        let base = astro(first)
        let p = ParamProvider(constituents: constituents, baseAstro: base, catalog: catalog,
                              startMs: timeline.startMs, endHour: timeline.endHour)
        let minor = minorConstituents.map {
            ParamProvider(constituents: $0, baseAstro: base, catalog: catalog,
                startMs: timeline.startMs, endHour: timeline.endHour)
        }
        return zip(timeline.items, timeline.hours).map { item, hour in
            let speed = evalH(hour, p(hour))
            guard let minor else {
                return CurrentPoint(time: item, speed: speed, direction: axialDirection(speed, flood: floodBearing, ebb: ebbBearing))
            }
            let v = evalH(hour, minor(hour))
            let magnitude = hypot(speed, v)
            // NOAA's positive minor axis is clockwise from the major axis (https://tidesandcurrents.noaa.gov/publications/techrpt21.pdf, p. 37).
            let direction = azimuth.flatMap { azi in
                magnitude == 0 || !azi.isFinite ? nil : currentBearing(azi + atan2(v, speed) * 180 / .pi)
            }
            return CurrentPoint(time: item, speed: speed, magnitude: magnitude, direction: direction, magnitudeIsKnown: direction == nil && magnitude > 0)
        }
    }

    /// Velocity extrema (slope-zeros), including same-sign minima where flow weakens without reversing.
    private func extrema(from: Date, to: Date) -> [CurrentEvent] {
        let step = 600.0
        let startSec = (from.timeIntervalSince1970 / step).rounded(.down) * step
        let endSec = (to.timeIntervalSince1970 / step).rounded(.up) * step
        let raw = findExtremes(from: Date(timeIntervalSince1970: startSec), to: Date(timeIntervalSince1970: endSec),
                               prominenceThreshold: 0.01) { day in
            ParamProvider(constituents: constituents, baseAstro: astro(day), catalog: catalog,
                          startMs: day.timeIntervalSince1970 * 1000, endHour: 24)
        }
        return raw.map { CurrentEvent(time: $0.time, speed: $0.level,
                                      kind: $0.high ? ($0.level >= 0 ? .maxFlood : .minEbb) : ($0.level < 0 ? .maxEbb : .minFlood)) }
    }

    /// True maximum flood and ebb speeds; same-sign minima remain available in `events`.
    public func maxima(from: Date, to: Date) -> [CurrentEvent] {
        extrema(from: from, to: to).filter { $0.kind.isMaximum }
    }

    /// Slack water — velocity value-zeros, from the same per-day search as `events`.
    public func slacks(from: Date, to: Date) -> [CurrentEvent] {
        events(from: from, to: to).filter { $0.kind == .slack }
    }

    /// Slacks + all extrema merged in time order — the app-facing event list.
    /// These are `eventsByDay`'s events inside the window snapped outward to
    /// 10 minutes, so an event's time does not depend on the window asked for.
    public func events(from: Date, to: Date) -> [CurrentEvent] {
        let step = 600.0
        let lo = Date(timeIntervalSince1970: (from.timeIntervalSince1970 / step).rounded(.down) * step)
        let hi = Date(timeIntervalSince1970: (to.timeIntervalSince1970 / step).rounded(.up) * step)
        return eventsByDay(from: lo, to: hi).filter { $0.time >= lo && $0.time <= hi }
    }

    /// The slacks of the UTC day starting at `day` (epoch seconds), each found
    /// with that day's parameters (`daySlacks`).
    private func daySlackEvents(day: Double, params: [PreparedParam], previous: [PreparedParam],
                                axisOnly: Bool) -> [CurrentEvent] {
        let raw = daySlacks(dayStart: day, params: params, previous: previous)
        guard !axisOnly, let minorConstituents else {
            return raw.map { CurrentEvent(time: $0.time, speed: $0.speed, kind: .slack) }
        }
        let minor = ParamProvider(constituents: minorConstituents, baseAstro: astro(Date(timeIntervalSince1970: day)),
                                  catalog: catalog, startMs: day * 1000, endHour: 24)(0)
        return raw.compactMap { event in
            // The day's own root is within a second of the bisected one, except
            // for a crossing found at midnight by the opening bracket, which the
            // day's parameters can put a little before it: widen until bracketed.
            var lo = event.hour - 1 / 3600, hi = event.hour + 1 / 3600
            while (evalH(lo, params) > 0) == (evalH(hi, params) > 0) {
                guard hi - lo < 1.0 / 60 else { return nil }
                lo -= hi - lo
            }
            let initial = evalH(lo, params)
            for _ in 0..<40 {
                let mid = (lo + hi) / 2
                if (evalH(mid, params) > 0) == (initial > 0) { lo = mid } else { hi = mid }
            }
            let root = (lo + hi) / 2
            guard abs(evalH(root, minor)) < 1e-7 else { return nil }
            // A crossing found at midnight by the day's opening bracket stays this day's.
            let hour = min(max(root, 0), 24.0.nextDown)
            return CurrentEvent(time: Date(timeIntervalSince1970: day + hour * 3600), speed: evalH(root, params),
                                kind: .slack, verifiedZero: true)
        }
    }
}

extension CurrentStation {
    /// Events over whole UTC days covering `from...to`. Each day's slacks are
    /// searched from its own midnight with its own parameters, the first
    /// bracket opening on the day before's (`daySlacks`), and maxima come from
    /// the per-day `findExtremes`. The list for any range is therefore a
    /// concatenation of per-day lists and never depends on the range asked
    /// for, and a slack at midnight belongs to one day. A single search would
    /// not: it evaluates node corrections and brackets slack roots from its own
    /// start, so the same slack can land seconds apart in two searches where
    /// the current crosses zero slowly. `events(from:to:)` and
    /// `slacks(from:to:)` crop these lists. A subordinate reduces them, and so
    /// can a caller holding them for many subordinates.
    public func eventsByDay(from: Date, to: Date) -> [CurrentEvent] {
        eventsByDay(from: from, to: to, axisOnly: false)
    }

    /// Major-axis crossings and extrema for subordinate reduction; do not present these crossings as slack.
    public func axisEventsForReduction(from: Date, to: Date) -> [CurrentEvent] {
        eventsByDay(from: from, to: to, axisOnly: true)
    }

    private func eventsByDay(from: Date, to: Date, axisOnly: Bool) -> [CurrentEvent] {
        let day = 86_400.0
        let first = (from.timeIntervalSince1970 / day).rounded(.down)
        let last = (to.timeIntervalSince1970 / day).rounded(.down)
        guard last >= first else { return [] }
        func params(_ d: Double) -> [PreparedParam] {
            ParamProvider(constituents: constituents, baseAstro: astro(Date(timeIntervalSince1970: d * day)),
                          catalog: catalog, startMs: d * day * 1000, endHour: 24)(0)
        }
        var previous = params(first - 1)
        var slacks: [CurrentEvent] = []
        for d in stride(from: first, through: last, by: 1) {
            let own = params(d)
            slacks += daySlackEvents(day: d * day, params: own, previous: previous, axisOnly: axisOnly)
            previous = own
        }
        let end = Date(timeIntervalSince1970: (last + 1) * day)
        let maxima = extrema(from: Date(timeIntervalSince1970: first * day), to: end).filter { $0.time < end }
        return (slacks + maxima).sorted { $0.time < $1.time }
    }
}

/// A subordinate current station: no constituents of its own. Its events are the
/// reference station's events, time-shifted and speed-scaled by NOAA's Current-Tables
/// offsets. NOAA gives TWO slack offsets — slack-before-flood and slack-before-ebb —
/// plus per-phase max time offsets and speed ratios. Event list only — no curve.
public struct SubordinateStation: Sendable {
    public let reference: CurrentStation
    public let slackBeforeFloodOffset: TimeInterval  // NOAA sbfTimeAdjMin
    public let slackBeforeEbbOffset: TimeInterval     // NOAA sbeTimeAdjMin
    public let floodTimeOffset: TimeInterval           // NOAA mfcTimeAdjMin
    public let ebbTimeOffset: TimeInterval             // NOAA mecTimeAdjMin
    public let floodSpeedRatio: Double                 // NOAA mfcAmpAdj
    public let ebbSpeedRatio: Double                   // NOAA mecAmpAdj
    private let floodBearing: Double?
    private let ebbBearing: Double?
    /// Numeric phase properties retain the zero placeholder; timeline directions preserve missing bearings.
    public var floodDirection: Double { floodBearing ?? 0 }
    public var ebbDirection: Double { ebbBearing ?? 0 }

    public init(reference: CurrentStation,
                slackBeforeFloodOffset: TimeInterval, slackBeforeEbbOffset: TimeInterval,
                floodTimeOffset: TimeInterval, ebbTimeOffset: TimeInterval,
                floodSpeedRatio: Double, ebbSpeedRatio: Double,
                floodDirection: Double? = nil, ebbDirection: Double? = nil) {
        self.reference = reference
        self.slackBeforeFloodOffset = slackBeforeFloodOffset
        self.slackBeforeEbbOffset = slackBeforeEbbOffset
        self.floodTimeOffset = floodTimeOffset
        self.ebbTimeOffset = ebbTimeOffset
        self.floodSpeedRatio = floodSpeedRatio
        self.ebbSpeedRatio = ebbSpeedRatio
        self.floodBearing = floodDirection
        self.ebbBearing = ebbDirection
    }

    public func events(from: Date, to: Date) -> [CurrentEvent] {
        let pad = [slackBeforeFloodOffset, slackBeforeEbbOffset, floodTimeOffset, ebbTimeOffset]
            .map(abs).max()! + 3600
        let searchTo = to.addingTimeInterval(pad)
        // A slack takes the offset of the maximum after it, which can be past `searchTo`:
        // look further until every slack that could land in the window has one.
        let slackOffsets = [slackBeforeFloodOffset, slackBeforeEbbOffset]
        func canLand(_ time: Date) -> Bool {
            slackOffsets.contains { (from...max(from, to)).contains(time.addingTimeInterval($0)) }
        }
        var days = 0
        while true {
            let refEvents = reference.axisEventsForReduction(from: from.addingTimeInterval(-pad),
                                                             to: searchTo.addingTimeInterval(Double(days) * 86_400))
            let trailing = refEvents.reversed().prefix { !$0.kind.isMaximum }
            let unresolved = slackBeforeFloodOffset != slackBeforeEbbOffset
                && trailing.contains { $0.kind == .slack && canLand($0.time) }
            if !unresolved || days == Self.maxEventSearchDays {
                return reduce(refEvents).filter { $0.time >= from && $0.time <= to }
            }
            days = min(max(days * 2, 1), Self.maxEventSearchDays)
        }
    }

    /// How far past the window to look for an event: a year, the slowest cycle (SA) in the catalog.
    private static let maxEventSearchDays = 366

    /// The reduction alone, over reference events a caller already holds — a
    /// map full of pins hanging off one reference searches that reference once
    /// (`axisEventsForReduction`, so the list matches what `events`/`speeds` would use)
    /// and reduces per pin. Sorted; unequal offsets can reorder neighbours.
    public func reduce(_ refEvents: [CurrentEvent]) -> [CurrentEvent] {
        refEvents.enumerated().map { (i, e) -> CurrentEvent in
            switch e.kind {
            case .maxFlood, .minFlood: return CurrentEvent(time: e.time.addingTimeInterval(floodTimeOffset), speed: e.speed * floodSpeedRatio, kind: e.kind)
            case .maxEbb, .minEbb:   return CurrentEvent(time: e.time.addingTimeInterval(ebbTimeOffset), speed: e.speed * ebbSpeedRatio, kind: e.kind)
            case .slack:
                // Slack takes the offset for the phase of the next true maximum.
                let next = refEvents[(i + 1)...].first { $0.kind.isMaximum }
                let off = next?.kind == .maxEbb ? slackBeforeEbbOffset : slackBeforeFloodOffset
                return CurrentEvent(time: e.time.addingTimeInterval(off), speed: 0, kind: .slack)
            }
        }.sorted { $0.time < $1.time }
    }

    /// Signed speed at one instant along reduced events that bracket it — the
    /// same half-cosine `speeds` draws, for a caller holding the events. Hold
    /// events on both sides of `t`: neighbours can be over 14 h apart, and past
    /// the last one held the speed stays flat.
    public static func speed(at t: Date, along events: [CurrentEvent]) -> Double {
        halfCosineCurve(through: events.map { ($0.time, $0.speed) }, on: [t]).first?.value ?? 0
    }

    /// Signed speed series (knots) on the same floored/ceiled timeline as
    /// `CurrentStation.speeds`: a half-cosine between neighbouring events. NOAA
    /// publishes no curve for a subordinate, so this is a drawing of the table,
    /// not a prediction of the water between its rows.
    public func speeds(from: Date, to: Date, step: TimeInterval = 600) -> [CurrentPoint] {
        let items = makeTimeline(from: from, to: to, step: step).items
        guard let first = items.first, let last = items.last else { return [] }
        return halfCosineCurve(through: bracketingEvents(first: first, last: last).map { ($0.time, $0.speed) }, on: items)
            .map { CurrentPoint(time: $0.time, speed: $0.value,
                direction: axialDirection($0.value, flood: floodBearing, ebb: ebbBearing)) }
    }

    /// Events from at or before `first` to at or after `last`. Neighbours are
    /// usually 3 to 6 h apart, but can be over 14 h where a diurnal current
    /// weakens, so widen until both sides have one. The first search stays short
    /// because a map full of pins pays for every hour of it. A reference with no
    /// events within a year either side has none to find.
    private func bracketingEvents(first: Date, last: Date) -> [CurrentEvent] {
        let limit = Double(Self.maxEventSearchDays) * 86_400
        var pad = 8.0 * 3600
        while true {
            let found = events(from: first.addingTimeInterval(-pad), to: last.addingTimeInterval(pad))
            if let earliest = found.first, let latest = found.last,
               earliest.time <= first, latest.time >= last { return found }
            if pad == limit { return found }
            pad = min(pad * 2, limit)
        }
    }
}
