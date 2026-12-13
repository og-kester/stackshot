# StackShot — Hyper-Polished v1 Build Prompt

> Paste everything below into the Codespace agent. Working dir = the `stackshot` repo root.

---

## 0. Your job

You are working in the **StackShot** repo — an Electron, Windows-first screenshot palette for AI-native developers. The product is feature-complete as v1, but it was built on a **headless Linux box and never verified on real hardware**. It ships rough edges.

Your job: make v1 feel like a **paid $99 product**. Same feature set. No new paradigms. Every rough edge gone, every state handled, every pixel intentional — and prove it with tests plus a real Windows build.

**This is polish, not v2.** If you find yourself adding a new capability, stop.

---

## 1. Read the baseline first

| File | Role |
|---|---|
| `src/main/constants.js` | All tunables — the single source of truth |
| `src/main/main.js` | App lifecycle, palette window, IPC, drag bridge |
| `src/main/deck.js` | Deck state engine (FIFO, TTL sweep, snapshot) |
| `src/main/capture/capture.js` | Overlay + `desktopCapturer` grab + DPI-aware crop |
| `src/preload.js` | `contextBridge` API surface |
| `src/renderer/index.html` | Palette UI |
| `src/renderer/renderer.js` | Hover state machine, deck rendering, card drags |
| `src/renderer/styles.css` | Design tokens + layout |
| `src/renderer/overlay.html` | Region-selection overlay |

Read all of them before writing a line. Several known defects are listed below — find the rest.

---

## 2. Locked product invariants — do NOT change these

1. **Ephemeral.** Session-only, time-based, auto-evicting. Restart = empty deck. No persistence, ever.
2. **TTL per item** (default 5 min), swept continuously.
3. **FIFO cap 5.** A 6th capture evicts the oldest non-expired item.
4. **Eviction removes from the palette only.** Never delete a file mid-session. The whole temp dir is swept on quit.
5. **The palette never steals keyboard focus.** Hover/drag only.
6. **Zero runtime dependencies beyond Electron.** No network I/O. No telemetry. No analytics. Ever.
7. **Security posture:** `contextIsolation: true`, `nodeIntegration: false`, strict CSP, temp files only, no absolute paths exposed beyond what `<img src>` needs.

These were locked with the product owner. If you believe one is wrong, **say so and stop** — do not silently change it.

---

## 3. Known defects to fix

### A. Config duplication — kill it
The renderer hardcodes what `constants.js` already owns:
- `PILL_W = 10`, `INTENT_DELAY = 150`, `GRACE_MS = 400`, a literal `5px` drag threshold, and hardcoded `0/5` / `n/5` counter strings.

Meanwhile `constants.js` holds `MAX_SLOTS`, `DRAG_THRESHOLD_PX`, `EXPAND_INTENT_DELAY_MS`, `PILL_WIDTH`, `PANEL_WIDTH`.

**Fix:** expose the real config to the renderer through the preload/IPC surface. One number, one place. **No literal `5` may remain anywhere in UI code.**

### B. Capture reliability — the thing that must not fail
- **`startDrag` is unverified.** Single-file and multi-file drag are the entire product. Verify on a real Windows session. If multi-file `{ files: [...] }` is flaky on your Electron version, implement a documented fallback — and say so loudly.
- **No drop confirmation.** The OS cannot report a successful drop, so purge-at-handoff is by design. Document this in-product (it looks like a bug otherwise).
- **Multi-monitor.** Currently: display under cursor, with `display_id` → single-source → positional fallbacks. Make it deterministic. For a region spanning two displays: either support it properly or explicitly refuse with a clear overlay message. **No silent wrong crop, ever.**
- **DPI.** Extract the crop math into a **pure function** (`computeCrop(region, displayBounds, bitmapSize)`) so it can be unit-tested. Assert output pixel dimensions match `selection × scaleFactor` within 1px at 100/125/150/200%.
- **Stuck overlay.** The overlay is fullscreen and focusable. Enumerate **every** exit path (commit, Esc, right-click, blur, crash, timeout) and prove each one cleans up. A stuck overlay = "my screen froze."

