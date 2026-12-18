package net.clevertree.clevos

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import net.clevertree.clevos.ui.ClevosColors
import net.clevertree.clevos.ui.ClevosTheme
import net.clevertree.clevos.ui.DeviceDrawerScreen
import net.clevertree.clevos.ui.NativeSettingsScreen
import net.clevertree.clevos.ui.NovaHomeScreen
import net.clevertree.clevos.ui.QuizGateBanner
import net.clevertree.clevos.ui.RecoveryScreen
import net.clevertree.clevos.ui.SiPanelScreen
import net.clevertree.clevos.ui.TipApp
import net.clevertree.clevos.ui.TvHomeScreen

/**
 * Profile D host — **native Compose home** by default.
 * WebView is used only for tip app surfaces and SI/video Settings alternates —
 * never as the OS desktop / tip-host cold start.
 */
open class TipHostActivity : AppCompatActivity() {

    protected open val entryPath: String
        get() = BuildConfig.CLEVOS_ENTRY_PATH

    /** Chat-first flavor opens SI on cold start instead of Nova/TV home. */
    protected open val startOnSi: Boolean
        get() = false

    private var tipWebView: WebView? = null
    private lateinit var appsRepository: DeviceAppsRepository

    private enum class Surface { Home, Tip, Si }

    private val surface = mutableStateOf(Surface.Home)
    private val tipUrl = mutableStateOf<String?>(null)
    private val showDrawer = mutableStateOf(false)
    private val showSettings = mutableStateOf(false)
    private val showRecovery = mutableStateOf(false)
    private val recoveryDetail = mutableStateOf<String?>(null)
    private val quizGate = mutableStateOf(
        QuizGateSnapshot(
            a11y = QuizGateA11yState.UNKNOWN,
            hardLockLikely = false,
            parentLabel = "Checking QuizGate protection…",
            parentDetail = null
        )
    )
    private val chromeBlockedMessage = mutableStateOf<String?>(null)
    private val siWebViewPref = mutableStateOf(false)

