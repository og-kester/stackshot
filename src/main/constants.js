'use strict';
// Central config — everything tunable lives here.
const path = require('path');
const os = require('os');

module.exports = {
  APP_NAME: 'StackShot',

  // Windows-first. Ctrl+Shift+S (Win+Shift+S is the native OS snipping tool).
  // macOS pass later: register same accelerator, flip capture impl.
  HOTKEY: 'CommandOrControl+Shift+S',

  // Ephemeral FIFO deck
  MAX_SLOTS: 5,          // hard cap: 6th capture evicts oldest non-expired
  ITEM_TTL_MS: 5 * 60 * 1000, // time-based shelf life per item (5 min)
  SWEEP_INTERVAL_MS: 1000,    // TTL sweep cadence

  // Window geometry (DIP)
  SCREEN_INSET: 4,       // gap from right screen edge (scrollbar protection)
  PILL_WIDTH: 12,        // collapsed vertical pill
  PANEL_WIDTH: 200,      // expanded deck panel
  DECK_HEIGHT: 560,      // panel height (5 cards + header + footer; clamped at runtime)
  EXPAND_INTENT_DELAY_MS: 150, // hover intent delay before expanding
  COLLAPSE_GRACE_MS: 400,     // ms without pointer inside before collapsing
  DRAG_THRESHOLD_PX: 6,  // mouse move before a drag gesture starts
  CAPTURE_SETTLE_MS: 130,// wait after hiding overlay before desktopCapturer

  // Capture
  MIN_REGION_PX: 3,      // ignore tiny accidental clicks

  // Design tokens (spec Phase 8)
  DESIGN: {
    bg: '#09090B',
    surface: 'rgba(24, 24, 27, 0.85)',
    mint: '#00FF66',
    border: '#27272A',
    radius: 6,
    fontMono: "'JetBrains Mono', 'SF Mono', ui-monospace, Consolas, monospace"
  },

  tempDir() {
    return path.join(os.tmpdir(), 'stackshot');
  }
};
