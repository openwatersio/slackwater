import Foundation
import Testing
@testable import SlackwaterKit

private struct SubordinateFixture: Decodable {
    let start: String
    let end: String
    let cases: [Case]
    struct Case: Decodable {
        let station: String
        let name: String
        let offset: Double
        let constituents: [C]
        let offsets: Offsets
        let official: [E]
    }
    struct C: Decodable { let name: String; let amplitude: Double; let phase: Double }
    struct E: Decodable { let time: String; let height: Double; let kind: String }
    struct Offsets: Decodable {
        let height: Height
        let time: Time
        struct Height: Decodable { let type: String; let high: Double; let low: Double }
        struct Time: Decodable { let high: Double; let low: Double }
    }
}

private func build(_ c: SubordinateFixture.Case) -> SubordinateTideStation {
    build(c.constituents, offset: c.offset, offsets: c.offsets)
}

private func build(_ constituents: [SubordinateFixture.C], offset: Double,
                   offsets: SubordinateFixture.Offsets) -> SubordinateTideStation {
    let ref = Station(
        constituents: constituents.map { HarmonicConstituent(name: $0.name, amplitude: $0.amplitude, phase: $0.phase) },
        offset: offset)
    let h = offsets.height
    return SubordinateTideStation(
        reference: ref,
        highTimeOffset: offsets.time.high * 60, lowTimeOffset: offsets.time.low * 60,
        height: h.type == "ratio" ? .ratio(high: h.high, low: h.low) : .fixed(high: h.high, low: h.low))
}

@Test func preparedSubordinateCurveMatchesPointHeights() throws {
    let fixture = try loadFixture("realworld-subordinates", as: SubordinateFixture.self)
    let from = parseISO(fixture.start).addingTimeInterval(0.25)
    let to = from.addingTimeInterval(3 * 86400)
    let small = Station(constituents: [HarmonicConstituent(name: "M2", amplitude: 0.004, phase: 20)])
    let flat = Station(constituents: [])
    let stations = fixture.cases.map(build) + [small, flat].map {
        SubordinateTideStation(reference: $0, highTimeOffset: 900, lowTimeOffset: -300,
                               height: .fixed(high: 0.1, low: -0.2))
    }
    for station in stations {
        let curve = try station.curve(from: from, to: to)
        for offset in (0...24).reversed() {
            let at = from.addingTimeInterval(Double(offset) * 10800)
            let expected = try #require(station.heights(from: at, to: at.addingTimeInterval(1), step: 1).first)
            #expect(try curve.height(at: at).bitPattern == expected.height.bitPattern)
        }
    }
}

@Test func preparedSubordinateCurveRejectsInvalidTimes() throws {
    let station = SubordinateTideStation(reference: Station(constituents: []),
                                         highTimeOffset: 0, lowTimeOffset: 0,
                                         height: .fixed(high: 0, low: 0))
    let time = parseISO("2026-01-01T00:00:00Z")
    let later = time.addingTimeInterval(1)
    #expect(throws: SubordinateTideCurveError.invalidWindow) {
        try station.curve(from: later, to: time)
    }
    #expect(throws: SubordinateTideCurveError.invalidWindow) {
        try station.curve(from: time, to: .init(timeIntervalSince1970: .infinity))
    }
    let tooFar = Date(timeIntervalSince1970: 10_000_000_000_000_000)
    #expect(throws: SubordinateTideCurveError.invalidWindow) {
        try station.curve(from: tooFar, to: tooFar)
    }
    #expect(station.heights(from: tooFar, to: tooFar, step: 1).isEmpty)
    for step in [0.0, -600, .nan, .infinity] {
        #expect(station.heights(from: time, to: later, step: step).isEmpty)
    }
    let curve = try station.curve(from: time, to: time)
    #expect(try curve.height(at: time) == 0)
    #expect(throws: SubordinateTideCurveError.outsideWindow) { try curve.height(at: later) }
}

