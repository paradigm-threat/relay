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
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import net.clevertree.clevos.ui.ClevosColors
import net.clevertree.clevos.ui.ClevosTheme
import net.clevertree.clevos.ui.DeviceDrawerScreen
import net.clevertree.clevos.ui.NativeSettingsScreen
import net.clevertree.clevos.ui.QuizGateBanner
import net.clevertree.clevos.ui.RecoveryScreen

/**
 * Shared tip-host WebView with native Profile D safety chrome:
 * always-reachable device drawer + Settings, Recovery Home if WebView/tip fails.
 * QuizGate Hard lock (Q3): clevos must not use drawer/Settings/Recovery as a bypass.
 */
open class TipHostActivity : AppCompatActivity() {

    protected open val entryPath: String
        get() = BuildConfig.CLEVOS_ENTRY_PATH

    private lateinit var webView: WebView
    private lateinit var appsRepository: DeviceAppsRepository

    private val showDrawer = mutableStateOf(false)
    private val showSettings = mutableStateOf(false)
    private val showRecovery = mutableStateOf(false)
    private val recoveryDetail = mutableStateOf<String?>(null)
    private val pageLoading = mutableStateOf(true)
    private val quizGate = mutableStateOf(QuizGateSnapshot(
        a11y = QuizGateA11yState.UNKNOWN,
        hardLockLikely = false,
        parentLabel = "Checking QuizGate protection…",
        parentDetail = null
    ))
    private val chromeBlockedMessage = mutableStateOf<String?>(null)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        appsRepository = DeviceAppsRepository(this)

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.userAgentString = settings.userAgentString + " clevos/" + BuildConfig.VERSION_NAME
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val uri = request.url ?: return false
                    return handleExternal(uri)
                }

                override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                    pageLoading.value = true
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    pageLoading.value = false
                    // Successful document load clears recovery unless user forced it open.
                    if (showRecovery.value && recoveryDetail.value?.startsWith("manual") != true) {
                        showRecovery.value = false
                        recoveryDetail.value = null
                    }
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    if (request?.isForMainFrame == true) {
                        enterRecovery(error?.description?.toString() ?: "Main frame load error")
                    }
                }
            }
            addJavascriptInterface(
                ClevosJsBridge(
                    onOpenDeviceApps = {
                        runOnUiThread { openShellSurface { showDrawer.value = true } }
                    },
                    onOpenNativeSettings = {
                        runOnUiThread { openShellSurface { showSettings.value = true } }
                    },
                    onOpenRecovery = {
                        runOnUiThread {
                            openShellSurface {
                                recoveryDetail.value = "manual · developer route"
                                showRecovery.value = true
                            }
                        }
                    }
                ),
                "ClevosNative"
            )
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
        }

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
                        webView.canGoBack() -> webView.goBack()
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

        setContent {
            ClevosTheme {
                var drawer by showDrawer
                var settings by showSettings
                var recovery by showRecovery
                val detail by recoveryDetail
                val quiz by quizGate
                val blocked by chromeBlockedMessage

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
                        AndroidView(
                            factory = {
                                webView.parent?.let { (it as ViewGroup).removeView(webView) }
                                webView
                            },
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxWidth()
                        )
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
                        NativeChromeBar(
                            onAllApps = { openShellSurface { drawer = true } },
                            onSettings = { openShellSurface { settings = true } },
                            onReload = { retryWorkspace() }
                        )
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
                            onRetry = { retryWorkspace() },
                            modifier = Modifier.fillMaxSize()
                        )
                    }

                    if (settings) {
                        NativeSettingsScreen(
                            onClose = { settings = false },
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

        loadStartUrl(intent)
    }

    /** Q3: refuse to open drawer/Settings/Recovery as a Hard-lock bypass. */
    private fun openShellSurface(action: () -> Unit) {
        refreshQuizGate()
        val snap = quizGate.value
        if (!QuizGateStatus.allowsShellChrome(snap)) {
            chromeBlockedMessage.value =
                "QuizGate Hard lock is active. Unlock in QuizGate first — clevos will not bypass confine."
            showDrawer.value = false
            showSettings.value = false
            // Keep recovery visible only for workspace failure messaging, not as escape.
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

    private fun loadStartUrl(intent: Intent?) {
        val deep = intent?.data
        val startUrl = when {
            deep != null && deep.scheme == "clevos" && deep.host == "surface" ->
                BuildConfig.CLEVOS_BASE_URL + "/chat/?surface=chat"
            deep != null && deep.scheme == "clevos" && deep.host == "chat" ->
                BuildConfig.CLEVOS_BASE_URL + "/chat/?surface=chat"
            deep != null && (deep.scheme == "https" || deep.scheme == "http") ->
                deep.toString()
            else -> joinUrl(BuildConfig.CLEVOS_BASE_URL, entryPath)
        }
        webView.loadUrl(startUrl)
    }

    private fun retryWorkspace() {
        showRecovery.value = false
        recoveryDetail.value = null
        pageLoading.value = true
        webView.stopLoading()
        loadStartUrl(intent)
    }

    private fun enterRecovery(detail: String) {
        refreshQuizGate()
        recoveryDetail.value = detail
        // Goal 9: recovery must not bypass Hard lock; still show the surface with deferred actions.
        showRecovery.value = true
        if (!QuizGateStatus.allowsShellChrome(quizGate.value)) {
            chromeBlockedMessage.value =
                "Workspace failed during QuizGate Hard lock. Complete the quiz first — Recovery will not bypass."
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.data?.let { uri ->
            if (uri.scheme == "clevos") {
                webView.loadUrl(BuildConfig.CLEVOS_BASE_URL + "/chat/?surface=chat")
            } else if (uri.scheme == "https" || uri.scheme == "http") {
                webView.loadUrl(uri.toString())
            }
        }
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        refreshQuizGate()
        // Q6: after authorized unlock, All apps + Settings are reachable again via chrome bar.
        if (QuizGateStatus.allowsShellChrome(quizGate.value)) {
            chromeBlockedMessage.value = null
        }
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        webView.apply {
            removeJavascriptInterface("ClevosNative")
            loadUrl("about:blank")
            stopLoading()
            clearHistory()
            removeAllViews()
            destroy()
        }
        super.onDestroy()
    }

    private fun handleExternal(uri: Uri): Boolean {
        val host = uri.host ?: return false
        val baseHost = Uri.parse(BuildConfig.CLEVOS_BASE_URL).host
        if (uri.scheme == "https" || uri.scheme == "http") {
            if (host == baseHost
                || host.endsWith(".clevos.app")
                || host.endsWith(".vercel.app")
                || host.endsWith(".relaygateway.net")
                || host == "clevertree.chat"
                || host.endsWith(".clevertree.chat")
            ) {
                return false
            }
            startActivity(Intent(Intent.ACTION_VIEW, uri))
            return true
        }
        return false
    }

    companion object {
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

@androidx.compose.runtime.Composable
private fun NativeChromeBar(
    onAllApps: () -> Unit,
    onSettings: () -> Unit,
    onReload: () -> Unit
) {
    Row(
        Modifier
            .fillMaxWidth()
            .background(ClevosColors.panel)
            .windowInsetsPadding(WindowInsets.navigationBars)
            .height(64.dp)
            .padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Button(onClick = onAllApps) { Text("All apps") }
        OutlinedButton(onClick = onSettings) { Text("Settings") }
        TextButton(onClick = onReload) { Text("Reload") }
        Text(
            "clevos",
            modifier = Modifier.weight(1f),
            style = MaterialTheme.typography.labelLarge,
            color = ClevosColors.sky
        )
    }
}

/** Normal launcher / TV leanback entry → park home. */
class StandaloneActivity : TipHostActivity()

/** Optional HOME role (shell flavor enables via manifest merge). */
class ShellHomeActivity : TipHostActivity()

/** Chat-first entry surface. */
class ChatFirstActivity : TipHostActivity() {
    override val entryPath: String
        get() = "/chat/?surface=chat"
}
