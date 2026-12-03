package io.openwaters.slackwater

import java.time.Instant
import kotlin.math.*

/** A prepared subordinate tide height evaluator for an inclusive time window. */
class SubordinateTideCurve internal constructor(
    private val from: Instant,
    private val to: Instant,
    private val evaluate: (Instant) -> Double,
) {
    /** Height in metres, equal to the first sample of a one-second timeline starting at [at]. */
    fun height(at: Instant): Double {
        require(at >= from && at <= to) { "Time is outside the prepared tide curve" }
        return evaluate(at)
    }
}

sealed interface HeightOffset {
    data class Ratio(val high: Double, val low: Double) : HeightOffset {
        init { require(high.isFinite() && low.isFinite() && high >= 0 && low >= 0) { "Height ratios must be finite and nonnegative" } }
    }
    data class Fixed(val high: Double, val low: Double) : HeightOffset {
        init { require(high.isFinite() && low.isFinite()) { "Height offsets must be finite" } }
    }
}

/** Ratio reductions require a reference in chart datum; fixed corrections add meters. */
class SubordinateTideStation(
    private val reference: Station,
    val highTimeOffsetSeconds: Double,
    val lowTimeOffsetSeconds: Double,
    val height: HeightOffset
) {
    init { require(highTimeOffsetSeconds.isFinite() && lowTimeOffsetSeconds.isFinite()) { "Time offsets must be finite" } }

    fun extremes(from: Instant, to: Instant): List<TideExtreme> = extremes(from, to, 0.01)
    private fun extremes(from: Instant, to: Instant, prominence: Double): List<TideExtreme> {
        if (to < from) return emptyList()
        val pad = max(abs(highTimeOffsetSeconds), abs(lowTimeOffsetSeconds)) + 3600
        return reference.extremes(shifted(from, -pad), shifted(to, pad), prominence).map { e ->
            val high = e.kind == ExtremeKind.HIGH
            val value = when (val h = height) {
                is HeightOffset.Ratio -> e.heightMetres * if (high) h.high else h.low
                is HeightOffset.Fixed -> e.heightMetres + if (high) h.high else h.low
            }
            TideExtreme(shifted(e.time, if (high) highTimeOffsetSeconds else lowTimeOffsetSeconds), value, e.kind)
        }.filter { it.time >= from && it.time <= to }.sortedBy { it.time }
    }
    fun heights(from: Instant, to: Instant, stepSeconds: Double = 600.0): List<TidePoint> =
        curve(from, to, stepSeconds).map { TidePoint(it.time, it.value) }
    fun rates(from: Instant, to: Instant, stepSeconds: Double = 600.0): List<TideRatePoint> =
        curve(from, to, stepSeconds).map { TideRatePoint(it.time, it.ratePerHour) }

    /** Find turning points for repeated height readings from [from] through [to]. */
    fun curve(from: Instant, to: Instant): SubordinateTideCurve {
        require(from <= to) { "Tide curve start must be at or before its end" }
        val first = pointTimeline(from).first()
        val last = pointTimeline(to).last()
        val limit = TIDE_PAD + reference.phaseSearchLimitSeconds
        var pad = TIDE_PAD
        var raw: List<Pair<Instant, Double>>
        while (true) {
            raw = tideKnots(shifted(first, -pad), shifted(last, pad), 0.0)
            if (pad >= limit || coversPointWindows(raw, first, last, pad)) break
            pad = min(pad * 2, limit)
        }
        val filtered = tideKnots(shifted(first, -pad), shifted(last, pad), 0.01)
        return SubordinateTideCurve(from, to) { at ->
            val items = pointTimeline(at)
            val knots = selectKnots(items.first(), items.last()) { a, b, prominence ->
                val available = if (prominence == 0.0) raw else filtered
                available.between(a, b)
            }
            halfCosineCurve(knots, items.take(1)).single().value
        }
    }

    private fun curve(from: Instant, to: Instant, step: Double): List<CurvePoint> {
        val timeline = makeTimeline(from, to, step)
        if (timeline.items.isEmpty()) return emptyList()
        val knots = selectKnots(timeline.items.first(), timeline.items.last(), ::tideKnots)
        return halfCosineCurve(knots, timeline.items)
    }

    private fun tideKnots(from: Instant, to: Instant, prominence: Double): List<Pair<Instant, Double>> =
        extremes(from, to, prominence).map { it.time to it.heightMetres }

    private fun selectKnots(first: Instant, last: Instant,
        query: (Instant, Instant, Double) -> List<Pair<Instant, Double>>): List<Pair<Instant, Double>> =
        curveKnots(first, last, TIDE_PAD, reference.phaseSearchLimitSeconds) { from, to ->
            val filtered = query(from, to, 0.01)
            if (filtered.size >= 2 && filtered.first().first <= first && filtered.last().first >= last) filtered
            else query(from, to, 0.0)
        }
}

private const val TIDE_PAD = 15 * 3600.0

private fun pointTimeline(at: Instant) = makeTimeline(at, at.plusSeconds(1), 1.0).items

private fun coversPointWindows(knots: List<Pair<Instant, Double>>, first: Instant, last: Instant, pad: Double): Boolean =
    knots.isNotEmpty() && knots.first().first <= first && knots.last().first >= last &&
        // Fractional instants can span two grid steps after snapping both ends outward.
        knots.asSequence().zipWithNext().none { (a, b) ->
            a.first < last && b.first > first && epochSeconds(b.first) - epochSeconds(a.first) > pad - 2
        }

private fun List<Pair<Instant, Double>>.between(from: Instant, to: Instant): List<Pair<Instant, Double>> {
    val start = binarySearch { if (it.first < from) -1 else 1 }.inv()
    val end = binarySearch { if (it.first <= to) -1 else 1 }.inv()
    return subList(start, end)
}
