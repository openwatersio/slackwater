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
        val reach = TIDE_REACHES.last()
        val raw = rawKnots(first, last, ::tideKnots)
        val filtered = tideKnots(shifted(first, -reach), shifted(last, reach), 0.01)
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

    /**
     * The tides around the timeline, with every turn of the reference added wherever tides are more than 36 h
     * apart. Turns under the threshold must not stand in for a tide within reach: the high and low corrections
     * can move such a pair far apart. Each gap is decided by its own length, so every request draws it the same way.
     */
    private fun selectKnots(first: Instant, last: Instant,
        query: (Instant, Instant, Double) -> List<Pair<Instant, Double>>): List<Pair<Instant, Double>> {
        var tides = emptyList<Pair<Instant, Double>>()
        for (reach in TIDE_REACHES) {
            tides = query(shifted(first, -reach), shifted(last, reach), 0.01)
            if (tides.size >= 2 && tides.first().first <= first && tides.last().first >= last &&
                tides.asSequence().zipWithNext().none { (a, b) -> isWideGap(a.first, b.first) }) return tides
        }
        val turns = rawKnots(first, last, query)
        if (tides.isEmpty()) return turns
        return turns.filter { it.first < tides.first().first } +
            tides.zipWithNext().flatMap { (a, b) ->
                listOf(a) + if (isWideGap(a.first, b.first)) turns.filter { it.first > a.first && it.first < b.first } else emptyList()
            } + tides.last() + turns.filter { it.first > tides.last().first }
    }

    private fun rawKnots(first: Instant, last: Instant,
        query: (Instant, Instant, Double) -> List<Pair<Instant, Double>>): List<Pair<Instant, Double>> =
        curveKnots(first, last, TIDE_REACHES.last(), reference.phaseSearchLimitSeconds) { from, to -> query(from, to, 0.0) }
}

// How far past a timeline to look for the tides its curve runs between. Most are within 15 h, but where
// a diurnal tide weakens, neighbours can be over 21 h apart. Tides further apart than the last reach
// have the reference's smaller turns drawn between them.
private val TIDE_REACHES = listOf(15 * 3600.0, 36 * 3600.0)

private fun isWideGap(tide: Instant, next: Instant) = epochSeconds(next) - epochSeconds(tide) > TIDE_REACHES.last()

private fun pointTimeline(at: Instant) = makeTimeline(at, at.plusSeconds(1), 1.0).items

private fun List<Pair<Instant, Double>>.between(from: Instant, to: Instant): List<Pair<Instant, Double>> {
    val start = binarySearch { if (it.first < from) -1 else 1 }.inv()
    val end = binarySearch { if (it.first <= to) -1 else 1 }.inv()
    return subList(start, end)
}
