package net.clevertree.clevos

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.Settings
import android.view.accessibility.AccessibilityManager

/**
 * Honest QuizGate coexistence signals for gate goal 7 / Q1–Q9.
 *
 * clevos does **not** implement a second lock system. Hard lock enforcement stays
 * with QuizGate Accessibility. This helper only reports what we can observe and
 * refuses to treat "installed" as "bound".
 */
enum class QuizGateA11yState {
    /** Package missing — coexistence N/A on this device. */
    NOT_INSTALLED,
    /** Accessibility service component listed in enabled_accessibility_services. */
    BOUND,
    /** Package present but service not in enabled list. */
    ACCESSIBILITY_OFF,
    /** Installed and Accessibility master switch on, but QuizGate not listed (bind gap). */
    BIND_FAILED,
    /** Cannot read secure settings / manager — do not invent bound. */
    UNKNOWN
}

data class QuizGateSnapshot(
    val a11y: QuizGateA11yState,
    val hardLockLikely: Boolean,
    val parentLabel: String,
    val parentDetail: String?,
    val smokeChecklist: String = "install → ensure_a11y → open Hard quiz → unlock → drawer → launch app"
)

object QuizGateStatus {
    const val PACKAGE = "net.clevertree.quizgate"
    const val SERVICE =
        "net.clevertree.quizgate/net.clevertree.quizgate.QuizGateAccessibilityService"
    const val SERVICE_SHORT = "net.clevertree.quizgate/.QuizGateAccessibilityService"

    fun snapshot(context: Context): QuizGateSnapshot {
        if (!isInstalled(context)) {
            return QuizGateSnapshot(
                a11y = QuizGateA11yState.NOT_INSTALLED,
                hardLockLikely = false,
                parentLabel = "QuizGate not installed on this device.",
                parentDetail = null
            )
        }

        val enabledList = try {
            Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            )
        } catch (_: SecurityException) {
            null
        } catch (_: Exception) {
            null
        }

        val am = context.getSystemService(AccessibilityManager::class.java)
        val masterOn = am?.isEnabled == true

        val listed = enabledList != null && (
            enabledList.contains(PACKAGE) ||
                enabledList.contains("QuizGateAccessibilityService")
            )

        val a11y = when {
            enabledList == null -> QuizGateA11yState.UNKNOWN
            listed -> QuizGateA11yState.BOUND
            !masterOn -> QuizGateA11yState.ACCESSIBILITY_OFF
            else -> QuizGateA11yState.BIND_FAILED
        }

        val hardLockLikely = detectHardLockLikely(context)

        val (label, detail) = when (a11y) {
            QuizGateA11yState.BOUND ->
                if (hardLockLikely) {
                    "QuizGate hard quiz in progress" to
                        "clevos will not use drawer, Settings, or Recovery to bypass Hard lock."
                } else {
                    "QuizGate Accessibility is on." to
                        "Hard lock can arm. Do not Force-stop QuizGate (Samsung One UI can clear Accessibility)."
                }
            QuizGateA11yState.ACCESSIBILITY_OFF ->
                "QuizGate Accessibility is off." to
                    "Turn Accessibility back on for QuizGate in Android Settings. Do not use Force stop."
            QuizGateA11yState.BIND_FAILED ->
                "QuizGate protection could not start." to
                    "Accessibility is on, but QuizGate is not in the enabled services list."
            QuizGateA11yState.UNKNOWN ->
                "QuizGate protection status unavailable." to
                    "clevos cannot confirm bind from installed/enabled alone."
            QuizGateA11yState.NOT_INSTALLED ->
                "QuizGate not installed on this device." to null
        }

        return QuizGateSnapshot(
            a11y = a11y,
            hardLockLikely = hardLockLikely,
            parentLabel = label,
            parentDetail = detail
        )
    }

    /**
     * Best-effort: QuizGate quiz / confine activities in the foreground.
     * Prefer false negatives over claiming Hard lock when unsure.
     */
    fun detectHardLockLikely(context: Context): Boolean {
        return try {
            val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            @Suppress("DEPRECATION")
            val tasks = am.getRunningTasks(8)
            tasks.any { task ->
                val pkg = task.topActivity?.packageName
                val cls = task.topActivity?.className.orEmpty()
                pkg == PACKAGE && (
                    cls.contains("Quiz", ignoreCase = true) ||
                        cls.contains("Lock", ignoreCase = true) ||
                        cls.contains("Confine", ignoreCase = true)
                    )
            }
        } catch (_: Exception) {
            false
        }
    }

    fun isInstalled(context: Context): Boolean {
        return try {
            context.packageManager.getApplicationInfo(PACKAGE, 0)
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }
    }

    fun openQuizGateSetup(context: Context) {
        val launch = context.packageManager.getLaunchIntentForPackage(PACKAGE)
        if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(launch)
            return
        }
        HomeRoleHelper.openAndroidSettings(context)
    }

    /** Chrome may open drawer/Settings/Recovery only when Hard lock is not likely active. */
    fun allowsShellChrome(snapshot: QuizGateSnapshot): Boolean = !snapshot.hardLockLikely
}
