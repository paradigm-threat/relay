package net.clevertree.clevos.ui

import android.annotation.SuppressLint
import android.view.ViewGroup
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import net.clevertree.clevos.BuildConfig
import net.clevertree.clevos.RendererPrefs

/**
 * SI panel — **native default** with findings tabs + Markdown sample;
 * WebView alternate embeds Clevertree console room when pref=`webview`.
 */
@Composable
fun SiPanelScreen(
    useWebView: Boolean,
    onClose: () -> Unit,
    onOpenSettings: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(modifier = modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Column(Modifier.fillMaxSize()) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(ClevosColors.panel)
                    .padding(horizontal = 8.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                TextButton(onClick = onClose) { Text("Back") }
                Text(
                    if (useWebView) "SI · WebView alternate" else "SI · Native",
                    style = MaterialTheme.typography.titleSmall,
                    color = ClevosColors.sky,
                    modifier = Modifier.padding(top = 12.dp)
                )
                TextButton(onClick = onOpenSettings) { Text("Settings") }
            }
            if (useWebView) {
                SiWebViewAlternate(
                    Modifier
                        .weight(1f)
                        .fillMaxWidth()
                )
            } else {
                NativeSiPanel(
                    Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .padding(16.dp)
                )
            }
        }
    }
}

@Composable
private fun NativeSiPanel(modifier: Modifier = Modifier) {
    var tab by remember { mutableIntStateOf(0) }
    val tabs = listOf("Overview", "Findings", "Markdown")
    Column(modifier) {
        TabRow(selectedTabIndex = tab) {
            tabs.forEachIndexed { i, title ->
                Tab(selected = tab == i, onClick = { tab = i }, text = { Text(title) })
            }
        }
        Spacer(Modifier.height(12.dp))
        when (tab) {
            0 -> Column(Modifier.verticalScroll(rememberScrollState())) {
                Text("Native SI panel (default)", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(8.dp))
                Text(
                    "Renderer pref: ${RendererPrefs.NATIVE}. Switch to WebView SI in Settings to A/B without reinstall.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(12.dp))
                Text(
                    "Recognition target: Console SI chrome from ux-kit (panel.md) — tabs, findings, approve flow.",
                    style = MaterialTheme.typography.bodySmall
                )
            }
            1 -> Column(Modifier.verticalScroll(rememberScrollState())) {
                Text("Findings", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(8.dp))
                listOf(
                    "Shell is native Compose — park WebView is not the desktop.",
                    "SI WebView remains available as Settings alternate.",
                    "QuizGate Hard lock still blocks chrome bypass."
                ).forEach { line ->
                    Text("• $line", style = MaterialTheme.typography.bodyMedium)
                    Spacer(Modifier.height(6.dp))
                }
            }
            else -> Column(Modifier.verticalScroll(rememberScrollState())) {
                Text("Markdown sample", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(8.dp))
                // Lightweight native Markdown preview (harness fixture text).
                MarkdownLite(
                    """
                    # SI panel Markdown
                    
                    Native path renders recognition fixtures without room WebView.
                    
                    - **Bold** and *emphasis*
                    - Lists and headings
                    
                    Perf flags: `RELAY_PERF_MD_*` on relay-runtime ANDROID_WEB_TEST.
                    """.trimIndent()
                )
            }
        }
    }
}

@Composable
fun MarkdownLite(source: String, modifier: Modifier = Modifier) {
    Column(modifier) {
        source.lines().forEach { line ->
            val style = when {
                line.startsWith("# ") -> MaterialTheme.typography.headlineSmall
                line.startsWith("## ") -> MaterialTheme.typography.titleLarge
                else -> MaterialTheme.typography.bodyMedium
            }
            val text = line.removePrefix("# ").removePrefix("## ")
                .replace("**", "")
                .replace("*", "")
            if (text.isNotBlank()) {
                Text(text, style = style, color = MaterialTheme.colorScheme.onBackground)
                Spacer(Modifier.height(4.dp))
            } else {
                Spacer(Modifier.height(8.dp))
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun SiWebViewAlternate(modifier: Modifier = Modifier) {
    val url = BuildConfig.CLEVOS_BASE_URL.trimEnd('/') + "/console/"
    AndroidView(
        factory = { ctx ->
            WebView(ctx).apply {
                layoutParams = FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.cacheMode = WebSettings.LOAD_DEFAULT
                webViewClient = WebViewClient()
                loadUrl(url)
            }
        },
        modifier = modifier
    )
}
