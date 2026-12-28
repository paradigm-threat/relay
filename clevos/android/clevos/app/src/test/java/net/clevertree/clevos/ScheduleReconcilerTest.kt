package net.clevertree.clevos

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ScheduleReconcilerTest {
    private val day = """<ct-schedule at="10:00" action="play">
        <ct-playlist title="Casual" src="https://clevos-music.b-cdn.net/playlists/casual.m3u"></ct-playlist>
        </ct-schedule>"""

    private fun automation(vararg rows: Pair<String, String>) = """
        {"schema":"clevos.fleet.automation.v1","schedules":{"day":{"path":"hooks/client/schedules/day.md",
        "assignments":[${rows.joinToString(",") { """{"server":"${it.first}","mode":"${it.second}"}""" }}]}}}
    """.trimIndent()

    private fun decide(auto: String?, dayText: String? = day, prev: String? = null) =
        ScheduleReconciler.decide("music-phone", auto, { dayText }, prev)

    @Test
    fun appliesWhenAssignedLocal() {
        val d = decide(automation("nobiserv" to "broadcast", "music-phone" to "local"))
        assertTrue(d is ReconcileDecision.Apply)
        val plan = (d as ReconcileDecision.Apply).plan
        assertEquals("local", plan.mode)
        assertEquals("hooks/client/schedules/day.md", plan.path)
        assertEquals(64, plan.fingerprint.length)
    }

    @Test
    fun noOpOnSameFingerprint() {
        val auto = automation("music-phone" to "local")
        val fp = (decide(auto) as ReconcileDecision.Apply).plan.fingerprint
        assertEquals(ReconcileDecision.Unchanged(fp), decide(auto, prev = fp))
    }

    @Test
    fun reformattedJsonKeepsFingerprint() {
        val a = automation("music-phone" to "local")
        val b = a.replace(",", " ,\n  ")
        val fa = (decide(a) as ReconcileDecision.Apply).plan.fingerprint
        val fb = (decide(b) as ReconcileDecision.Apply).plan.fingerprint
        assertEquals(fa, fb)
    }

    @Test
    fun replacesOnDayChange() {
        val auto = automation("music-phone" to "local")
        val fp = (decide(auto) as ReconcileDecision.Apply).plan.fingerprint
        val changed = decide(auto, dayText = day.replace("10:00", "10:02"), prev = fp)
        assertTrue(changed is ReconcileDecision.Apply)
        assertNotEquals(fp, (changed as ReconcileDecision.Apply).plan.fingerprint)
    }

    @Test
    fun stripsWhenUnassignedOrNotLocal() {
        assertEquals(ReconcileDecision.Strip("unassigned"), decide(automation("nobiserv" to "broadcast")))
        assertEquals(ReconcileDecision.Strip("mode_broadcast"), decide(automation("music-phone" to "broadcast")))
    }

    @Test
    fun keepsLastGoodOnErrors() {
        assertEquals(ReconcileDecision.KeepLastGood("automation_fetch_failed"), decide(null))
        assertEquals(ReconcileDecision.KeepLastGood("automation_json"), decide("<html>404</html>"))
        assertEquals(
            ReconcileDecision.KeepLastGood("day_fetch_failed"),
            decide(automation("music-phone" to "local"), dayText = null),
        )
    }

    @Test
    fun usesAssignmentPathWhenPresent() {
        val auto = """
            {"schema":"clevos.fleet.automation.v1","schedules":{"day":{"path":"hooks/client/schedules/day.md",
            "assignments":[{"server":"living-room","mode":"local","path":"hooks/client/schedules/living-room.md"},
            {"server":"music-phone","mode":"local","path":"hooks/client/schedules/day.md"}]}}}
        """.trimIndent()
        val fetched = mutableListOf<String>()
        val tv = ScheduleReconciler.decide("living-room", auto, { path ->
            fetched += path
            day
        }, null)
        assertTrue(tv is ReconcileDecision.Apply)
        assertEquals("hooks/client/schedules/living-room.md", (tv as ReconcileDecision.Apply).plan.path)
        assertEquals(listOf("hooks/client/schedules/living-room.md"), fetched)
        val phone = ScheduleReconciler.decide("music-phone", auto, { day }, null)
        assertEquals("hooks/client/schedules/day.md", (phone as ReconcileDecision.Apply).plan.path)
    }
}
