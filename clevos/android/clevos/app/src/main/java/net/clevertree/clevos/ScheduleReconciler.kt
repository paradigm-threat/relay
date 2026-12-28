package net.clevertree.clevos

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Desired schedule for this server, as last applied. */
data class AppliedPlan(
    val server: String,
    val mode: String,
    val path: String,
    val fingerprint: String,
    val dayText: String,
    val sha: String = "",
) {
    fun toJson(withDay: Boolean): JSONObject {
        val obj = JSONObject()
            .put("server", server)
            .put("mode", mode)
            .put("schedule_path", path)
            .put("fingerprint", fingerprint)
        if (sha.isNotEmpty()) obj.put("sha", sha)
        if (withDay) obj.put("day_text", dayText)
        val blocks = JSONArray()
        for (b in DaySchedule.parse(dayText)) {
            val pls = JSONArray()
            b.playlists.forEach { pls.put(JSONObject().put("title", it.title).put("src", it.src)) }
            blocks.put(JSONObject().put("at", b.at).put("pick", b.pick).put("playlists", pls))
        }
        return obj.put("blocks", blocks)
    }

    companion object {
        fun fromJson(obj: JSONObject): AppliedPlan = AppliedPlan(
            server = obj.optString("server"),
            mode = obj.optString("mode"),
            path = obj.optString("schedule_path"),
            fingerprint = obj.optString("fingerprint"),
            dayText = obj.optString("day_text"),
            sha = obj.optString("sha"),
        )
    }
}

sealed interface ReconcileDecision {
    data class Apply(val plan: AppliedPlan) : ReconcileDecision
    data class Unchanged(val fingerprint: String) : ReconcileDecision
    data class Strip(val reason: String) : ReconcileDecision
    /** Fetch or parse failed: never strip, keep whatever was applied. */
    data class KeepLastGood(val reason: String) : ReconcileDecision
}

/**
 * Terraform-style reconcile of fleet automation.json + day.md for this server id
 * (port of scripts/nobiserv-hub/schedule_apply.py). ScheduleClock stays the only registrar.
 */
object ScheduleReconciler {
    private const val TAG = "ClevosSync"
    const val AUTOMATION_PATH = "hooks/client/fleet/automation.json"
    const val DEFAULT_DAY_PATH = "hooks/client/schedules/day.md"

    /** Pure decision. [fetchDay] returns null on any fetch failure. */
    fun decide(
        serverId: String,
        automationText: String?,
        fetchDay: (String) -> String?,
        previousFingerprint: String?,
        sha: String = "",
    ): ReconcileDecision {
        if (automationText == null) return ReconcileDecision.KeepLastGood("automation_fetch_failed")
        val automation = try {
            JSONObject(automationText)
        } catch (_: Exception) {
            return ReconcileDecision.KeepLastGood("automation_json")
        }
        val day = automation.optJSONObject("schedules")?.optJSONObject("day")
            ?: return ReconcileDecision.Strip("no_day_schedule")
        val defaultPath = day.optString("path").ifEmpty { DEFAULT_DAY_PATH }
        var mode: String? = null
        var path = defaultPath
        val rows = day.optJSONArray("assignments") ?: JSONArray()
        for (i in 0 until rows.length()) {
            val row = rows.optJSONObject(i) ?: continue
            if (FleetPrefs.slug(row.optString("server")) == serverId) {
                mode = row.optString("mode").ifEmpty { "local" }.lowercase()
                path = row.optString("path").ifEmpty { defaultPath }
                break
            }
        }
        if (mode == null) return ReconcileDecision.Strip("unassigned")
        if (mode != "local") return ReconcileDecision.Strip("mode_$mode")
        val dayText = fetchDay(path) ?: return ReconcileDecision.KeepLastGood("day_fetch_failed")
        val fp = fingerprint(listOf(serverId, mode, path, dayText, canonical(automation)))
        if (fp == previousFingerprint) return ReconcileDecision.Unchanged(fp)
        return ReconcileDecision.Apply(AppliedPlan(serverId, mode, path, fp, dayText, sha))
    }

