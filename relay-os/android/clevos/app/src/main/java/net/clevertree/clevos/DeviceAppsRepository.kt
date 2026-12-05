package net.clevertree.clevos

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.graphics.drawable.Drawable
import android.net.Uri
import android.provider.Settings
import androidx.core.content.edit

data class DeviceApp(
    val label: String,
    val packageName: String,
    val activityName: String,
    val component: ComponentName,
    val icon: Drawable?,
    val enabled: Boolean,
    val isSystem: Boolean
)

sealed class DeviceAppsLoadState {
    data object Loading : DeviceAppsLoadState()
    data class Ready(val apps: List<DeviceApp>, val incomplete: Boolean) : DeviceAppsLoadState()
    data class Failed(val message: String) : DeviceAppsLoadState()
}

/**
 * Discovers primary-user MAIN/LAUNCHER apps for the native device drawer.
 * Does not claim exhaustive enumeration on Android 11+ without matching inventory evidence.
 */
class DeviceAppsRepository(private val context: Context) {

    private val prefs = context.getSharedPreferences("clevos_drawer", Context.MODE_PRIVATE)

    fun load(): DeviceAppsLoadState {
        return try {
            val pm = context.packageManager
            val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            val resolved: List<ResolveInfo> = pm.queryIntentActivities(
                intent,
                PackageManager.MATCH_ALL
            )
            val apps = resolved.mapNotNull { info ->
                val activity = info.activityInfo ?: return@mapNotNull null
                val cn = ComponentName(activity.packageName, activity.name)
                val label = info.loadLabel(pm)?.toString()?.ifBlank { activity.packageName }
                    ?: activity.packageName
                val appInfo = try {
                    pm.getApplicationInfo(activity.packageName, 0)
                } catch (_: PackageManager.NameNotFoundException) {
                    null
                }
                val enabled = activity.enabled && (appInfo?.enabled != false)
                DeviceApp(
                    label = label,
                    packageName = activity.packageName,
                    activityName = activity.name,
                    component = cn,
                    icon = try {
                        info.loadIcon(pm)
                    } catch (_: Exception) {
                        null
                    },
                    enabled = enabled,
                    isSystem = (appInfo?.flags?.and(ApplicationInfo.FLAG_SYSTEM) ?: 0) != 0
                )
            }
                .distinctBy { "${it.packageName}/${it.activityName}" }
                .sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.label })

            // Heuristic only: very small inventories on phones/tablets often mean visibility filtering.
            val incomplete = apps.size < 3
            DeviceAppsLoadState.Ready(apps, incomplete)
        } catch (t: Throwable) {
            DeviceAppsLoadState.Failed(t.message ?: "query failed")
        }
    }

    fun launch(app: DeviceApp): Boolean {
        if (!app.enabled) return false
        return try {
            val intent = Intent(Intent.ACTION_MAIN)
                .addCategory(Intent.CATEGORY_LAUNCHER)
                .setComponent(app.component)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            rememberRecent(app.packageName)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun openAppInfo(packageName: String) {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.fromParts("package", packageName, null)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    fun recentPackageNames(limit: Int = 5): List<String> {
        val raw = prefs.getString(KEY_RECENTS, "") ?: ""
        return raw.split(',').map { it.trim() }.filter { it.isNotEmpty() }.take(limit)
    }

    fun clearRecents() {
        prefs.edit { remove(KEY_RECENTS) }
    }

    private fun rememberRecent(packageName: String) {
        val next = (listOf(packageName) + recentPackageNames(20))
            .distinct()
            .take(5)
        prefs.edit { putString(KEY_RECENTS, next.joinToString(",")) }
    }

    companion object {
        private const val KEY_RECENTS = "recent_packages"
    }
}
