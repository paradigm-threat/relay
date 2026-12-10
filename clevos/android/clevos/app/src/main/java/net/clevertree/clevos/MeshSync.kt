package net.clevertree.clevos

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.SocketTimeoutException
import java.util.concurrent.Executors
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import kotlin.random.Random

/** What a tip_sync channel line means for this node. */
sealed interface MeshEvent {
    data class Sync(val repo: String, val sha: String, val via: String) : MeshEvent
    data class Untrusted(val repo: String, val who: String, val sha: String) : MeshEvent
    data object Ignore : MeshEvent
}

/**
 * Line filter for the tip_sync bus (port of scripts/nobiserv-hub/sync_fetch.py handle_line).
 * SYNC / MANIFEST are acted on only when the server-stamped `account` tag is the publish origin.
 */
object MeshProtocol {
    val HOME_REPOS = setOf("clevos-home", "home", "clevos-user-home")
    private val kvRe = Regex("""(\w+)=(\S+)""")

    fun parseKv(text: String): Map<String, String> =
        kvRe.findAll(text).associate { it.groupValues[1] to it.groupValues[2] }

    fun parse(rawLine: String, channels: Collection<String>, origin: String = "pub1"): MeshEvent {
        var line = rawLine
        var account: String? = null
        if (line.startsWith("@")) {
            val sp = line.indexOf(' ')
            if (sp < 0) return MeshEvent.Ignore
            for (tag in line.substring(1, sp).split(';')) {
                if (tag.startsWith("account=")) account = tag.substringAfter('=')
            }
            line = line.substring(sp + 1)
        }
        val idx = line.indexOf(" PRIVMSG ")
        if (idx < 0) return MeshEvent.Ignore
        val prefix = line.substring(0, idx)
        val rest = line.substring(idx + 9)
        val colon = rest.indexOf(" :")
        if (colon < 0) return MeshEvent.Ignore
        val dest = rest.substring(0, colon).trim()
        if (channels.none { it.equals(dest, ignoreCase = true) }) return MeshEvent.Ignore
        val text = rest.substring(colon + 2).trim()
        val nick = if (prefix.startsWith(":")) prefix.substring(1).substringBefore('!') else ""
        val who = account ?: ""
        return when {
            text.startsWith("SYNC ") -> {
                val kv = parseKv(text)
                val claimed = kv["origin"].orEmpty().substringBefore('.')
                if (claimed != origin) return MeshEvent.Ignore
                val repo = kv["repo"].orEmpty()
                if (who.substringBefore('.') != origin) {
                    return MeshEvent.Untrusted(repo, who.ifEmpty { "nick:$nick" }, kv["sha"].orEmpty())
                }
                if (repo !in HOME_REPOS) MeshEvent.Ignore else MeshEvent.Sync(repo, kv["sha"].orEmpty(), "sync")
            }
            text.startsWith("MANIFEST ") -> {
                val kv = parseKv(text)
                if (kv["origin"].orEmpty().substringBefore('.') != origin) return MeshEvent.Ignore
                if (who.substringBefore('.') != origin) return MeshEvent.Ignore
                for (tip in kv["tips"].orEmpty().split(',')) {
                    val name = tip.substringBefore('@')
                    val sha = tip.substringAfter(':', "")
                    if (name in HOME_REPOS && sha.isNotEmpty()) return MeshEvent.Sync(name, sha, "manifest")
                }
                MeshEvent.Ignore
            }
            else -> MeshEvent.Ignore
        }
    }

    /** Server-time tag in ms, or null. Join replays history with past timestamps. */
    fun tagTimeMs(line: String): Long? {
        if (!line.startsWith("@")) return null
        val tags = line.substring(1, line.indexOf(' ').takeIf { it > 0 } ?: return null)
        val t = tags.split(';').firstOrNull { it.startsWith("time=") }?.substringAfter('=') ?: return null
        return try {
            java.time.Instant.parse(t).toEpochMilli()
        } catch (_: Exception) {
            null
        }
    }

    /** IRC-safe single token (no spaces), same as sync_fetch.token. */
    fun token(s: String, n: Int = 80): String {
        val t = s.trim().replace(Regex("\\s+"), "_").replace(Regex("[^\\w.\\-:/@+]"), "")
        return t.ifEmpty { "-" }.take(n)
    }

