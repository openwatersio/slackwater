package io.openwaters.slackwater

import kotlin.math.abs
import kotlin.test.*

class TideAccuracyTest {
    @Test fun fridayHarborMatchesNoaa() {
        val f = fixture("realworld-friday-harbor")
        val s = Station(f.constituents(), f.number("offset"))
        val actual = s.extremes(f.instant("start").minusSeconds(3600), f.instant("end").plusSeconds(3600))
        assertTrue(f.array("official").isNotEmpty())
        for (item in f.array("official")) {
            val e = item.obj()
            val closest = assertNotNull(actual.filter { it.kind.name.lowercase() == e.string("kind") }.minByOrNull { abs(secondsBetween(it.time, e.instant("time"))) })
            assertTrue(abs(secondsBetween(closest.time, e.instant("time"))) / 60 < 15, e.string("time"))
            assertTrue(abs(closest.heightMetres - e.number("height")) < 0.15)
        }
    }

    @Test fun yearlyTidesMatchNoaaAcrossNewYear() {
        val references = fixture("realworld-noaa-yearly").array("stations")
        assertEquals(2, references.size)
        for (raw in references) {
            val reference = raw.obj()
            val id = reference.string("station")
            val station = Station(reference.constituents(), nodeCorrections = NodeCorrections.Schureman, nodal = NodalMethod.YEARLY)
            val official = reference.array("official").map { it.obj() }
            assertEquals(48, official.size, id)
            val predicted = station.heights(official.first().instant("time"), official.last().instant("time"), 3600.0)
            assertEquals(official.size, predicted.size, id)
            for ((actual, expected) in predicted.zip(official)) {
                assertEquals(expected.instant("time"), actual.time, id)
                assertTrue(abs(actual.heightMetres - expected.number("height")) < 0.002, "$id at ${actual.time}")
            }
        }
    }
}
