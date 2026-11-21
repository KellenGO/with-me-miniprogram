const stickers = require('./timeline-stickers.js');

const TEMPLATE_ID = 'custom';
const BOARD_ASPECT = 4 / 3;
const MAX_LAYERS = 24;
const MIN_SIZE = 10;
const MAX_SIZE = 46;
const PAPERS = [
  ['ivory', '米白棉纸', '#FAF4E6'],
  ['blush', '浅粉薄纸', '#F5DDE0'],
  ['mist-blue', '雾蓝和纸', '#DEEAF1'],
  ['sage', '鼠尾草纸', '#E2EBDA'],
  ['honey-kraft', '蜂蜜牛皮纸', '#EED8B3'],
  ['violet-gray', '灰紫纸', '#E8DFEC'],
].map(([id, name, color]) => ({ id, name, color, src: '/images/paper/tex-' + id + '.jpg' }));

function getPaper(id) {
  return PAPERS.find((paper) => paper.id === id) || PAPERS[0];
}

function clamp(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function position(layer, x, y) {
  const angle = layer.rotation * Math.PI / 180;
  const radius = (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle))) * layer.size / 2;
  const radiusY = radius * BOARD_ASPECT;
  return {
    x: Math.round(clamp(x, radius, 100 - radius, 50) * 100) / 100,
    y: Math.round(clamp(y, radiusY, 100 - radiusY, 50) * 100) / 100,
  };
}

function normalize(value) {
  const journal = value || {};
  const layers = [];
  const keys = new Set();
  for (const item of Array.isArray(journal.layers) ? journal.layers : []) {
    if (layers.length >= MAX_LAYERS) break;
    if (!item || typeof item.key !== 'string' || !item.key || keys.has(item.key) || !stickers.getSticker(item.stickerId)) continue;
    const angle = Number.isFinite(item.rotation) ? Math.round(item.rotation) : 0;
    const layer = {
      key: item.key,
      stickerId: item.stickerId,
      size: clamp(item.size, MIN_SIZE, MAX_SIZE, 26),
      rotation: ((angle % 360 + 540) % 360) - 180,
    };
    keys.add(layer.key);
    layers.push({ ...layer, ...position(layer, item.x, item.y) });
  }
  return { paperId: getPaper(journal.paperId).id, layers };
}

function toView(value) {
  const journal = normalize(value);
  return {
    ...journal,
    paper: getPaper(journal.paperId),
    layers: journal.layers.map((layer) => {
      const sticker = stickers.getSticker(layer.stickerId);
      return { ...layer, src: sticker.src, name: sticker.name };
    }),
  };
}

module.exports = { TEMPLATE_ID, BOARD_ASPECT, MAX_LAYERS, PAPERS, normalize, toView, position };
