package net.clevertree.clevos

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import org.json.JSONArray
import java.util.Calendar

/**
 * One AlarmManager clock for ct-schedule. The receiver only brings the shell
 * forward with the fire id. It does not open YouTube.
 */
object ScheduleClock {
    @Volatile
    var pendingId: String = ""

    private const val PREFS = "clevos_schedule"

    fun restore(context: Context) {
        val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString("entries", null) ?: return
        register(context, saved, prompt = false)
    }

    fun register(context: Context, entriesJson: String, prompt: Boolean = true) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString("entries", entriesJson)
            .apply()
        val alarm = context.getSystemService(AlarmManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 31 && !alarm.canScheduleExactAlarms()) {
            val asked = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            if (prompt && !asked.getBoolean("asked_exact", false)) {
                asked.edit().putBoolean("asked_exact", true).apply()
                val settings = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                    data = Uri.parse("package:" + context.packageName)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(settings)
            }
            return
        }
        val entries = JSONArray(entriesJson)
        var nextAt = Long.MAX_VALUE
        var nextId = ""
        val now = System.currentTimeMillis()
        for (i in 0 until entries.length()) {
            val obj = entries.optJSONObject(i) ?: continue
            val id = obj.optString("id")
            val at = obj.optString("at")
            val whenMs = nextDaily(at, now) ?: continue
            if (id.isNotEmpty() && whenMs < nextAt) {
                nextAt = whenMs
                nextId = id
            }
        }
        if (nextId.isEmpty()) return
        val intent = Intent(context, ScheduleFireReceiver::class.java).apply {
            putExtra("id", nextId)
        }
        val pending = PendingIntent.getBroadcast(
            context,
            4401,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val show = PendingIntent.getActivity(
            context,
            4402,
            Intent(context, StandaloneActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val info = AlarmManager.AlarmClockInfo(nextAt, show)
        alarm.setAlarmClock(info, pending)
    }

    private fun nextDaily(at: String, now: Long): Long? {
        val parts = at.split(":")
        if (parts.size != 2) return null
        val hour = parts[0].toIntOrNull() ?: return null
        val minute = parts[1].toIntOrNull() ?: return null
        val cal = Calendar.getInstance()
        cal.set(Calendar.SECOND, 0)
        cal.set(Calendar.MILLISECOND, 0)
        cal.set(Calendar.HOUR_OF_DAY, hour)
        cal.set(Calendar.MINUTE, minute)
        if (cal.timeInMillis <= now) cal.add(Calendar.DAY_OF_YEAR, 1)
        return cal.timeInMillis
    }
}

class ScheduleFireReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            ScheduleClock.restore(context)
            return
        }
        val id = intent.getStringExtra("id").orEmpty()
        if (id.isEmpty()) return
        ScheduleClock.pendingId = id
        val launch = Intent(context, StandaloneActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            data = Uri.parse("clevos://schedule/fire?id=" + Uri.encode(id))
        }
        context.startActivity(launch)
        ScheduleClock.restore(context)
    }
}
