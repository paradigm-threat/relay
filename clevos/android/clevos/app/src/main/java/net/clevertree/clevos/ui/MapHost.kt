package net.clevertree.clevos.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import chat.clevertree.geo.MapConfig
import chat.clevertree.geo.MapView
import net.clevertree.clevos.RendererPrefs

/**
 * Map surface: ports clevertree-chat MapView when enabled; otherwise honest disabled state.
 */
@Composable
fun MapHost(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    if (RendererPrefs.mapEnabled(context)) {
        MapView(
            config = MapConfig(),
            modifier = modifier.fillMaxWidth()
        )
    } else {
        Column(modifier.padding(16.dp)) {
            Text("Map", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(8.dp))
            Text(
                "Map is feature-flagged off on this build (`clevos.map.enabled=false`). Weather stays native.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}
