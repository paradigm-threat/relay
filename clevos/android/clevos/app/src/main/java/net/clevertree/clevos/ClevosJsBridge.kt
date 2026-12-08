package net.clevertree.clevos

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Trusted bridge for tip-origin pages: device drawer, Settings, recovery,
 * schedule registration, and playlist ACTION_VIEW. Not a general intent launcher.
 */
class ClevosJsBridge(
    private val onOpenDeviceApps: () -> Unit,
    private val onOpenNativeSettings: () -> Unit,
    private val onOpenRecovery: () -> Unit
) {
    @JavascriptInterface
    fun openDeviceApps() {
        onOpenDeviceApps()
    }

    @JavascriptInterface
    fun openNativeSettings() {
        onOpenNativeSettings()
    }

    @JavascriptInterface
    fun openRecoveryHome() {
        onOpenRecovery()
    }

    /**
     * Open a playlist (or other http URL) with ACTION_VIEW.
     * Returns JSON `{"ok":true|false}`. Does not navigate the WebView.
     */
    @JavascriptInterface
    fun openExternal(url: String): String {
        val ctx = appContext ?: return "{\"ok\":false}"
        val ok = AtomicBoolean(false)
        val latch = CountDownLatch(1)
        Handler(Looper.getMainLooper()).post {
            ok.set(ExternalOpen.open(ctx, url))
            latch.countDown()
        }
        latch.await(3, TimeUnit.SECONDS)
        return if (ok.get()) "{\"ok\":true}" else "{\"ok\":false}"
    }

    /** Wall-clock entries from ct-schedule. JSON array of {id, at}. */
    @JavascriptInterface
    fun registerSchedules(entriesJson: String) {
        val ctx = appContext ?: return
        ScheduleClock.register(ctx, entriesJson)
    }

    /** Returns the fire id once, then clears it. Empty when nothing is pending. */
    @JavascriptInterface
    fun consumeScheduleFire(): String {
        val id = ScheduleClock.pendingId
        ScheduleClock.pendingId = ""
        return id
    }

    companion object {
        @Volatile
        var appContext: android.content.Context? = null
    }
}
