// Slackwater — MIT. Tidal current prediction: velocity, maxima, minima, and slack.
// Extrema reuse Extremes.findExtremes slope-zeros; sign and high/low distinguish
// maximum flow from same-sign minima. Slack is a velocity zero crossing.
import Foundation

private let slackToleranceHours = 1.0 / 3600  // 1 second

struct RawSlack { let hour: Double; let time: Date; let speed: Double }

/// Root of v(t) in [a, b] where v(a), v(b) have opposite signs. Bisection on evalH.
private func bisectZero(_ a0: Double, _ b0: Double, _ fa0: Double, _ params: [PreparedParam]) -> Double {
    var a = a0, b = b0, fa = fa0
    while true {
        let mid = (a + b) / 2
        if b - a < slackToleranceHours { return mid }
        let fMid = evalH(mid, params)
        if fMid == 0 { return mid }
        if fa > 0 ? fMid > 0 : fMid < 0 { a = mid; fa = fMid } else { b = mid }
    }
}

/// Slack instants (velocity value-zeros) in [fromHour, toHour]. Mirrors the
/// bracket-and-bisect structure of findExtremes, but roots evalH not evalHPrime.
func findSlacks(fromHour: Double, toHour: Double, provider: ParamProvider) -> [RawSlack] {
    var params = provider(max(0, fromHour))
    var lastGen = provider.generation
    if params.isEmpty { return [] }

    var maxSpeed = 0.0
    for p in params where p.w > maxSpeed { maxSpeed = p.w }
    if maxSpeed == 0 { return [] }
    let bracket = Double.pi / (2 * maxSpeed)

    var results: [RawSlack] = []
    var tPrev = fromHour
    var vPrev = evalH(tPrev, params)
    var tNext = tPrev + bracket
    while tNext <= toHour + bracket {
        let newParams = provider(tPrev)
        if provider.generation != lastGen { params = newParams; lastGen = provider.generation; vPrev = evalH(tPrev, params) }
        let tBound = min(tNext, toHour)
        let vNext = evalH(tBound, params)
        if vPrev != 0 && vNext != 0 && (vPrev > 0 ? vNext < 0 : vNext > 0) {
            let tRoot = bisectZero(tPrev, tBound, vPrev, params)
            if tRoot >= fromHour && tRoot <= toHour {
                results.append(RawSlack(hour: tRoot,
                                        time: Date(timeIntervalSince1970: provider.startMs / 1000 + tRoot * 3600),
                                        speed: evalH(tRoot, params)))
            }
        }
        if tBound >= toHour { break }
        tPrev = tBound
        vPrev = vNext
        tNext += bracket
    }
    return results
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

    private func provider(from: Date, to: Date, step: Double = 600) -> (ParamProvider, Double) {
        let startSec = (from.timeIntervalSince1970 / step).rounded(.down) * step
        let endSec = (to.timeIntervalSince1970 / step).rounded(.up) * step
        let endHour = max(0, (endSec - startSec) / 3600)
        let base = astro(Date(timeIntervalSince1970: startSec))
        let p = ParamProvider(constituents: constituents, baseAstro: base, catalog: catalog,
                              startMs: startSec * 1000, endHour: endHour)
        return (p, endHour)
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

    private func slackEvents(from: Date, to: Date, axisOnly: Bool) -> [CurrentEvent] {
        let (p, endHour) = provider(from: from, to: to)
        let startSec = (from.timeIntervalSince1970 / 600).rounded(.down) * 600
        return findSlacks(fromHour: 0, toHour: endHour, provider: p)
            .compactMap { event in
                guard !axisOnly, let minorConstituents else { return CurrentEvent(time: event.time, speed: event.speed, kind: .slack) }
                let hour = (event.time.timeIntervalSince1970 - startSec) / 3600
                let base = astro(Date(timeIntervalSince1970: startSec))
                let majorAtEvent = ParamProvider(constituents: constituents, baseAstro: base, catalog: catalog,
                                                 startMs: startSec * 1000, endHour: endHour)(hour)
                let minorAtEvent = ParamProvider(constituents: minorConstituents, baseAstro: base, catalog: catalog,
                                                 startMs: startSec * 1000, endHour: endHour)(hour)
                var lo = hour - 1 / 3600, hi = hour + 1 / 3600
                let initial = evalH(lo, majorAtEvent)
                for _ in 0..<40 {
                    let mid = (lo + hi) / 2
                    if (evalH(mid, majorAtEvent) > 0) == (initial > 0) { lo = mid } else { hi = mid }
                }
                let root = (lo + hi) / 2
                guard abs(evalH(root, minorAtEvent)) < 1e-7 else { return nil }
                return CurrentEvent(time: Date(timeIntervalSince1970: startSec + root * 3600), speed: evalH(root, majorAtEvent), kind: .slack, verifiedZero: true)
            }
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

    /// Slacks and extrema found in one search over `from...to`. Slack roots
    /// depend on where that search starts, so only `eventsByDay` calls this.
    private func windowEvents(from: Date, to: Date, axisOnly: Bool) -> [CurrentEvent] {
        (slackEvents(from: from, to: to, axisOnly: axisOnly) + extrema(from: from, to: to))
            .sorted { $0.time < $1.time }
    }
}

extension CurrentStation {
    /// The margin each day is searched with on either side. Neighbouring events
    /// are at most ~6 h apart (diurnal); slacks are found from the search's own
    /// start, so the margin keeps a day's own slacks well inside it. Maxima find
    /// their own context (`findExtremes`).
    static let dayMargin: TimeInterval = 8 * 3600

    /// Events over whole UTC days covering `from...to`, each day searched on
    /// its own with `dayMargin` either side and trimmed to the day. The list
    /// for any range is therefore a concatenation of per-day lists and never
    /// depends on the range asked for. A single search would: it evaluates
    /// node corrections and brackets slack roots from its own start, so the
    /// same slack can land seconds apart in two searches where the current
    /// crosses zero slowly. `events(from:to:)` and `slacks(from:to:)` crop
    /// these lists. A subordinate reduces them, and so can a caller holding
    /// them for many subordinates.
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
        return stride(from: first, through: last, by: 1).flatMap { d -> [CurrentEvent] in
            let start = Date(timeIntervalSince1970: d * day), end = start.addingTimeInterval(day)
            let lo = start.addingTimeInterval(-Self.dayMargin), hi = end.addingTimeInterval(Self.dayMargin)
            let found = windowEvents(from: lo, to: hi, axisOnly: axisOnly)
            return found.filter { $0.time >= start && $0.time < end }
        }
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
        let refEvents = reference.axisEventsForReduction(from: from.addingTimeInterval(-pad),
                                              to: to.addingTimeInterval(pad))
        return reduce(refEvents).filter { $0.time >= from && $0.time <= to }
    }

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
    /// same half-cosine `speeds` draws, for a caller holding the events.
    public static func speed(at t: Date, along events: [CurrentEvent]) -> Double {
        halfCosineCurve(through: events.map { ($0.time, $0.speed) }, on: [t]).first?.value ?? 0
    }

    /// Signed speed series (knots) on the same floored/ceiled timeline as
    /// `CurrentStation.speeds`: a half-cosine between neighbouring events. NOAA
    /// publishes no curve for a subordinate, so this is a drawing of the table,
    /// not a prediction of the water between its rows.
    public func speeds(from: Date, to: Date, step: TimeInterval = 600) -> [CurrentPoint] {
        // Neighbouring events are ~3 h apart at a semidiurnal station and ~6 h at
        // a diurnal one; 8 h always brackets the window. Every hour of pad is a
        // longer search over the reference, and a map full of pins pays it.
        let pad = 8.0 * 3600
        let ev = events(from: from.addingTimeInterval(-pad), to: to.addingTimeInterval(pad))
        return halfCosineCurve(through: ev.map { ($0.time, $0.speed) },
                               on: makeTimeline(from: from, to: to, step: step).items)
            .map { CurrentPoint(time: $0.time, speed: $0.value,
                direction: axialDirection($0.value, flood: floodBearing, ebb: ebbBearing)) }
    }
}
