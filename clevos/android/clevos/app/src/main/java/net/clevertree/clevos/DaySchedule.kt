package net.clevertree.clevos

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import kotlin.random.Random

/** One `ct-playlist` child of a `ct-schedule` block. */
data class DayPlaylist(val title: String, val src: String)

/** One `ct-schedule` block from hooks/client/schedules/day.md. */
data class DayBlock(
    val id: String,
    val at: String,
    val pick: String,
    val playlists: List<DayPlaylist>,
) {
    /** Natively playable children (CDN M3U / PLS / stream URLs). YouTube stays a web/app handoff. */
    val native: List<DayPlaylist> get() = playlists.filter { DaySchedule.isNativePlayable(it.src) }

    /** Row label for the day desk: first native child, else the first child. */
    val title: String get() = (native.firstOrNull() ?: playlists.firstOrNull())?.title.orEmpty()

    val src: String get() = (native.firstOrNull() ?: playlists.firstOrNull())?.src.orEmpty()

    /** Filter to native children, then apply `pick` (first | random). */
    fun pickNative(random: Random = Random.Default): DayPlaylist? {
        val pool = native
        if (pool.isEmpty()) return null
        return if (pick.equals("random", ignoreCase = true)) pool[random.nextInt(pool.size)] else pool.first()
    }
}

/**
 * The day desk. Source of truth is the applied fleet plan (ScheduleReconciler);
 * the bundled hooks/client/schedules/day.md asset is used only before anything was ever applied.
 */
object DaySchedule {
    private val scheduleRe = Regex(
        """<ct-schedule\b([^>]*)>(.*?)</ct-schedule>""",
        setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL)
    )
    private val playlistRe = Regex(
        """<ct-playlist\b([^>]*)>""",
        RegexOption.IGNORE_CASE
    )

    fun load(context: Context): List<DayBlock> {
        val state = ScheduleReconciler.store(context)
        val applied = state.readPlan()
        if (applied != null) return parse(applied.dayText)
        if (state.everApplied()) return emptyList()
        val text = try {
            context.assets.open("schedules/day.md").bufferedReader().use { it.readText() }
        } catch (_: Exception) {
            return emptyList()
        }
        return parse(text)
    }

    fun parse(markdown: String): List<DayBlock> {
        val out = ArrayList<DayBlock>()
        for (match in scheduleRe.findAll(markdown)) {
            val scheduleAttrs = match.groupValues[1]
            val body = match.groupValues[2]
            val at = attr(scheduleAttrs, "at")
            if (at.isEmpty()) continue
            val playlists = playlistRe.findAll(body).mapNotNull { m ->
                val title = attr(m.groupValues[1], "title")
                val src = attr(m.groupValues[1], "src")
                if (src.isEmpty()) null else DayPlaylist(title.ifEmpty { src }, src)
            }.toList()
            if (playlists.isEmpty()) continue
            val pick = attr(scheduleAttrs, "pick").ifEmpty { "first" }
            out.add(DayBlock(id = "day-" + at.replace(":", ""), at = at, pick = pick, playlists = playlists))
        }
        return out
    }

    fun isNativePlayable(src: String): Boolean {
        val s = src.trim().lowercase()
        if (!s.startsWith("http://") && !s.startsWith("https://")) return false
        if ("youtube.com" in s || "youtu.be" in s) return false
        return true
    }

    /** Replace the OS alarm list. Does not prompt for exact alarms. */
    fun register(context: Context, blocks: List<DayBlock>) {
        if (blocks.isEmpty()) {
            ScheduleClock.cancel(context)
            return
        }
        val arr = JSONArray()
        for (block in blocks) {
            arr.put(JSONObject().put("id", block.id).put("at", block.at).put("action", "play"))
        }
        ScheduleClock.register(context, arr.toString(), prompt = false)
    }

    /** The block whose edge is the most recent at or before [nowMs] (wrapping to yesterday's last). */
    fun currentBlock(blocks: List<DayBlock>, nowMs: Long): Pair<DayBlock, Long>? {
        var best: Pair<DayBlock, Long>? = null
        for (block in blocks) {
            val edge = lastEdge(block.at, nowMs) ?: continue
            if (best == null || edge > best.second) best = block to edge
        }
        return best
    }

    fun lastEdge(at: String, nowMs: Long): Long? {
        val parts = at.split(":")
        if (parts.size != 2) return null
        val hour = parts[0].toIntOrNull() ?: return null
        val minute = parts[1].toIntOrNull() ?: return null
        val cal = Calendar.getInstance()
        cal.timeInMillis = nowMs
        cal.set(Calendar.HOUR_OF_DAY, hour)
        cal.set(Calendar.MINUTE, minute)
        cal.set(Calendar.SECOND, 0)
        cal.set(Calendar.MILLISECOND, 0)
        if (cal.timeInMillis > nowMs) cal.add(Calendar.DAY_OF_YEAR, -1)
        return cal.timeInMillis
    }

    private fun attr(attrs: String, name: String): String {
        val re = Regex(
            """\b""" + Regex.escape(name) + """\s*=\s*"([^"]*)"""",
            RegexOption.IGNORE_CASE
        )
        return re.find(attrs)?.groupValues?.get(1)?.trim().orEmpty()
    }
}
