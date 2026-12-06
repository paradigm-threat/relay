package net.clevertree.clevos.ui

/**
 * First-class tip apps on the native home (paths relative to CLEVOS_BASE_URL).
 * Design SoT: ux-kit surfaces — recognition, not a redesign.
 */
data class TipApp(
    val id: String,
    val label: String,
    val path: String,
    val hotseat: Boolean = false,
)

object TipCatalog {
    val all: List<TipApp> = listOf(
        TipApp("console", "Console", "/console/", hotseat = true),
        TipApp("chat", "Chat", "/si-chat/", hotseat = true),
        TipApp("finder", "Finder", "/finder/", hotseat = true),
        TipApp("notepad", "Notepad", "/notepad/"),
        TipApp("movies", "Movies", "/movies/"),
        TipApp("desktop", "Desktop", "/", hotseat = false),
    )

    val hotseat: List<TipApp> = all.filter { it.hotseat } +
        TipApp("all-apps", "All apps", "__drawer__", hotseat = true)

    val workspace: List<TipApp> = all
}
