import Foundation
import Testing
@testable import SlackwaterKit

// A pure single-M2 current: v(t) = cos(w·t + φ). Slacks are the zeros of cos,
// every half period. M2 speed ≈ 28.9841042°/h → period T ≈ 12.4206 h, slacks
// every T/2 ≈ 6.2103 h. Predict slack instants independent of the engine.
@Test func slackFinderMatchesAnalyticM2() throws {
    let start = parseISO("2026-01-01T00:00:00Z").timeIntervalSince1970
    let cs = [StationConstituent(name: "M2", amplitude: 1.0, phase: Double.pi / 2)]
    func params(_ day: Double) -> [PreparedParam] {
        let dayStart = start + day * 86_400
        return ParamProvider(constituents: cs, baseAstro: astro(Date(timeIntervalSince1970: dayStart)), catalog: .shared,
                             startMs: dayStart * 1000, endHour: 24)(0)
    }

    var slacks: [RawSlack] = []
    for day in [0.0, 1.0] {
        slacks += daySlacks(dayStart: start + day * 86_400, params: params(day), previous: params(day - 1))
    }

    // ~48 h / (M2 half-period 6.2103 h) ≈ 7–8 zero crossings.
    #expect(slacks.count >= 7 && slacks.count <= 9, "slack count \(slacks.count)")
    for s in slacks {
        #expect(abs(s.speed) < 1e-3, "slack at \(s.time) has speed \(s.speed), not ~0")
    }
    for i in 1..<slacks.count {
        let gap = slacks[i].time.timeIntervalSince(slacks[i - 1].time) / 3600
        #expect(abs(gap - 6.2103) < 0.1, "slack gap \(gap) h at index \(i)")
    }
}

