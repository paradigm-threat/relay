package net.clevertree.clevos

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Calendar
import kotlin.random.Random

class DayScheduleTest {
    private val dayMd: String by lazy {
        val candidates = listOf(
            File("../../../web/hooks/client/schedules/day.md"),
            File("../../web/hooks/client/schedules/day.md"),
        )
        candidates.first { it.isFile }.readText()
    }

    @Test
    fun parsesAllPlaylistChildrenAndPick() {
        val blocks = DaySchedule.parse(dayMd)
        assertEquals(listOf("10:00", "13:00", "19:00", "23:00"), blocks.map { it.at })
        assertEquals("random", blocks[0].pick)
        assertEquals("first", blocks[3].pick)
        assertTrue(blocks[0].playlists.size >= 3)
        assertEquals("day-1000", blocks[0].id)
    }

    @Test
    fun nativeFilterDropsYouTubeBeforePick() {
        val blocks = DaySchedule.parse(dayMd)
        for (b in blocks) {
            assertTrue(b.native.isNotEmpty())
            assertTrue(b.native.none { "youtube.com" in it.src })
            repeat(20) { i ->
                val picked = b.pickNative(Random(i))!!
                assertTrue(picked in b.native)
            }
        }
        assertEquals("https://clevos-music.b-cdn.net/playlists/sleep.m3u", blocks[3].pickNative()!!.src)
        assertEquals("https://clevos-music.b-cdn.net/playlists/casual.m3u", blocks[1].native.first().src)
    }

    @Test
    fun youTubeOnlyBlockHasNoNativePick() {
        val md = """<ct-schedule at="08:00" action="play">
            <ct-playlist title="Sleep" src="https://music.youtube.com/playlist?list=X"></ct-playlist>
            </ct-schedule>"""
        val block = DaySchedule.parse(md).single()
        assertNull(block.pickNative())
        assertEquals("Sleep", block.title)
    }

    @Test
    fun currentBlockIsMostRecentEdgeAndWrapsToYesterday() {
        val blocks = DaySchedule.parse(dayMd)
        val cal = Calendar.getInstance()
        cal.set(Calendar.HOUR_OF_DAY, 12)
        cal.set(Calendar.MINUTE, 0)
        assertEquals("10:00", DaySchedule.currentBlock(blocks, cal.timeInMillis)!!.first.at)
        cal.set(Calendar.HOUR_OF_DAY, 14)
        assertEquals("13:00", DaySchedule.currentBlock(blocks, cal.timeInMillis)!!.first.at)
        cal.set(Calendar.HOUR_OF_DAY, 3)
        val (block, edge) = DaySchedule.currentBlock(blocks, cal.timeInMillis)!!
        assertEquals("23:00", block.at)
        assertTrue(edge < cal.timeInMillis)
    }
}
