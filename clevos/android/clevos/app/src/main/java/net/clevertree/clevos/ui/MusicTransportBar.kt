package net.clevertree.clevos.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import net.clevertree.clevos.ComponentLaunch

/**
 * Always-available music transport on ClevOS home. Works whether or not the music tip /
 * MusicActivity is open; Play resumes the persisted queue (does not replace it).
 */
@Composable
fun MusicTransportBar(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(ClevosColors.panel)
            .semantics { contentDescription = "Music controls" }
            .padding(horizontal = 8.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.SpaceEvenly,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        TransportChip("Previous") { ComponentLaunch.previous(context) }
        TransportChip("Play") { ComponentLaunch.resume(context) }
        TransportChip("Pause") { ComponentLaunch.stop(context) }
        TransportChip("Next") { ComponentLaunch.next(context) }
        TransportChip("Open") { ComponentLaunch.showPlayer(context) }
    }
}

@Composable
private fun TransportChip(label: String, onClick: () -> Unit) {
    Text(
        label,
        modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .semantics { contentDescription = label }
            .focusable()
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        style = MaterialTheme.typography.labelLarge,
        color = ClevosColors.sky,
    )
}