// A reversing current from a couple of constituents. Assert only structural
// invariants true for any correct reversing current — no external oracle needed.
@Test func currentStationStructureIsConsistent() throws {
    let station = CurrentStation(
        constituents: [
            HarmonicConstituent(name: "M2", amplitude: 2.0, phase: 40),
            HarmonicConstituent(name: "K1", amplitude: 0.5, phase: 200)
        ],
        floodDirection: 120, ebbDirection: 300
    )
    let start = parseISO("2026-03-01T00:00:00Z")
    let end = parseISO("2026-03-02T00:00:00Z")

    let speeds = station.speeds(from: start, to: end, step: 600)
    #expect(!speeds.isEmpty)
    let maxAbs = speeds.map { abs($0.speed) }.max()!
    #expect(maxAbs > 1.0, "reversing current should reach real speed, got \(maxAbs)")

    let maxima = station.maxima(from: start, to: end)
    #expect(maxima.allSatisfy { $0.kind == .maxFlood || $0.kind == .maxEbb })
    #expect(maxima.contains { $0.kind == .maxFlood } && maxima.contains { $0.kind == .maxEbb })
    for m in maxima {
        if m.kind == .maxFlood { #expect(m.speed > 0, "flood peak \(m.speed) not positive") }
        if m.kind == .maxEbb { #expect(m.speed < 0, "ebb peak \(m.speed) not negative") }
    }

    let slacks = station.slacks(from: start, to: end)
    #expect(slacks.allSatisfy { $0.kind == .slack && abs($0.speed) < 1e-3 })

    let events = station.events(from: start, to: end)
    for i in 1..<events.count {
        #expect(events[i].time >= events[i - 1].time, "events out of order at \(i)")
    }
}

// NOAA's subordinate reduction: two slack offsets (before-flood, before-ebb),
// two peak time offsets, two speed ratios. A slack is shifted by the offset that
// matches the phase it precedes (its next non-slack event's kind).
@Test func subordinateReductionShiftsAndScales() throws {
    let reference = CurrentStation(
        constituents: [HarmonicConstituent(name: "M2", amplitude: 2.0, phase: 40)],
        floodDirection: 100, ebbDirection: 280
    )
    let start = parseISO("2026-03-01T00:00:00Z")
    let end = parseISO("2026-03-02T00:00:00Z")

    let sub = SubordinateStation(
        reference: reference,
        slackBeforeFloodOffset: 600, slackBeforeEbbOffset: -900,
        floodTimeOffset: -1800, ebbTimeOffset: 1200,
        floodSpeedRatio: 1.5, ebbSpeedRatio: 0.8,
        floodDirection: 110, ebbDirection: 290
    )

    let subEvents = sub.events(from: start, to: end)
    #expect(!subEvents.isEmpty)

    // Sign-consistent labels; slacks are exactly zero.
    for se in subEvents {
        switch se.kind {
        case .maxFlood, .minFlood: #expect(se.speed > 0)
        case .maxEbb, .minEbb:   #expect(se.speed < 0)
        case .slack:    #expect(abs(se.speed) < 1e-9, "slack speed must be 0")
        }
    }

    // Flood peaks: reconstruct expected time/speed from the reference (undo the
    // -1800 s flood time offset, expect speed × 1.5). Reference over a wide window
    // so the pre-image is present; node-correction midpoints differ by a hair, so
    // speeds match to ~1e-3 kn.
    let refFlood = reference.maxima(from: start.addingTimeInterval(-7200), to: end.addingTimeInterval(7200))
        .filter { $0.kind == .maxFlood }
    let subFlood = subEvents.filter { $0.kind == .maxFlood }
    #expect(!subFlood.isEmpty)
    for sf in subFlood {
        let orig = sf.time.addingTimeInterval(1800)
        let r = try #require(refFlood.min { abs($0.time.timeIntervalSince1970 - orig.timeIntervalSince1970) < abs($1.time.timeIntervalSince1970 - orig.timeIntervalSince1970) })
        #expect(abs(r.time.timeIntervalSince1970 - orig.timeIntervalSince1970) < 2, "flood time shift")
        #expect(abs(sf.speed - r.speed * 1.5) < 1e-3, "flood speed scale")
    }
}

@Test func biasedCurrentsKeepSameSignMinima() throws {
    let start = parseISO("2026-03-01T00:00:00Z")
    let end = start.addingTimeInterval(86400)
    for mean in [2.0, -2.0] {
        let station = CurrentStation(constituents: [HarmonicConstituent(name: "S2", amplitude: 1, phase: 0)], offset: mean)
        let events = station.events(from: start, to: end)
        #expect(events.count >= 3)
        #expect(!events.contains { $0.kind == .slack })
        let minima = events.filter { abs($0.speed) < 2 }
        #expect(!minima.isEmpty)
        for event in minima {
            #expect(String(describing: event.kind) == (mean > 0 ? "minFlood" : "minEbb"))
            #expect(abs(abs(event.speed) - 1) < 0.001)
        }
        let peaks = station.maxima(from: start, to: end)
        #expect(peaks.count < events.count)
        #expect(peaks.allSatisfy { $0.kind == (mean > 0 ? .maxFlood : .maxEbb) })
    }
}

@Test func subordinateMinimaUseSignedPhaseCorrectionsAndRemainCurveKnots() throws {
    let start = parseISO("2026-03-01T00:00:00Z")
    let reference = CurrentStation(constituents: [HarmonicConstituent(name: "S2", amplitude: 1, phase: 0)], offset: 2)
    let sub = SubordinateStation(reference: reference, slackBeforeFloodOffset: 600, slackBeforeEbbOffset: -900,
        floodTimeOffset: 120, ebbTimeOffset: -240, floodSpeedRatio: 1.5, ebbSpeedRatio: 0.8)
    for sign in [1.0, -1.0] {
        let ref = CurrentStation(constituents: [HarmonicConstituent(name: "S2", amplitude: 1, phase: 0)], offset: sign * 2)
        let source = ref.events(from: start, to: start.addingTimeInterval(86400))
        let reduced = sub.reduce(source)
        for (event, result) in zip(source, reduced) {
            #expect(event.kind == result.kind)
            #expect(abs(result.time.timeIntervalSince(event.time) - (sign > 0 ? 120 : -240)) < 0.001)
            #expect(abs(result.speed - event.speed * (sign > 0 ? 1.5 : 0.8)) < 1e-9)
            #expect(abs(SubordinateStation.speed(at: result.time, along: reduced) - result.speed) < 1e-9)
        }
    }
}

@Test func subordinateSlackPhaseUsesNextMaximum() throws {
    let time = parseISO("2026-03-01T00:00:00Z")
    let reference = CurrentStation(constituents: [])
    let sub = SubordinateStation(reference: reference, slackBeforeFloodOffset: 600, slackBeforeEbbOffset: -900,
        floodTimeOffset: 0, ebbTimeOffset: 0, floodSpeedRatio: 1, ebbSpeedRatio: 1)
    let events = [CurrentEvent(time: time, speed: 0, kind: .slack),
        CurrentEvent(time: time.addingTimeInterval(3600), speed: 0.1, kind: .minFlood),
        CurrentEvent(time: time.addingTimeInterval(7200), speed: -2, kind: .maxEbb)]
    let slack = try #require(sub.reduce(events).first { $0.kind == .slack })
    #expect(slack.time.timeIntervalSince(time) == -900)
}

private struct CurrentMinimumOffsetsFixture: Decodable {
    let speedToleranceKnots: Double
    let offsets: Offsets
    let events: [Event]
    struct Offsets: Decodable {
        let slackBeforeFloodOffset: Double; let slackBeforeEbbOffset: Double
        let floodTimeOffset: Double; let ebbTimeOffset: Double
        let floodSpeedRatio: Double; let ebbSpeedRatio: Double
    }
    struct Event: Decodable {
        let referenceTime: String; let referenceSpeed: Double; let kind: String
        let subordinateTime: String; let subordinateSpeed: Double
    }
}

@Test func subordinateMinimumMatchesPublishedNOAATable() throws {
    let fixture = try loadFixture("current-minimum-offsets", as: CurrentMinimumOffsetsFixture.self)
    let offsets = fixture.offsets
    let subordinate = SubordinateStation(reference: CurrentStation(constituents: []),
        slackBeforeFloodOffset: offsets.slackBeforeFloodOffset,
        slackBeforeEbbOffset: offsets.slackBeforeEbbOffset,
        floodTimeOffset: offsets.floodTimeOffset, ebbTimeOffset: offsets.ebbTimeOffset,
        floodSpeedRatio: offsets.floodSpeedRatio, ebbSpeedRatio: offsets.ebbSpeedRatio)
    #expect(fixture.events.count == 2)
    for event in fixture.events {
        let reference = CurrentEvent(time: parseISO(event.referenceTime), speed: event.referenceSpeed,
                                     kind: try currentEventKind(event.kind))
        let reduced = try #require(subordinate.reduce([reference]).first)
        #expect(reduced.kind == .minEbb)
        #expect(reduced.time == parseISO(event.subordinateTime))
        #expect(abs(reduced.speed - event.subordinateSpeed) <= fixture.speedToleranceKnots)
        #expect(reduced.time != reference.time.addingTimeInterval(offsets.slackBeforeEbbOffset))
    }
}

// #517: one search over a window evaluates node corrections and brackets slack
// roots from the window's own start, so the same slack landed seconds apart in
// two searches where the current crosses zero slowly. NOAA KOD0901 bin 29
// (Kodiak, majorPhaseGMT and majorMeanSpeed from CO-OPS harcon.json) is weak and
// mixed; with corrections taken from the window's start, a search opening 30 min
// before its 09:40 UTC slack on 2026-08-25 doesn't list it within a minute.
@Test func slackTimesDoNotDependOnSearchWindow() throws {
    let major: [(String, Double, Double)] = [
        ("M2", 0.114, 190.4), ("S2", 0.024, 234.2), ("N2", 0.028, 179.6), ("K1", 0.036, 359.5),
        ("M4", 0.026, 261.5), ("O1", 0.033, 201.9), ("M6", 0.008, 213.7), ("MK3", 0.054, 142.1),
        ("S4", 0.012, 82.5), ("MN4", 0.023, 250.7), ("S6", 0.005, 76.6), ("2N2", 0.01, 59.9),
        ("OO1", 0.01, 113.4), ("M1", 0.018, 155.4), ("J1", 0.018, 253.4), ("Q1", 0.009, 145.0),
        ("2Q1", 0.015, 13.6), ("2SM2", 0.013, 218.2), ("M3", 0.008, 276.4), ("L2", 0.007, 275.9),
        ("2MK3", 0.024, 81.8), ("M8", 0.011, 221.5), ("MS4", 0.006, 64.3),
    ]
    let station = CurrentStation(
        constituents: major.map { HarmonicConstituent(name: $0.0, amplitude: $0.1, phase: $0.2) },
        offset: 0.103)
    let day = parseISO("2026-08-25T00:00:00Z")
    let byDay = station.eventsByDay(from: day, to: day.addingTimeInterval(86_399)).filter { $0.kind == .slack }
    let slack = try #require(byDay.first { abs($0.time.timeIntervalSince(parseISO("2026-08-25T09:40:50Z"))) < 60 })

    let windows: [(TimeInterval, TimeInterval)] = [(1800, 86_400), (3 * 3600, 3 * 3600), (12 * 3600, 600), (600, 600)]
    for (before, after) in windows {
        let found = station.slacks(from: slack.time.addingTimeInterval(-before), to: slack.time.addingTimeInterval(after))
        let match = try #require(found.first { abs($0.time.timeIntervalSince(slack.time)) < 60 })
        #expect(match.time == slack.time,
                "window -\(before) s…+\(after) s put the slack \(match.time.timeIntervalSince(slack.time)) s away")
        #expect(match.speed == slack.speed)
    }

    // Every slack of the day reads the same through `events` over the day alone.
    let events = station.events(from: day, to: day.addingTimeInterval(86_400)).filter { $0.kind == .slack }
    #expect(events.map(\.time) == byDay.map(\.time))
}

// Each UTC day is searched on its own, so a slack within a second of midnight
// is solved by two days. Both must agree on which day owns it, or it is listed
// twice or not at all. A one-axis M2 station with Greenwich phase 342.4492°
// crosses zero a fraction of a second before 00:00 UTC on 2026-08-25; the sweep
// moves that crossing from about 4 s before midnight to 4 s after it.
@Test func slackAtMidnightIsReportedOnce() throws {
    let midnight = parseISO("2026-08-25T00:00:00Z")
    for step in -30...30 {
        let phase = 342.4492 + Double(step) * 0.001
        let station = CurrentStation(constituents: [HarmonicConstituent(name: "M2", amplitude: 1, phase: phase)])
        let found = station.slacks(from: midnight.addingTimeInterval(-600), to: midnight.addingTimeInterval(600))
        #expect(found.count == 1, "phase \(phase)°: \(found.map { $0.time.timeIntervalSince(midnight) }) s from midnight")
        let slack = try #require(found.first)
        #expect(abs(slack.time.timeIntervalSince(midnight)) < 5)
        #expect(abs(slack.speed) < 1e-3)
        // Each day's own list holds it at most once between them.
        let before = station.eventsByDay(from: midnight.addingTimeInterval(-86_400), to: midnight.addingTimeInterval(-1))
        let after = station.eventsByDay(from: midnight, to: midnight.addingTimeInterval(86_399))
        let near = (before + after).filter { $0.kind == .slack && abs($0.time.timeIntervalSince(midnight)) < 600 }
        #expect(near.count == 1, "phase \(phase)°: per-day lists hold \(near.count) slacks at midnight")
    }
}

// The same handoff for a rotary station whose two axes reach zero together:
// a slack the day before puts after midnight and the day itself puts before
// it is found at midnight by the day's opening bracket, and the vector check
// must still find the day's own root to confirm it. K1 at Greenwich phase
// 157.23047° and M1 at 310.69389° cross a fraction of a second from 00:00 UTC
// on 2026-08-25; each sweep moves the crossing a few seconds either side.
@Test func rotarySlackAtMidnightIsReportedOnce() throws {
    let midnight = parseISO("2026-08-25T00:00:00Z")
    for (name, phase0) in [("K1", 157.23047), ("M1", 310.69389)] {
        for step in -30...30 {
            let c = [HarmonicConstituent(name: name, amplitude: 1, phase: phase0 + Double(step) * 0.001)]
            let rotary = CurrentStation(constituents: c, minorConstituents: c)
            let axial = CurrentStation(constituents: c)
            let from = midnight.addingTimeInterval(-600), to = midnight.addingTimeInterval(600)
            let found = rotary.slacks(from: from, to: to), expected = axial.slacks(from: from, to: to)
            #expect(expected.count == 1 && found.count == 1,
                    "\(name) \(phase0 + Double(step) * 0.001)°: rotary \(found.map(\.time)), axial \(expected.map(\.time))")
            for (a, b) in zip(found, expected) {
                #expect(a.verifiedZero && abs(a.time.timeIntervalSince(b.time)) < 0.5)
            }
        }
    }
}

