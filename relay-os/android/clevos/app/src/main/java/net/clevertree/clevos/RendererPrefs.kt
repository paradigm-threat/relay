package net.clevertree.clevos

import android.content.Context

/**
 * Settings alternates for SI panel and video player.
 * Defaults are always **native** on every APK flavor.
 */
object RendererPrefs {
    const val PREFS_NAME = "clevos_renderer"
    const val KEY_SI = "clevos.si.renderer"
    const val KEY_VIDEO = "clevos.video.player"
    const val KEY_MAP = "clevos.map.enabled"

    const val NATIVE = "native"
    const val WEBVIEW = "webview"

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun siRenderer(context: Context): String =
        prefs(context).getString(KEY_SI, NATIVE) ?: NATIVE

    fun setSiRenderer(context: Context, value: String) {
        prefs(context).edit().putString(KEY_SI, normalize(value)).apply()
    }

    fun isSiWebView(context: Context): Boolean = siRenderer(context) == WEBVIEW

    fun videoPlayer(context: Context): String =
        prefs(context).getString(KEY_VIDEO, NATIVE) ?: NATIVE

    fun setVideoPlayer(context: Context, value: String) {
        prefs(context).edit().putString(KEY_VIDEO, normalize(value)).apply()
    }

    fun isVideoWebView(context: Context): Boolean = videoPlayer(context) == WEBVIEW

    /** Map is feature-flagged off until port is complete. */
    fun mapEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_MAP, false)

    fun setMapEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_MAP, enabled).apply()
    }

    private fun normalize(value: String): String =
        if (value == WEBVIEW) WEBVIEW else NATIVE
}
