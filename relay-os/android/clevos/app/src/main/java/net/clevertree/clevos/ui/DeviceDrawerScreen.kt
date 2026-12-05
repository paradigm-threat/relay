package net.clevertree.clevos.ui

import android.graphics.drawable.Drawable
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.graphics.drawable.toBitmap
import net.clevertree.clevos.DeviceApp
import net.clevertree.clevos.DeviceAppsLoadState
import net.clevertree.clevos.DeviceAppsRepository

@Composable
fun DeviceDrawerScreen(
    repository: DeviceAppsRepository,
    onClose: () -> Unit,
    onOpenSettings: () -> Unit,
    modifier: Modifier = Modifier
) {
    var state by remember { mutableStateOf<DeviceAppsLoadState>(DeviceAppsLoadState.Loading) }
    var query by remember { mutableStateOf("") }
    var useGrid by remember { mutableStateOf(true) }
    var launchMessage by remember { mutableStateOf<String?>(null) }

    fun reload() {
        state = DeviceAppsLoadState.Loading
        state = repository.load()
    }

    LaunchedEffect(Unit) { reload() }

    val width = LocalConfiguration.current.screenWidthDp
    val columns = when {
        width >= 1024 -> 6
        width >= 600 -> 5
        else -> 4
    }

    Surface(
        modifier = modifier.fillMaxSize(),
        color = MaterialTheme.colorScheme.background
    ) {
        Column(Modifier.fillMaxSize().padding(16.dp)) {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text("All apps", style = MaterialTheme.typography.headlineSmall)
                TextButton(onClick = onClose) { Text("Close") }
            }
            Text(
                "Device apps",
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.primary
            )
            Text(
                "Installed Android apps for this user. Workspace tip apps stay in the park shell.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                placeholder = { Text("Search installed apps") }
            )
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { reload() }) { Text("Refresh") }
                OutlinedButton(onClick = { useGrid = !useGrid }) {
                    Text(if (useGrid) "List" else "Grid")
                }
                OutlinedButton(onClick = onOpenSettings) { Text("Settings") }
            }
            launchMessage?.let {
                Spacer(Modifier.height(8.dp))
                Text(it, color = MaterialTheme.colorScheme.error)
            }
            Spacer(Modifier.height(12.dp))

            when (val s = state) {
                DeviceAppsLoadState.Loading -> {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            CircularProgressIndicator()
                            Spacer(Modifier.height(12.dp))
                            Text("Loading installed apps…")
                        }
                    }
                }
                is DeviceAppsLoadState.Failed -> {
                    Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center) {
                        Text("Installed apps couldn't be loaded.", color = MaterialTheme.colorScheme.error)
                        Text(s.message, style = MaterialTheme.typography.bodySmall)
                        Spacer(Modifier.height(12.dp))
                        Button(onClick = { reload() }) { Text("Retry") }
                        TextButton(onClick = onOpenSettings) { Text("Open Android Settings") }
                    }
                }
                is DeviceAppsLoadState.Ready -> {
                    if (s.incomplete) {
                        Text(
                            "Some apps may not be shown. Android may limit which installed apps clevos can discover.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Spacer(Modifier.height(8.dp))
                    }
                    val recents = repository.recentPackageNames()
                    val recentApps = s.apps.filter { it.packageName in recents }
                        .sortedBy { recents.indexOf(it.packageName) }
                    val filtered = s.apps.filter {
                        query.isBlank() || it.label.contains(query, ignoreCase = true) ||
                            it.packageName.contains(query, ignoreCase = true)
                    }
                    if (filtered.isEmpty()) {
                        Text(
                            if (s.apps.isEmpty()) "No launchable apps found."
                            else "No matching apps."
                        )
                    } else if (useGrid) {
                        LazyVerticalGrid(
                            columns = GridCells.Fixed(columns),
                            contentPadding = PaddingValues(4.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.fillMaxSize()
                        ) {
                            if (query.isBlank() && recentApps.isNotEmpty()) {
                                items(recentApps, key = { "r-${it.packageName}/${it.activityName}" }) { app ->
                                    AppTile(app) {
                                        launchMessage = if (repository.launch(app)) null
                                        else "This app can't be opened."
                                    }
                                }
                            }
                            items(filtered, key = { "${it.packageName}/${it.activityName}" }) { app ->
                                AppTile(app) {
                                    launchMessage = if (repository.launch(app)) null
                                    else "This app can't be opened."
                                }
                            }
                        }
                    } else {
                        LazyColumn(
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                            modifier = Modifier.fillMaxSize()
                        ) {
                            if (query.isBlank() && recentApps.isNotEmpty()) {
                                item { Text("Recent", style = MaterialTheme.typography.titleSmall) }
                                items(recentApps, key = { "r-${it.packageName}/${it.activityName}" }) { app ->
                                    AppRow(app, onClick = {
                                        launchMessage = if (repository.launch(app)) null
                                        else "This app can't be opened."
                                    }, onInfo = { repository.openAppInfo(app.packageName) })
                                }
                                item { Spacer(Modifier.height(8.dp)); Text("A–Z", style = MaterialTheme.typography.titleSmall) }
                            }
                            items(filtered, key = { "${it.packageName}/${it.activityName}" }) { app ->
                                AppRow(app, onClick = {
                                    launchMessage = if (repository.launch(app)) null
                                    else "This app can't be opened."
                                }, onInfo = { repository.openAppInfo(app.packageName) })
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AppTile(app: DeviceApp, onClick: () -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = app.enabled, onClick = onClick)
            .padding(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        AppIcon(app.icon, Modifier.size(48.dp))
        Spacer(Modifier.height(6.dp))
        Text(
            app.label,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.labelMedium
        )
        if (!app.enabled) {
            Text("Disabled", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.error)
        }
    }
}

@Composable
private fun AppRow(app: DeviceApp, onClick: () -> Unit, onInfo: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .height(64.dp)
            .clickable(enabled = app.enabled, onClick = onClick)
            .padding(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        AppIcon(app.icon, Modifier.size(40.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(app.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                app.packageName,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        TextButton(onClick = onInfo) { Text("Info") }
    }
}

@Composable
private fun AppIcon(icon: Drawable?, modifier: Modifier = Modifier) {
    if (icon != null) {
        val bmp = remember(icon) { icon.toBitmap(96, 96).asImageBitmap() }
        Image(bitmap = bmp, contentDescription = null, modifier = modifier)
    } else {
        Box(
            modifier
                .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(8.dp))
        )
    }
}
