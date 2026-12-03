// Slackwater — MIT. Harmonic prediction core.
// Faithful port of @slackwater/engine src/harmonics (prediction + evalH + timeline).
// h(t) = offset + Σ Aᵢ·f·cos(ωᵢ·t + V₀ᵢ + uᵢ − Kᵢ), t in hours from the timeline start.
import Foundation

private let d2r = Double.pi / 180
let correctionIntervalHours = 24.0
private let utcGregorian = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(secondsFromGMT: 0)!
    return calendar
}()

struct PreparedParam { let A: Double; let w: Double; let phi: Double }

/// h(t) = Σ A·cos(w·t + phi)
func evalH(_ t: Double, _ params: [PreparedParam]) -> Double {
    var sum = 0.0
    for p in params { sum += p.A * cos(p.w * t + p.phi) }
    return sum
}
/// h'(t) = -Σ A·w·sin(w·t + phi)
func evalHPrime(_ t: Double, _ params: [PreparedParam]) -> Double {
    var sum = 0.0
    for p in params { sum -= p.A * p.w * sin(p.w * t + p.phi) }
    return sum
}
/// h''(t) = -Σ A·w²·cos(w·t + phi)
func evalHDoublePrime(_ t: Double, _ params: [PreparedParam]) -> Double {
    var sum = 0.0
    for p in params { sum -= p.A * p.w * p.w * cos(p.w * t + p.phi) }
    return sum
}

/// A filtered constituent: catalog-known, with amplitude (m) and phase (radians).
struct StationConstituent { let name: String; let amplitude: Double; let phase: Double }

/// Prepares constituent params with node corrections recomputed every 24h at the
/// chunk midpoint — the Slackwater `correctedParams` scheme. Node corrections drift
/// <0.01%/day, so per-day recomputation is exact enough and matches the reference.
final class ParamProvider {
    private let constituents: [StationConstituent]
    private let baseAstro: Astro
    private let catalog: Catalog
    let startMs: Double
    private let endHour: Double
    private let nodal: NodalMethod
    private var yearStart = Double.infinity
    private var yearEnd = -Double.infinity
    private var params: [PreparedParam]
    private var nextCorrectionAt: Double
    /// Bumped whenever params are recomputed — lets callers detect a refresh
    /// (Slackwater uses array identity `!==`; Swift arrays are value types).
    private(set) var generation = 0

    init(constituents: [StationConstituent], baseAstro: Astro, catalog: Catalog, startMs: Double, endHour: Double, nodal: NodalMethod = .daily) {
        self.constituents = constituents
        self.baseAstro = baseAstro
        self.catalog = catalog
        self.startMs = startMs
        self.endHour = endHour
        self.nodal = nodal
        let firstCorrection = startMs + min(correctionIntervalHours, endHour) / 2 * 3.6e6
        self.params = nodal == .yearly ? [] : Self.prepare(constituents, baseAstro, catalog, astro(Date(timeIntervalSince1970: firstCorrection / 1000)))
        self.nextCorrectionAt = correctionIntervalHours
    }

    func callAsFunction(_ hour: Double) -> [PreparedParam] {
        if nodal == .yearly {
            let requested = startMs + hour * 3.6e6
            if requested < yearStart || requested >= yearEnd {
                let date = Date(timeIntervalSince1970: requested / 1000)
                let year = utcGregorian.dateInterval(of: .year, for: date)!
                yearStart = year.start.timeIntervalSince1970 * 1000
                yearEnd = year.end.timeIntervalSince1970 * 1000
                let july = utcGregorian.date(bySetting: .month, value: 7, of: year.start)!
                let july2 = utcGregorian.date(byAdding: .day, value: 1, to: july)!
                let januaryAstro = astro(year.start)
                params = Self.prepare(constituents, januaryAstro, catalog, astro(july2),
                                      elapsedHours: (startMs - yearStart) / 3.6e6,
                                      epochPerigee: januaryAstro.p)
                generation += 1
            }
            return params
        }
        if hour >= nextCorrectionAt {
            // Catch up to the chunk holding `hour`, however many chunks it skips.
            nextCorrectionAt += ((hour - nextCorrectionAt) / correctionIntervalHours).rounded(.down) * correctionIntervalHours
            let chunkEnd = min(nextCorrectionAt + correctionIntervalHours, endHour)
            let mid = startMs + (nextCorrectionAt + chunkEnd) / 2 * 3.6e6
            params = Self.prepare(constituents, baseAstro, catalog, astro(Date(timeIntervalSince1970: mid / 1000)))
            nextCorrectionAt += correctionIntervalHours
            generation += 1
        }
        return params
    }

    private static func prepare(_ constituents: [StationConstituent], _ baseAstro: Astro,
                                _ catalog: Catalog, _ ca: Astro, elapsedHours: Double = 0,
                                epochPerigee: Double? = nil) -> [PreparedParam] {
        var out: [PreparedParam] = []
        for c in constituents where c.amplitude != 0 {
            guard let speed = catalog.speed(c.name) else { continue }
            let argument = catalog.v0(c.name, baseAstro)
            let V0 = d2r * (epochPerigee == nil ? argument : (argument + speed * elapsedHours).truncatingRemainder(dividingBy: 360))
            let corr = catalog.correction(c.name, ca, epochPerigee: epochPerigee)
            out.append(PreparedParam(A: c.amplitude * corr.f, w: d2r * speed, phi: V0 + d2r * corr.u - c.phase))
        }
        return out
    }
}

/// Timeline of sample instants (Slackwater getTimeline): start floored, end ceiled to `step`.
struct Timeline { let items: [Date]; let hours: [Double]; let startMs: Double; let endHour: Double }

func timelineBounds(from: Date, to: Date, step: TimeInterval) -> (start: Double, end: Double)? {
    guard step.isFinite && step > 0 else { return nil }
    let start = (from.timeIntervalSince1970 / step).rounded(.down) * step
    let end = (to.timeIntervalSince1970 / step).rounded(.up) * step
    guard start.isFinite && end.isFinite && step >= max(start.ulp, end.ulp) else { return nil }
    return (start, end)
}

func makeTimeline(from: Date, to: Date, step: TimeInterval) -> Timeline {
    guard let (startSec, endSec) = timelineBounds(from: from, to: to, step: step) else {
        return Timeline(items: [], hours: [], startMs: 0, endHour: 0)
    }
    var items: [Date] = []
    var hours: [Double] = []
    var t = startSec
    while t <= endSec {
        items.append(Date(timeIntervalSince1970: t))
        hours.append((t - startSec) / 3600)
        t += step
    }
    return Timeline(items: items, hours: hours, startMs: startSec * 1000, endHour: (endSec - startSec) / 3600)
}
