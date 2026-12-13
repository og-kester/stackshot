'use strict';
// Pure crop math, extracted so DPI behaviour is unit-testable without Electron.
// region is in DIP local to the display; bitmapSize is the actual pixel size of
// the captured thumbnail (which already reflects the OS scale factor).

function computeCrop(region, displayBounds, bitmapSize) {
  const scaleX = bitmapSize.width / displayBounds.width;
  const scaleY = bitmapSize.height / displayBounds.height;
  const x = Math.max(0, Math.round(region.x * scaleX));
  const y = Math.max(0, Math.round(region.y * scaleY));
  const width = Math.max(1, Math.round(region.width * scaleX));
  const height = Math.max(1, Math.round(region.height * scaleY));
  const crop = {
    x,
    y,
    width: Math.min(width, bitmapSize.width - x),
    height: Math.min(height, bitmapSize.height - y)
  };
  if (crop.width < 1 || crop.height < 1) throw new Error('selection outside screen bounds');
  return crop;
}

module.exports = { computeCrop };
