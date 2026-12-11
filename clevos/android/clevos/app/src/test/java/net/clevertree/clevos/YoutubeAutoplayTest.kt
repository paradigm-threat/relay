package net.clevertree.clevos

import net.clevertree.clevos.YoutubeAutoplay.Decision
import net.clevertree.clevos.YoutubeAutoplay.Session
import net.clevertree.clevos.YoutubeAutoplay.decide
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class YoutubeAutoplayTest {
    private val ytm = "com.google.android.apps.youtube.music"
    private val ytTv = "com.google.android.youtube.tv"
    private val playing = 3
    private val paused = 2
    private val stopped = 1
    private val buffering = 6

    @Test
    fun playingYoutubeSessionIsDoneEvenWhenOtherAppsPlay() {
        val s = listOf(Session("chat.clevertree.components", playing), Session(ytTv, playing))
        assertEquals(Decision.Playing(ytTv), decide(s, 500, 0, -1))
    }

    @Test
    fun otherAppsPlayingDoNotCount() {
        val s = listOf(Session("chat.clevertree.components", playing))
        assertEquals(Decision.Wait, decide(s, 10_000, 0, -1))
    }

    @Test
    fun waitsForAppToAutoplayBeforePressingPlay() {
        val s = listOf(Session(ytm, stopped))
        assertEquals(Decision.Wait, decide(s, 1_000, 0, -1))
        assertEquals(Decision.Play(ytm), decide(s, YoutubeAutoplay.FIRST_PLAY_MS, 0, -1))
    }

    @Test
    fun bufferingIsLeftAlone() {
        assertEquals(Decision.Wait, decide(listOf(Session(ytm, buffering)), 10_000, 0, -1))
    }

    @Test
    fun retriesWithGapAndCap() {
        val s = listOf(Session(ytm, paused))
        assertEquals(Decision.Wait, decide(s, 6_000, 1, 5_000))
        assertEquals(Decision.Play(ytm), decide(s, 8_000, 1, 5_000))
        assertEquals(Decision.Wait, decide(s, 20_000, YoutubeAutoplay.MAX_PLAYS, 14_000))
    }

    @Test
    fun givesUpAtTimeout() {
        val t = YoutubeAutoplay.TIMEOUT_MS
        assertTrue(decide(emptyList(), t, 0, -1) is Decision.GiveUp)
        assertTrue(decide(listOf(Session(ytm, paused)), t, 3, t - 3_000) is Decision.GiveUp)
        assertEquals(Decision.Playing(ytm), decide(listOf(Session(ytm, playing)), t + 1, 3, 0))
    }

    @Test
    fun fallbackTargetsCoverTvHandoff() {
        val googleTv = setOf(ExternalOpen.TV_MUSIC, ytTv, "com.google.android.youtube.tvunplugged")
        val all = YoutubeAutoplay.PACKAGES
        assertEquals(listOf(ExternalOpen.TV_MUSIC, ytTv), YoutubeAutoplay.fallbackTargets(ExternalOpen.TV_MUSIC, true, googleTv))
        assertEquals(listOf(ExternalOpen.TV_MUSIC, ytTv), YoutubeAutoplay.fallbackTargets(null, true, googleTv))
        assertEquals(listOf(ytm), YoutubeAutoplay.fallbackTargets(null, false, all))
        assertEquals(listOf(ytm), YoutubeAutoplay.fallbackTargets("com.android.chrome", false, all))
        assertEquals(listOf("com.google.android.youtube"), YoutubeAutoplay.fallbackTargets("com.google.android.youtube", false, all))
    }

    @Test
    fun fireTvYoutubeIsWatchedAndTargeted() {
        val fire = YoutubeAutoplay.FIRE_TV
        assertEquals(Decision.Playing(fire), decide(listOf(Session(fire, playing)), 2_000, 0, -1))
        assertEquals(Decision.Play(fire), decide(listOf(Session(fire, paused)), 5_000, 0, -1))
        assertEquals(listOf(fire), YoutubeAutoplay.fallbackTargets(null, true, setOf(fire)))
        assertEquals(emptyList<String>(), YoutubeAutoplay.fallbackTargets(null, true, emptySet()))
    }

    @Test
    fun stalePlayingSessionIsNotTrusted() {
        val fire = YoutubeAutoplay.FIRE_TV
        val stale = listOf(Session(fire, playing, fresh = false))
        assertEquals(Decision.Wait, decide(stale, 2_000, 0, -1))
        assertEquals(Decision.Play(fire), decide(stale, 5_000, 0, -1))
        assertEquals(Decision.Playing(fire), decide(listOf(Session(fire, playing, fresh = true)), 6_000, 1, 5_000))
    }

    @Test
    fun youtubeTvLiveServiceIsIgnored() {
        val unplugged = "com.google.android.youtube.tvunplugged"
        assertEquals(Decision.Wait, decide(listOf(Session(unplugged, paused)), 10_000, 0, -1))
    }

    @Test
    fun onlyWatchListUrlsAreWatched() {
        assertTrue(YoutubeAutoplay.isWatchList("https://music.youtube.com/watch?list=PLx"))
        assertTrue(YoutubeAutoplay.isWatchList("https://www.youtube.com/watch?v=a&list=PLx"))
        assertFalse(YoutubeAutoplay.isWatchList("https://www.youtube.com/watch?v=a"))
        assertFalse(YoutubeAutoplay.isWatchList("https://music.youtube.com/playlist?list=PLx"))
        assertFalse(YoutubeAutoplay.isWatchList("https://example.com/watch?list=PLx"))
        assertFalse(YoutubeAutoplay.isWatchList("::"))
    }
}
