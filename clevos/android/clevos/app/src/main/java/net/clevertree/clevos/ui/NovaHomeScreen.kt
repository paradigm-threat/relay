package net.clevertree.clevos.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
/**
 * Nova-like home from android-device kit — wallpaper plane, weather, grid, hotseat.
 */
@Composable
fun NovaHomeScreen(
    onOpenTip: (TipApp) -> Unit,
    onAllApps: () -> Unit,
    onSettings: () -> Unit,
    onOpenSi: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val workspace = remember(context) { TipCatalog.workspace(context) }
    val hotseat = remember(context) { TipCatalog.hotseat(context) }
    Box(
        modifier
            .fillMaxSize()
            .background(ClevosColors.slate)
    ) {
        Column(Modifier.fillMaxSize()) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "ClevOS",
                    style = MaterialTheme.typography.titleLarge,
                    color = ClevosColors.sky
                )
                Text(
                    "Settings",
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable(onClick = onSettings)
                        .padding(8.dp),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onBackground
                )
            }

            Surface(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .height(200.dp),
                shape = RoundedCornerShape(16.dp),
                color = ClevosColors.panel
            ) {
                HomeWeather(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(12.dp)
                )
            }

            Spacer(Modifier.height(12.dp))
            MusicTransportBar(Modifier.padding(horizontal = 16.dp))
            Spacer(Modifier.height(12.dp))
            DayScheduleSection(
                Modifier.padding(horizontal = 16.dp)
            )
            Spacer(Modifier.height(12.dp))

            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 88.dp),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp),
                contentPadding = PaddingValues(bottom = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(workspace, key = { it.id }) { app ->
                    TipIcon(app) {
                        if (app.id == "console") onOpenSi() else onOpenTip(app)
                    }
                }
            }

            Row(
                Modifier
                    .fillMaxWidth()
                    .background(ClevosColors.panel)
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.SpaceEvenly,
                verticalAlignment = Alignment.CenterVertically
            ) {
                hotseat.forEach { app ->
                    TipIcon(
                        app = app,
                        compact = true,
                        onClick = {
                            when {
                                app.path == "__drawer__" -> onAllApps()
                                app.id == "console" -> onOpenSi()
                                else -> onOpenTip(app)
                            }
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun TipIcon(
    app: TipApp,
    compact: Boolean = false,
    onClick: () -> Unit,
) {
    Column(
        Modifier
            .then(if (compact) Modifier.padding(4.dp) else Modifier.aspectRatio(0.85f))
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Box(
            Modifier
                .then(
                    if (compact) Modifier.height(48.dp).fillMaxWidth()
                    else Modifier.fillMaxWidth().weight(1f)
                )
                .clip(RoundedCornerShape(12.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant),
            contentAlignment = Alignment.Center
        ) {
            Text(
                app.label.take(1).uppercase(),
                style = MaterialTheme.typography.titleLarge,
                color = ClevosColors.sky
            )
        }
        Spacer(Modifier.height(6.dp))
        Text(
            app.label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onBackground,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center
        )
    }
}
