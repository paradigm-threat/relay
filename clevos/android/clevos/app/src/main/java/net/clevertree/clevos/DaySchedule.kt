package net.clevertree.clevos

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** One row from hooks/client/schedules/day.md. */
data class DayBlock(
    val id: String,
    val at: String,
    val title: String,
    val src: String,
)

/**
 * The day desk the native home renders. Shell JSX templates are not that page.
 * Source file is bundled at build time from hooks/client/schedules/day.md.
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
            val playlist = playlistRe.find(body) ?: continue
            val playlistAttrs = playlist.groupValues[1]
            val title = attr(playlistAttrs, "title")
            val src = attr(playlistAttrs, "src")
            if (title.isEmpty() || src.isEmpty()) continue
            val id = "day-" + at.replace(":", "")
            out.add(DayBlock(id = id, at = at, title = title, src = src))
        }
        return out
    }

    /** Replace the OS alarm list. Does not open YouTube and does not prompt for exact alarms. */
    fun register(context: Context, blocks: List<DayBlock>) {
        if (blocks.isEmpty()) return
        val arr = JSONArray()
        for (block in blocks) {
            arr.put(JSONObject().put("id", block.id).put("at", block.at).put("action", "play"))
        }
        ScheduleClock.register(context, arr.toString(), prompt = false)
    }

    private fun attr(attrs: String, name: String): String {
        val re = Regex(
            """\b""" + Regex.escape(name) + """\s*=\s*"([^"]*)"""",
            RegexOption.IGNORE_CASE
        )
        return re.find(attrs)?.groupValues?.get(1)?.trim().orEmpty()
    }
}
