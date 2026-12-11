package net.clevertree.clevos

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import java.net.URI
import java.util.Locale

/**
 * Hands a playlist URL to another app. The WebView must not load `intent:`
 * or other non-http schemes; those become ACTION_VIEW here.
 *
 * YouTube Music TV (`com.google.android.youtube.tvmusic`) is preferred on TV.
 * `com.google.android.apps.youtube.music` is used when that package is installed.
 * Otherwise the system resolver handles the https URL (Chrome on a tablet is fine).
 */
object ExternalOpen {
    const val TV_MUSIC = "com.google.android.youtube.tvmusic"
    const val PHONE_MUSIC = "com.google.android.apps.youtube.music"

    fun isTelevision(context: Context): Boolean {
        val ui = context.resources.configuration.uiMode and Configuration.UI_MODE_TYPE_MASK
        val leanback = context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
        return ui == Configuration.UI_MODE_TYPE_TELEVISION || leanback
    }

    fun open(context: Context, raw: String): Boolean {
        val uri = unwrap(raw)?.let { Uri.parse(autoplayUrl(it.toString())) } ?: return false
        val pkg = preferredPackage(context, uri)
        if (pkg != null) {
            val targeted = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage(pkg)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (start(context, targeted)) {
                YoutubeAutoplay.watch(context, uri.toString(), pkg)
                return true
            }
        }
        val view = Intent(Intent.ACTION_VIEW, uri).apply {
            addCategory(Intent.CATEGORY_BROWSABLE)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        if (!start(context, view)) return false
        YoutubeAutoplay.watch(context, uri.toString(), null)
        return true
    }

    /** Package to pin for a YouTube Music playlist, or null to use the resolver. */
    fun preferredPackage(context: Context, uri: Uri): String? {
        if (!isMusicPlaylist(uri)) return null
        if (isTelevision(context) && installed(context, TV_MUSIC)) return TV_MUSIC
        if (installed(context, PHONE_MUSIC)) return PHONE_MUSIC
        return null
    }

    fun isMusicPlaylist(uri: Uri): Boolean {
        val host = uri.host?.lowercase(Locale.US) ?: return false
        if (host != "music.youtube.com" && !host.endsWith(".music.youtube.com")) return false
        val path = uri.path?.lowercase(Locale.US).orEmpty()
        return path.contains("playlist") || !uri.getQueryParameter("list").isNullOrEmpty()
    }

    /**
     * YouTube / YouTube Music `/playlist?list=ID` opens the list page and waits
     * for a tap (no media session exists yet, so a later media key has nothing
     * to resume). `/watch?list=ID` starts the first track. Other URLs pass through.
     */
    fun autoplayUrl(url: String): String {
        val uri = try {
            URI(url.trim())
        } catch (_: Exception) {
            return url
        }
        val host = uri.host?.lowercase(Locale.US) ?: return url
        val youtube = host == "youtube.com" || host.endsWith(".youtube.com")
        if (!youtube || uri.path?.trimEnd('/')?.lowercase(Locale.US) != "/playlist") return url
        val query = uri.rawQuery.orEmpty()
        val hasList = query.split('&').any { it.startsWith("list=") && it.length > "list=".length }
        if (!hasList) return url
        val fragment = uri.rawFragment?.let { "#$it" }.orEmpty()
        return "${uri.scheme}://${uri.rawAuthority}/watch?$query$fragment"
    }

    private fun unwrap(raw: String): Uri? {
        val s = raw.trim()
        if (s.isEmpty()) return null
        if (s.startsWith("intent:", ignoreCase = true)) {
            val marker = s.indexOf("#Intent", ignoreCase = true)
            val body = if (marker >= 0) s.substring("intent:".length, marker) else s.substring("intent:".length)
            if (body.startsWith("https://") || body.startsWith("http://")) return Uri.parse(body)
            return try {
                Intent.parseUri(s, Intent.URI_INTENT_SCHEME).data
            } catch (_: Exception) {
                null
            }
        }
        return Uri.parse(s)
    }

    private fun installed(context: Context, packageName: String): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= 33) {
                context.packageManager.getPackageInfo(
                    packageName,
                    PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getPackageInfo(packageName, 0)
            }
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }
    }

    private fun start(context: Context, intent: Intent): Boolean {
        return try {
            context.startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        } catch (_: SecurityException) {
            false
        }
    }
}
