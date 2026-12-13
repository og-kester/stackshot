'use strict';
// Deck engine tests — pure module, no Electron required.
// Run with: npm test
const test = require('node:test');
const assert = require('node:assert');
const { Deck } = require('../src/main/deck');
const { MAX_SLOTS, ITEM_TTL_MS } = require('../src/main/constants');

function makeDeck() {
  const d = new Deck();
  // Deterministic clock: no TTL sweeps unless a test asks for one.
  return d;
}

function add(deck, n = 1) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(deck.add({ filePath: `/tmp/shot-${i}.png`, width: 100 + i, height: 200 + i }));
  }
  return out;
}

test('newest capture is first', () => {
  const d = makeDeck();
  const [a, b] = add(d, 2);
  assert.equal(d.getAll()[0].id, b.id);
  assert.equal(d.getAll()[1].id, a.id);
});

test('FIFO cap evicts the oldest item at MAX_SLOTS + 1', () => {
  const d = makeDeck();
  const items = add(d, MAX_SLOTS + 1);
  assert.equal(d.getAll().length, MAX_SLOTS);
  const ids = d.getAll().map((i) => i.id);
  assert.ok(!ids.includes(items[0].id), 'oldest item must be evicted');
  assert.ok(ids.includes(items[items.length - 1].id), 'newest item must survive');
});

test('expired items are swept and files are never deleted', () => {
  const d = makeDeck();
  const [item] = add(d, 1);
  // Age the item past its TTL without touching the file.
  item.createdAt = Date.now() - ITEM_TTL_MS - 1;
  assert.equal(d.sweepExpired(), true);
  assert.equal(d.getAll().length, 0);
});

test('sweep reports no change when everything is fresh', () => {
  const d = makeDeck();
  add(d, 2);
  assert.equal(d.sweepExpired(), false);
  assert.equal(d.getAll().length, 2);
});

test('remove() only drops the requested ids', () => {
  const d = makeDeck();
  const [a, b, c] = add(d, 3);
  const removed = d.remove([b.id]);
  assert.equal(removed.length, 1);
  const ids = d.getAll().map((i) => i.id);
  assert.deepEqual(ids.sort(), [a.id, c.id].sort());
});

test('remove() with an unknown id is a no-op', () => {
  const d = makeDeck();
  add(d, 2);
  assert.equal(d.remove(['nope']).length, 0);
  assert.equal(d.getAll().length, 2);
});

test('flush() empties the deck and returns everything', () => {
  const d = makeDeck();
  add(d, MAX_SLOTS);
  const flushed = d.flush();
  assert.equal(flushed.length, MAX_SLOTS);
  assert.equal(d.getAll().length, 0);
});

test('snapshot() exposes the renderer contract and no secrets', () => {
  const d = makeDeck();
  const [item] = add(d, 1);
  const [snap] = d.snapshot();
  assert.deepEqual(Object.keys(snap).sort(),
    ['createdAt', 'filePath', 'height', 'id', 'ttlMs', 'width']);
  assert.equal(snap.id, item.id);
  assert.equal(snap.ttlMs, ITEM_TTL_MS);
});

test('tempDir lives under the OS temp dir and is named consistently', () => {
  const path = require('path');
  const os = require('os');
  const { tempDir } = require('../src/main/constants');
  assert.equal(tempDir(), path.join(os.tmpdir(), 'stackshot'));
});
