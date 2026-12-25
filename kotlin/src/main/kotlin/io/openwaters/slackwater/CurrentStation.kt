package io.openwaters.slackwater

import java.time.Instant
import kotlin.math.*

internal fun direction(value: Double?): Double? {
    require(value == null || value.isFinite()) { "Direction must be finite or null" }
    return value?.let(::wrap)
}

internal fun axialDirection(speed: Double, flood: Double?, ebb: Double?): Double? =
    if (speed > 0) flood else if (speed < 0) ebb else null

/** Signed major-axis velocity in knots: positive flood, negative ebb. Directions are true degrees. */
class CurrentStation @JvmOverloads constructor(
    constituents: List<HarmonicConstituent>,
    floodDirectionDegrees: Double? = null,
    ebbDirectionDegrees: Double? = null,
    val offsetKnots: Double = 0.0,
    minorConstituents: List<HarmonicConstituent>? = null,
    minorOffsetKnots: Double = 0.0,
    azimuthDegrees: Double? = null,
    /** Constituents to add to the catalog, or to replace catalog entries of the same name. */
    definitions: List<ConstituentDefinition> = emptyList(),
    /** IHO's by default; Foreman's take the station's latitude, as for [Station]. */
    nodeCorrections: NodeCorrections = NodeCorrections.Iho,
) {
    private val catalog = Catalog.shared.with(definitions)
        .correctedWith(nodeCorrections, (constituents + minorConstituents.orEmpty()).map { it.name })
    private val harmonic = Station(constituents, offsetKnots, catalog)
    private val minor = if (minorOffsetKnots != 0.0 || minorConstituents.orEmpty().any { it.amplitude != 0.0 && catalog.speed(it.name) != null })
        Station(minorConstituents.orEmpty(), minorOffsetKnots, catalog) else null
    val floodDirectionDegrees = direction(floodDirectionDegrees)
    val ebbDirectionDegrees = direction(ebbDirectionDegrees)
    private val azimuth = direction(azimuthDegrees) ?: this.floodDirectionDegrees
    internal val phaseSearchLimitSeconds = harmonic.phaseSearchLimitSeconds

    fun speeds(from: Instant, to: Instant, stepSeconds: Double = 600.0): List<CurrentPoint> {
        val major = harmonic.heights(from, to, stepSeconds)
        val cross = minor?.heights(from, to, stepSeconds)
        return major.mapIndexed { index, point ->
            val speed = point.heightMetres
            if (cross == null) CurrentPoint(point.time, speed,
                directionDegrees = axialDirection(speed, floodDirectionDegrees, ebbDirectionDegrees))
            else {
                val v = cross[index].heightMetres
                val magnitude = hypot(speed, v)
                // NOAA's positive minor axis is clockwise from the major axis (https://tidesandcurrents.noaa.gov/publications/techrpt21.pdf, p. 37).
                val bearing = if (magnitude == 0.0 || azimuth == null) null else wrap(azimuth + atan2(v, speed) / D2R)
                CurrentPoint(point.time, speed, magnitude, bearing, magnitudeIsKnown = bearing == null && magnitude > 0)
            }
        }
    }
    fun slacks(from: Instant, to: Instant) = events(from, to).filter { it.kind == CurrentEventKind.SLACK }
    fun maxima(from: Instant, to: Instant) = events(from, to).filter { it.kind == CurrentEventKind.MAX_FLOOD || it.kind == CurrentEventKind.MAX_EBB }

    // Whole UTC days keep events independent of the caller's window, and a slack at midnight belongs to
    // one day (packages/engine/src/currents.ts).
    fun events(from: Instant, to: Instant): List<CurrentEvent> = events(from, to, false)
    internal fun axisEventsForReduction(from: Instant, to: Instant): List<CurrentEvent> = events(from, to, true)

    private fun events(from: Instant, to: Instant, axisOnly: Boolean): List<CurrentEvent> {
        if (to < from) return emptyList()
        val first = floor(epochSeconds(from) / 86400).toLong()
        val last = floor(epochSeconds(to) / 86400).toLong()
        require(last - first < Int.MAX_VALUE) { "Event window exceeds indexed range" }
        val bracket = harmonic.eventBracketHours
        if (!bracket.isFinite()) return emptyList()
        checkEventCapacity((last - first + 1 + 2 * (MAX_CONTEXT_DAYS + 1)) * 40.0, bracket)
        fun dayParams(station: Station, day: Long) =
            ParamProvider(catalog, station.constituents, station.offsetMetres, instant(day * 86400.0), 24.0).params(0.0)
        val events = mutableListOf<CurrentEvent>()
        var previous = dayParams(harmonic, first - 1)
        for (day in first..last) {
            val params = dayParams(harmonic, day)
            events += slacksOfDay(instant(day * 86400.0), params, previous, if (axisOnly) null else minor?.let { dayParams(it, day) })
            previous = params
        }
        events += extrema(instant(first * 86400.0), instant((last + 1) * 86400.0))
        return events.filter { it.time >= from && it.time <= to }.sortedBy { it.time }
    }

    // Opens an hour early so a turn the day before puts exactly on `from` is seen.
    private fun extrema(from: Instant, to: Instant): List<CurrentEvent> =
        findExtremes(from.minusSeconds(3600), to, 0.01) { day -> ParamProvider(catalog, harmonic.constituents, offsetKnots, day, 24.0) }
            .filter { it.time >= from && it.time < to }
            .map {
                val flood = it.level >= 0
                val kind = if (it.high) {
                    if (flood) CurrentEventKind.MAX_FLOOD else CurrentEventKind.MIN_EBB
                } else {
                    if (flood) CurrentEventKind.MIN_FLOOD else CurrentEventKind.MAX_EBB
                }
                CurrentEvent(it.time, it.level, kind, if (flood) floodDirectionDegrees else ebbDirectionDegrees)
            }

    // One UTC day's slacks. With `minorParams`, only crossings where the full vector reaches zero.
    private fun slacksOfDay(dayStart: Instant, params: List<PreparedParam>, previous: List<PreparedParam>, minorParams: List<PreparedParam>?): List<CurrentEvent> =
        daySlacks(params, previous).mapNotNull { hour ->
            if (minorParams == null) return@mapNotNull CurrentEvent(shifted(dayStart, hour * 3600), evalH(hour, params), CurrentEventKind.SLACK)
            // The day's own root is within a second of the crossing, except for one found at midnight by
            // the opening bracket, which the day's params can put a little earlier: widen backward.
            var lo = hour - 1.0 / 3600; var hi = hour + 1.0 / 3600
            while ((evalH(lo, params) > 0) == (evalH(hi, params) > 0)) {
                if (hi - lo >= 1.0 / 60) return@mapNotNull null
                lo -= hi - lo
            }
            val initial = evalH(lo, params)
            repeat(40) {
                val mid = (lo + hi) / 2
                if ((evalH(mid, params) > 0) == (initial > 0)) lo = mid else hi = mid
            }
            val root = (lo + hi) / 2
            val speed = evalH(root, params)
            // The crossing stays this day's even where its refined root falls just outside.
            if (hypot(speed, evalH(root, minorParams)) < 1e-7)
                CurrentEvent(shifted(dayStart, (root * 3600).coerceIn(0.0, 86399.999)), speed, CurrentEventKind.SLACK, verifiedZero = true)
            else null
        }
}

