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
 * YouTube playlists are routed to an installed YouTube Music / YouTube app ([route]).
 * Other https URLs go to the system resolver (Chrome on a tablet is fine).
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
        val source = unwrap(raw) ?: return false
        val installed = PLAYLIST_APPS.filter { installed(context, it) }.toSet()
        val route = route(source.toString(), isTelevision(context), installed)
        val uri = Uri.parse(route.url)
        val pkg = route.pkg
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

    private const val YOUTUBE = "com.google.android.youtube"
    private const val YOUTUBE_TV = "com.google.android.youtube.tv"
    private val PLAYLIST_APPS = listOf(TV_MUSIC, PHONE_MUSIC, YOUTUBE, YOUTUBE_TV, YoutubeAutoplay.FIRE_TV)

    /** What to open: [url] in [pkg], or the system resolver when [pkg] is null. */
    data class Route(val url: String, val pkg: String?)

    /**
     * YouTube / YouTube Music playlists open as `watch?list=` (`list`, `v`, `index` kept).
     *
     * Phone: `music.youtube.com` in YouTube Music, else `www.youtube.com` in YouTube.
     * TV: `www.youtube.com` in YouTube TV, else Fire TV YouTube. YouTube Music for TV is
     * last: it drops the playlist and opens YouTube TV's music home
     * (`/topic/music?launch=menu`), where a home-row preview plays instead.
     * The resolver is never used for playlists: on TVs a browser also claims youtube.com
     * links, so it stops on an "Open with" chooser. Everything else passes through.
     */
    fun route(url: String, television: Boolean, installed: Set<String>): Route {
        val uri = try {
            URI(url.trim())
        } catch (_: Exception) {
            return Route(url, null)
        }
        val host = uri.host?.lowercase(Locale.US) ?: return Route(url, null)
        if (host != "youtube.com" && !host.endsWith(".youtube.com")) return Route(url, null)
        val path = uri.path?.trimEnd('/')?.lowercase(Locale.US).orEmpty()
        if (path != "/playlist" && path != "/watch") return Route(url, null)
        val params = uri.rawQuery.orEmpty().split('&').filter { it.isNotEmpty() }
        if (params.none { it.startsWith("list=") && it.length > "list=".length }) return Route(url, null)
        val query = params.filter { p -> listOf("list=", "v=", "index=").any { p.startsWith(it) } }.joinToString("&")
        val order = if (television) {
            listOf(YOUTUBE_TV, YoutubeAutoplay.FIRE_TV, TV_MUSIC, PHONE_MUSIC)
        } else {
            listOf(PHONE_MUSIC, YOUTUBE)
        }
        val app = order.firstOrNull { it in installed }
        val target = if (app == PHONE_MUSIC || app == TV_MUSIC) "music.youtube.com" else "www.youtube.com"
        return Route("https://$target/watch?$query", app)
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

    fun installed(context: Context, packageName: String): Boolean {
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
