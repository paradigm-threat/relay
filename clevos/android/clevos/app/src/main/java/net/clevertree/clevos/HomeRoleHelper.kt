package net.clevertree.clevos

import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings

enum class HomeRoleState {
    HELD,
    NOT_HELD,
    UNKNOWN,
    UNSUPPORTED
}

data class HomeRoleSnapshot(
    val state: HomeRoleState,
    val currentHomePackage: String?,
    val offerHomeEnabled: Boolean,
    val gateBlocked: Boolean
)

/**
 * Truthful Home-role reporting. Never fakes "you are Home".
 * Production offer remains gated by BuildConfig.CLEVOS_OFFER_HOME (false for standalone).
 */
object HomeRoleHelper {

    fun snapshot(context: Context): HomeRoleSnapshot {
        val current = resolveCurrentHomePackage(context)
        val self = context.packageName
        val heldBySelf = current != null && current == self

        val state = when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q -> {
                val rm = context.getSystemService(RoleManager::class.java)
                when {
                    rm == null -> if (heldBySelf) HomeRoleState.HELD else HomeRoleState.UNKNOWN
                    !rm.isRoleAvailable(RoleManager.ROLE_HOME) -> HomeRoleState.UNSUPPORTED
                    rm.isRoleHeld(RoleManager.ROLE_HOME) -> HomeRoleState.HELD
                    else -> HomeRoleState.NOT_HELD
                }
            }
            heldBySelf -> HomeRoleState.HELD
            current == null -> HomeRoleState.UNKNOWN
            else -> HomeRoleState.NOT_HELD
        }

        return HomeRoleSnapshot(
            state = state,
            currentHomePackage = current,
            offerHomeEnabled = BuildConfig.CLEVOS_OFFER_HOME,
            // Gate remains red until signed off; do not surface Set-as-Home as production-ready.
            gateBlocked = true
        )
    }

    fun resolveCurrentHomePackage(context: Context): String? {
        val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        val ri = context.packageManager.resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY)
        return ri?.activityInfo?.packageName
    }

    fun openHomeSettings(context: Context) {
        val candidates = listOf(
            Intent(Settings.ACTION_HOME_SETTINGS),
            Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS),
            Intent(Settings.ACTION_SETTINGS)
        )
        for (intent in candidates) {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (intent.resolveActivity(context.packageManager) != null) {
                context.startActivity(intent)
                return
            }
        }
    }

    fun openDefaultAppsSettings(context: Context) {
        val intent = Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (intent.resolveActivity(context.packageManager) != null) {
            context.startActivity(intent)
        } else {
            openAndroidSettings(context)
        }
    }

    fun openAndroidSettings(context: Context) {
        context.startActivity(
            Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
    }

    fun openDisplaySettings(context: Context) {
        val intent = Intent(Settings.ACTION_DISPLAY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (intent.resolveActivity(context.packageManager) != null) {
            context.startActivity(intent)
        } else {
            openAndroidSettings(context)
        }
    }

    fun openAppNotificationSettings(context: Context) {
        val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
            putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        if (intent.resolveActivity(context.packageManager) != null) {
            context.startActivity(intent)
        } else {
            openAndroidSettings(context)
        }
    }

    fun openManageApplications(context: Context) {
        val intent = Intent(Settings.ACTION_APPLICATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (intent.resolveActivity(context.packageManager) != null) {
            context.startActivity(intent)
        } else {
            openAndroidSettings(context)
        }
    }
}
