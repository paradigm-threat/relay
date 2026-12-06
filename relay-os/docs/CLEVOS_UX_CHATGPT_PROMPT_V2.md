# ChatGPT prompt — clevos UX kit v2 (Console via local IRC)

**Brand:** **clevos** = **CleverTree OS** (not “CleverScript OS”). CleverScript = tip language only.  
**Kit (shipped):** [`../web/assets/ux-kit/`](../web/assets/ux-kit/) — `spec/UX-SPEC.md` (v2), `console/panel.md`, mockups, tokens.  
**Prior v1 prompt:** [`CLEVOS_UX_CHATGPT_PROMPT.md`](CLEVOS_UX_CHATGPT_PROMPT.md).

## Locked IA (do not reopen)

- One Clevertree Chat **room UI** for Console and Chat.
- **Console** = private local IRC `#console` (this computer) + SI panel + local-only sysinfo widgets + **topic rail** (multiple chats via `[[t:N]]`).
- **Chat** = fleet IRC `#clevos-fleet` + topic rail; no local sysinfo.
- Topics look like separate chats; they are filters/tags on one channel — not new sockets. Indexes: `clevos-topics-console.json` / `clevos-topics-fleet.json`.
- **Taskbar** replaces dock: open + minimized apps stay listed; click restores.
- Notifications on the taskbar; native `clevos-tray` is separate.
- No sysinfo widgets on the desktop wallpaper by default.

Copy the master prompt from the session plan / prior chat turn into ChatGPT when iterating the kit further. Implementation follows [`UX-SPEC.md`](../web/assets/ux-kit/spec/UX-SPEC.md) and [`CHAT.md`](CHAT.md).
