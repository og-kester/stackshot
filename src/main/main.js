'use strict';
const { app, BrowserWindow, globalShortcut, ipcMain, Menu, screen, nativeImage, Notification, Tray } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const {
  HOTKEY, SCREEN_INSET, PILL_WIDTH, PANEL_WIDTH, DECK_HEIGHT, tempDir,
  MAX_SLOTS, EXPAND_INTENT_DELAY_MS, COLLAPSE_GRACE_MS, DRAG_THRESHOLD_PX
} = require('./constants');
const { Deck } = require('./deck');
const { captureRegion, destroyOverlay } = require('./capture/capture');

let paletteWin = null;
let tray = null; // keep a reference so it is never garbage-collected
let deck = null;
let captureBusy = false;

// Hover/expand state is owned by the MAIN process, not the renderer.
// Reason: Electron's setIgnoreMouseEvents(..., { forward: true }) needs
// forwarded mouse-move events to reach the renderer, and `forward` is not
// supported on Linux — so a renderer-driven hover state machine leaves the
// palette permanently inert (deck never opens, nothing can be dragged).
// Polling the cursor from main works identically on Windows and Linux.
let paletteExpanded = false;
let intentTimer = null;
let graceTimer = null;
let suppressExpand = false;
let dragActive = false;
let resizeGuardUntil = 0;

// --- palette window ---------------------------------------------------------

// Geometry IS the hit-test. Collapsed = a 10px edge pill. Expanded = the pill
// plus the 180px deck, grown to the LEFT so the pointer never leaves the window
// mid-resize. This avoids Electron's setIgnoreMouseEvents(..., {forward:true}),
// whose forwarded-move behaviour is Windows/macOS-only: on Linux it delivered
// zero events and the whole deck was unreachable. Real events + real geometry
// works identically on every platform, needs no cursor polling, and keeps the
// transparent area outside the window so it can never block other apps.
function paletteBounds(expanded = false) {
  const wa = screen.getPrimaryDisplay().workArea;
  const height = Math.min(DECK_HEIGHT, wa.height - 24);
  const width = expanded ? PILL_WIDTH + PANEL_WIDTH : PILL_WIDTH;
  return {
    width,
    height,
    x: wa.x + wa.width - width - SCREEN_INSET,
    y: wa.y + Math.round((wa.height - height) / 2)
  };
}

