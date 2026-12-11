package net.clevertree.clevos

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.util.Log
import android.view.KeyEvent
import java.net.URI
import java.util.Locale

/** Only bound so MediaSessionManager.getActiveSessions can see other apps' sessions. */
class MediaNotificationListener : NotificationListenerService()

/**
 * After a YouTube `watch?list=` handoff, make sure it actually plays.
 *
 * With notification access: poll the YouTube packages' media sessions and call
 * `play()` on one that appeared but is not playing (a few tries). Without it:
 * once, if no audio is playing, send a targeted MEDIA_PLAY button to the app.
 * YouTube Music for TV hands playback to the YouTube TV app, so both are watched.
 */
object YoutubeAutoplay {
    private const val TAG = "ClevosYtAutoplay"

    const val FIRE_TV = "com.amazon.firetv.youtube"

    /** Not `com.google.android.youtube.tvunplugged` (YouTube TV live channels): play() there starts live TV. */
    val PACKAGES = setOf(
        "com.google.android.youtube",
        "com.google.android.apps.youtube.music",
        "com.google.android.youtube.tv",
        ExternalOpen.TV_MUSIC,
        FIRE_TV,
    )

    /** A waking TV took ~18 s to start on its own; give it that before giving up. */
    const val TIMEOUT_MS = 30_000L
    const val POLL_MS = 1_000L
    /** Let the app autoplay on its own before pressing play. */
    const val FIRST_PLAY_MS = 4_000L
    const val RETRY_GAP_MS = 3_000L
    const val MAX_PLAYS = 3
    const val FALLBACK_MS = 8_000L

    /** [fresh] = the state was updated after the handoff (Fire TV keeps a stale PLAYING at speed 0). */
    data class Session(val pkg: String, val state: Int, val fresh: Boolean = true)

    sealed class Decision {
        object Wait : Decision()
        data class Play(val pkg: String) : Decision()
        data class Playing(val pkg: String) : Decision()
        data class GiveUp(val reason: String) : Decision()
    }

    /**
     * [sessions] are all active sessions (non-YouTube ones are ignored), [plays] the play()
     * calls so far and [lastPlayMs] the elapsed time of the latest one (-1 = none).
     */
    fun decide(sessions: List<Session>, elapsedMs: Long, plays: Int, lastPlayMs: Long): Decision {
        val yt = sessions.filter { it.pkg in PACKAGES }
        yt.firstOrNull { it.state == PlaybackState.STATE_PLAYING && it.fresh }?.let { return Decision.Playing(it.pkg) }
        if (elapsedMs >= TIMEOUT_MS) {
            return Decision.GiveUp(if (yt.isEmpty()) "no YouTube session" else "not playing after $plays play()")
        }
        val starting = setOf(
            PlaybackState.STATE_BUFFERING,
            PlaybackState.STATE_CONNECTING,
            PlaybackState.STATE_SKIPPING_TO_NEXT,
            PlaybackState.STATE_SKIPPING_TO_QUEUE_ITEM,
        )
        val idle = yt.firstOrNull { it.state !in starting } ?: return Decision.Wait
        if (elapsedMs < FIRST_PLAY_MS) return Decision.Wait
        if (plays >= MAX_PLAYS) return Decision.Wait
        if (lastPlayMs >= 0 && elapsedMs - lastPlayMs < RETRY_GAP_MS) return Decision.Wait
        return Decision.Play(idle.pkg)
    }

    /** Installed packages to send the fallback MEDIA_PLAY button to. */
    fun fallbackTargets(launchedPkg: String?, television: Boolean, installed: Set<String>): List<String> {
        val pkg = launchedPkg?.takeIf { it in PACKAGES }
        val candidates = when {
            pkg == ExternalOpen.TV_MUSIC -> listOf(pkg, "com.google.android.youtube.tv")
            pkg != null -> listOf(pkg)
            television -> listOf(ExternalOpen.TV_MUSIC, "com.google.android.youtube.tv", FIRE_TV)
            else -> listOf("com.google.android.apps.youtube.music")
        }
        return candidates.filter { it in installed }
    }

    /** True for a YouTube / YouTube Music `watch` URL that carries a playlist. */
    fun isWatchList(url: String): Boolean {
        val uri = try {
            URI(url.trim())
        } catch (_: Exception) {
            return false
        }
        val host = uri.host?.lowercase(Locale.US) ?: return false
        if (host != "youtube.com" && !host.endsWith(".youtube.com")) return false
        if (uri.path?.trimEnd('/')?.lowercase(Locale.US) != "/watch") return false
        return uri.rawQuery.orEmpty().split('&').any { it.startsWith("list=") && it.length > "list=".length }
    }