// A current that barely reverses crosses zero twice within minutes, and both
// crossings can fall between two of the search's sample points with the same
// sign at each. A one-axis S2 station (1 kn, Greenwich phase 75°, mean flow
// −0.999 kn) floods only from 02:24:53 to 02:35:07 UTC on 2026-08-25.
@Test func briefReversalKeepsBothSlacks() throws {
    let station = CurrentStation(constituents: [HarmonicConstituent(name: "S2", amplitude: 1, phase: 75)], offset: -0.999)
    func at(_ iso: String) -> Date { parseISO("2026-08-25T\(iso)Z") }
    // S2 has f = 1 and u = 0, so the crossings are where cos(30°·t − 75°) = 0.999.
    let half = acos(0.999) * 180 / .pi / 30 * 3600
    let first = at("02:30:00").addingTimeInterval(-half), second = at("02:30:00").addingTimeInterval(half)
    for (from, to, expected) in [("02:00:00", "02:30:00", [first]), ("02:30:00", "03:00:00", [second]),
                                 ("02:00:00", "03:00:00", [first, second])] {
        let found = station.slacks(from: at(from), to: at(to))
        #expect(found.count == expected.count, "\(from)–\(to): \(found.map(\.time))")
        for (slack, time) in zip(found, expected) {
            #expect(abs(slack.time.timeIntervalSince(time)) < 1, "\(from)–\(to): \(slack.time) not \(time)")
        }
    }
    let day = station.events(from: at("00:00:00"), to: at("23:59:59"))
    let reversal = day.filter { $0.time > at("02:00:00") && $0.time < at("03:00:00") }.map(\.kind)
    #expect(reversal == [.slack, .maxFlood, .slack])

    // The same reversal moved across midnight, a minute at a time.
    let midnight = at("00:00:00")
    for minutes in -10...10 {
        let peak = midnight.addingTimeInterval(Double(minutes) * 60)
        let moved = CurrentStation(constituents: [HarmonicConstituent(name: "S2", amplitude: 1, phase: Double(minutes) / 2)],
                                   offset: -0.999)
        let found = moved.slacks(from: midnight.addingTimeInterval(-1800), to: midnight.addingTimeInterval(1800))
        let expected = [peak.addingTimeInterval(-half), peak.addingTimeInterval(half)]
        #expect(found.count == 2, "peak \(minutes) min from midnight: \(found.map(\.time))")
        for (slack, time) in zip(found, expected) {
            #expect(abs(slack.time.timeIntervalSince(time)) < 1, "peak \(minutes) min: \(slack.time) not \(time)")
        }
    }
}

