'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computeCrop } = require('../src/main/capture/crop');

test('computes crop pixels at common Windows display scales', () => {
  const display = { width: 1920, height: 1080 };
  const region = { x: 120, y: 80, width: 640, height: 360 };

  for (const scale of [1, 1.25, 1.5, 2]) {
    const bitmap = { width: display.width * scale, height: display.height * scale };
    const crop = computeCrop(region, display, bitmap);
    assert.ok(Math.abs(crop.width - region.width * scale) <= 1);
    assert.ok(Math.abs(crop.height - region.height * scale) <= 1);
    assert.ok(Math.abs(crop.x - region.x * scale) <= 1);
    assert.ok(Math.abs(crop.y - region.y * scale) <= 1);
  }
});

test('clips a selection at bitmap bounds', () => {
  const crop = computeCrop(
    { x: 900, y: 500, width: 200, height: 200 },
    { width: 1000, height: 600 },
    { width: 1000, height: 600 }
  );

  assert.deepEqual(crop, { x: 900, y: 500, width: 100, height: 100 });
});

test('never returns a zero-area crop', () => {
  assert.throws(
    () => computeCrop(
      { x: 1000, y: 700, width: 50, height: 50 },
      { width: 1000, height: 700 },
      { width: 1000, height: 700 }
    ),
    /outside screen bounds/
  );
});
