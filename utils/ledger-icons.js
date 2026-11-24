/**
 * 日常记账 · 分类夹图标库（Lucide 官方图标 ID 清单，纯函数）。
 *
 * 图标 PNG 存放在独立分包 pages/ledger/icons/ 下，通过 tools/fetch_icons.js 生成，
 * 不占用主包空间；分组仅用于图标选择器按场景浏览，不代表预设记账模板。
 */

const DEFAULT_LEDGER_ICON = 'tag';

const LEDGER_ICON_GROUPS = [
  {
    title: '饮食',
    items: [
      { id: 'utensils' },
      { id: 'coffee' },
      { id: 'cup-soda' },
      { id: 'cake-slice' },
      { id: 'pizza' },
      { id: 'soup' },
      { id: 'ice-cream-cone' },
      { id: 'apple' },
      { id: 'wine' },
      { id: 'beer' },
    ],
  },
  {
    title: '出行',
    items: [
      { id: 'bus' },
      { id: 'train-front' },
      { id: 'car' },
      { id: 'bike' },
      { id: 'plane' },
      { id: 'fuel' },
      { id: 'footprints' },
      { id: 'map-pin' },
    ],
  },
  {
    title: '购物',
    items: [
      { id: 'shopping-bag' },
      { id: 'shopping-cart' },
      { id: 'shirt' },
      { id: 'gift' },
      { id: 'gem' },
      { id: 'watch' },
      { id: 'glasses' },
      { id: 'package' },
      { id: 'tag' },
      { id: 'sparkles' },
    ],
  },
  {
    title: '居家',
    items: [
      { id: 'house' },
      { id: 'bed' },
      { id: 'lamp' },
      { id: 'sofa' },
      { id: 'bath' },
      { id: 'wrench' },
      { id: 'zap' },
      { id: 'droplets' },
    ],
  },
  {
    title: '娱乐',
    items: [
      { id: 'gamepad-2' },
      { id: 'film' },
      { id: 'disc-3' },
      { id: 'headphones' },
      { id: 'ticket' },
      { id: 'camera' },
      { id: 'palette' },
      { id: 'dumbbell' },
    ],
  },
  {
    title: '学习',
    items: [
      { id: 'book-open' },
      { id: 'graduation-cap' },
      { id: 'pencil' },
      { id: 'laptop' },
      { id: 'smartphone' },
      { id: 'briefcase' },
      { id: 'printer' },
      { id: 'paperclip' },
    ],
  },
  {
    title: '生活',
    items: [
      { id: 'heart' },
      { id: 'pill' },
      { id: 'stethoscope' },
      { id: 'paw-print' },
      { id: 'flower-2' },
      { id: 'piggy-bank' },
      { id: 'coins' },
      { id: 'credit-card' },
    ],
  },
];

const LEDGER_ICONS = [];
const LEDGER_ICON_SET = Object.create(null);

LEDGER_ICON_GROUPS.forEach(function (group) {
  (group.items || []).forEach(function (item) {
    if (!item || !item.id || LEDGER_ICON_SET[item.id]) return;
    LEDGER_ICON_SET[item.id] = true;
    LEDGER_ICONS.push(item.id);
  });
});

function isValidLedgerIcon(id) {
  return Boolean(typeof id === 'string' && Object.prototype.hasOwnProperty.call(LEDGER_ICON_SET, id));
}

function iconSrc(id) {
  const safe = isValidLedgerIcon(id) ? id : DEFAULT_LEDGER_ICON;
  return '/pages/ledger/icons/' + safe + '.png';
}

module.exports = {
  DEFAULT_LEDGER_ICON: DEFAULT_LEDGER_ICON,
  LEDGER_ICON_GROUPS: LEDGER_ICON_GROUPS,
  LEDGER_ICONS: LEDGER_ICONS,
  isValidLedgerIcon: isValidLedgerIcon,
  iconSrc: iconSrc,
};