// Its peaks are below the prominence threshold, so the search never finds a maximum and must still end.
@Test func subordinateSlackSearchEndsForACurrentTooWeakToHaveAMaximum() {
    let station = SubordinateStation(
        reference: CurrentStation(constituents: [HarmonicConstituent(name: "S2", amplitude: 0.001, phase: 210)]),
        slackBeforeFloodOffset: 0, slackBeforeEbbOffset: 600, floodTimeOffset: 0, ebbTimeOffset: 0,
        floodSpeedRatio: 1, ebbSpeedRatio: 1)
    let events = station.events(from: parseISO("2026-08-25T21:00:00Z"), to: parseISO("2026-08-25T22:30:00Z"))
    #expect(events.map(\.kind) == [.slack])
}

// An annual current turns to ebb at 19:10:46 UTC on 21 June and peaks in September.
@Test func subordinateSlackFindsAMaximumASeasonAway() throws {
    let station = SubordinateStation(
        reference: CurrentStation(constituents: [HarmonicConstituent(name: "SA", amplitude: 1, phase: 0)]),
        slackBeforeFloodOffset: 0, slackBeforeEbbOffset: 600, floodTimeOffset: 0, ebbTimeOffset: 0,
        floodSpeedRatio: 1, ebbSpeedRatio: 1)
    let events = station.events(from: parseISO("2026-06-21T00:00:00Z"), to: parseISO("2026-06-21T20:00:00Z"))
    let slack = try #require(events.first { $0.kind == .slack })
    #expect(abs(slack.time.timeIntervalSince(parseISO("2026-06-21T19:20:46Z"))) < 2, "\(slack.time)")
}

// The reference turns to ebb at 22:00 UTC and peaks at 01:00 the next day, past
// the last UTC day a query ending at 22:30 covers.
@Test func subordinateSlackKeepsItsOffsetWhenTheNextMaximumIsOnALaterDay() throws {
    let station = SubordinateStation(
        reference: CurrentStation(constituents: [HarmonicConstituent(name: "S2", amplitude: 1, phase: 210)]),
        slackBeforeFloodOffset: 0, slackBeforeEbbOffset: 600, floodTimeOffset: 0, ebbTimeOffset: 0,
        floodSpeedRatio: 1, ebbSpeedRatio: 1)
    for end in ["2026-08-25T22:30:00Z", "2026-08-26T22:30:00Z"] {
        let events = station.events(from: parseISO("2026-08-25T21:00:00Z"), to: parseISO(end))
        let slack = try #require(events.first { $0.kind == .slack })
        #expect(abs(slack.time.timeIntervalSince(parseISO("2026-08-25T22:10:00Z"))) < 1, "query to \(end): \(slack.time)")
    }
}
