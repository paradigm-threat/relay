package net.clevertree.clevos.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import net.clevertree.clevos.QuizGateA11yState
import net.clevertree.clevos.QuizGateSnapshot

@Composable
fun QuizGateBanner(
    snapshot: QuizGateSnapshot,
    onReviewSetup: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    if (snapshot.a11y == QuizGateA11yState.NOT_INSTALLED) return

    val warn = snapshot.a11y != QuizGateA11yState.BOUND || snapshot.hardLockLikely
    Column(
        modifier
            .fillMaxWidth()
            .background(
                if (warn) MaterialTheme.colorScheme.error.copy(alpha = 0.15f)
                else MaterialTheme.colorScheme.surfaceVariant
            )
            .padding(12.dp)
    ) {
        Text(snapshot.parentLabel, style = MaterialTheme.typography.bodyMedium)
        snapshot.parentDetail?.let {
            Text(
                it,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        if (snapshot.hardLockLikely) {
            Text(
                "Hard lock active — QuizGate owns confine. Drawer / Settings / Recovery stay deferred.",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.error
            )
        }
        onReviewSetup?.let {
            TextButton(onClick = it) { Text("Review QuizGate setup") }
        }
    }
}