function createPalette() {
  const b = paletteBounds(false);
  paletteWin = new BrowserWindow({
    ...b,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    focusable: false,
    hasShadow: false,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  paletteWin.setAlwaysOnTop(true, 'floating');
  paletteWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  paletteExpanded = false;
  paletteWin.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  paletteWin.webContents.on('did-finish-load', () => {
    paletteWin.webContents.send('palette:expanded', paletteExpanded);
  });
}

// --- first-run hint ---------------------------------------------------------
// One-time welcome: a native toast naming the hotkey, plus a pulse on the edge
// pill. The only thing persisted is a tiny flag file in userData; the deck
// itself stays session-only.
function showFirstRunHint() {
  try {
    const flag = path.join(app.getPath('userData'), 'first-run.json');
    if (fs.existsSync(flag)) return;
    fs.mkdirSync(path.dirname(flag), { recursive: true });
    fs.writeFileSync(flag, JSON.stringify({ shown: new Date().toISOString() }));
    setTimeout(() => {
      if (paletteWin && !paletteWin.isDestroyed()) paletteWin.webContents.send('deck:flash');
      if (Notification.isSupported()) {
        new Notification({
          title: 'StackShot is running',
          body: 'Press Ctrl+Shift+S to capture. Hover the right edge of your screen to open the deck. Find StackShot in the system tray to quit.',
          icon: nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon.png')),
          silent: true
        }).show();
      }
    }, 1200);
  } catch (err) {
    console.error('[stackshot] first-run hint failed:', err);
  }
}

// --- hover / expand --------------------------------------------------------

function setPaletteExpanded(v) {
  if (paletteExpanded === v) return;
  if (!paletteWin || paletteWin.isDestroyed()) { paletteExpanded = v; return; }
  paletteExpanded = v;
  resizeGuardUntil = Date.now() + 320; // ignore synthetic leave during resize
  paletteWin.setBounds(paletteBounds(v), false);
  paletteWin.webContents.send('palette:expanded', v);
}

function clearHoverTimers() {
  clearTimeout(intentTimer); intentTimer = null;
  clearTimeout(graceTimer); graceTimer = null;
}

// Renderer reports real pointer enter/leave (the window is never click-through,
// so these are genuine DOM events). Main owns the timing so the intent delay
// and grace live in constants.js rather than being re-hardcoded in the UI.
ipcMain.on('palette:pointer', (_e, phase) => {
  if (!paletteWin || paletteWin.isDestroyed()) return;
  if (captureBusy) return;
  if (dragActive && paletteExpanded) { clearTimeout(graceTimer); graceTimer = null; return; }

  if (phase === 'enter') {
    clearTimeout(graceTimer); graceTimer = null;
    suppressExpand = false;
    if (paletteExpanded) return;
    if (!intentTimer) {
      intentTimer = setTimeout(() => {
        intentTimer = null;
        setPaletteExpanded(true);
      }, EXPAND_INTENT_DELAY_MS);
    }
    return;
  }

  // leave
  clearTimeout(intentTimer); intentTimer = null;
  if (!paletteExpanded) return;
  if (Date.now() < resizeGuardUntil) return; // resize-induced synthetic leave
  if (!graceTimer) {
    graceTimer = setTimeout(() => {
      graceTimer = null;
      setPaletteExpanded(false);
    }, COLLAPSE_GRACE_MS);
  }
});

function broadcast() {
  if (paletteWin && !paletteWin.isDestroyed()) {
    const snap = deck.snapshot().map((i) => ({ ...i, url: pathToFileURL(i.filePath).href }));
    paletteWin.webContents.send('deck:state', snap);
  }
}

// --- capture flow -----------------------------------------------------------

async function runCapture() {
  if (captureBusy) return;
  captureBusy = true;
  // Hide the palette while grabbing so it never appears inside a shot.
  if (paletteWin && !paletteWin.isDestroyed()) paletteWin.hide();
  try {
    const shot = await captureRegion();
    if (shot) {
      deck.add({ filePath: shot.filePath, width: shot.width, height: shot.height });
      broadcast();
      if (paletteWin && !paletteWin.isDestroyed()) {
        setPaletteExpanded(false); // come back as the edge pill, not an open deck
        paletteWin.showInactive();
        paletteWin.webContents.send('deck:flash');
      }
    }
  } catch (err) {
    console.error('[stackshot] capture failed:', err);
    if (paletteWin && !paletteWin.isDestroyed()) {
      setPaletteExpanded(false);
      paletteWin.showInactive();
      paletteWin.webContents.send('deck:toast', 'Capture failed: ' + err.message);
    }
  } finally {
    if (paletteWin && !paletteWin.isDestroyed() && !paletteWin.isVisible()) {
      paletteWin.showInactive();
    }
    captureBusy = false;
  }
}

// --- drag bridge ------------------------------------------------------------

// The make-or-break. The renderer never starts an HTML5 drag — it asks main to
// hand the files to the OS mid-gesture via webContents.startDrag(). Modern
// Electron supports multi-file drag ({ files: [...] }) which powers "Drag All".
ipcMain.on('drag:start', (event, { ids, mode }) => {
  const items = deck.getAll().filter((i) => ids.includes(i.id));
  if (!items.length) return;
  const wc = event.sender;
  // Freeze the hover state machine: the native drag loop owns the pointer now,
  // and a collapse mid-drag would destroy the drag surface under the cursor.
  dragActive = true;
  clearHoverTimers();

  const payload = { icon: nativeImage.createFromPath(items[0].filePath) };
  if (mode === 'bundle' && items.length > 1) {
    payload.files = items.map((i) => i.filePath);
  } else {
    payload.file = items[0].filePath;
  }
  console.log('[stackshot] drag:start', JSON.stringify({
    mode, count: items.length, keys: Object.keys(payload), bounds: paletteWin.getBounds()
  }));
  wc.startDrag(payload);

  // The OS gives no drop-success callback, so purge happens at drag handoff by
  // design. Files stay in temp until app quit.
  deck.remove(items.map((i) => i.id));
  broadcast();
  setTimeout(() => {
    dragActive = false;
    // The handoff swallowed the pointer-leave event, so re-evaluate now: the
    // cursor is on whatever accepted the drop, not on the deck. Without this
    // the palette sits open until the user happens to hover and leave again.
    if (paletteExpanded) setPaletteExpanded(false);
  }, 1200);
});

// --- ipc --------------------------------------------------------------------

// Renderer asks for the real config exactly once, at boot. Single source of
// truth stays constants.js; nothing UI-side may hardcode these numbers.
ipcMain.on('config:get', (e) => {
  e.returnValue = {
    maxSlots: MAX_SLOTS,
    pillWidth: PILL_WIDTH,
    panelWidth: PANEL_WIDTH,
    expandIntentDelayMs: EXPAND_INTENT_DELAY_MS,
    collapseGraceMs: COLLAPSE_GRACE_MS,
    dragThresholdPx: DRAG_THRESHOLD_PX,
    hotkey: HOTKEY
  };
});

ipcMain.on('deck:remove', (_e, id) => {
  if (!deck) return;
  deck.remove([id]);
  broadcast();
});

ipcMain.on('deck:copy', (_e, id) => {
  if (!deck) return;
  const item = deck.getAll().find((i) => i.id === id);
  if (!item) return;
  try {
    const img = nativeImage.createFromPath(item.filePath);
    if (!img.isEmpty()) require('electron').clipboard.writeImage(img);
  } catch (err) {
    console.error('[stackshot] clipboard write failed:', err);
  }
});

// Explicit collapse (chevron) — the user must never be trapped with the panel
// open, so a manual collapse suppresses re-expansion until the pointer leaves.
ipcMain.on('palette:collapse', () => {
  clearHoverTimers();
  suppressExpand = true;
  setPaletteExpanded(false);
});

ipcMain.on('deck:flush', () => {
  deck.flush();
  broadcast();
});

ipcMain.on('deck:request', () => broadcast());

ipcMain.on('app:quit', () => app.quit());

// Legacy renderer-driven hit-testing. Kept as an accepted no-op: the palette is
// never click-through any more, so a stray renderer call cannot wedge it.
ipcMain.on('palette:interactive', () => {});

ipcMain.on('palette:contextmenu', (e) => {
  const menu = Menu.buildFromTemplate([
    { label: 'Flush deck', click: () => { deck.flush(); broadcast(); } },
    { label: 'New capture (Ctrl+Shift+S)', click: () => runCapture() },
    { type: 'separator' },
    { label: 'Quit StackShot', click: () => app.quit() }
  ]);
  menu.popup({ window: BrowserWindow.fromWebContents(e.sender) });
});

// --- system tray ------------------------------------------------------------
// The palette has no taskbar button (skipTaskbar), so the tray icon is how you
// see StackShot is running and how you quit it.
function createTray() {
  try {
    const img = nativeImage
      .createFromPath(path.join(__dirname, '..', 'assets', 'icon.png'))
      .resize({ width: 32, height: 32 });
    tray = new Tray(img);
    tray.setToolTip('StackShot — Ctrl+Shift+S to capture');
    const menu = Menu.buildFromTemplate([
      { label: 'Capture now (Ctrl+Shift+S)', click: () => runCapture() },
      { label: 'Flush deck', click: () => { deck.flush(); broadcast(); } },
      { type: 'separator' },
      { label: 'Quit StackShot', click: () => app.quit() }
    ]);
    tray.setContextMenu(menu);
    tray.on('click', () => runCapture());
  } catch (err) {
    console.error('[stackshot] tray failed:', err);
  }
}

// --- hotkey -----------------------------------------------------------------

function registerHotkey() {
  const ok = globalShortcut.register(HOTKEY, () => runCapture());
  if (!ok) console.error(`[stackshot] failed to register hotkey ${HOTKEY} (conflict?)`);
}

// --- lifecycle ---------------------------------------------------------------

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // Second launch = user probably wants to capture right now.
    if (app.isReady()) runCapture();
  });

  if (process.platform === 'win32') app.setAppUserModelId('com.stackshot.app');

  app.whenReady().then(() => {
    // Temp working dir; swept fully on quit.
    fs.mkdirSync(tempDir(), { recursive: true });

    deck = new Deck();
    deck.start();

    createPalette();
    createTray();
    registerHotkey();
    showFirstRunHint();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createPalette();
    });
  });

  // Cleanup temp captures on exit. Best-effort, never touches user files.
  app.on('will-quit', () => {
    clearHoverTimers();
    destroyOverlay();
    globalShortcut.unregisterAll();
    if (deck) deck.stop();
    try { fs.rmSync(tempDir(), { recursive: true, force: true }); } catch (_) {}
  });
}

process.on('uncaughtException', (err) => console.error('[stackshot] uncaught:', err));