    fun fingerprint(parts: List<String>): String {
        val md = MessageDigest.getInstance("SHA-256")
        for (p in parts) {
            md.update(p.toByteArray(Charsets.UTF_8))
            md.update(0)
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    /** Key-sorted JSON so reformatting the file on the server does not change intent. */
    fun canonical(value: Any?): String = when (value) {
        is JSONObject -> value.keys().asSequence().sorted()
            .joinToString(",", "{", "}") { JSONObject.quote(it) + ":" + canonical(value.opt(it)) }
        is JSONArray -> (0 until value.length()).joinToString(",", "[", "]") { canonical(value.opt(it)) }
        is String -> JSONObject.quote(value)
        null, JSONObject.NULL -> "null"
        else -> value.toString()
    }

    fun store(context: Context) = Store(File(context.filesDir, "schedule"), context)

    /** Fetch tip files over HTTPS, decide, apply. Safe to call from any background thread. */
    @Synchronized
    fun syncNow(context: Context, expectSha: String = ""): ReconcileDecision {
        val base = BuildConfig.CLEVOS_BASE_URL.trimEnd('/')
        val server = FleetPrefs.serverId(context)
        val store = store(context)
        val auto = Http.get("$base/$AUTOMATION_PATH")
        var sha = auto?.sha.orEmpty()
        val decision = if (auto != null && expectSha.isNotEmpty() && sha.isNotEmpty() &&
            !sha.startsWith(expectSha.take(12)) && !expectSha.startsWith(sha.take(12))
        ) {
            ReconcileDecision.KeepLastGood("tip_mismatch")
        } else {
            decide(server, auto?.body, { path ->
                val day = Http.get("$base/${path.trimStart('/')}")
                if (day != null && sha.isEmpty()) sha = day.sha
                day?.body
            }, store.readStamp()?.fingerprint, sha.ifEmpty { expectSha })
        }
        apply(context, decision)
        return decision
    }

    fun apply(context: Context, decision: ReconcileDecision) {
        val store = store(context)
        when (decision) {
            is ReconcileDecision.Apply -> {
                store.write(decision.plan)
                DaySchedule.register(context, DaySchedule.parse(decision.plan.dayText))
                Log.i(TAG, "applied fingerprint=${decision.plan.fingerprint.take(12)} server=${decision.plan.server}")
            }
            is ReconcileDecision.Unchanged ->
                Log.i(TAG, "unchanged fingerprint=${decision.fingerprint.take(12)}")
            is ReconcileDecision.Strip -> {
                val had = store.readStamp() != null
                store.strip()
                ScheduleClock.cancel(context)
                Log.i(TAG, "stripped reason=${decision.reason} had_plan=$had")
            }
            is ReconcileDecision.KeepLastGood ->
                Log.w(TAG, "kept last-good reason=${decision.reason}")
        }
        store.writeStatus(decision)
    }

    class Store(private val dir: File, private val context: Context) {
        private val stamp = File(dir, "schedule_applied.json")
        private val plan = File(dir, "active_plan.json")
        private val status = File(dir, "last_sync.json")
        private val prefs = context.getSharedPreferences("clevos_schedule", Context.MODE_PRIVATE)

        fun readStamp(): AppliedPlan? = read(stamp)
        fun readPlan(): AppliedPlan? = read(plan)
        fun everApplied(): Boolean = prefs.getBoolean("ever_applied", false)

        fun write(p: AppliedPlan) {
            dir.mkdirs()
            plan.writeText(p.toJson(withDay = true).toString(2))
            stamp.writeText(p.toJson(withDay = false).toString(2))
            prefs.edit().putBoolean("ever_applied", true).apply()
        }

        fun strip() {
            stamp.delete()
            plan.delete()
            prefs.edit().putBoolean("ever_applied", true).apply()
        }

        fun writeStatus(d: ReconcileDecision) {
            dir.mkdirs()
            val obj = JSONObject().put("at", System.currentTimeMillis()).put("decision", d.toString())
            status.writeText(obj.toString())
        }

        fun lastStatus(): String = try {
            JSONObject(status.readText()).optString("decision")
        } catch (_: Exception) {
            ""
        }

        private fun read(f: File): AppliedPlan? = try {
            if (f.isFile) AppliedPlan.fromJson(JSONObject(f.readText())) else null
        } catch (_: Exception) {
            null
        }
    }

    object Http {
        data class Response(val body: String, val sha: String)

        fun get(url: String): Response? = try {
            val conn = URL(url).openConnection() as HttpURLConnection
            conn.connectTimeout = 15_000
            conn.readTimeout = 15_000
            conn.useCaches = false
            conn.setRequestProperty("Cache-Control", "no-cache")
            conn.setRequestProperty("User-Agent", "clevos-android/" + BuildConfig.VERSION_NAME)
            try {
                if (conn.responseCode != 200) {
                    Log.w(TAG, "GET $url -> ${conn.responseCode}")
                    null
                } else {
                    val sha = conn.getHeaderField("x-relay-commit")
                        ?: conn.getHeaderField("x-relay-sha")
                        ?: ""
                    Response(conn.inputStream.bufferedReader().use { it.readText() }, sha)
                }
            } finally {
                conn.disconnect()
            }
        } catch (e: Exception) {
            Log.w(TAG, "GET $url failed: ${e.message}")
            null
        }
    }
}
