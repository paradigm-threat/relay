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
}
