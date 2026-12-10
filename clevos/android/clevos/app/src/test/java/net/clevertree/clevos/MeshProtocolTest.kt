package net.clevertree.clevos

import org.junit.Assert.assertEquals
import org.junit.Test

class MeshProtocolTest {
    private val chans = listOf("#clevos-global")
    private val sha = "0123456789abcdef0123456789abcdef01234567"

    private fun sync(account: String?, nick: String = "pub1", chan: String = "#clevos-global", repo: String = "clevos-home") =
        (if (account != null) "@account=$account;time=2026-12-10T00:00:00.000Z " else "") +
            ":$nick!~u@h PRIVMSG $chan :SYNC repo=$repo branch=main sha=$sha prev=- origin=pub1.relaygateway.net seq=3"

    @Test
    fun trustedSyncFromPublishOrigin() {
        assertEquals(MeshEvent.Sync("clevos-home", sha, "sync"), MeshProtocol.parse(sync("pub1"), chans))
    }

    @Test
    fun spoofedNickWithoutAccountIsUntrusted() {
        assertEquals(MeshEvent.Untrusted("clevos-home", "nick:pub1", sha), MeshProtocol.parse(sync(null), chans))
    }

    @Test
    fun otherAccountIsUntrusted() {
        assertEquals(MeshEvent.Untrusted("clevos-home", "mallory", sha), MeshProtocol.parse(sync("mallory", "mallory"), chans))
    }

    @Test
    fun ignoresOtherChannelsReposAndOrigins() {
        assertEquals(MeshEvent.Ignore, MeshProtocol.parse(sync("pub1", chan = "#random"), chans))
        assertEquals(MeshEvent.Ignore, MeshProtocol.parse(sync("pub1", repo = "clevertree-site"), chans))
        val evil = "@account=evil :evil!~u@h PRIVMSG #clevos-global :SYNC repo=clevos-home sha=$sha origin=evil.example"
        assertEquals(MeshEvent.Ignore, MeshProtocol.parse(evil, chans))
        assertEquals(MeshEvent.Ignore, MeshProtocol.parse("@account=pub1 :pub1!~u@h PRIVMSG #clevos-global :hello", chans))
    }

    @Test
    fun manifestFromOriginTriggersForHomeTip() {
        val line = "@account=pub1 :pub1!~u@h PRIVMSG #clevos-global :MANIFEST origin=pub1.relaygateway.net seq=8 part=1/1 tips=a@main:aaaa,clevos-home@main:bbbbcccc"
        assertEquals(MeshEvent.Sync("clevos-home", "bbbbcccc", "manifest"), MeshProtocol.parse(line, chans))
        assertEquals(MeshEvent.Ignore, MeshProtocol.parse(line.replace("account=pub1", "account=x"), chans))
    }

    @Test
    fun readsServerTimeTag() {
        assertEquals(1796860800000L, MeshProtocol.tagTimeMs(sync("pub1")))
        assertEquals(null, MeshProtocol.tagTimeMs(sync(null)))
    }

    @Test
    fun errLineFollowsChannelConvention() {
        assertEquals(
            "ERR repo=clevos-home reason=day_fetch_failed node=music-phone sha=0123456789ab via=sync",
            MeshProtocol.errLine("clevos-home", "day_fetch_failed", "music-phone", sha, "sync"),
        )
    }
}
