# Changelog

## 1.1.1 — tray icon

### Added

- **System tray icon.** StackShot has no taskbar button by design (the deck floats
  at the screen edge), so the new tray icon is where you see it is running. Click
  it to capture; right-click for Capture now, Flush deck and Quit.

### Notes

- The custom icon only appears in the packaged app (`npm run dist`). Running from
  source with `npm start` always shows Electron's own icon, because the process is
  `electron.exe`.

## 1.1.0 — first impressions

### Added

- **App icon.** A mint card-stack mark now ships with the installer, the portable
  exe and the first-run notification, instead of the default Electron icon.
- **First-run hint.** The first time StackShot launches it pulses the edge pill and
  shows a Windows notification naming the hotkey (Ctrl+Shift+S) and where the deck
  lives. It shows once; the only thing stored is a small flag file in the app's
  user-data folder. The deck itself is still session-only.
- The empty deck now tells you the hotkey instead of a generic hint.

### Changed

- **Bigger, easier to read and click.** Text is up from 8–11 px to 10–12 px, header
  and card buttons are 22 px (were 16 px), the edge pill is 12 px wide (was 10 px),
  the deck is 200 px wide (was 180 px) and taller (560 px, clamped to the screen).

## 1.0.0 — the deck actually opens

Everything here comes from a real end-to-end run, not a code read. The test rig
drives the app with synthetic X11 input and asserts on the renderer DOM plus a
separate drop-target window.

### Fixed

- **The palette was permanently inert.** The deck expanded off `mousemove`
  events forwarded through `setIgnoreMouseEvents(true, { forward: true })`, but
  `forward` is Windows/macOS-only — on Linux zero mouse-move events arrived, so
  the deck could never open and nothing could be dragged. Hover is no longer
  event-forwarding dependent: the collapsed palette is a 10px edge pill that
  grows into the full 190px deck on real pointer enter, and shrinks back after a
  grace period. No cursor polling, no click-through hacks; identical on every
  platform.
- **Dragging killed its own drag.** Disabling the bundle button and removing the
  source card from the DOM at drag handoff cancels the native OS drag on some
  platforms. The source element now stays mounted and enabled for the duration
  of the gesture and is cleaned up afterwards.
- **Config was duplicated in the renderer.** `0/5`, the pill width, the intent
  delay, the grace period and a literal 5px drag threshold were re-hardcoded in
  UI code. `constants.js` is now the only source: main exposes a single
  `config:get` channel at boot and the renderer uses it.
- **Overlay bounds** are re-asserted after the window is created, so a platform
  that shaves a pixel off a borderless fullscreen window cannot leave the last
  row/column unselectable.

### Added

- Per-card **copy to clipboard** and **remove from deck** actions.
- Per-card **TTL drain bar**, so shelf life is visible rather than text-only.
- Explicit **collapse** control in the header — the deck can always be closed.
- Bundle button now reports its payload: `DRAG ALL STACK · 3`.
- `npm test` — 9 `node:test` cases covering FIFO cap, TTL expiry, eviction,
  removal, flush and the snapshot contract.

### Verified

- 21-assertion end-to-end suite: hotkey → region select → capture → deck →
  hover-expand → single-file drag → bundle drag → FIFO cap. Repeatable passes on
  consecutive runs.
- Drag delivery is proven by what a separate Electron drop target actually
  receives, not by inspecting our own state.

### Known limitations

- Drag-and-drop, DPI scaling and multi-monitor behaviour still need one pass on
  real Windows hardware. The headless rig cannot exercise Windows capture APIs.
- No drop confirmation exists at the OS level; items purge at drag handoff by
  design, as documented in the README.
