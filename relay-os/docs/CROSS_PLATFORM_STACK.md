# Cross-platform stack, gaps, and Windows vs Ubuntu

**Status:** briefing locked (2026-12-05)  
**Related:** [`../VISION.md`](../VISION.md) § Cross-platform UI · [`../../relay-runtime/docs/STYLE_RESOLUTION.md`](../../relay-runtime/docs/STYLE_RESOLUTION.md) · [`STYLER_CANONICAL.md`](STYLER_CANONICAL.md) · [`IMAGE.md`](IMAGE.md) · [`PROFILE_GATEWAY.md`](PROFILE_GATEWAY.md) · [`SERVER_PORTS.md`](SERVER_PORTS.md) · [`PROFILE_W_WINDOWS_SHELL.md`](PROFILE_W_WINDOWS_SHELL.md) · [`LEAN_BUDGETS.md`](LEAN_BUDGETS.md) · [`PERFORMANCE.md`](PERFORMANCE.md) · [`../../relay-runtime/docs/ANDROID_WEB_TEST.md`](../../relay-runtime/docs/ANDROID_WEB_TEST.md)

Durable orientation for agents and humans: how paint/parity works across profiles, what is left to build, Rust reuse, and measured distribution sizes.

---

## Ubuntu vs Linux — same plan?

**Same plan.** There is no separate “Ubuntu renderer” vs “Linux renderer.”

| Term | Meaning in clevos plans |
|------|-------------------------|
| **Linux** | The OS family / Profiles A–C product surface (mainline kernel, Wayland session, packages) |
| **Ubuntu** | The **concrete base distro** chosen for appliances and install docs (24.04+ / Debian-class). Packaging and ISO convenience—not a second UI stack |

Ubuntu appliance = Linux Profile **A**. Installing Profile **C** on an existing Ubuntu laptop = same **web tip stack**, no kiosk required. Debian or another Ubuntu-like would still be the same render plan if adopted later.

---

## VirtualBox — what you saw

The VirtualBox / OVA path is **Profile A kiosk**:

`Weston kiosk-shell → Firefox --kiosk → local tip host (or clevos URL) → same CleverScript + WASM + CSS as clevos.app`

That is **not** Skia and **not** a fake CSS clone. It is a **real browser** painting the same web product (Profile C) fullscreen. Build/smoke: [`IMAGE.md`](IMAGE.md).

---

## How parity actually works

**Desktop OS parity (Ubuntu A/C ↔ Windows W3) stays on the web painter:**

- Author tips once → `relay-runtime` WASM → **themed-styler** emits CSS (web) or flat maps (native hosts)
- On Ubuntu appliance / Profile C / Windows W3: the **browser’s CSS/layout engine** paints—Firefox, Chrome, or Edge
- Windows and Ubuntu “look the same” because they run the **same web app**, not because we built a parallel CSS renderer that mimics the web

| Path | Painter | Parity mechanism |
|------|---------|------------------|
| C, A kiosk, W3 | Real browser CSS | Same tip + same web stack (strongest desktop match) |
| D Android native | Compose + Views | Native shell + park natives; WebView **only** as SI/video Settings alternates ([`ANDROID_ONE_TO_ONE.md`](ANDROID_ONE_TO_ONE.md)) |
| B tip-host | Skia | Same tip + styler → recognition over time; **not** CSS |

Kiosk Firefox is how the **appliance** stays in lockstep with the website. Native painters are the Flutter/RN-class long game under the same tips—**experience recognition**, not a second CSS engine. Product bar: [`../VISION.md`](../VISION.md) § Cross-platform UI.

---

## Reusability, singletons, and Rust

**Rust is the reusable core** — not a per-OS rewrite of the app.

