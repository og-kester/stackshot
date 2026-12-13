'use strict';
// Deck engine — single source of truth for the palette stack.
// Ephemeral, session-only, time-based. No persistence by design.
const crypto = require('crypto');
const { MAX_SLOTS, ITEM_TTL_MS } = require('./constants');

class Deck {
  constructor() {
    this.items = []; // newest first (index 0 = newest)
    this._sweepTimer = null;
  }

  start() {
    // TTL sweep — items expire on their own even if the user never captures again.
    this._sweepTimer = setInterval(() => this.sweepExpired(), 1000);
    if (this._sweepTimer.unref) this._sweepTimer.unref();
  }

  stop() {
    if (this._sweepTimer) clearInterval(this._sweepTimer);
    this._sweepTimer = null;
  }

  add({ filePath, width, height }) {
    this.sweepExpired();
    const item = {
      id: crypto.randomUUID(),
      filePath,
      width,
      height,
      createdAt: Date.now()
    };
    this.items.unshift(item);
    // FIFO eviction from the palette only (file stays on disk until quit).
    if (this.items.length > MAX_SLOTS) {
      const evicted = this.items.pop();
      this._onEvict && this._onEvict(evicted);
    }
    return item;
  }

  remove(ids) {
    const idSet = new Set(ids);
    const removed = this.items.filter((i) => idSet.has(i.id));
    if (removed.length) this.items = this.items.filter((i) => !idSet.has(i.id));
    return removed;
  }

  flush() {
    const removed = this.items;
    this.items = [];
    return removed;
  }

  sweepExpired() {
    const now = Date.now();
    const before = this.items.length;
    const alive = this.items.filter((i) => now - i.createdAt <= ITEM_TTL_MS);
    if (alive.length !== before) {
      this.items = alive;
      return true;
    }
    return false;
  }

  getAll() {
    return this.items;
  }

  // Renderer-safe projection (no absolute paths needed for logic; renderer
  // gets them for <img src> but nothing else sensitive lives here).
  snapshot() {
    return this.items.map((i) => ({
      id: i.id,
      filePath: i.filePath,
      width: i.width,
      height: i.height,
      createdAt: i.createdAt,
      ttlMs: ITEM_TTL_MS
    }));
  }
}

module.exports = { Deck };
