package net.clevertree.clevos.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import net.clevertree.clevos.ComponentLaunch
import net.clevertree.clevos.DaySchedule
import net.clevertree.clevos.ExternalOpen

/**
 * Four day-desk rows (07:00 Ambient, 10:00 Casual, 19:00 Ambient, 23:00 Sleep).
 * Play hands a native playlist to the ct-music component, else the external player.
 */
@Composable
fun DayScheduleSection(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    // Display only: ScheduleReconciler applies the fleet plan and owns registration.
    val blocks = remember { DaySchedule.load(context) }

    Column(
        modifier
            .fillMaxWidth()
            .semantics { contentDescription = "Day schedule" }
    ) {
        Text(
            "Day",
            style = MaterialTheme.typography.titleLarge,
            color = MaterialTheme.colorScheme.onBackground
        )
        Spacer(Modifier.height(12.dp))
        if (blocks.isEmpty()) {
            Text(
                "Day schedule unavailable",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            return@Column
        }
        blocks.forEach { block ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    block.at,
                    style = MaterialTheme.typography.titleMedium,
                    color = ClevosColors.sky,
                    modifier = Modifier.width(72.dp)
                )
                Text(
                    block.title,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onBackground,
                    modifier = Modifier.weight(1f)
                )
                Text(
                    "Play",
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(ClevosColors.panel)
                        .semantics { contentDescription = "Play ${block.title}" }
                        .focusable()
                        .clickable {
                            val native = block.pickNative()
                            if (native != null && ComponentLaunch.isInstalled(context)) {
                                ComponentLaunch.open(context, ComponentLaunch.musicHref(native.src))
                            } else {
                                ExternalOpen.open(context, block.src)
                            }
                        }
                        .padding(horizontal = 16.dp, vertical = 8.dp),
                    style = MaterialTheme.typography.labelLarge,
                    color = ClevosColors.sky
                )
            }
        }
    }
}