    fun errLine(repo: String, reason: String, node: String, sha: String = "", via: String = ""): String {
        val parts = mutableListOf("ERR", "repo=" + token(repo.ifEmpty { "-" }, 40), "reason=" + token(reason, 100), "node=" + token(node, 40))
        if (sha.isNotEmpty()) parts.add("sha=" + token(sha.take(12), 12))
        if (via.isNotEmpty()) parts.add("via=" + token(via, 20))
        return parts.joinToString(" ")
    }
}

/**
 * Foreground listener on the hub Ergo's tip_sync channel. A trusted SYNC / MANIFEST for the home tip
 * fetches day.md + automation.json over HTTPS (no git) and runs ScheduleReconciler.
 */
class MeshSyncService : Service() {
    @Volatile private var running = false
    @Volatile private var socket: java.net.Socket? = null
    @Volatile private var reconnectRequested = false
    private var thread: Thread? = null
    private val worker = Executors.newSingleThreadExecutor()
    private var lastSha = ""

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForegroundCompat()
        if (intent?.action == ACTION_RECONNECT) {
            // Prefs changed: drop the session; the loop reloads config and reconnects.
            reconnectRequested = true
            try {
                socket?.close()
            } catch (_: Exception) {
            }
        }
        if (!running) {
            running = true
            thread = Thread({ loop() }, "clevos-mesh-sync").also { it.start() }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        try {
            socket?.close()
        } catch (_: Exception) {
        }
        thread?.interrupt()
        worker.shutdownNow()
        super.onDestroy()
    }

