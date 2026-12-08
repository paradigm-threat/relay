# ChatGPT prompt — flush out clevos multi-surface UX

Copy everything inside the fenced block below into ChatGPT (or similar). Paste follow-ups as needed.

---

````
You are a senior product designer + UX architect for a multi-surface OS/chat product. Help me flush out the end-to-end UX for **clevos** (CleverTree OS — formerly phrased “CleverScript OS” in older docs; CleverScript is the tip language only). Be concrete: flows, screens, information architecture, empty/error states, and Android/web differences. Prefer one coherent IA over a pile of disconnected screens.

**Superseded for Console / taskbar / notifications work by** [`CLEVOS_UX_CHATGPT_PROMPT_V2.md`](CLEVOS_UX_CHATGPT_PROMPT_V2.md) + kit UX-SPEC v2.

## Product identity

- **Brand / APK / store name:** always **clevos** (never rename the main app to “Clevertree Chat”).
- **Tagline direction:** lean **SI** desktop — Chat is why the chassis exists. Product language: always **SI**, never “AI.”
- **North star:** 100% SI-focused. The desktop exists so SI is always reachable (chat, panels, **routine cache**, fleet memory)—not a generic Android launcher with intelligence bolted on.
- **Live web park today:** https://clevos-five.vercel.app (custom domain clevos.app not attached yet).
- **Tech stack (relevant to UX):** CleverScript tips for chrome/orchestration; native components for heavy surfaces (Notepad WASM/OS binary, Finder virtualized list, platform video). Themed-styler for tip CSS. Window manager on web: drag/resize/maximize/hide-to-dock.

## Locked product shape (do not reopen)

1. **One product binary named clevos** — not two divergent apps.
2. Modes inside that one app:
   - **Shell** — can be device home / TV leanback / kiosk; owns wallpaper, status, dock, tip apps.
   - **Standalone** — normal launcher icon → same tip host (desktop home or last SI surface).
   - **Chat-first** — default route/shortcut opens fullscreen Clevertree Chat; user can still reach Desktop / other apps. Optional Play flavor `app.clevos.chat` still labeled **clevos**.
