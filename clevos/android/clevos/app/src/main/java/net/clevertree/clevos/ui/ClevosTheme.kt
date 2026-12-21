package net.clevertree.clevos.ui

import android.provider.Settings
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import net.clevertree.clevos.ExternalOpen

private val Slate = Color(0xFF0F172A)
private val SlateLight = Color(0xFFF1F5F9)
private val Sky = Color(0xFF38BDF8)
private val SkyDeep = Color(0xFF0369A1)
private val Panel = Color(0xFF1E293B)
private val PanelLight = Color(0xFFE2E8F0)

private val DarkColors = darkColorScheme(
    primary = Sky,
    onPrimary = Slate,
    secondary = Sky,
    background = Slate,
    onBackground = Color(0xFFE2E8F0),
    surface = Panel,
    onSurface = Color(0xFFE2E8F0),
    surfaceVariant = Color(0xFF334155),
    onSurfaceVariant = Color(0xFFCBD5E1),
    error = Color(0xFFF87171)
)

private val LightColors = lightColorScheme(
    primary = SkyDeep,
    onPrimary = Color.White,
    secondary = SkyDeep,
    background = Color(0xFF0B1220), // keep shell chrome dark over tip host
    onBackground = Color(0xFFE2E8F0),
    surface = Panel,
    onSurface = Color(0xFFE2E8F0),
    surfaceVariant = Color(0xFF334155),
    onSurfaceVariant = Color(0xFFCBD5E1),
    error = Color(0xFFDC2626)
)

/**
 * Dark by default on television; the OS theme is always respected when the OS has one. Android
 * reports light both for "user chose Light" and "never chosen", so on a TV only an explicit OS night
 * mode (Settings.Secure ui_night_mode) can make this light. Same rule as ct-design's CtSystemTheme.
 */
fun systemDark(television: Boolean, osThemeSet: Boolean, configDark: Boolean): Boolean =
    configDark || (television && !osThemeSet)

@Composable
fun isSystemDark(): Boolean {
    LocalConfiguration.current // re-read when the OS theme changes
    val context = LocalContext.current
    val set = try {
        Settings.Secure.getInt(context.contentResolver, "ui_night_mode", -1) >= 0
    } catch (_: Exception) {
        false
    }
    return systemDark(ExternalOpen.isTelevision(context), set, isSystemInDarkTheme())
}

@Composable
fun ClevosTheme(content: @Composable () -> Unit) {
    val dark = isSystemDark()
    MaterialTheme(
        colorScheme = if (dark) DarkColors else LightColors,
        content = content
    )
}

object ClevosColors {
    val slate = Color(0xFF0F172A)
    val sky = Color(0xFF38BDF8)
    val panel = Color(0xCC0F172A)
}
