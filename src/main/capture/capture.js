'use strict';
// Screenshot capture — OS-specific pieces isolated here for a later macOS pass.
// Windows impl: fullscreen dim overlay → user drag-selects a region → we grab
// that display via desktopCapturer and crop DPI-aware to the selection.
//
// macOS pass later: swap `captureRegion` internals (screencapture(1) or
// CGWindowList) — everything above this module stays untouched.
const { BrowserWindow, screen, desktopCapturer, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { tempDir, CAPTURE_SETTLE_MS, MIN_REGION_PX } = require('../constants');
const { computeCrop } = require('./crop');

// capture.js lives at src/main/capture/ → app root is TWO levels up.
const APP_ROOT = path.join(__dirname, '..', '..');

let overlayWin = null;
let committed = false; // region received → ignore late blur/cancel from the dying overlay

// --- overlay ---------------------------------------------------------------

async function showOverlay(display) {
  const { x, y, width, height } = display.bounds;
  overlayWin = new BrowserWindow({
    x, y, width, height,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    focusable: true,
    fullscreenable: false,
    enableLargerThanScreen: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(APP_ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  // Some platforms (notably X11 without a window manager) shave a pixel off a
  // borderless fullscreen window, leaving the last row/column of the screen
  // unselectable. Force the exact display bounds back on.
  overlayWin.setBounds({ x, y, width, height });
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setMenuBarVisibility(false);
  await overlayWin.loadFile(path.join(APP_ROOT, 'renderer', 'overlay.html'));
  if (!overlayWin.isDestroyed()) {
    const got = overlayWin.getBounds();
    if (got.width !== width || got.height !== height || got.x !== x || got.y !== y) {
      overlayWin.setBounds({ x, y, width, height });
    }
  }
  overlayWin.show();
  overlayWin.focus();
}

function destroyOverlay() {
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.destroy();
  overlayWin = null;
}

// --- public flow -----------------------------------------------------------
// captureRegion(): Promise<{filePath,width,height} | null>
//   Shows the dim overlay, waits for the user's drag-select, grabs + crops.
//   Resolves null when the user cancels (Esc). Throws on hard errors so the
//   caller can toast.
async function captureRegion() {
  const pt = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(pt);

  try {
    await showOverlay(display);
  } catch (err) {
    // Never leak a fullscreen overlay: if it can't start, tear it down or it
    // silently eats every click on the user's screen ("my screen froze").
    destroyOverlay();
    throw new Error('capture overlay failed to start: ' + err.message);
  }

  return new Promise((resolve, reject) => {
    committed = false;
    const timeout = setTimeout(() => { cleanup(); reject(new Error('capture timed out')); }, 60 * 1000);

    // Region arrives in DIP local to the overlay's display.
    ipcMain.removeHandler('capture:region');
    ipcMain.removeHandler('capture:cancel');
    ipcMain.handle('capture:region', async (_e, region) => {
      if (!region || region.width < MIN_REGION_PX || region.height < MIN_REGION_PX) {
        cleanup(); resolve(null); return;
      }
      committed = true; // ignore the blur/cancel that destroying the overlay triggers
      destroyOverlay();
      // Let the OS composite without our overlay before grabbing.
      await new Promise((r) => setTimeout(r, CAPTURE_SETTLE_MS));
      try {
        const shot = await grabRegion(display, region);
        cleanup(); resolve(shot);
      } catch (err) {
        cleanup(); reject(err);
      }
    });
    ipcMain.handle('capture:cancel', () => {
      if (committed) return; // overlay already destroyed mid-commit; ignore
      cleanup(); resolve(null);
    });

    function cleanup() {
      clearTimeout(timeout);
      destroyOverlay();
      ipcMain.removeHandler('capture:region');
      ipcMain.removeHandler('capture:cancel');
    }
  });
}

// --- grab ------------------------------------------------------------------

// desktopCapturer note (Windows): thumbnailSize is requested in DIP; the
// returned bitmap is scaled to that size. We request the display's DIP size,
// then crop with a scale derived from the ACTUAL returned bitmap size — this
// handles any scaleFactor (100/125/150/200%) without hard assumptions.
async function grabRegion(display, region) {
  const bounds = display.bounds;
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: Math.max(1, Math.round(bounds.width)),
      height: Math.max(1, Math.round(bounds.height))
    }
  });

  const source = pickSource(sources, display);
  if (!source) throw new Error('could not match screen source for display ' + display.id);

  const img = source.thumbnail;
  if (img.isEmpty()) throw new Error('empty thumbnail from screen source');

  const bmp = img.getSize();
  const crop = computeCrop(region, bounds, bmp);

  const png = img.crop(crop).toPNG();
  fs.mkdirSync(tempDir(), { recursive: true });
  const filePath = path.join(
    tempDir(),
    `shot-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.png`
  );
  fs.writeFileSync(filePath, png);
  return { filePath, width: crop.width, height: crop.height };
}

// Match a desktopCapturer source to an Electron Display. display_id is
// unreliable across Electron versions, so: exact id match → single-source
// fallback → positional ordering fallback.
function pickSource(sources, display) {
  if (!sources.length) return null;
  const byId = sources.find((s) => String(s.display_id) === String(display.id));
  if (byId) return byId;
  if (sources.length === 1) return sources[0];
  const displays = screen.getAllDisplays().slice()
    .sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
  const srcs = sources.slice()
    .sort((a, b) => String(a.display_id).localeCompare(String(b.display_id)));
  if (displays.length === srcs.length) {
    const idx = displays.findIndex((d) => d.id === display.id);
    if (idx >= 0) return srcs[idx];
  }
  return sources[0]; // best effort on exotic multi-monitor layouts
}

module.exports = { captureRegion, destroyOverlay, MIN_REGION_PX };
