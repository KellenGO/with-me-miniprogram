const stickers = require('./timeline-stickers.js');
const stickerMetrics = require('./journal-sticker-metrics.js');

const TEMPLATE_ID = 'custom';
const LAYOUT_VERSION = 2;
const MIN_BOARD_HEIGHT = 75;
const TEXT_PADDING = 6;
const FOOTER_HEIGHT = 10;
const MAX_LAYERS = 24;
const DEFAULT_SIZE = 26;
const MIN_SIZE = 10;
const MAX_SIZE = 46;
const UNDER_TEXT_OPACITY = 0.46;
const DEFAULT_SPACE_SIZE = 36;
const DEFAULT_SIDE_SIZE = 14;
const MAX_SPACE_SIZE = 60;
const MAX_SIDE_SIZE = 20;
const PAPERS = [
  ['ivory', '米白棉纸', '#FAF4E6'],
  ['blush', '浅粉薄纸', '#F5DDE0'],
  ['mist-blue', '雾蓝和纸', '#DEEAF1'],
  ['sage', '鼠尾草纸', '#E2EBDA'],
  ['honey-kraft', '蜂蜜牛皮纸', '#EED8B3'],
  ['violet-gray', '灰紫纸', '#E8DFEC'],
].map(([id, name, color]) => ({ id, name, color, src: '/images/paper/tex-' + id + '.jpg' }));
const SPACE_PAPERS = [
  { id: 'same', name: '同底板' },
  { id: 'clear', name: '透明', color: 'transparent' },
  ...PAPERS,
];
const REGIONS = [
  { id: 'head', name: '页首' }, { id: 'tail', name: '页尾' },
  { id: 'left', name: '左侧' }, { id: 'right', name: '右侧' },
];

function getPaper(id) {
  return PAPERS.find((paper) => paper.id === id) || PAPERS[0];
}

function clamp(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function geometry(layer) {
  return stickerMetrics.get(layer.stickerId, layer.size, layer.rotation);
}

function position(layer, x, y, boardHeight = Infinity) {
  const bounds = geometry(layer);
  return {
    x: clamp(x, -bounds.minX, 100 - bounds.maxX, 50),
    y: clamp(y, -bounds.minY, Math.max(-bounds.minY, boardHeight - bounds.maxY), MIN_BOARD_HEIGHT / 2),
  };
}

function normalizeSpace(value, max = MAX_SPACE_SIZE) {
  const space = value || {};
  return {
    size: clamp(Math.round(space.size), 0, max, 0),
    paperId: SPACE_PAPERS.some((paper) => paper.id === space.paperId) ? space.paperId : 'same',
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
    if (item.underText === true) layer.underText = true;
    keys.add(layer.key);
    // 旧版的纵坐标相对顶部拼贴区，新版的纵横坐标都以纸宽为单位。
    const y = legacy && Number.isFinite(item.y) ? item.y * MIN_BOARD_HEIGHT / 100 : item.y;
    layers.push({ ...layer, ...position(layer, item.x, y) });
  }
  const textOffset = journal.textOffset === MIN_BOARD_HEIGHT || (legacy && layers.length) ? MIN_BOARD_HEIGHT : 0;
  return {
    version: LAYOUT_VERSION, paperId: getPaper(journal.paperId).id, textOffset,
    head: normalizeSpace(journal.head), tail: normalizeSpace(journal.tail),
    left: normalizeSpace(journal.left, MAX_SIDE_SIZE), right: normalizeSpace(journal.right, MAX_SIDE_SIZE), layers,
  };
}

function toView(value, presetColor) {
  const journal = normalize(value);
  const paper = getPaper(journal.paperId);
  const spaceBasePaper = presetColor ? { id: 'same', color: presetColor, src: '' } : paper;
  const spaces = {};
  for (const { id } of REGIONS) {
    const space = journal[id];
    spaces[id] = { ...space,
      paper: space.paperId === 'same' ? spaceBasePaper : SPACE_PAPERS.find((item) => item.id === space.paperId),
      clear: space.size > 0 && space.paperId === 'clear' };
  }
  const innerRatio = (100 - journal.left.size - journal.right.size) / 100;
  const stickerBottom = journal.layers.reduce((height, layer) => Math.max(height, layer.y + geometry(layer).maxY), 0);
  const presetHeight = Math.max(0, stickerBottom - journal.head.size - journal.tail.size);
  const underText = {};
  return {
    ...journal,
    ...spaces,
    paper,
    spaceBasePaper,
    presetHeight: presetHeight / innerRatio,
    underText,
    innerRatio,
    hasClearSpace: REGIONS.some(({ id }) => spaces[id].clear),
    footerHeight: FOOTER_HEIGHT / innerRatio,
    boardHeight: Math.max(MIN_BOARD_HEIGHT, presetHeight - FOOTER_HEIGHT) / innerRatio,
    textTop: journal.textOffset / innerRatio + TEXT_PADDING,
    layers: journal.layers.map((layer) => {
      const sticker = stickers.getSticker(layer.stickerId);
      if (layer.underText) underText[layer.key] = true;
      const frame = geometry(layer);
      const [left, top, width, height] = frame.bounds;
      return { ...layer, src: sticker.src, name: sticker.name, opacity: layer.underText ? UNDER_TEXT_OPACITY : 1,
        frame, cropStyle: 'left:' + (-left / width * 100) + '%;top:' + (-top / height * 100) + '%;width:' +
          (frame.imageWidth / width * 100) + '%;height:' + (frame.imageHeight / height * 100) + '%;' };
    }),
  };
}

function withSpace(journal, region, patch, presetColor) {
  const current = journal[region];
  const side = region === 'left' || region === 'right';
  const space = normalizeSpace({ ...current, ...patch }, side ? MAX_SIDE_SIZE : MAX_SPACE_SIZE);
  const dy = region === 'head' ? space.size - current.size : 0;
  const layers = dy ? journal.layers.map((layer) => ({ ...layer, y: layer.y + dy })) : journal.layers;
  return toView({ ...journal, [region]: space, layers }, presetColor);
}

module.exports = {
  TEMPLATE_ID, MIN_BOARD_HEIGHT, TEXT_PADDING, FOOTER_HEIGHT, MAX_LAYERS, DEFAULT_SIZE,
  UNDER_TEXT_OPACITY, DEFAULT_SPACE_SIZE, DEFAULT_SIDE_SIZE, MAX_SPACE_SIZE, MAX_SIDE_SIZE, PAPERS, SPACE_PAPERS, REGIONS,
  normalize, toView, withSpace, position,
};