/// Reproduce NOAA's OWN hi/lo for two subordinate stations — one ratio, one fixed —
/// from the reference's constituents plus the subordinate's offsets. Same real-world
/// tolerances as Friday Harbor: ±15 min, ±0.15 m.
@Test func subordinatesMatchNOAA() throws {
    let fx = try loadFixture("realworld-subordinates", as: SubordinateFixture.self)
    #expect(Set(fx.cases.map(\.station)) == ["noaa/TEC4635", "noaa/1613077"])
    for c in fx.cases {
        try #require(!c.official.isEmpty, "missing NOAA heights at \(c.station)")
        let sub = build(c)
        let computed = sub.extremes(from: parseISO(fx.start).addingTimeInterval(-3600),
                                    to: parseISO(fx.end).addingTimeInterval(3600))
        #expect(!computed.isEmpty, "\(c.name)")
        var maxTimeErr = 0.0, maxHeightErr = 0.0
        for off in c.official {
            let t = parseISO(off.time)
            let kind: ExtremeKind = off.kind == "high" ? .high : .low
            let match = computed.filter { $0.kind == kind }
                .min { abs($0.time.timeIntervalSince1970 - t.timeIntervalSince1970) < abs($1.time.timeIntervalSince1970 - t.timeIntervalSince1970) }
            let m = try #require(match, "\(c.name): no computed \(off.kind) near \(off.time)")
            let timeErr = abs(m.time.timeIntervalSince1970 - t.timeIntervalSince1970) / 60
            let heightErr = abs(m.height - off.height)
            maxTimeErr = max(maxTimeErr, timeErr)
            maxHeightErr = max(maxHeightErr, heightErr)
            #expect(timeErr < 15, "\(c.name) \(off.kind) at \(off.time): time off by \(timeErr) min")
            #expect(heightErr < 0.15, "\(c.name) \(off.kind) at \(off.time): height \(m.height) vs official \(off.height)")
        }
        print("\(c.name) vs NOAA — max time error \(String(format: "%.1f", maxTimeErr)) min, max height error \(String(format: "%.3f", maxHeightErr)) m")
    }
}

/// A reference whose every turn is under the prominence threshold still draws its
/// own curve through identity offsets.
@Test func subordinateCurveFollowsATideWithNoTurnAboveTheThreshold() {
    let ref = Station(constituents: [HarmonicConstituent(name: "M2", amplitude: 0.004, phase: 20)])
    let sub = SubordinateTideStation(reference: ref, highTimeOffset: 0, lowTimeOffset: 0,
                                     height: .ratio(high: 1, low: 1))
    let from = parseISO("2025-01-01T00:00:00Z"), to = parseISO("2025-01-01T04:00:00Z")
    let subHeights = sub.heights(from: from, to: to), refHeights = ref.heights(from: from, to: to)
    #expect(subHeights.count == refHeights.count)
    for (s, r) in zip(subHeights, refHeights) {
        #expect(abs(s.height - r.height) < 1e-5, "height at \(r.time): \(s.height) vs \(r.height)")
    }
}

