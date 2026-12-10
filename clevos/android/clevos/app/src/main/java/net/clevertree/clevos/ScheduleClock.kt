package net.clevertree.clevos

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import org.json.JSONArray
import java.util.Calendar

/**
 * The one AlarmManager clock for ct-schedule (setAlarmClock + boot re-arm). Each fire hands the
 * picked native playlist to the music component; it does not open YouTube.
 */
object ScheduleClock {
    @Volatile
    var pendingId: String = ""

    private const val TAG = "ClevosClock"
    private const val PREFS = "clevos_schedule"
    private const val REQ_FIRE = 4401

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
            Log.w(TAG, "exact alarm access missing; not registered")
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
        val show = PendingIntent.getActivity(
            context,
            4402,
            Intent(context, StandaloneActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        alarm.setAlarmClock(AlarmManager.AlarmClockInfo(nextAt, show), firePending(context, nextId))
        Log.i(TAG, "registered next=$nextId at=$nextAt entries=${entries.length()}")
    }

    /** Strip: cancel the alarm and forget the entry list (reboot must not re-arm it). */
    fun cancel(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove("entries").apply()
        context.getSystemService(AlarmManager::class.java)?.cancel(firePending(context, ""))
        Log.i(TAG, "cancelled")
    }

    fun hasEntries(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("entries", null) != null

    /** Play [block] now and remember it as the slot for [edgeMs]. */
    fun play(context: Context, block: DayBlock, edgeMs: Long) {
        val picked = block.pickNative()
        if (picked == null) {
            Log.w(TAG, "no native playlist in ${block.id}")
            return
        }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putLong("last_edge", edgeMs)
            .putString("last_src", picked.src)
            .putString("last_title", picked.title)
            .apply()
        Log.i(TAG, "fire ${block.id} -> ${picked.title} ${picked.src}")
        ComponentLaunch.play(context, picked.src, picked.title)
    }

    /**
     * Catch-up on boot / app start: play the slot whose edge is the most recent before now,
     * unless that edge already played.
     */
    fun catchUp(context: Context, now: Long = System.currentTimeMillis()) {
        if (!hasEntries(context)) return
        val (block, edge) = DaySchedule.currentBlock(DaySchedule.load(context), now) ?: return
        val last = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong("last_edge", 0L)
        if (last == edge) return
        Log.i(TAG, "catch-up ${block.id}")
        play(context, block, edge)
    }

    /** Native playlist for the slot live now: the one already played for this edge, else a fresh pick. */
    fun currentSlot(context: Context, now: Long = System.currentTimeMillis()): DayPlaylist? {
        if (!hasEntries(context)) return null
        val (block, edge) = DaySchedule.currentBlock(DaySchedule.load(context), now) ?: return null
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val lastSrc = prefs.getString("last_src", "").orEmpty()
        if (prefs.getLong("last_edge", 0L) == edge && lastSrc.isNotEmpty()) {
            return DayPlaylist(prefs.getString("last_title", "").orEmpty(), lastSrc)
        }
        val picked = block.pickNative() ?: return null
        prefs.edit()
            .putLong("last_edge", edge)
            .putString("last_src", picked.src)
            .putString("last_title", picked.title)
            .apply()
        return picked
    }

    private fun firePending(context: Context, id: String): PendingIntent =
        PendingIntent.getBroadcast(
            context,
            REQ_FIRE,
            Intent(context, ScheduleFireReceiver::class.java).putExtra("id", id),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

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
        val action = intent.action
        if (action == Intent.ACTION_BOOT_COMPLETED || action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            ScheduleClock.restore(context)
            ScheduleClock.catchUp(context)
            MeshSyncService.start(context)
            return
        }
        val id = intent.getStringExtra("id").orEmpty()
        if (id.isEmpty()) return
        ScheduleClock.pendingId = id
        val now = System.currentTimeMillis()
        val block = DaySchedule.load(context).firstOrNull { it.id == id }
        if (block != null) {
            ScheduleClock.play(context, block, DaySchedule.lastEdge(block.at, now + 60_000) ?: now)
        }
        ScheduleClock.restore(context)
    }
}
