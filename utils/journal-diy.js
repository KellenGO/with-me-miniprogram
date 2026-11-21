const stickers = require('./timeline-stickers.js');

const TEMPLATE_ID = 'custom';
const LAYOUT_VERSION = 2;
const MIN_BOARD_HEIGHT = 75;
const TEXT_PADDING = 6;
const MAX_LAYERS = 24;
const DEFAULT_SIZE = 26;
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

function stickerRadius(layer) {
  const angle = layer.rotation * Math.PI / 180;
  return (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle))) * layer.size / 2;
}

function position(layer, x, y, boardHeight = Infinity) {
  const radius = stickerRadius(layer);
  return {
    x: Math.round(clamp(x, radius, 100 - radius, 50) * 100) / 100,
    y: Math.round(clamp(y, radius, Math.max(radius, boardHeight - radius), MIN_BOARD_HEIGHT / 2) * 100) / 100,
  };
}

function normalize(value) {
  const journal = value || {};
  const legacy = journal.version !== LAYOUT_VERSION;
  const layers = [];
  const keys = new Set();
  for (const item of Array.isArray(journal.layers) ? journal.layers : []) {
    if (layers.length >= MAX_LAYERS) break;
    if (!item || typeof item.key !== 'string' || !item.key || keys.has(item.key) || !stickers.getSticker(item.stickerId)) continue;
    const angle = Number.isFinite(item.rotation) ? Math.round(item.rotation) : 0;
    const layer = {
      key: item.key,
      stickerId: item.stickerId,
      size: clamp(item.size, MIN_SIZE, MAX_SIZE, DEFAULT_SIZE),
      rotation: ((angle % 360 + 540) % 360) - 180,
    };
    keys.add(layer.key);
    // 旧版的纵坐标相对顶部拼贴区，新版的纵横坐标都以纸宽为单位。
    const y = legacy && Number.isFinite(item.y) ? item.y * MIN_BOARD_HEIGHT / 100 : item.y;
    layers.push({ ...layer, ...position(layer, item.x, y) });
  }
  const textOffset = journal.textOffset === MIN_BOARD_HEIGHT || (legacy && layers.length) ? MIN_BOARD_HEIGHT : 0;
  return { version: LAYOUT_VERSION, paperId: getPaper(journal.paperId).id, textOffset, layers };
}

function boardHeight(journal) {
  return journal.layers.reduce((height, layer) => Math.max(height, layer.y + stickerRadius(layer)), MIN_BOARD_HEIGHT);
}

function toView(value) {
  const journal = normalize(value);
  return {
    ...journal,
    boardHeight: boardHeight(journal),
    textTop: journal.textOffset + TEXT_PADDING,
    paper: getPaper(journal.paperId),
    layers: journal.layers.map((layer) => {
      const sticker = stickers.getSticker(layer.stickerId);
      return { ...layer, src: sticker.src, name: sticker.name };
    }),
  };
}

module.exports = { TEMPLATE_ID, MIN_BOARD_HEIGHT, TEXT_PADDING, MAX_LAYERS, DEFAULT_SIZE, PAPERS, normalize, toView, position };
