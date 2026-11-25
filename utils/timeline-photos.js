const MAX_PHOTOS = 9;
const COVER_RATIO = 16 / 9;

function focus(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, value));
}

function fromRecord(item) {
  if (!item || typeof item !== 'object') return [];
  const photos = Array.isArray(item.photos) ? item.photos : [{ url: item.photoUrl }];
  return photos.filter((photo) => photo && typeof photo.url === 'string' && photo.url)
    .map((photo) => ({ url: photo.url, x: focus(photo.x), y: focus(photo.y) }));
}

function coverSize(imageRatio) {
  if (!Number.isFinite(imageRatio) || imageRatio <= 0) {
    return { width: 100, height: 100 };
  }
  return {
    width: Math.max(100, imageRatio / COVER_RATIO * 100),
    height: Math.max(100, COVER_RATIO / imageRatio * 100),
  };
}

module.exports = { MAX_PHOTOS, focus, fromRecord, coverSize };
