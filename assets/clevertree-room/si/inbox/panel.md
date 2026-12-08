# Inbox

Private admin mailbox. Channel speak is **moderated** (`+m`) — only administrators and the SI bridge can talk here; everyone else may still open the room.

**Primary surface:** open the native **Inbox** app (All apps → Inbox) — multi-origin boxes + All filter, MCP `mail_*`, IRC-gated session.

This SI panel embeds `<ct-mail>` as a room-side fallback (same MCP tools Grok uses). Unlock administrator Identity (`clevertree`) or complete IRC `!mcp allow` to load mail. Guests see nothing useful.

<ct-mail></ct-mail>

Headless fallback: IRC DM `!mail list` / `read` / `mark` / `markall` to nick `relay-ops` (SASL account gated).
