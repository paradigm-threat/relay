package net.clevertree.clevos

import android.content.Context
import android.os.Build
import android.provider.Settings
import java.util.Locale

/** Device-local fleet identity and appliance prefs. Never synced. */
object FleetPrefs {
    private const val PREFS = "clevos_fleet"
    private const val KEY_SERVER = "server_id"
    private const val KEY_FOREGROUND = "foreground_component"

    const val FOREGROUND_MUSIC = "ct-music"

    fun serverId(context: Context): String {
        val saved = prefs(context).getString(KEY_SERVER, null)
        if (!saved.isNullOrBlank()) return saved
        val name = Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME)
            ?: Build.MODEL
            ?: "android"
        return slug(name)
    }

    fun setServerId(context: Context, id: String) {
        val clean = slug(id)
        prefs(context).edit().apply {
            if (clean.isEmpty()) remove(KEY_SERVER) else putString(KEY_SERVER, clean)
        }.apply()
    }

    /** `ct-music` makes ShellHomeActivity bring the player back whenever HOME resumes. Empty = normal home. */
    fun foregroundComponent(context: Context): String =
        prefs(context).getString(KEY_FOREGROUND, "").orEmpty()

    fun setForegroundComponent(context: Context, value: String) {
        prefs(context).edit().putString(KEY_FOREGROUND, value.trim()).apply()
    }

    fun slug(raw: String): String =
        raw.trim().lowercase(Locale.US).replace(Regex("[^a-z0-9]+"), "-").trim('-').take(40)

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