    /** Appliance HOME: ShellHomeActivity brings the foreground component back on every resume. */
    protected open val applianceHome: Boolean
        get() = false
    private val relaunchPending = mutableStateOf(false)
    private val relaunchHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private var escapedUntil = 0L
    private val relaunchRunnable = Runnable { relaunchPlayer() }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        appsRepository = DeviceAppsRepository(this)
        ClevosJsBridge.appContext = applicationContext
        siWebViewPref.value = RendererPrefs.isSiWebView(this)

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    when {
                        showDrawer.value -> showDrawer.value = false
                        showSettings.value -> showSettings.value = false
                        showRecovery.value && recoveryDetail.value?.startsWith("manual") == true -> {
                            showRecovery.value = false
                            recoveryDetail.value = null
                        }
                        surface.value == Surface.Tip -> {
                            val wv = tipWebView
                            if (wv != null && wv.canGoBack()) {
                                wv.goBack()
                            } else {
                                goHome()
                            }
                        }
                        surface.value == Surface.Si -> goHome()
                        else -> {
                            isEnabled = false
                            onBackPressedDispatcher.onBackPressed()
                            isEnabled = true
                        }
                    }
                }
            }
        )

        refreshQuizGate()

        // Boot order: re-arm the alarm, catch up the live slot, then listen for fleet SYNC.
        ScheduleClock.restore(this)
        ScheduleClock.catchUp(this)
        MeshSyncService.start(this)

        setContent {
            ClevosTheme {
                var current by surface
                var drawer by showDrawer
                var settings by showSettings
                var recovery by showRecovery
                val detail by recoveryDetail
                val quiz by quizGate
                val blocked by chromeBlockedMessage
                val tip by tipUrl
                val siWv by siWebViewPref
                val relaunching by relaunchPending

                Box(
                    Modifier
                        .fillMaxSize()
                        .background(ClevosColors.slate)
                        .windowInsetsPadding(WindowInsets.statusBars)
                ) {
                    Column(Modifier.fillMaxSize()) {
                        if (quiz.a11y != QuizGateA11yState.NOT_INSTALLED &&
                            (quiz.a11y != QuizGateA11yState.BOUND || quiz.hardLockLikely)
                        ) {
                            QuizGateBanner(
                                snapshot = quiz,
                                onReviewSetup = { QuizGateStatus.openQuizGateSetup(this@TipHostActivity) }
                            )
                        }

                        when (current) {
                            Surface.Home -> {
                                if (isTelevision()) {
                                    TvHomeScreen(
                                        repository = appsRepository,
                                        onOpenTip = { openTip(it) },
                                        onAllApps = { openShellSurface { drawer = true } },
                                        onSettings = { openShellSurface { settings = true } },
                                        onOpenSi = { openSi() },
                                        modifier = Modifier
                                            .weight(1f)
                                            .fillMaxWidth()
                                    )
                                } else {
                                    NovaHomeScreen(
                                        onOpenTip = { openTip(it) },
                                        onAllApps = { openShellSurface { drawer = true } },
                                        onSettings = { openShellSurface { settings = true } },
                                        onOpenSi = { openSi() },
                                        modifier = Modifier
                                            .weight(1f)
                                            .fillMaxWidth()
                                    )
                                }
                            }
                            Surface.Tip -> {
                                TipWebSurface(
                                    url = tip ?: joinUrl(BuildConfig.CLEVOS_BASE_URL, entryPath),
                                    onWebViewReady = { tipWebView = it },
                                    onMainFrameError = { enterRecovery(it) },
                                    modifier = Modifier
                                        .weight(1f)
                                        .fillMaxWidth()
                                )
                            }
                            Surface.Si -> {
                                SiPanelScreen(
                                    useWebView = siWv,
                                    onClose = { goHome() },
                                    onOpenSettings = { openShellSurface { settings = true } },
                                    modifier = Modifier
                                        .weight(1f)
                                        .fillMaxWidth()
                                )
                            }
                        }

                        blocked?.let {
                            Text(
                                it,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(MaterialTheme.colorScheme.error.copy(alpha = 0.2f))
                                    .padding(8.dp),
                                color = MaterialTheme.colorScheme.error,
                                style = MaterialTheme.typography.labelMedium
                            )
                        }
                    }

                    if (recovery) {
                        RecoveryScreen(
                            detail = detail,
                            hardLockActive = quiz.hardLockLikely,
                            onAllApps = { openShellSurface { drawer = true } },
                            onSettings = {
                                openShellSurface {
                                    HomeRoleHelper.openAndroidSettings(this@TipHostActivity)
                                }
                            },
                            onRetry = {
                                showRecovery.value = false
                                recoveryDetail.value = null
                                when (surface.value) {
                                    Surface.Tip -> tipUrl.value?.let { tipWebView?.loadUrl(it) }
                                    Surface.Si -> openSi()
                                    Surface.Home -> goHome()
                                }
                            },
                            modifier = Modifier.fillMaxSize()
                        )
                    }

                    if (settings) {
                        NativeSettingsScreen(
                            onClose = {
                                settings = false
                                siWebViewPref.value = RendererPrefs.isSiWebView(this@TipHostActivity)
                            },
                            onOpenDeviceApps = {
                                openShellSurface {
                                    settings = false
                                    drawer = true
                                }
                            },
                            onOpenRecovery = {
                                openShellSurface {
                                    settings = false
                                    recoveryDetail.value = "manual · developer route"
                                    recovery = true
                                }
                            },
                            modifier = Modifier.fillMaxSize()
                        )
                    }

                    if (relaunching) {
                        PlayerRelaunchOverlay(
                            onStay = { escapeAppliance() },
                            modifier = Modifier.fillMaxSize()
                        )
                    }

                    if (drawer) {
                        DeviceDrawerScreen(
                            repository = appsRepository,
                            onClose = { drawer = false },
                            onOpenSettings = {
                                openShellSurface {
                                    drawer = false
                                    settings = true
                                }
                            },
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                }
            }
        }

        applyLaunchIntent(intent)
    }

    private fun goHome() {
        surface.value = Surface.Home
        tipUrl.value = null
        showRecovery.value = false
    }

    private fun openTip(app: TipApp) {
        if (app.path == "__drawer__") {
            openShellSurface { showDrawer.value = true }
            return
        }
        if (ComponentLaunch.isComponentHref(app.path)) {
            ComponentLaunch.open(this, app.path)
            return
        }
        tipUrl.value = joinUrl(BuildConfig.CLEVOS_BASE_URL, app.path)
        surface.value = Surface.Tip
    }

    private fun openSi() {
        siWebViewPref.value = RendererPrefs.isSiWebView(this)
        surface.value = Surface.Si
    }

    private fun openShellSurface(action: () -> Unit) {
        refreshQuizGate()
        val snap = quizGate.value
        if (!QuizGateStatus.allowsShellChrome(snap)) {
            chromeBlockedMessage.value =
                "QuizGate Hard lock is active. Unlock in QuizGate first — clevos will not bypass confine."
            showDrawer.value = false
            showSettings.value = false
            return
        }
        chromeBlockedMessage.value = null
        action()
    }

    private fun refreshQuizGate() {
        quizGate.value = QuizGateStatus.snapshot(this)
        if (QuizGateStatus.allowsShellChrome(quizGate.value)) {
            chromeBlockedMessage.value = null
        }
    }

    private fun isTelevision(): Boolean = ExternalOpen.isTelevision(this)

    private fun applyLaunchIntent(intent: Intent?) {
        val deep = intent?.data
        when {
            startOnSi -> openSi()
            deep != null && deep.scheme == "clevos" &&
                (deep.host == "surface" || deep.host == "chat") -> openSi()
            deep != null && (deep.scheme == "https" || deep.scheme == "http") -> {
                tipUrl.value = deep.toString()
                surface.value = Surface.Tip
            }
            deep != null && deep.scheme == "clevos" && deep.host == "schedule" -> {
                goHome()
                val id = deep.getQueryParameter("id").orEmpty()
                val block = DaySchedule.load(this).firstOrNull { it.id == id }
                if (block != null) {
                    ScheduleClock.play(this, block, DaySchedule.lastEdge(block.at, System.currentTimeMillis()) ?: 0L)
                }
            }
            deep != null && deep.scheme == "clevos" && deep.host == "fleet" -> {
                goHome()
                deep.getQueryParameter("server")?.let { FleetPrefs.setServerId(this, it) }
                deep.getQueryParameter("foreground")?.let { FleetPrefs.setForegroundComponent(this, it) }
                MeshSyncService.reconnect(this)
            }
            else -> goHome()
        }
    }

    private fun enterRecovery(detail: String) {
        refreshQuizGate()
        recoveryDetail.value = detail
        showRecovery.value = true
        if (!QuizGateStatus.allowsShellChrome(quizGate.value)) {
            chromeBlockedMessage.value =
                "Workspace failed during QuizGate Hard lock. Complete the quiz first — Recovery will not bypass."
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        applyLaunchIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        tipWebView?.onResume()
        refreshQuizGate()
        siWebViewPref.value = RendererPrefs.isSiWebView(this)
        if (QuizGateStatus.allowsShellChrome(quizGate.value)) {
            chromeBlockedMessage.value = null
        }
        scheduleRelaunch()
    }

    override fun onPause() {
        relaunchHandler.removeCallbacks(relaunchRunnable)
        relaunchPending.value = false
        tipWebView?.onPause()
        super.onPause()
    }

    private fun scheduleRelaunch() {
        if (!applianceHome) return
        if (FleetPrefs.foregroundComponent(this) != FleetPrefs.FOREGROUND_MUSIC) return
        if (System.currentTimeMillis() < escapedUntil) return
        if (!ComponentLaunch.isInstalled(this)) return
        relaunchPending.value = true
        relaunchHandler.removeCallbacks(relaunchRunnable)
        relaunchHandler.postDelayed(relaunchRunnable, RELAUNCH_DELAY_MS)
    }

    /** Long-press on the brief ClevOS screen: stay in the normal home for a while. */
    private fun escapeAppliance() {
        escapedUntil = System.currentTimeMillis() + ESCAPE_MS
        relaunchHandler.removeCallbacks(relaunchRunnable)
        relaunchPending.value = false
    }

    private fun relaunchPlayer() {
        if (!relaunchPending.value) return
        ComponentLaunch.probePlayer(this, 600) { alive ->
            if (!relaunchPending.value) return@probePlayer
            relaunchPending.value = false
            if (alive) {
                ComponentLaunch.showPlayer(this)
            } else {
                // Resume the saved queue; do not replace it with the schedule slot M3U.
                ComponentLaunch.resume(this)
                ComponentLaunch.showPlayer(this)
            }
        }
    }

    override fun onDestroy() {
        tipWebView?.apply {
            removeJavascriptInterface("ClevosNative")
            loadUrl("about:blank")
            stopLoading()
            clearHistory()
            removeAllViews()
            destroy()
        }
        tipWebView = null
        super.onDestroy()
    }

    companion object {
        private const val RELAUNCH_DELAY_MS = 1800L
        private const val ESCAPE_MS = 10 * 60_000L

        fun joinUrl(base: String, path: String): String {
            if (path.isBlank() || path == "/") {
                return if (base.endsWith("/")) base else "$base/"
            }
            val b = base.trimEnd('/')
            val p = if (path.startsWith("/")) path else "/$path"
            return b + p
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@androidx.compose.runtime.Composable
private fun TipWebSurface(
    url: String,
    onWebViewReady: (WebView) -> Unit,
    onMainFrameError: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    AndroidView(
        factory = { ctx ->
            WebView(ctx).apply {
                layoutParams = FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.mediaPlaybackRequiresUserGesture = false
                settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                settings.cacheMode = WebSettings.LOAD_DEFAULT
                // clevos-host/1 is the page's only app-mode signal (web tabs never carry it).
                settings.userAgentString =
                    settings.userAgentString + " clevos/" + BuildConfig.VERSION_NAME + " clevos-host/1"
                webChromeClient = WebChromeClient()
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(
                        view: WebView,
                        request: WebResourceRequest
                    ): Boolean {
                        val uri = request.url ?: return true
                        return handleExternalNavigation(ctx, uri)
                    }

                    @Deprecated("Use the WebResourceRequest overload")
                    override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
                        return handleExternalNavigation(ctx, Uri.parse(url))
                    }

                    override fun onPageStarted(view: WebView?, u: String?, favicon: Bitmap?) = Unit

                    override fun onReceivedError(
                        view: WebView?,
                        request: WebResourceRequest?,
                        error: WebResourceError?
                    ) {
                        if (request?.isForMainFrame == true) {
                            onMainFrameError(error?.description?.toString() ?: "Main frame load error")
                        }
                    }
                }
                addJavascriptInterface(
                    ClevosJsBridge(
                        onOpenDeviceApps = {},
                        onOpenNativeSettings = {},
                        onOpenRecovery = {}
                    ),
                    "ClevosNative"
                )
                setLayerType(View.LAYER_TYPE_HARDWARE, null)
                onWebViewReady(this)
                loadUrl(url)
            }
        },
        update = { view ->
            if (view.url != url) view.loadUrl(url)
        },
        modifier = modifier
    )
}

private fun handleExternalNavigation(context: android.content.Context, uri: Uri): Boolean {
    val scheme = uri.scheme?.lowercase(java.util.Locale.US).orEmpty()
    if (scheme == "http" || scheme == "https") {
        val host = uri.host ?: return true
        val baseHost = Uri.parse(BuildConfig.CLEVOS_BASE_URL).host
        if (host == baseHost
            || host.endsWith(".clevos.app")
            || host.endsWith(".vercel.app")
            || host.endsWith(".relaygateway.net")
            || host == "clevertree.chat"
            || host.endsWith(".clevertree.chat")
        ) {
            return false
        }
        ExternalOpen.open(context, uri.toString())
        return true
    }
    // about:, data:, blob:, javascript:, and file: stay inside the WebView.
    if (scheme == "about" || scheme == "data" || scheme == "blob" || scheme == "javascript" || scheme == "file") {
        return false
    }
    // intent: and any other unknown scheme must not load in the WebView
    // (that is net::ERR_UNKNOWN_URL_SCHEME and Recovery Home).
    ExternalOpen.open(context, uri.toString())
    return true
}

/** Normal launcher / TV leanback entry → native home. */
class StandaloneActivity : TipHostActivity()

/** Optional HOME role (shell flavor enables via manifest merge). */
class ShellHomeActivity : TipHostActivity() {
    override val applianceHome: Boolean
        get() = true
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@androidx.compose.runtime.Composable
private fun PlayerRelaunchOverlay(onStay: () -> Unit, modifier: Modifier = Modifier) {
    Box(
        modifier
            .background(ClevosColors.slate)
            .combinedClickable(onClick = {}, onLongClick = onStay),
        contentAlignment = androidx.compose.ui.Alignment.Center
    ) {
        Column(horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally) {
            Text("Opening player…", style = MaterialTheme.typography.headlineSmall, color = ClevosColors.sky)
            Text(
                "Long-press to stay in ClevOS",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

/** Chat-first entry surface → SI panel (native default / WebView alternate). */
class ChatFirstActivity : TipHostActivity() {
    override val entryPath: String
        get() = "/chat/?surface=chat"
    override val startOnSi: Boolean
        get() = true
}