| Shared Rust unit | Reused as | Not duplicated as |
|------------------|-----------|-------------------|
| `relay-runtime` | One crate → **WASM** (web) + **`librelay_runtime.so`** (Android JNI) + native desktop | Hermes / V8 / transpile-hooks-to-JS ([`POLICY.md`](../../relay-runtime/docs/POLICY.md)) |
| `themed-styler` | **`rlib` compiled into** runtime (feature-gated wasm/android/ios) | Second product WASM / npm styler in parked embeds ([`LEAN_BUDGETS.md`](LEAN_BUDGETS.md), [`STYLER_CANONICAL.md`](STYLER_CANONICAL.md)) |
| `clevos-notepad` core | Same crate → Linux **binary** + **WASM custom element** | Two Notepad implementations ([`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md)) |

```mermaid
flowchart LR
  styler[themed_styler_rlib]
  rt[relay_runtime]
  styler --> rt
  rt --> wasm[relay_runtime_bg_wasm]
  rt --> so[librelay_runtime_so]
  rt --> desk[native_tip_host]
  np[clevos_notepad_core]
  np --> bin[clevos_notepad_bin]
  np --> npwasm[notepad_wasm_CE]
```

**Singletons / “load once”:**

| Singleton | What it means |
|-----------|----------------|
| **One product WASM** | Runtime embeds styler — do not ship a second `themed_styler_bg.wasm` beside tips |
| **One parser + one semantics** | CleverScript runs in Rust everywhere; hosts are glue only |
| **`window.clevosMarkdown`** | Shared markdown engine: one script per document, cached `getEngine()`, debounce preview — no second parser in Chat/Finder ([`MARKDOWN.md`](MARKDOWN.md)) |
| **Park natives** | Heavy UI as one CE/binary API; CS configures, does not reimplement |

**Reuse vs painters:** Rust + tips are shared; **painters stay pluggable** (browser CSS vs Android Views vs Skia). Reuse the brain, not force one paint API on every OS.

---

## How the stack works

One tip is authored once; hosts only paint.

```mermaid
flowchart TD
  tip[CleverScript_tip_plus_theme_yaml]
  rt[relay_runtime_VDOM]
  sty[themed_styler_resolve]
  tip --> rt --> sty
  sty --> web[Web_DOM_CSS]
  sty --> and[Android_Views_JNI]
  sty --> skia[Desktop_tip_host_Skia]
  web --> C[Profile_C_and_A_kiosk]
  web --> W3[Profile_W3_Windows]
  and --> D[Profile_D]
  skia --> B[Profile_B_Linux]
```

| Layer | Role |
|-------|------|
| CleverScript tips | Structure, state, routing, light chrome |
| themed-styler | Sole style resolve SoT ([`STYLER_CANONICAL.md`](STYLER_CANONICAL.md)) |
| Host painters | Apply resolved styles (browser / Android views / Skia) |
| Park natives | Heavy surfaces (Notepad, video, Finder list) |

**Done bar:** experience recognition + mode parity (phone vs desktop)—not pixels.

| Profile | User surface | Painter today |
|---------|--------------|---------------|
| **C** | clevos.app / browser | Web WASM — preferred |
| **A** | Ubuntu appliance → Firefox kiosk → C | Web |
| **B** | Native tip-host window | Skia (partial) |
| **D** | Android APK | Native views; HOME gated |
| **W** | Windows shell | **Web first** (W3 Edge/Chrome `--app=`) |
| **gateway** | Relay **server** (no kiosk UI required) | N/A — headless / Caddy; see below |

---

## Server version (Profile gateway)

Headless (or home-server) Ubuntu running the **same Relay stack** tested on **Linode** (live) and historically on **Rackspace Spot** (retired).

| Mode | Default? | Role |
|------|----------|------|
| **Light mesh node** | **Yes** | Git ff peer + gateway HTTP + IRC edge → publisher; Nanode-class |
| **Publisher full node** | Optional | Ergo hub, park/TLS sites, SSR bake, catalog origin, optional mail/IPFS seed |

Capabilities: websites/park tips, IRC, `git://:9418`, IPFS, SI/MCP, optional TTS/translate/mail, theater/cast via tips + receiver MCP.  
Full write-up: [`PROFILE_GATEWAY.md`](PROFILE_GATEWAY.md) · ports: [`SERVER_PORTS.md`](SERVER_PORTS.md) · live fleet `pub1` / `mesh1` / `mesh2`.

---

## What is left to build

**Already usable:** web tips + styler; appliance A; Android JNI wiring; W investigation (pursue W3→W1); experience-parity docs; Linode publisher + light mesh fleet.

**Still open (priority order):**

1. Android **recognition** gate vs wasm-test ([`ANDROID_WEB_TEST.md`](../../relay-runtime/docs/ANDROID_WEB_TEST.md))
2. Profile D shell after transition gate + QuizGate Q1–Q9
3. Profile B Skia/layout → recognition vs web
4. Perf bets (fewer iframes, CS jobs, GPU)—[`PERFORMANCE.md`](PERFORMANCE.md)
5. Natives dual-ship finish; Chat stays embed
6. iOS later (same native-prop model)
7. ~~Windows W3 package~~ — dual-forge `clevos` + SMB; **v0.1.2 ships `clevos-tray.exe` + NobiServ mirror; PC smoke next**; W2/W1 later; **W4 deferred** ([`PROFILE_W_WINDOWS_SHELL.md`](PROFILE_W_WINDOWS_SHELL.md) · [`DESKTOP_DISTRIBUTION.md`](DESKTOP_DISTRIBUTION.md))
8. GitFS / IPFS / SI mesh (OS spine, not paint)
9. Home `--profile=gateway` install parity with Linode tarball; unify node-role env vs `fleet.json`
10. Dedicated webcast/SFU port runbook if cast grows beyond tip + receiver MCP
11. Tag forge `v0.1.0` Release + CI `native-tray` artifacts; Mac hardware test when ready

---

## Windows vs Ubuntu — same look?

**Yes for the product desktop path that ships first.**

| Path | Windows | Ubuntu | Same UI? |
|------|---------|--------|----------|
| **C / W3** | Edge/Chrome → same tips | Browser or A kiosk → same tips | **Yes** — same tip + WASM + styler; only minor engine chrome differences |
| **A appliance** | N/A | Weston + Firefox | Use W3 on Windows for “clevos desktop” |
| **B / W4 native** | Not product yet | Partial Skia | Not equal today; later recognition vs web |

Windows matches Ubuntu because both preferred paths paint through the **browser host**, not because Win32 and Weston share a painter. A future native Windows host only “looks the same” once it passes the same recognition bar as Android / Linux B.

---

## Distribution size so far (measured)

Ballpark from [`LEAN_BUDGETS.md`](LEAN_BUDGETS.md), [`IMAGE.md`](IMAGE.md), and `relay-os/dist/` (2026-12-05).

### What users download / install

| Channel | Size on disk | Notes |
|---------|--------------|--------|
| **OVA (VirtualBox)** | **~961 MiB** | Shareable appliance; matches IMAGE ~960 MiB |
| **qcow2 (KVM)** | **~997 MiB** compressed (~1.0 GiB) | 12 GiB virtual disk; ~2.1 GiB used inside guest |
| **Payload tarball** (gateway/tips into image) | **~75 MiB** (`clevos-payload.tar.gz`) | Overlay onto Ubuntu cloud base |
| **clevos Android APK** (standalone) | **~4.6 MiB** release / ~5.7 MiB debug | In `dist/` |
| **Profile C web** (static `web/` + tip) | **~13 MiB** web + **~12 MiB** `tips/clevos-home` | Browser is the host |

### Engine / library bits (inside those packages)

| Artifact | Size |
|----------|------|
| Release-ish `relay_runtime_bg.wasm` (`pkg/`) | **~232 KiB** |
| Client-web embed (often unoptimized) | **~1.6 MiB** |
| Standalone styler WASM (must **not** ship twice) | **~378 KiB** |
| Notepad WASM CE | **~26 KiB** |
| `librelay_runtime.so` (Android) | **~3.4–3.5 MiB** per ABI |

### Runtime RAM (not download size)

Appliance idle with kiosk: **~1.0 GiB used** (Firefox ≈ 413 MiB + Weston ≈ 143 + Kubo ≈ 138) on a 4 GiB guest — [`IMAGE.md`](IMAGE.md).

### How to read it

- **Full “clickable OS” distribution ≈ 1 GiB** (OVA/qcow2).
- **App-only** paths are tiny: APK **~5 MiB**, tip/web assets **tens of MiB**, core WASM **hundreds of KiB**.
- Most of the GiB is **Ubuntu base + Firefox + IPFS/Kubo + services**, not CleverScript.
- **Fleet servers (not the OVA):** light mesh Nanode ~1 GiB RAM class; publisher ~4 GiB; deploy tarball separate from appliance image — see [`PROFILE_GATEWAY.md`](PROFILE_GATEWAY.md).

---

## Changelog

| Date | Change |
|------|--------|
| 2026-12-05 | Initial briefing landed from stack / parity / size orientation |
| 2026-12-05 | Server / gateway section — light mesh vs publisher; pointers to PROFILE_GATEWAY + SERVER_PORTS |
