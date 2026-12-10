package net.clevertree.clevos.ui

import android.content.Context
import net.clevertree.clevos.ComponentLaunch
import org.json.JSONArray
import org.json.JSONObject

/**
 * Tip apps / widgets from components.json — loaded once into memory.
 */
data class TipApp(
    val id: String,
    val label: String,
    val path: String,
    val hotseat: Boolean = false,
    val kinds: List<String> = listOf("app"),
    val tag: String? = null,
)

object TipCatalog {
    @Volatile
    private var allEntries: List<TipApp>? = null

    private val fallback: List<TipApp> = listOf(
        TipApp("console", "Console", "/console/", hotseat = true),
        TipApp("chat", "Chat", "/si-chat/", hotseat = true),
        TipApp("finder", "Finder", "/finder/", hotseat = true),
        TipApp("notepad", "Notepad", "/notepad/"),
        TipApp("movies", "Movies", "/movies/"),
        TipApp("desktop", "Desktop", "/"),
    )

    fun ensureLoaded(context: Context? = null) {
        if (allEntries != null) return
        synchronized(this) {
            if (allEntries != null) return
            val fromAsset = context?.let { loadFromAssets(it) }
            allEntries = if (!fromAsset.isNullOrEmpty()) fromAsset else fallback
        }
    }

    private fun loadFromAssets(context: Context): List<TipApp>? {
        return runCatching {
            val text = context.assets.open("components.json").bufferedReader().use { it.readText() }
            val arr = JSONArray(text)
            val out = ArrayList<TipApp>(arr.length())
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val id = o.optString("id")
                if (id.isBlank()) continue
                val kinds = kindsOf(o)
                val href = o.optString("href")
                out.add(
                    TipApp(
                        id = id,
                        label = o.optString("title").ifBlank { id },
                        path = href.ifBlank { "/" },
                        hotseat = o.optBoolean("hotseat", false),
                        kinds = kinds,
                        tag = o.optString("tag").takeIf { it.isNotBlank() },
                    ),
                )
            }
            out
        }.getOrNull()
    }

    private fun kindsOf(o: JSONObject): List<String> {
        val arr = o.optJSONArray("kinds") ?: return listOf("app")
        val out = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
            val k = arr.optString(i)
            if (k.isNotBlank()) out.add(k)
        }
        return if (out.isEmpty()) listOf("app") else out
    }

    private fun entries(context: Context? = null): List<TipApp> {
        ensureLoaded(context)
        return allEntries ?: fallback
    }

    /** Native music component (separate APK), opened via its deep link. */
    private val music = TipApp(
        "music", "Music", ComponentLaunch.MUSIC_HREF, kinds = listOf("app", "native-app"), tag = "ct-music",
    )

    fun workspace(context: Context? = null): List<TipApp> {
        val apps = entries(context).filter { "app" in it.kinds }
        return if (apps.any { it.id == music.id }) apps else apps + music
    }

    fun hotseat(context: Context? = null): List<TipApp> {
        val apps = workspace(context)
        val pins = apps.filter { it.hotseat }.ifEmpty { apps.take(3) }
        return pins + TipApp("all-apps", "All apps", "__drawer__", hotseat = true)
    }

    fun widgets(context: Context? = null): List<TipApp> =
        entries(context).filter { "widget" in it.kinds || "ce" in it.kinds }

    fun tags(context: Context? = null): List<String> =
        entries(context).mapNotNull { it.tag }.distinct()

    /** Back-compat for call sites without Context (uses fallback until ensureLoaded). */
    val all: List<TipApp>
        get() = workspace(null)

    val hotseat: List<TipApp>
        get() = hotseat(null)

    val workspace: List<TipApp>
        get() = workspace(null)
}
