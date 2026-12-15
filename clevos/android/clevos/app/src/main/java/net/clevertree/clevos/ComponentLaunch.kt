package net.clevertree.clevos

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.Log
import android.view.KeyEvent
import android.widget.Toast
import androidx.core.content.ContextCompat

/**
 * Native components (clevertree-components) are separate APKs. ClevOS opens them with the
 * `clevertree://component/<id>` deep link, falling back to an explicit intent to the component APK.
 * Play-target contract: clevertree-components/android/PLAY_TARGET.md.
 */
object ComponentLaunch {
    const val SCHEME = "clevertree"
    const val COMPONENTS_PACKAGE = "chat.clevertree.components"
    const val MUSIC_HREF = "clevertree://component/ct-music"
    const val MUSIC_ACTIVITY = "chat.clevertree.components.music.MusicActivity"
    private const val MUSIC_SERVICE = "chat.clevertree.components.music.MusicPlaybackService"
    private const val ACTION_PLAY = "chat.clevertree.components.music.PLAY"
    private const val ACTION_RESUME = "chat.clevertree.components.music.RESUME"
    private const val ACTION_STOP = "chat.clevertree.components.music.STOP"

    fun isComponentHref(path: String): Boolean = path.startsWith("$SCHEME://component/")

    fun isInstalled(context: Context): Boolean = try {
        context.packageManager.getPackageInfo(COMPONENTS_PACKAGE, 0)
        true
    } catch (_: Exception) {
        false
    }

    fun musicHref(src: String, random: Boolean = false): String =
        "$MUSIC_HREF?src=" + Uri.encode(src) + "&autoplay=1" + if (random) "&random=1" else ""

    fun open(context: Context, href: String) {
        val view = Intent(Intent.ACTION_VIEW, Uri.parse(href)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(view)
            return
        } catch (_: ActivityNotFoundException) {
        }
        try {
            context.startActivity(
                Intent(view).setComponent(ComponentName(COMPONENTS_PACKAGE, MUSIC_ACTIVITY)),
            )
        } catch (_: Exception) {
            Toast.makeText(context, "Clevertree components are not installed", Toast.LENGTH_LONG).show()
        }
    }

    /**
     * Start (or switch) playback with no UI: explicit PLAY to the MediaSessionService.
     * Falls back to the full-screen activity when a background FGS start is refused.
     */
    fun play(context: Context, src: String, title: String = "", random: Boolean = false): Boolean {
        val href = musicHref(src, random)
        val intent = Intent(ACTION_PLAY)
            .setClassName(COMPONENTS_PACKAGE, MUSIC_SERVICE)
            .setData(Uri.parse(href))
            .putExtra("src", src)
            .putExtra("autoplay", true)
            .putExtra("random", random)
        if (title.isNotEmpty()) intent.putExtra("title", title)
        try {
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
            Log.i("ClevosMusic", "service PLAY $src")
            return true
        } catch (e: Exception) {
            Log.w("ClevosMusic", "service PLAY refused (${e.javaClass.simpleName}); activity fallback")
        }
        return try {
            context.startActivity(
                Intent(Intent.ACTION_VIEW, Uri.parse(href))
                    .setClassName(COMPONENTS_PACKAGE, MUSIC_ACTIVITY)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            true
        } catch (e: Exception) {
            Log.w("ClevosMusic", "activity fallback failed: ${e.message}")
            false
        }
    }

    /**
     * Liveness probe: a flags-0 bind never creates the service, so a connection (or null binding)
     * arrives only if the player's service is already running.
     */
    fun probePlayer(context: Context, timeoutMs: Long, onResult: (Boolean) -> Unit) {
        val main = android.os.Handler(android.os.Looper.getMainLooper())
        var done = false
        lateinit var conn: android.content.ServiceConnection
        fun finish(alive: Boolean) {
            if (done) return
            done = true
            try {
                context.unbindService(conn)
            } catch (_: Exception) {
            }
            onResult(alive)
        }
        conn = object : android.content.ServiceConnection {
            override fun onServiceConnected(name: ComponentName?, service: android.os.IBinder?) = finish(true)
            override fun onServiceDisconnected(name: ComponentName?) = Unit
            override fun onNullBinding(name: ComponentName?) = finish(true)
        }
        val bound = try {
            context.bindService(
                Intent("android.media.browse.MediaBrowserService").setClassName(COMPONENTS_PACKAGE, MUSIC_SERVICE),
                conn,
                0,
            )
        } catch (_: Exception) {
            false
        }
        if (!bound) {
            done = true
            onResult(false)
            return
        }
        main.postDelayed({ finish(false) }, timeoutMs)
    }

    /** Bring the player to the front without touching its queue. */
    fun showPlayer(context: Context): Boolean = try {
        context.startActivity(
            Intent(Intent.ACTION_MAIN)
                .setClassName(COMPONENTS_PACKAGE, MUSIC_ACTIVITY)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT),
        )
        true
    } catch (_: Exception) {
        false
    }

    /**
     * Resume the persisted music queue without replacing it. Cold-starts the service if needed.
     * Empty saved queue → no-op (service still starts).
     */
    fun resume(context: Context): Boolean =
        startMusicService(context, Intent(ACTION_RESUME).setClassName(COMPONENTS_PACKAGE, MUSIC_SERVICE))

    /** Pause; keep the queue (PLAY_TARGET STOP). */
    fun stop(context: Context): Boolean =
        startMusicService(context, Intent(ACTION_STOP).setClassName(COMPONENTS_PACKAGE, MUSIC_SERVICE))

    /**
     * Play/pause via MediaSession. Cold-starts the service; Media3 [onPlaybackResumption]
     * restores the saved queue when nothing is loaded. Prefer [resume] for an explicit Play.
     */
    fun toggle(context: Context): Boolean = mediaButton(context, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)

    fun previous(context: Context): Boolean = mediaButton(context, KeyEvent.KEYCODE_MEDIA_PREVIOUS)

    fun next(context: Context): Boolean = mediaButton(context, KeyEvent.KEYCODE_MEDIA_NEXT)

    private fun mediaButton(context: Context, keyCode: Int): Boolean {
        val intent = Intent(Intent.ACTION_MEDIA_BUTTON)
            .setClassName(COMPONENTS_PACKAGE, MUSIC_SERVICE)
            .putExtra(Intent.EXTRA_KEY_EVENT, KeyEvent(KeyEvent.ACTION_DOWN, keyCode))
        return startMusicService(context, intent)
    }

    private fun startMusicService(context: Context, intent: Intent): Boolean {
        if (!isInstalled(context)) {
            Toast.makeText(context, "Clevertree components are not installed", Toast.LENGTH_LONG).show()
            return false
        }
        return try {
            ContextCompat.startForegroundService(context, intent)
            true
        } catch (e: Exception) {
            Log.w("ClevosMusic", "music service refused (${e.javaClass.simpleName}): ${intent.action}")
            // Visible HOME can still open the player; RESUME via activity start of service is blocked.
            showPlayer(context)
        }
    }
}
