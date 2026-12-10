package net.clevertree.clevos

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast

/**
 * Native components (clevertree-components) are separate APKs. ClevOS opens them with the
 * `clevertree://component/<id>` deep link, falling back to an explicit intent to the component APK.
 */
object ComponentLaunch {
    const val SCHEME = "clevertree"
    const val COMPONENTS_PACKAGE = "chat.clevertree.components"
    const val MUSIC_HREF = "clevertree://component/ct-music"
    private const val MUSIC_ACTIVITY = "chat.clevertree.components.music.MusicActivity"

    fun isComponentHref(path: String): Boolean = path.startsWith("$SCHEME://component/")

    fun isInstalled(context: Context): Boolean = try {
        context.packageManager.getPackageInfo(COMPONENTS_PACKAGE, 0)
        true
    } catch (_: Exception) {
        false
    }

    fun open(context: Context, href: String) {
        val view = Intent(Intent.ACTION_VIEW, Uri.parse(href)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(view)
            return
        } catch (_: ActivityNotFoundException) {
        }
        try {
            context.startActivity(
                Intent(view).setComponent(ComponentName(COMPONENTS_PACKAGE, MUSIC_ACTIVITY)),
            )
        } catch (_: Exception) {
            Toast.makeText(context, "Clevertree components are not installed", Toast.LENGTH_LONG).show()
        }
    }
}