### C. Deck + palette UX
- Per-card **copy to clipboard** and per-card **remove (✕)** actions. (`deck.remove(ids)` already exists.)
- Per-card TTL visual: draining bar or countdown ring, not just text.
- Empty state: first-run hint with the hotkey, properly styled.
- Bundle button: show the count ("DRAG ALL STACK · 3"), disabled state, hover glow, armed-drag feedback.
- Explicit **collapse** control (chevron) plus auto-collapse grace. The user must never be trapped with an open panel.
- Toast: success styling for normal events ("Captured 1200×800"), error styling for failures. Auto-dismiss.
- Animations: tune easing (out-cubic / spring), stagger bulk card renders. Honor `prefers-reduced-motion`.

### D. Visual system
- One spacing scale, one radius scale, one type scale. **No magic numbers in CSS.**
- **Font decision:** `JetBrains Mono` is named first but not shipped, so Windows falls back to Segoe UI Mono — which is a different product visually. Either bundle the font or deliberately pick the system fallback. Decide and document.
- **HiDPI:** 1px borders and hairlines must stay crisp at 150/200%. Use a subpixel-safe technique.
- **Overlay feel:** real snipping-tool feel — the selected region stays undimmed (cutout), live dimension badge, crosshair guides, min-size guard.
- **App icon:** none exists. Ship a proper multi-size `.ico` for installer, taskbar and window.

### E. Packaging + first run
- `electron-builder`: icon, product name, version surfaced in-app.
- Verify the **portable** exe and the **NSIS** installer both behave (temp dirs, single-instance lock, uninstall).
- Code signing is out of scope — but **document the SmartScreen warning** so it is not a surprise.
- **CI:** GitHub Actions on `windows-latest` — install, test, build, upload artifacts, on every push.

### F. Robustness
- **Crash safety:** on boot, sweep stale `stackshot` temp dirs left by a previous crashed run (age-gated), without touching a live instance's files.
- **Hotkey conflict:** if `globalShortcut.register` fails, surface it in the UI (error pill state + tooltip). Never a silent `console.error`.
- Second-instance launch triggers a capture — verify this works.

### G. Tests — required, not optional
- `node:test` suite for `deck.js`: FIFO cap, TTL expiry, eviction, `remove`, `flush`, snapshot shape. Pure module, no Electron needed.
- Pure crop-math suite for `computeCrop`.
- Keep and extend the manual Windows verification checklist in the README.

### H. Docs
- Rewrite the README **for a stranger**: what/why, 30-second demo, install, hotkey table, accurate config table, troubleshooting (SmartScreen, hotkey conflict, DPI, multi-monitor), architecture, security posture, honest known limitations.
- Add `CHANGELOG.md`, starting at 1.0.0.
- **Bump the version to 1.0.0** (currently 0.1.1). This is the polished v1.

---

## 4. Out of scope — explicitly v2+

macOS/Linux capture backends · cloud sync · history or library · persistence · OCR · annotation/drawing · blur/redact · auto-update · code signing · store listings · accounts · telemetry · any network I/O · re-architecture to TypeScript or a UI framework (keep plain JS + JSDoc types).

---

## 5. Definition of done

- [ ] `npm test` green — deck suite + crop-math suite
- [ ] `npm run dist` produces NSIS + portable artifacts, and CI uploads them from `windows-latest`
- [ ] Every constant lives in `constants.js` and reaches the renderer through exactly one channel
- [ ] Zero literal `5` in UI code
- [ ] Single-card drag **and** drag-all verified on real Windows, result written into the README
- [ ] Every locked invariant in §2 still holds
- [ ] Version is `1.0.0`; README + CHANGELOG current
- [ ] Every overlay exit path enumerated and proven to clean up

---

## 6. How to work

- **Small commits, one workstream at a time** (A → H), conventional commit messages.
- After each workstream: run tests **and** build. Do not batch verification to the end.
- If the baseline is wrong, contradictory, or a locked invariant looks like a mistake: **say so and propose the fix before implementing.**
- Final report must state: what changed, what you verified, **what you could not verify without hardware**, and the exact commands to reproduce.

---

*Generated by Forge 🔧 — 2026-09-18*
