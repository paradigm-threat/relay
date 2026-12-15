package net.clevertree.clevos.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import net.clevertree.clevos.DeviceApp
import net.clevertree.clevos.DeviceAppsLoadState
import net.clevertree.clevos.DeviceAppsRepository

/**
 * Leanback home from android-tv kit — vertical regions, horizontal rows.
 * Same tip apps / weather as Nova; layout + D-pad focus differ.
 */
@Composable
fun TvHomeScreen(
    repository: DeviceAppsRepository,
    onOpenTip: (TipApp) -> Unit,
    onAllApps: () -> Unit,
    onSettings: () -> Unit,
    onOpenSi: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val workspace = remember(context) { TipCatalog.workspace(context) }
    val deviceApps = when (val state = repository.load()) {
        is DeviceAppsLoadState.Ready -> state.apps.take(24)
        else -> emptyList()
    }

    Column(
        modifier
            .fillMaxSize()
            .background(ClevosColors.slate)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 48.dp, vertical = 32.dp)
    ) {
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("ClevOS", style = MaterialTheme.typography.headlineMedium, color = ClevosColors.sky)
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                TvChip("All apps", onAllApps)
                TvChip("Settings", onSettings)
            }
        }

        Spacer(Modifier.height(24.dp))

        Box(
            Modifier
                .fillMaxWidth()
                .height(120.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(ClevosColors.panel)
                .padding(16.dp)
        ) {
            HomeWeather(modifier = Modifier.fillMaxSize())
        }

        Spacer(Modifier.height(16.dp))
        MusicTransportBar()
        Spacer(Modifier.height(16.dp))
        DayScheduleSection()

        Spacer(Modifier.height(28.dp))
        Text("Workspace", style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
        Spacer(Modifier.height(12.dp))
        TipRow(workspace) { app ->
            if (app.id == "console") onOpenSi() else onOpenTip(app)
        }

        Spacer(Modifier.height(28.dp))
        Text("Device apps", style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
        Spacer(Modifier.height(12.dp))
        DeviceRow(deviceApps) { entry ->
            repository.launch(entry)
        }
        Spacer(Modifier.height(48.dp))
    }
}

@Composable
private fun TipRow(apps: List<TipApp>, onClick: (TipApp) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        apps.forEach { app ->
            TvTile(app.label, onClick = { onClick(app) })
        }
    }
}

@Composable
private fun DeviceRow(apps: List<DeviceApp>, onClick: (DeviceApp) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        if (apps.isEmpty()) {
            Text(
                "No launcher apps visible yet",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        } else {
            apps.forEach { app ->
                TvTile(app.label, onClick = { onClick(app) })
            }
        }
    }
}

@Composable
private fun TvTile(label: String, onClick: () -> Unit) {
    Box(
        Modifier
            .width(160.dp)
            .height(100.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .focusable()
            .clickable(onClick = onClick)
            .padding(12.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            label,
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 2
        )
    }
}

@Composable
private fun TvChip(label: String, onClick: () -> Unit) {
    Text(
        label,
        modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .focusable()
            .clickable(onClick = onClick)
            .background(ClevosColors.panel)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        style = MaterialTheme.typography.labelLarge,
        color = ClevosColors.sky
    )
}