3. Clevertree Chat (https://clevertree.chat) is an **embedded SI surface**, not a second OS. Web routes: `/chat/` (window) and `/chat/?surface=chat` or `/?surface=chat` (fullscreen SI).
4. Do **not** propose maintaining separate Clevertree Chat vs clevos codebases.

## Surfaces already in the product (Profile C web)

App tiles / windows from `apps.json`:
- **Notepad** — native/WASM editor (`/notepad/`), not a CleverScript textarea.
- **Movies** — opens fan-edits / Flashback (native players only; no CS video rewrite).
- **Chat** — Clevertree Chat iframe wrapper; SI spine; fleet IRC when mesh on.
- **Finder** — CS chrome + virtualized file list; git status + IPFS CID pointer badges (binaries not in git).
- **Settings** — theme toggle; IPFS local/remote toggles (default on); live CS reload toggle.
- **All apps** — stub drawer.
- Status bar: brand **clevos**, clock, theme, **SI Chat** → fullscreen Chat.
- Dock: open windows as tasks; hide/restore.
- Fallbacks: CleverScript error containment (per-slot errors, last-good on live reload); static shell if hook dies.

## Profiles (form factors)

| Profile | UX meaning |
|---------|------------|
| C — web fullscreen | Preferred daily driver: browser kiosk → clevos shell |
| B — desktop tip-host | Native window drawing CleverScript (improving text/icons) |
| A — whole OS appliance | Lean Linux session + clevos on top; git desktop + GitFS + IPFS |
| D — Android desktop/TV | One APK **clevos**; HOME/LEANBACK + LAUNCHER; same tips |
| W — Windows shell | Fullscreen browser first; Explorer replace later (lab only) |
| gateway | Relay server: IRC mesh default; not the UI product |

## Data / filesystem mental model (affects Finder/Settings copy)

- Desktop and shell overlay are **git repos** by default; tip/repo rules; no binary blobs in git.
- Binaries → **IPFS** CID pointers (`*.ipfs.json`); Kubo on by default; Settings: master / local / remote.
- Full OS: **GitFS** mount (clevos-gitfs read-only) for desktop/tip trees.
- Live CleverScript edit → hot reload; errors contained, last-good kept.

## Fleet / SI (affects Chat UX)

- Relay server: IRC + LAN fleet mesh (channel mirrors, history, SI routine / inference cache—store still stubby; architecture in `docs/SI_ROUTINE_CACHE.md`).
- Common OS asks should HIT a **routine template cache** (variable paths/filenames still match) and answer immediately; misses use built-in backends then cache.
- Settings → **SI & Fleet**: truthful Chat / mesh / cache chips only — never fake inference.
- Chat should eventually prefer local mesh history + routine cache when present; until then production clevertree.chat (plus any distro-bundled cache).
- Do not invent a second chat stack in CleverScript.

## Constraints & non-goals

- CleverScript is for orchestration/light UI only — not compositor, DRM, or heavy editors/video.
- Avoid generic AI dashboard clutter in the first viewport of branded surfaces.
- Android HOME role needs a clear user consent / Settings path (Play policy).
- **Tablet Home yes-verdict:** do **not** treat clevos as a One UI / OEM Home replacement until the Profile D **Shell transition gate** is fully green — especially a native installed-apps drawer so **all device apps stay accessible**. See [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md#shell-transition-gate-yes-verdict). Tip-park “All apps” stubs do not count.
- Embedding clevertree.chat may be blocked by X-Frame; UX must handle empty iframe → “Open in browser”.
- Accessibility: TV D-pad / 10-foot; mobile; desktop mouse/keyboard.

## What I need from you

Deliver a structured UX spec, not vague advice:

1. **Information architecture** — primary nav (status, dock, apps, SI Chat), modes (shell / standalone / chat-first), how users switch without feeling like two apps.
2. **Key flows** (step-by-step + screen inventory):
   - First launch (standalone vs set-as-home).
   - Chat-first day: ask SI → open Finder for a file → return to Chat.
   - Shell day: launch tiles, WM windows, hide to dock, theme toggle.
   - Fullscreen SI (`?surface=chat`) vs Chat-as-window.
   - Offline / iframe blocked / shell script error (containment + Recovered shell).
   - IPFS off / missing Kubo; opening an `.ipfs.json` file.
   - Android: offer “Set clevos as Home”; TV leanback first run.
3. **Visual hierarchy** — what owns the first viewport on home vs chat-first; how brand “clevos” stays hero-level without drowning SI.
4. **Component patterns** — status chips (Live, IPFS, mesh), window chrome, Soon/stub vs live apps.
5. **Copy deck** — short strings for empty states, errors, Settings IPFS, set-as-home consent, Chat iframe fallback.
6. **Open questions** ranked by impact — only where product judgment is still needed.
7. **Phased UX MVP** — what ships in v0 (web C), v1 (Android standalone), v2 (shell/HOME only after the Shell transition gate), what waits.

Assume Clevertree Chat’s internal room UX already exists; design the **clevos chassis** around it, not a redesign of clevertree.chat itself.

Start with IA + first-launch + chat-first ↔ desktop switching; then expand.
````

---

**Related:** [`VISION.md`](../VISION.md) · [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md) (incl. [Shell transition gate](PROFILE_D_ANDROID.md#shell-transition-gate-yes-verdict)) · [`CLEVOS_UX_CHATGPT_PROMPT_PROFILE_D.md`](CLEVOS_UX_CHATGPT_PROMPT_PROFILE_D.md) (Android shell / twelve-goal gate chrome) · [`CHAT.md`](CHAT.md) · [`SHELL_HOOK.md`](SHELL_HOOK.md) · live shell https://clevos.app
