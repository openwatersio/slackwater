package io.openwaters.slackwater

import kotlinx.serialization.json.JsonObject
import kotlin.math.abs
import kotlin.test.*

private fun checkCoverage(group: String, stations: List<JsonObject>, idField: String) {
    val expected = fixture("currents-noaa-coverage").getValue(group).obj()
    assertEquals(expected.keys, stations.map { it.string(idField) }.toSet(), group)
    assertEquals(expected.size, stations.size, group)
    for (station in stations) {
        val id = station.string(idField)
        val counts = expected.getValue(id).obj()
        val rows = station.array("events")
        assertEquals(counts.number("bin"), station.number("bin"), id)
        assertEquals(counts.number("events").toInt(), rows.size, id)
        assertEquals(counts.number("slacks").toInt(), rows.count { it.obj().string("kind") == "slack" }, id)
    }
}

internal fun checkCurrentAccuracy(station: JsonObject, events: List<CurrentEvent>, timeMinutes: Double, knots: Double, threshold: Double = 0.0): Int {
    var checked = 0
    var weak = 0
    val rows = station.array("events").map { it.obj() }
    val matchedSlacks = mutableSetOf<CurrentEvent>()
    for ((i, e) in rows.withIndex()) {
        if (e.string("kind") == "slack") {
            val before = rows.getOrNull(i - 1)?.string("kind")
            val after = rows.getOrNull(i + 1)?.string("kind")
            val lull = when {
                before == "maxEbb" && after == before -> CurrentEventKind.MIN_EBB
                before == "maxFlood" && after == before -> CurrentEventKind.MIN_FLOOD
                else -> null
            }
            val time = e.instant("time")
            val near = events.filter {
                (it.kind == (lull ?: CurrentEventKind.SLACK)) &&
                    abs(secondsBetween(it.time, time)) < timeMinutes * 60
            }
            assertEquals(1, near.size, "NOAA slack at $time")
            assertTrue(abs(near.single().speedKnots - e.number("speed")) < knots, "slack speed at $time")
            assertTrue(matchedSlacks.add(near.single()), "reused event at $time")
            continue
        }
        if (abs(e.number("speed")) < threshold) { weak++; continue }
        val kind = currentKind(e.string("kind"))
        val match = assertNotNull(events.filter {
            // NOAA tables label non-reversing minima by phase; retain their observed labels.
            val phase = when (it.kind) {
                CurrentEventKind.MIN_FLOOD -> CurrentEventKind.MAX_FLOOD
                CurrentEventKind.MIN_EBB -> CurrentEventKind.MAX_EBB
                else -> it.kind
            }
            phase == kind
        }.minByOrNull { abs(secondsBetween(it.time, e.instant("time"))) })
        assertTrue(abs(secondsBetween(match.time, e.instant("time"))) < timeMinutes * 60, "${e.string("kind")} ${e.string("time")}")
        assertTrue(abs(abs(match.speedKnots) - abs(e.number("speed"))) < knots)
        checked++
    }
    assertTrue(matchedSlacks.isNotEmpty(), "expected NOAA slack rows")
    val span = rows.first().instant("time")..rows.last().instant("time")
    for (event in events.filter { it.kind == CurrentEventKind.SLACK && it.time in span }) {
        assertTrue(event in matchedSlacks, "extra slack at ${event.time}")
    }
    println("NOAA events: $checked extrema and ${matchedSlacks.size} slacks compared, $weak weak extrema without strict timing")
    assertTrue(checked > 0)
    return checked
}
internal fun oracleSpan(station: JsonObject): Pair<java.time.Instant, java.time.Instant> {
    val times = station.array("events").map { it.obj().instant("time") }
    return times.min().minusSeconds(3600) to times.max().plusSeconds(3600)
}
class CurrentAccuracyTest {
    @Test fun subordinateNoaaAccuracy() {
        val c = fixture("currents-golden-subordinate")
        checkCoverage("subordinate", listOf(c), "sub")
        val ref = CurrentStation(c.constituents("refConstituents"), c.number("refFloodDirection"), c.number("refEbbDirection"), c.number("refOffset"))
        val (from, to) = oracleSpan(c)
        checkCurrentAccuracy(c, c.subordinate(ref).events(from, to), 30.0, 0.40)
    }
    @Test fun subordinateBatchNoaaAccuracy() {
        val records = fixture("currents-sample").array("stations").map { it.obj() }.associateBy { it.string("id") }
        val cases = fixture("currents-golden-sub-batch").array("stations")
        checkCoverage("sub-batch", cases.map { it.obj() }, "id")
        for (item in cases) {
            val golden = item.obj()
            val c = records.getValue(golden.string("id"))
            assertEquals("subordinate", c.string("type"))
            val ref = records.getValue(c.string("reference"))
            assertEquals("harmonic", ref.string("type"))
            val (from, to) = oracleSpan(golden)
            checkCurrentAccuracy(golden, c.subordinate(ref.current()).events(from, to), 30.0, 0.40)
        }
    }
    @Test fun harmonicCurrentNoaaAccuracy() {
        val h = fixture("currents-golden-harmonic")
        checkCoverage("harmonic", listOf(h), "station")
        val (from, to) = oracleSpan(h)
        checkCurrentAccuracy(h, h.current().events(from, to), 20.0, 0.30)
    }
    @Test fun homePassesNoaaAccuracy() {
        val cases = fixture("currents-golden-home").array("stations")
        checkCoverage("home", cases.map { it.obj() }, "id")
        for (item in cases) {
            val c = item.obj()
            val s = c.current()
            val (from, to) = oracleSpan(c)
            checkCurrentAccuracy(c, s.events(from, to), 20.0, 0.35, 0.75)
            for (row in c.array("events")) {
                val e = row.obj()
                if (e.string("kind") == "slack" || abs(e.number("speed")) < 0.75) continue
                val t = e.instant("time")
                val speed = s.speeds(t.minusSeconds(30), t.plusSeconds(30), 60.0).first().speedKnots
                assertTrue(if (e.string("kind") == "maxFlood") speed > 0 else speed < 0)
            }
        }
    }
}
