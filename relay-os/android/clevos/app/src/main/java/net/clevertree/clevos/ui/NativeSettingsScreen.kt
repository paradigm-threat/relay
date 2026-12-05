package net.clevertree.clevos.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import net.clevertree.clevos.BuildConfig
import net.clevertree.clevos.HomeRoleHelper
import net.clevertree.clevos.HomeRoleSnapshot
import net.clevertree.clevos.HomeRoleState
import net.clevertree.clevos.QuizGateStatus

@Composable
fun NativeSettingsScreen(
    onClose: () -> Unit,
    onOpenDeviceApps: () -> Unit,
    onOpenRecovery: () -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    var role by remember { mutableStateOf(HomeRoleHelper.snapshot(context)) }
    var quiz by remember { mutableStateOf(QuizGateStatus.snapshot(context)) }
    val lifecycleOwner = LocalLifecycleOwner.current

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                role = HomeRoleHelper.snapshot(context)
                quiz = QuizGateStatus.snapshot(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    Surface(modifier = modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp)
        ) {
            TextButton(onClick = onClose) { Text("Back") }
            Text("Settings", style = MaterialTheme.typography.headlineSmall)
            Text(
                "Native bridges into Android Settings. Tip chassis preferences stay in the park shell.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(Modifier.height(16.dp))

            QuizGateBanner(
                snapshot = quiz,
                onReviewSetup = { QuizGateStatus.openQuizGateSetup(context) }
            )
            Spacer(Modifier.height(12.dp))

            Section("Startup & Home") {
                RoleTruthBlock(role)
                SettingsRow("Open Android Settings") { HomeRoleHelper.openAndroidSettings(context) }
                SettingsRow("Default apps") { HomeRoleHelper.openDefaultAppsSettings(context) }
                SettingsRow("Change default Home app") { HomeRoleHelper.openHomeSettings(context) }
                Spacer(Modifier.height(8.dp))
                Text("Switch back to OEM Home", style = MaterialTheme.typography.titleSmall)
                Text(
                    "Samsung: Settings → Apps → Default apps → Home app → One UI Home",
                    style = MaterialTheme.typography.bodySmall
                )
                Text(
                    "Generic: Settings → Apps → Default apps → Home app → previous launcher",
                    style = MaterialTheme.typography.bodySmall
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    if (role.offerHomeEnabled && !role.gateBlocked) {
                        "Home offer is available on this build."
                    } else {
                        "Home replacement has not passed device validation. clevos opens as a regular Android app."
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.primary
                )
                if (role.gateBlocked) {
                    Text(
                        "Set as Home stays blocked until the twelve-goal gate (including QuizGate Q1–Q9) is green. Do not use shell/HOME as daily driver.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error
                    )
                }
            }

            Section("QuizGate coexistence") {
                Text(quiz.smokeChecklist, style = MaterialTheme.typography.bodySmall)
                Spacer(Modifier.height(6.dp))
                Text(
                    "Never Force-stop QuizGate to troubleshoot — on Samsung One UI that can clear Accessibility and disarm Hard locks. Prefer opening QuizGate Setup or Accessibility settings.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                SettingsRow("Review QuizGate setup") { QuizGateStatus.openQuizGateSetup(context) }
            }

            Section("Apps & drawer") {
                SettingsRow("Open device apps", onOpenDeviceApps)
                SettingsRow("App management") { HomeRoleHelper.openManageApplications(context) }
                Text(
                    "Package visibility uses scoped MAIN/LAUNCHER <queries>. Incomplete lists are possible on Android 11+.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            Section("Display & notifications") {
                SettingsRow("Display settings") { HomeRoleHelper.openDisplaySettings(context) }
                SettingsRow("clevos notifications") { HomeRoleHelper.openAppNotificationSettings(context) }
            }

            Section("Developer") {
                SettingsRow("Recovery Home", onOpenRecovery)
                Text(
                    "Tip host: ${BuildConfig.CLEVOS_BASE_URL}",
                    style = MaterialTheme.typography.bodySmall
                )
                Text(
                    "Smoke: ${quiz.smokeChecklist}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            Section("About clevos") {
                Text("clevos · CleverTree LLC")
                Text("Package ${BuildConfig.APPLICATION_ID}")
                Text("Version ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})")
                Text("Profile D · standalone coexistence · HOME gate blocked")
                Text("Park ${BuildConfig.CLEVOS_BASE_URL}")
            }
        }
    }
}

@Composable
private fun RoleTruthBlock(role: HomeRoleSnapshot) {
    val label = when (role.state) {
        HomeRoleState.HELD -> "clevos currently holds the Home role."
        HomeRoleState.NOT_HELD -> "clevos is not your default Android Home app."
        HomeRoleState.UNKNOWN -> "Home status unavailable."
        HomeRoleState.UNSUPPORTED -> "Home replacement isn't supported on this device."
    }
    Text(label, style = MaterialTheme.typography.bodyMedium)
    role.currentHomePackage?.let {
        Text("Current Home package: $it", style = MaterialTheme.typography.bodySmall)
    }
    if (role.state == HomeRoleState.HELD && role.gateBlocked) {
        Text(
            "Home role is held externally or unexpectedly while the gate is still blocked. Reverse via Default apps if this was not intentional.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error
        )
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Text(title, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
    Spacer(Modifier.height(8.dp))
    content()
    Spacer(Modifier.height(8.dp))
    HorizontalDivider()
    Spacer(Modifier.height(16.dp))
}

@Composable
private fun SettingsRow(label: String, onClick: () -> Unit) {
    Text(
        label,
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(vertical = 14.dp),
        style = MaterialTheme.typography.bodyLarge
    )
}
