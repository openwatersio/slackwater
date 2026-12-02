package io.openwaters.slackwater

import kotlinx.serialization.json.jsonObject
import java.time.Duration
import kotlin.test.Test
import kotlin.test.assertEquals

class YearlyPredictionTest {
    @Test fun oneHighWhenTheNewYearMovesItsTimeAcrossMidnight() {
        val fixture = fixture("yearly-tide-prediction")
        for (raw in fixture.array("boundaryConstants")) {
            val c = raw.jsonObject
            val constant = HarmonicConstituent(c.string("name"), c.number("amplitude"), c.number("phase"))
            val station = Station(listOf(constant), nodal = NodalMethod.YEARLY)
            val extremes = station.extremes(fixture.instant("boundaryStart"), fixture.instant("boundaryEnd"), 0.0)
            assertEquals(listOf(ExtremeKind.HIGH), extremes.map { it.kind }, constant.name)
            val extreme = extremes.single()
            assertEquals(0.0, Duration.between(c.instant("time"), extreme.time).toNanos() / 1e9, 1.0)
            assertEquals(c.number("level"), extreme.heightMetres, 1e-6)
        }
    }

    @Test fun yearlyTideAcrossNewYear() {
        val fixture = fixture("yearly-tide-prediction")
        val constants = fixture.array("constants").map {
            val c = it.jsonObject
            HarmonicConstituent(c.string("name"), c.number("amplitude"), c.number("phase"))
        }
        val expected = fixture.array("points").map { it.jsonObject }
        val station = Station(constants, nodeCorrections = NodeCorrections.Schureman, nodal = NodalMethod.YEARLY)
        val points = station.heights(expected.first().instant("time"), expected.last().instant("time"), 3600.0)
        assertEquals(expected.size, points.size)
        for ((point, want) in points.zip(expected)) {
            assertEquals(want.instant("time"), point.time)
            assertEquals(want.number("level"), point.heightMetres, 1e-8)
            assertEquals(want.number("level"), station.heights(point.time, point.time, 3600.0).single().heightMetres, 1e-8)
        }
        val extremes = station.extremes(fixture.instant("extremeStart"), fixture.instant("extremeEnd"))
        val expectedExtremes = fixture.array("extremes").map { it.jsonObject }
        assertEquals(expectedExtremes.size, extremes.size)
        for ((extreme, want) in extremes.zip(expectedExtremes)) {
            assertEquals(0.0, Duration.between(want.instant("time"), extreme.time).toNanos() / 1e9, 0.002)
            assertEquals(want.number("level"), extreme.heightMetres, 1e-8)
        }
        val iho = Station(constants, nodal = NodalMethod.YEARLY)
        val midnight = expected[1].instant("time")
        assertEquals(fixture.number("ihoAtMidnight"), iho.heights(midnight, midnight).single().heightMetres, 1e-8)
    }
}