private fun opposite(a: Double, b: Double) = a != 0.0 && b != 0.0 && (a > 0) != (b > 0)

/**
 * Hours from midnight of the slacks (value-zeros) in one UTC day, with `params` anchored at its midnight
 * and `previous` the day before's. Behavior matches `daySlacks` in packages/engine/src/harmonics/extremes.ts:
 * a turn toward zero inside a bracket whose ends share a sign is searched for a pair of crossings, and the
 * first bracket opens on the previous day's value and slope so a crossing at midnight is found once. A
 * bracket holding more than one turn can still be missed (slackwater#362).
 */
internal fun daySlacks(params: List<PreparedParam>, previous: List<PreparedParam>): List<Double> {
    val bracket = PI / (2 * params.maxOf { it.speedRadiansPerHour })
    val roots = mutableListOf<Double>()
    var tPrevious = 0.0
    var vPrevious = evalH(24.0, previous)
    var dPrevious = evalHPrime(24.0, previous)
    var next = bracket
    while (true) {
        val bound = min(next, 24.0)
        val value = evalH(bound, params)
        val slope = evalHPrime(bound, params)
        if (opposite(vPrevious, value)) {
            roots += bisectZero(tPrevious, bound, vPrevious, params, ::evalH)
        } else if (opposite(dPrevious, slope) && opposite(vPrevious, dPrevious)) {
            val turn = bisectZero(tPrevious, bound, dPrevious, params, ::evalHPrime)
            val vTurn = evalH(turn, params)
            if (opposite(vPrevious, vTurn)) {
                roots += bisectZero(tPrevious, turn, vPrevious, params, ::evalH)
                roots += bisectZero(turn, bound, vTurn, params, ::evalH)
            }
        }
        if (bound >= 24) break
        tPrevious = bound; vPrevious = value; dPrevious = slope; next += bracket
    }
    return roots
}