/// The curve passes through every shifted extreme and moves monotonically between
/// neighbours, and the rate series shares its timeline and sign with the curve.
@Test func subordinateCurveInterpolatesBetweenExtremes() throws {
    let fx = try loadFixture("realworld-subordinates", as: SubordinateFixture.self)
    let sub = build(try #require(fx.cases.first))
    let from = parseISO(fx.start), to = parseISO(fx.end)
    let extremes = sub.extremes(from: from, to: to)
    let heights = sub.heights(from: from, to: to, step: 60)
    let rates = sub.rates(from: from, to: to, step: 60)
    #expect(heights.count == rates.count)
    for (e, next) in zip(extremes, extremes.dropFirst()) {
        let at = heights.min { abs($0.time.timeIntervalSince1970 - e.time.timeIntervalSince1970) < abs($1.time.timeIntervalSince1970 - e.time.timeIntervalSince1970) }!
        #expect(abs(at.height - e.height) < 0.01, "curve misses \(e.kind) at \(e.time)")
        let between = zip(heights, rates).filter { $0.0.time > e.time && $0.0.time < next.time }
        let rising = e.kind == .low
        for (h, i) in between.enumerated().dropFirst() {
            let prev = between[h - 1].0.height
            #expect(rising ? i.0.height >= prev : i.0.height <= prev, "not monotone at \(i.0.time)")
            #expect(rising ? i.1.rate >= 0 : i.1.rate <= 0, "rate sign at \(i.1.time)")
        }
    }
}

private struct LongGapTideFixture: Decodable {
    let timeFidelity: Double; let shortWindow: Double; let cases: [Case]
    struct Case: Decodable {
        let station: String; let start: String; let end: String; let offset: Double
        let constituents: [SubordinateFixture.C]; let offsets: SubordinateFixture.Offsets; let timeline: [P]
    }
    struct P: Decodable { let time: String; let height: Double }
}

/// Tides here can be over 15 hours apart with turns under 1 cm between them. Each week ends
/// over 15 hours before its next tide, so the long request needs the wider search too.
@Test func subordinateHeightsDoNotDependOnTheWindowBetweenDistantTides() throws {
    let fx = try loadFixture("subordinate-tides-long-gap", as: LongGapTideFixture.self)
    #expect(fx.cases.map(\.station) == ["noaa/8761557", "noaa/TPT2737"])
    for c in fx.cases {
        let sub = build(c.constituents, offset: c.offset, offsets: c.offsets)
        let from = parseISO(c.start), to = parseISO(c.end)
        let long = sub.heights(from: from, to: to, step: fx.timeFidelity)
        let longRates = sub.rates(from: from, to: to, step: fx.timeFidelity)
        let prepared = try sub.curve(from: from, to: to)
        #expect(long.count == c.timeline.count)
        for (i, expected) in c.timeline.enumerated() {
            let t = parseISO(expected.time), end = t.addingTimeInterval(fx.shortWindow), at = "\(c.station) at \(expected.time)"
            let short = try #require(sub.heights(from: t, to: end).first)
            let shortRate = try #require(sub.rates(from: t, to: end).first)
            // Swift bisects a turn to within a second, which moves the curve slightly from TypeScript's.
            #expect(abs(long[i].height - expected.height) < 1e-4, "long request, \(at): \(long[i].height) vs \(expected.height)")
            #expect(abs(short.height - long[i].height) < 1e-9, "short request, \(at): \(short.height) vs \(long[i].height)")
            #expect(abs(shortRate.rate - longRates[i].rate) < 1e-9, "short rate, \(at): \(shortRate.rate) vs \(longRates[i].rate)")
            #expect(try abs(prepared.height(at: t) - long[i].height) < 1e-9, "prepared curve, \(at)")
        }
    }
}

/// A slow tide's turns are days apart, past any fixed search.
@Test func subordinateOfASlowTideKeepsMovingInAShortRequest() throws {
    let sub = SubordinateTideStation(reference: Station(constituents: [HarmonicConstituent(name: "Mm", amplitude: 1, phase: 0)]),
                                     highTimeOffset: 600, lowTimeOffset: -600, height: .ratio(high: 1.5, low: 0.5))
    let t0 = parseISO("2026-01-01T00:00:00Z"), t1 = t0.addingTimeInterval(60 * 86400)
    let turns = sub.extremes(from: t0, to: t1)
    let long = sub.heights(from: turns[0].time, to: turns[2].time, step: 3600)
    let prepared = try sub.curve(from: long[0].time, to: long.last!.time)
    for point in long.dropFirst().dropLast() {
        let short = try #require(sub.heights(from: point.time, to: point.time.addingTimeInterval(1800)).first)
        #expect(abs(short.height - point.height) < 1e-9, "\(point.time)")
        #expect(try abs(prepared.height(at: point.time) - point.height) < 1e-9, "\(point.time)")
    }
}
