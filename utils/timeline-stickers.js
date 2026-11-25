const JOURNAL = 'journal/';
const PAPER = 'paper/s-';
const EXTRA = 'timeline-stickers/';

const GROUPS = [
  ['猫狗', JOURNAL, '.png', [
    ['camera-dog', '拍照小狗'],
    ['flower-kitten', '抱花小猫'],
    ['ribbon-dog', '蝴蝶结小狗'],
    ['book-nap-kitten', '午睡小猫'],
    ['umbrella-pets', '雨伞下的猫狗'],
    ['envelope-kitten', '信封小猫'],
    ['back-to-back', '背靠背的猫狗'],
    ['corner-kitten', '探头小猫', PAPER],
    ['moon-kitten', '月亮小猫', PAPER],
    ['grumpy-yarn-kitten', '毛线团小猫', EXTRA],
    ['stretch-dog', '伸懒腰小狗', EXTRA],
  ]],
  ['日常四季', PAPER, '.png', [
    ['steamy-coffee', '热咖啡', JOURNAL],
    ['toast-bite', '吐司'],
    ['striped-socks', '条纹袜', EXTRA],
    ['tangled-earbuds', '缠绕的耳机', EXTRA],
    ['cherry-twig', '樱花枝'],
    ['wildflower', '小野花'],
    ['ginkgo-leaves', '银杏叶'],
    ['wave-and-shell', '海浪与贝壳', EXTRA],
    ['snowy-pine', '积雪松枝', EXTRA],
  ]],
  ['手账', JOURNAL, '.png', [
    ['heart-wax', '爱心火漆'],
    ['washi-tape', '和纸胶带'],
    ['paperclip', '回形针'],
    ['tiny-stars', '小星星'],
    ['ink-paw-trail', '小爪印'],
    ['ribbon-bow', '丝带蝴蝶结', PAPER],
    ['blue-tissue', '蓝色薄纸', PAPER],
    ['airmail-waves', '航空邮戳', PAPER],
    ['cotton-knot', '棉绳结', EXTRA],
    ['kraft-and-thread', '牛皮纸与线绳', EXTRA],
    ['petal-vellum', '花瓣描图纸', EXTRA],
    ['torn-memo', '撕边便签', EXTRA],
  ]],
  ['表情', EXTRA, '.jpg', [
    ['postcat-panic', '邮差猫 · 慌张'],
    ['postcat-rush', '邮差猫 · 飞奔'],
    ['postcat-surprised', '邮差猫 · 惊喜'],
    ['postcat-proud', '邮差猫 · 得意'],
    ['teacat-curious', '喝茶猫 · 试探'],
    ['teacat-sleepy', '喝茶猫 · 犯困'],
    ['teacat-cup', '喝茶猫 · 抱杯'],
    ['teacat-tongue', '喝茶猫 · 吐舌'],
    ['schoolmates-flowers', '放学搭档 · 送花'],
    ['schoolmates-laugh', '放学搭档 · 笑成一团'],
    ['schoolmates-stunned', '放学搭档 · 愣住'],
    ['schoolmates-run', '放学搭档 · 奔跑'],
  ]],
  ['信纸配件', 'stationery/', '.png', [
    ['env-pet', '信封小动物'],
    ['env-emblem', '信封徽章'],
    ['env-pocket', '信封前袋'],
    ['lined-pet', '信纸小动物'],
    ['note-duck', '作业本小鸭'],
    ['note-bar', '作业本顶条'],
    ['note-footer', '作业本页脚'],
    ['botanical-sprig', '花笺枝叶'],
    ['botanical-seal', '花笺印章'],
    ['autumn-stamp', '秋日邮票'],
    ['autumn-strap', '手账束带'],
    ['grid-stamp', '方格本印章'],
    ['grid-clip', '方格本纸夹'],
    ['night-moon', '夜信月亮'],
    ['night-stars', '夜信星星'],
    ['polaroid-cam', '拍立得相机'],
    ['polaroid-tape', '拍立得胶带'],
    ['post-stamp-left', '明信片左邮票'],
    ['post-stamp-right', '明信片右邮票'],
    ['post-twine', '明信片麻绳'],
    ['post-barcode', '明信片条码'],
    ['ticket-seal', '车票印章'],
    ['ticket-barcode', '车票条码'],
    ['scrapbook-tape', '便利贴胶带'],
    ['scrapbook-heart', '便利贴爱心'],
  ]],
].map(function ([name, folder, ext, entries], groupIndex) {
  const items = entries.map(function ([id, label, srcFolder]) {
    return { id: id, name: label, src: '/images/' + (srcFolder || folder) + id + ext, groupIndex: groupIndex };
  });
  const rows = Math.ceil((items.length + 1) / 5);
  return { name: name, items: items, gridHeight: rows * 102 - 10 };
});

const STICKERS = [].concat(...GROUPS.map(function (group) { return group.items; }));
const STICKER_MAP = Object.create(null);
STICKERS.forEach(function (sticker) {
  STICKER_MAP[sticker.id] = sticker;
});

function getSticker(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(STICKER_MAP, id) ? STICKER_MAP[id] : null;
}

const LEGACY_STICKERS = ['camera-dog', 'flower-kitten', 'steamy-coffee', 'ribbon-dog'].map(getSticker);

function forRecord(item, useLegacy) {
  if (!item || typeof item !== 'object') return null;
  // 空字符串表示用户明确选择不贴，只有缺少字段的旧信保留自动贴纸。
  if (item.stickerId !== undefined) return getSticker(item.stickerId);
  if (!useLegacy || !item._id) return null;

  // 用记录 ID 固定旧信的贴纸，置顶或调整月份时不会换图案。
  const id = String(item._id);
  let index = 0;
  for (let i = 0; i < id.length; i += 1) index = (index * 31 + id.charCodeAt(i)) % LEGACY_STICKERS.length;
  return LEGACY_STICKERS[index];
}

function resolveSide(side) {
  return side === 'left' ? 'left' : 'right';
}

module.exports = { GROUPS, STICKERS, getSticker, forRecord, resolveSide };