    fun listenerComponent(context: Context) = ComponentName(context, MediaNotificationListener::class.java)

    fun hasAccess(context: Context): Boolean {
        val flat = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
        val mine = listenerComponent(context)
        return flat.split(':').mapNotNull { ComponentName.unflattenFromString(it) }.any { it == mine }
    }

    /** Opens the notification-access screen; false when the device has none (common on TV). */
    fun openAccessSettings(context: Context): Boolean {
        val detail = Intent("android.settings.NOTIFICATION_LISTENER_DETAIL_SETTINGS")
            .putExtra("android.provider.extra.NOTIFICATION_LISTENER_COMPONENT_NAME", listenerComponent(context).flattenToString())
        val list = Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")
        for (intent in listOf(detail, list)) {
            try {
                context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                return true
            } catch (_: Exception) {
            }
        }
        return false
    }

    /** Start watching after [url] was handed to [launchedPkg] (null = system resolver). */
    fun watch(context: Context, url: String, launchedPkg: String?) {
        if (!isWatchList(url)) return
        val app = context.applicationContext
        val handler = Handler(Looper.getMainLooper())
        if (!hasAccess(app)) {
            Log.i(TAG, "no notification access; fallback check in ${FALLBACK_MS}ms for $url")
            handler.postDelayed({ fallback(app, launchedPkg) }, FALLBACK_MS)
            return
        }
        val manager = app.getSystemService(MediaSessionManager::class.java) ?: return
        val component = listenerComponent(app)
        val started = SystemClock.elapsedRealtime()
        var plays = 0
        var lastPlay = -1L
        Log.i(TAG, "watching sessions for $url (launched ${launchedPkg ?: "resolver"})")
        val tick = object : Runnable {
            override fun run() {
                val elapsed = SystemClock.elapsedRealtime() - started
                val controllers = try {
                    manager.getActiveSessions(component)
                } catch (e: SecurityException) {
                    Log.w(TAG, "getActiveSessions denied; using fallback", e)
                    fallback(app, launchedPkg)
                    return
                }
                val sessions = controllers.map {
                    val ps = it.playbackState
                    Session(it.packageName, ps?.state ?: PlaybackState.STATE_NONE, (ps?.lastPositionUpdateTime ?: 0L) >= started)
                }
                when (val d = decide(sessions, elapsed, plays, lastPlay)) {
                    is Decision.Playing -> Log.i(TAG, "playing in ${d.pkg} after ${elapsed}ms, $plays play()")
                    is Decision.GiveUp -> Log.w(TAG, "gave up after ${elapsed}ms: ${d.reason}")
                    is Decision.Play -> {
                        controllers.firstOrNull { it.packageName == d.pkg }?.let { play(it) }
                        plays++
                        lastPlay = elapsed
                        Log.i(TAG, "play() #$plays on ${d.pkg} at ${elapsed}ms")
                        handler.postDelayed(this, POLL_MS)
                    }
                    Decision.Wait -> handler.postDelayed(this, POLL_MS)
                }
            }
        }
        handler.postDelayed(tick, POLL_MS)
    }

    private fun play(controller: MediaController) {
        try {
            controller.transportControls.play()
        } catch (e: Exception) {
            Log.w(TAG, "play() failed on ${controller.packageName}", e)
        }
    }

    private fun fallback(context: Context, launchedPkg: String?) {
        val audio = context.getSystemService(AudioManager::class.java)
        if (audio?.isMusicActive == true) {
            Log.i(TAG, "fallback: audio already playing")
            return
        }
        val installed = PACKAGES.filter { ExternalOpen.installed(context, it) }.toSet()
        val targets = fallbackTargets(launchedPkg, ExternalOpen.isTelevision(context), installed)
        if (targets.isEmpty()) Log.w(TAG, "fallback: no YouTube app installed to send MEDIA_PLAY to")
        for (pkg in targets) {
            for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
                val button = Intent(Intent.ACTION_MEDIA_BUTTON)
                    .setPackage(pkg)
                    .putExtra(Intent.EXTRA_KEY_EVENT, KeyEvent(action, KeyEvent.KEYCODE_MEDIA_PLAY))
                try {
                    context.sendBroadcast(button)
                } catch (e: Exception) {
                    Log.w(TAG, "fallback MEDIA_PLAY to $pkg failed", e)
                }
            }
            Log.i(TAG, "fallback: sent MEDIA_PLAY to $pkg")
        }
    }
}
