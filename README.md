# StackShot ⚡

[![License: MIT](https://img.shields.io/badge/License-MIT-00FF66.svg)](LICENSE)
[![Platform: Windows](https://img.shields.io/badge/platform-Windows-0078D6.svg)](#requirements)
[![Electron](https://img.shields.io/badge/Electron-44.3.0-47848F.svg)](https://electronjs.org)
[![Zero runtime deps](https://img.shields.io/badge/runtime%20deps-none-00FF66.svg)](#how-it-works)

Ephemeral screenshot palette for AI-native developers. Capture up to 5 screenshots,
stack them in an edge-docked deck, and drag **one card** or the **whole stack**
straight into any LLM prompt box (Claude, ChatGPT, Cursor, …) as real image files —
in one gesture, no file hunting, no context switching.

> Staging ground, not a library. Session-only, time-based, auto-evicting.
> The deck is always empty when you launch the app.

## Requirements

- Windows 10/11 (macOS pass planned — OS-specific code is isolated in `src/main/capture/`)
- Node.js 18+ (only needed to run from source; packaged exe needs nothing)

## Run from source

```bash
npm install
npm start
```

## Build installer

```bash
npm run dist          # NSIS installer + portable exe in out/
npm run dist:portable # portable exe only
```

Windows binaries are also built in CI on every push to `main` — grab the
`stackshot-windows` artifact from the Actions run.

## How it works

1. Press **Ctrl+Shift+S** anywhere (custom region capture; Win+Shift+S is the OS snipping tool).
2. Drag a region on the dim overlay. Esc or right-click cancels.
3. The shot slides into the deck (newest on top, max 5). Files live in the OS temp dir.
4. Hover the edge pill → deck expands. Each card shows dimensions + age + time-to-live.
5. **Drag a card** or the **⤓ DRAG ALL STACK** handle into any prompt box.
6. Dragged items purge from the palette at drag handoff (the OS reports no drop
   confirmation — purge-at-handoff is by design). Temp files are swept on quit.

Deck rules (locked with Kester 2026-09-09):

- **Ephemeral / time-based**: each item expires ~5 min after capture (configurable).
- **FIFO cap 5**: a 6th capture evicts the oldest non-expired item.
- **Eviction removes from the palette only** — files are never deleted mid-session;
  the whole temp dir is cleaned when the app exits.
- **No persistence**: restart = empty deck.

## Configuration

Everything tunable lives in `src/main/constants.js`:

| Key | Default | Meaning |
| --- | --- | --- |
| `HOTKEY` | `CommandOrControl+Shift+S` | Capture hotkey |
| `MAX_SLOTS` | `5` | Deck capacity (FIFO) |
| `ITEM_TTL_MS` | `300000` (5 min) | Per-item shelf life |
| `SCREEN_INSET` | `4` | Gap from right screen edge (scrollbar protection) |
| `PILL_WIDTH` / `PANEL_WIDTH` | `12` / `200` | Deck geometry (px) |
| `DESIGN.*` | — | Colors, radius, mono font (spec tokens) |

## Architecture

```
src/
  main/
    main.js              app lifecycle, palette window, IPC, drag bridge
    constants.js         all tunables
    deck.js              deck state engine (FIFO, TTL sweep, snapshot)
    capture/
      capture.js         overlay + desktopCapturer grab (OS-isolated)
  preload.js             contextBridge API surface
  renderer/
    index.html           palette UI
    styles.css           design tokens per spec (OLED #09090B / mint #00FF66)
    renderer.js          hover state machine, deck rendering, card drags
    overlay.html         capture selection overlay
```

Security posture: `contextIsolation: true`, `nodeIntegration: false`, strict CSP,
single-instance lock, temp files only.

## Verification

`npm test` covers the deck engine (9 cases). A 21-assertion end-to-end suite in
`../stackshot-test` drives the real app with synthetic X11 input under Xvfb and
asserts on the renderer DOM plus what a separate drop-target window actually
receives: hotkey → region select → capture → deck → hover expand → single drag →
bundle drag → FIFO cap. Last run: **21/21 passed** (2026-12-11).

## Known limitations

- **Multi-monitor**: capture targets the display under the cursor; source matching
  uses display_id → single-screen → positional fallbacks. Verify on your setup.
- **No drop confirmation**: the OS can't tell us a drag "succeeded", so deck purge
  happens when the drag starts. If you cancel a drag (Esc), the file is already out
  of the palette but still on disk until quit — re-capture if needed.
- **`startDrag` behavior** must be verified on a real Windows session (the dev box
  this was built on is headless Linux).
- **DPI**: crop math derives scale from the actual returned bitmap, so 100/125/150/200%
  scaling should be safe — verify.
- **Palette is not focusable** by design (never steals keystrokes). Hover/drag only.
- **macOS**: hotkey accelerator will work; capture backend needs a swap in
  `capture.js` (planned).

## Test checklist (Windows)

- [ ] Hotkey Ctrl+Shift+S opens the dim overlay from any app
- [ ] Region select captures the right area (check display scaling)
- [ ] Newest card appears on top; counter reads n/5
- [ ] Cards expire after TTL; 6th capture evicts oldest
- [ ] Drag a single card into a browser prompt box → image lands
- [ ] Drag All Stack into Claude/ChatGPT/Cursor → all images land
- [ ] Hover pill expands after the 150 ms intent delay; leaving collapses it
- [ ] The palette never steals keyboard focus
- [ ] Quitting (context menu → Quit StackShot) removes the temp folder

## License

MIT © 2026 Kester — see [LICENSE](LICENSE).

---

Built by **[Forge 🔧](https://github.com/og-kester)** — stage it, drag it, prompt it.