    private fun startForegroundCompat() {
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            nm?.createNotificationChannel(
                NotificationChannel(CHANNEL, "Fleet schedule sync", NotificationManager.IMPORTANCE_MIN),
            )
        }
        val notification = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this))
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("ClevOS fleet sync")
            .setContentText("Listening for schedule changes")
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private data class Config(val host: String, val port: Int, val channels: List<String>, val listed: Boolean)

    private fun loadConfig(server: String): Config {
        val base = BuildConfig.CLEVOS_BASE_URL.trimEnd('/')
        var host = "pub1.relaygateway.net"
        var port = 6697
        var listed = false
        ScheduleReconciler.Http.get("$base/hooks/client/fleet/servers.json")?.let { resp ->
            try {
                val obj = JSONObject(resp.body)
                val servers = obj.optJSONArray("servers")
                val hub = obj.optString("hub").ifEmpty { "pub1" }
                for (i in 0 until (servers?.length() ?: 0)) {
                    val s = servers!!.optJSONObject(i) ?: continue
                    if (s.optString("id") == server) listed = true
                    if (s.optString("id") == hub && s.optString("ergo").isNotEmpty()) {
                        host = s.optString("ergo").substringBefore(':')
                        port = s.optString("ergo").substringAfter(':', "6697").toIntOrNull() ?: 6697
                    }
                }
            } catch (_: Exception) {
            }
        }
        val channels = mutableListOf<String>()
        ScheduleReconciler.Http.get("$base/hooks/client/fleet/channels.json")?.let { resp ->
            try {
                val arr = JSONObject(resp.body).optJSONArray("channels")
                for (i in 0 until (arr?.length() ?: 0)) {
                    val c = arr!!.optJSONObject(i) ?: continue
                    if (c.optBoolean("tip_sync")) channels.add(c.optString("name"))
                }
            } catch (_: Exception) {
            }
        }
        if (channels.isEmpty()) channels.add("#clevos-global")
        return Config(host, port, channels, listed)
    }

    private fun loop() {
        var backoff = 5_000L
        while (running) {
            val server = FleetPrefs.serverId(this)
            val cfg = loadConfig(server)
            reconcile("", "start", null, cfg.channels)
            if (!cfg.listed) {
                Log.i(TAG, "server $server not in servers.json; IRC idle")
                sleep(30 * 60_000L)
                continue
            }
            try {
                session(server, cfg)
                backoff = 5_000L
            } catch (e: Exception) {
                Log.w(TAG, "irc session ended: ${e.message}")
            }
            if (!running) break
            if (reconnectRequested) {
                reconnectRequested = false
                backoff = 5_000L
                continue
            }
            sleep(backoff)
            backoff = (backoff * 2).coerceAtMost(5 * 60_000L)
        }
    }

    private fun session(server: String, cfg: Config) {
        val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
        val raw = java.net.Socket()
        raw.connect(InetSocketAddress(cfg.host, cfg.port), 20_000)
        val sock = factory.createSocket(raw, cfg.host, cfg.port, true) as SSLSocket
        sock.startHandshake()
        if (!HttpsURLConnection.getDefaultHostnameVerifier().verify(cfg.host, sock.session)) {
            sock.close()
            throw IllegalStateException("tls hostname mismatch ${cfg.host}")
        }
        sock.soTimeout = 90_000
        socket = sock
        sock.use { s ->
            val out = s.getOutputStream()
            val reader = BufferedReader(InputStreamReader(s.getInputStream(), Charsets.UTF_8))
            var nick = ("cv-" + server).take(28)
            // Replayed history is covered by the reconnect resync below.
            val sessionStart = System.currentTimeMillis() - 5_000
            send(out, "CAP REQ :message-tags account-tag server-time")
            send(out, "CAP END")
            send(out, "NICK $nick")
            send(out, "USER clevos 0 * :ClevOS schedule sync $server")
            Log.i(TAG, "irc connect ${cfg.host}:${cfg.port} node=$server chans=${cfg.channels}")
            while (running) {
                val line = try {
                    reader.readLine() ?: break
                } catch (_: SocketTimeoutException) {
                    send(out, "PING :keepalive")
                    continue
                }
                when {
                    line.startsWith("PING") -> send(out, "PONG" + line.substring(4))
                    line.contains(" 433 ") -> {
                        nick = ("cv-" + server).take(24) + Random.nextInt(1000, 9999)
                        send(out, "NICK $nick")
                    }
                    line.contains(" 001 ") -> {
                        cfg.channels.forEach { send(out, "JOIN $it") }
                        Log.i(TAG, "irc joined ${cfg.channels} as $nick")
                        // Anti-entropy for SYNCs missed while disconnected.
                        reconcile("", "reconnect", out, cfg.channels)
                    }
                    (MeshProtocol.tagTimeMs(line) ?: Long.MAX_VALUE) < sessionStart -> Unit
                    else -> when (val ev = MeshProtocol.parse(line, cfg.channels)) {
                        is MeshEvent.Sync -> {
                            if (ev.via == "manifest" && ev.sha == lastSha) continue
                            lastSha = ev.sha
                            Log.i(TAG, "SYNC repo=${ev.repo} sha=${ev.sha.take(12)} via=${ev.via}")
                            reconcile(ev.sha, ev.via, out, cfg.channels)
                        }
                        is MeshEvent.Untrusted -> {
                            Log.w(TAG, "untrusted SYNC from ${ev.who}")
                            postErr(out, cfg.channels, ev.repo, "untrusted_origin:" + MeshProtocol.token(ev.who, 40), ev.sha, "sync")
                        }
                        MeshEvent.Ignore -> Unit
                    }
                }
            }
        }
    }

    private fun reconcile(sha: String, via: String, out: OutputStream?, channels: List<String>) {
        worker.execute {
            val decision = ScheduleReconciler.syncNow(applicationContext, sha)
            if (via == "start" || via == "reconnect" || decision is ReconcileDecision.Apply) {
                ScheduleClock.catchUp(applicationContext)
            }
            if (decision is ReconcileDecision.KeepLastGood && out != null) {
                postErr(out, channels, "clevos-home", decision.reason, sha, via)
            }
        }
    }

    private fun postErr(out: OutputStream, channels: List<String>, repo: String, reason: String, sha: String, via: String) {
        val text = MeshProtocol.errLine(repo, reason, FleetPrefs.serverId(this), sha, via)
        try {
            channels.forEach { send(out, "PRIVMSG $it :$text") }
        } catch (_: Exception) {
        }
    }

    @Synchronized
    private fun send(out: OutputStream, line: String) {
        out.write((line + "\r\n").toByteArray(Charsets.UTF_8))
        out.flush()
    }

    private fun sleep(ms: Long) {
        try {
            Thread.sleep(ms)
        } catch (_: InterruptedException) {
        }
    }

    companion object {
        private const val TAG = "ClevosSync"
        private const val CHANNEL = "clevos_sync"
        private const val NOTIFICATION_ID = 4410

        private const val ACTION_RECONNECT = "net.clevertree.clevos.MESH_RECONNECT"

        /** Re-read fleet prefs and config, then resync. */
        fun reconnect(context: Context) = start(context, ACTION_RECONNECT)

        fun start(context: Context, action: String? = null) {
            val intent = Intent(context, MeshSyncService::class.java).setAction(action)
            try {
                if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
            } catch (e: Exception) {
                Log.w(TAG, "start refused: ${e.message}")
            }
        }
    }
}
