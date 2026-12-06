package net.clevertree.clevos

import android.webkit.JavascriptInterface

/**
 * Narrow trusted bridge for tip-origin pages: open native device drawer / Settings only.
 * No arbitrary intent or package launch from JS.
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
