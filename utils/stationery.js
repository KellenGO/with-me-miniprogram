/**
 * 信纸模板配置与日期格式化。纯函数，不碰 wx.*，方便 tools/test.js 单测。
 */
const time = require('./time.js');

const MOODS = [
  { key: 'happy', emoji: '😊', text: '开心' },
  { key: 'love', emoji: '🥰', text: '想你' },
  { key: 'calm', emoji: '😌', text: '平静' },
  { key: 'tired', emoji: '😪', text: '累了' },
  { key: 'sad', emoji: '🥲', text: '难过' },
  { key: 'angry', emoji: '😤', text: '生气' },
];

const DEFAULT_TEMPLATE_ID = 'lined';

const TEMPLATES = [
  { id: 'envelope', name: '信封', defaultFont: 'handwrite', deskBg: '#769DD0', navBg: '#769DD0', navText: '#ffffff', paperBg: '#FFF7DC', inkColor: '#3A2E2B', accentColor: '#5B4343', mutedColor: '#9C8A7A', ruled: 'none', linePitchPx: 32, thumbType: 'envelope', isDarkPaper: false },
  { id: 'calendar', name: '日历', defaultFont: 'cute', deskBg: '#F4F1E8', navBg: '#F4F1E8', navText: '#000000', paperBg: '#FFFEF7', inkColor: '#4E373E', accentColor: '#5E3E4B', mutedColor: '#A79999', ruled: 'none', linePitchPx: 32, thumbType: 'calendar', isDarkPaper: false },
  { id: 'lined', name: '信纸', defaultFont: 'cute', deskBg: '#E8DEC8', navBg: '#E8DEC8', navText: '#000000', paperBg: '#FFFCF2', inkColor: '#3B4559', accentColor: '#7D879A', mutedColor: '#9EA7B5', ruled: 'dotted', linePitchPx: 32, thumbType: 'lined', isDarkPaper: false },
  { id: 'notebook', name: '作业本', defaultFont: 'xiaolai', deskBg: '#EDF2E6', navBg: '#EDF2E6', navText: '#000000', paperBg: '#FDFDF6', inkColor: '#3D463E', accentColor: '#3C7A47', mutedColor: '#7B9B7E', ruled: 'solid', linePitchPx: 32, thumbType: 'notebook', isDarkPaper: false },
  { id: 'autumn', name: '手账', defaultFont: 'handwrite', deskBg: '#F2B46D', navBg: '#F2B46D', navText: '#000000', paperBg: '#FAF6EE', inkColor: '#6F3B20', accentColor: '#8B3E16', mutedColor: '#A97954', ruled: 'none', linePitchPx: 32, thumbType: 'autumn', isDarkPaper: false },
  { id: 'postcard', name: '明信片', defaultFont: 'handwrite', deskBg: '#F4DFB0', navBg: '#F4DFB0', navText: '#000000', paperBg: '#FCE7B8', inkColor: '#1F1B18', accentColor: '#C45335', mutedColor: '#B39B74', ruled: 'none', linePitchPx: 32, thumbType: 'postcard', isDarkPaper: false },
  { id: 'grid', name: '方格本', defaultFont: 'marker', deskBg: '#DCE6F4', navBg: '#DCE6F4', navText: '#000000', paperBg: '#FBFCFF', inkColor: '#2B3A4E', accentColor: '#4A76B8', mutedColor: '#8B9EB8', ruled: 'grid', linePitchPx: 32, thumbType: 'grid', isDarkPaper: false },
  { id: 'ticket', name: '车票', defaultFont: 'kuaile', deskBg: '#EEDAD6', navBg: '#EEDAD6', navText: '#000000', paperBg: '#FFF8F5', inkColor: '#422B29', accentColor: '#B84D52', mutedColor: '#A88284', ruled: 'none', linePitchPx: 32, thumbType: 'ticket', isDarkPaper: false },
  { id: 'polaroid', name: '拍立得', defaultFont: 'cute', deskBg: '#DFE3E8', navBg: '#DFE3E8', navText: '#000000', paperBg: '#FFFFFF', inkColor: '#2D3138', accentColor: '#5B6C86', mutedColor: '#909AA8', ruled: 'none', linePitchPx: 32, thumbType: 'polaroid', isDarkPaper: false },
  { id: 'botanical', name: '花笺', defaultFont: 'xiaolai', deskBg: '#DCE7DF', navBg: '#DCE7DF', navText: '#000000', paperBg: '#FCFBF7', inkColor: '#2E3D34', accentColor: '#598268', mutedColor: '#8CA394', ruled: 'dotted', linePitchPx: 32, thumbType: 'botanical', isDarkPaper: false },
  { id: 'night', name: '夜信', defaultFont: 'serif', deskBg: '#151B2E', navBg: '#151B2E', navText: '#ffffff', paperBg: '#1E2640', inkColor: '#EEF2FA', accentColor: '#E6C47A', mutedColor: '#98A4C6', ruled: 'none', linePitchPx: 32, thumbType: 'night', isDarkPaper: true },
  { id: 'scrapbook', name: '便利贴', defaultFont: 'ballpoint', deskBg: '#EAE1D2', navBg: '#EAE1D2', navText: '#000000', paperBg: '#FFF9D6', inkColor: '#3A3428', accentColor: '#B85C76', mutedColor: '#A39478', ruled: 'solid', linePitchPx: 32, thumbType: 'scrapbook', isDarkPaper: false },
  { id: 'cloudnote', name: '云蓝便签', defaultFont: 'handwrite', deskBg: '#E4EDF7', navBg: '#E4EDF7', navText: '#000000', paperBg: '#FFFAF0', inkColor: '#425170', accentColor: '#6B7FA3', mutedColor: '#9AA9C4', ruled: 'none', linePitchPx: 32, thumbType: 'cloudnote', isDarkPaper: false,
    slice: { key: 'cloud-blue-note', ext: 'png', tex: 'mist-blue', width: 687, topH: 286, bottomH: 239, left: 14, right: 14, top: 20, bottom: 15, decor: [{ k: 'moon-kitten', a: 'b', x: 64, y: -3, w: 27, r: 4 }, { k: 'tiny-stars', a: 't', x: 68, y: 1, w: 15, r: 10 }, { k: 'ribbon-bow', a: 't', x: 1, y: -4, w: 23, r: -12 }] } },
  { id: 'pinknote', name: '粉色叠笺', defaultFont: 'handwrite', deskBg: '#F6E6EA', navBg: '#F6E6EA', navText: '#000000', paperBg: '#FFFAF0', inkColor: '#5A4650', accentColor: '#B0687F', mutedColor: '#B8A0A8', ruled: 'none', linePitchPx: 32, thumbType: 'pinknote', isDarkPaper: false,
    slice: { key: 'pink-offset-note', ext: 'png', tex: 'blush', width: 727, topH: 359, bottomH: 300, left: 19, right: 16, top: 22, bottom: 17, decor: [{ k: 'cherry-twig', a: 't', x: 56, y: -4, w: 36, r: 6 }, { k: 'heart-wax', a: 'b', x: 5, y: 0, w: 15, r: -8 }, { k: 'washi-tape', a: 't', x: -3, y: 2, w: 24, r: -18 }] } },
  { id: 'clipnote', name: '纸夹描图', defaultFont: 'handwrite', deskBg: '#EDEAE4', navBg: '#EDEAE4', navText: '#000000', paperBg: '#FFFAF0', inkColor: '#43485A', accentColor: '#6C7DA0', mutedColor: '#A3A59F', ruled: 'none', linePitchPx: 32, thumbType: 'clipnote', isDarkPaper: false,
    slice: { key: 'clipped-tracing-note', ext: 'png', tex: 'ivory', width: 728, topH: 375, bottomH: 314, left: 16, right: 16, top: 22, bottom: 16, decor: [{ k: 'book-nap-kitten', a: 'b', x: 50, y: -2, w: 42, r: -2 }, { k: 'wildflower', a: 't', x: 80, y: 2, w: 12, r: 8 }, { k: 'ink-paw-trail', a: 'b', x: 3, y: 2, w: 17, r: 0 }] } },
  { id: 'indexnote', name: '蓝签索引', defaultFont: 'handwrite', deskBg: '#E8E4F0', navBg: '#E8E4F0', navText: '#000000', paperBg: '#FFFAF0', inkColor: '#3F4B68', accentColor: '#6F8CB8', mutedColor: '#A3A6BC', ruled: 'none', linePitchPx: 32, thumbType: 'indexnote', isDarkPaper: false,
    slice: { key: 'blue-index-note', ext: 'png', tex: 'violet-gray', width: 746, topH: 374, bottomH: 313, left: 14, right: 22, top: 20, bottom: 16, decor: [{ k: 'back-to-back', a: 'b', x: 54, y: -2, w: 38, r: 0 }, { k: 'blue-tissue', a: 't', x: 2, y: -2, w: 32, r: -6 }, { k: 'tiny-stars', a: 't', x: 64, y: 2, w: 13, r: -8 }] } },
  { id: 'tapenote', name: '胶带信笺', defaultFont: 'handwrite', deskBg: '#F3E8E6', navBg: '#F3E8E6', navText: '#000000', paperBg: '#FFFAF0', inkColor: '#574650', accentColor: '#B0687F', mutedColor: '#B9A3A5', ruled: 'none', linePitchPx: 32, thumbType: 'tapenote', isDarkPaper: false,
    slice: { key: 'taped-pink-note', ext: 'png', tex: 'honey-kraft', width: 746, topH: 342, bottomH: 286, left: 19, right: 15, top: 22, bottom: 16, decor: [{ k: 'flower-kitten', a: 'b', x: 58, y: -2, w: 28, r: 3 }, { k: 'airmail-waves', a: 't', x: 46, y: 3, w: 28, r: -4 }, { k: 'ribbon-bow', a: 'b', x: 1, y: 1, w: 24, r: -10 }] } },
  { id: 'listnote', name: '蓝边清单', defaultFont: 'handwrite', deskBg: '#E6EDF4', navBg: '#E6EDF4', navText: '#000000', paperBg: '#FFFAF0', inkColor: '#3F4D68', accentColor: '#6B8DB5', mutedColor: '#9DAAC0', ruled: 'none', linePitchPx: 32, thumbType: 'listnote', isDarkPaper: false,
    slice: { key: 'bound-list-note', ext: 'png', tex: 'sage', width: 561, topH: 359, bottomH: 301, left: 14, right: 15, top: 22, bottom: 17, decor: [{ k: 'steamy-coffee', a: 'b', x: 62, y: 0, w: 23, r: 0 }, { k: 'toast-bite', a: 'b', x: 30, y: 2, w: 19, r: -12 }, { k: 'paperclip', a: 't', x: 80, y: -3, w: 9, r: 10 }] } },
  { id: 'pinkcollage', name: '粉蓝拼贴', defaultFont: 'handwrite', deskBg: '#EDCED3', navBg: '#EDCED3', navText: '#000000', paperBg: '#FFF8EB', inkColor: '#574653', accentColor: '#B0687F', mutedColor: '#B6A1A8', ruled: 'none', linePitchPx: 32, thumbType: 'pinkcollage', isDarkPaper: false,
    slice: { key: 'pink-blue-collage', ext: 'jpg', full: true, width: 1066, topH: 540, bottomH: 246, left: 12.8, right: 16.1, top: 48.3, bottom: 19.3, metaY: 40.8, decor: [{ k: 'umbrella-pets', a: 't', x: 50, y: 3, w: 38, r: 0 }, { k: 'ribbon-bow', a: 't', x: 9, y: 19, w: 22, r: -10 }, { k: 'tiny-stars', a: 'b', x: 3, y: 3, w: 13, r: 8 }] } },
  { id: 'bluenote', name: '蓝点线本', defaultFont: 'handwrite', deskBg: '#C7DFEE', navBg: '#C7DFEE', navText: '#000000', paperBg: '#FFF8EB', inkColor: '#3F4B68', accentColor: '#5F83AE', mutedColor: '#9AA9C4', ruled: 'none', linePitchPx: 32, thumbType: 'bluenote', isDarkPaper: false,
    slice: { key: 'blue-notebook', ext: 'jpg', full: true, width: 1066, topH: 440, bottomH: 186, left: 15.8, right: 10.9, top: 41.3, bottom: 19.3, metaY: 34.9, decor: [{ k: 'camera-dog', a: 't', x: 52, y: 2, w: 27, r: 4 }, { k: 'paperclip', a: 't', x: 30, y: 0, w: 8, r: -8 }, { k: 'wave-and-shell', a: 'b', x: 60, y: 1, w: 30, r: 0 }] } },
  { id: 'lilacvellum', name: '雾紫夹页', defaultFont: 'handwrite', deskBg: '#D8D0E2', navBg: '#D8D0E2', navText: '#000000', paperBg: '#FFF8EB', inkColor: '#4E4560', accentColor: '#7C6EA8', mutedColor: '#A99FBF', ruled: 'none', linePitchPx: 32, thumbType: 'lilacvellum', isDarkPaper: false,
    slice: { key: 'lilac-vellum', ext: 'jpg', full: true, width: 1066, topH: 520, bottomH: 308, left: 14.6, right: 14.6, top: 45.5, bottom: 19.5, metaY: 39.4, decor: [{ k: 'ginkgo-leaves', a: 't', x: 58, y: 1, w: 32, r: 6 }, { k: 'envelope-kitten', a: 'b', x: 58, y: 0, w: 30, r: -4 }, { k: 'petal-vellum', a: 't', x: 46, y: 13, w: 16, r: 10 }] } },
  { id: 'envpage', name: '信封夹页', defaultFont: 'handwrite', deskBg: '#F8E8CC', navBg: '#F8E8CC', navText: '#000000', paperBg: '#FFF8EB', inkColor: '#42505E', accentColor: '#5F83AE', mutedColor: '#A29D93', ruled: 'none', linePitchPx: 32, thumbType: 'envpage', isDarkPaper: false,
    slice: { key: 'envelope-page', ext: 'jpg', full: true, width: 1066, topH: 400, bottomH: 458, left: 17.3, right: 17.1, top: 36.6, bottom: 30.8, metaY: 30.5, decor: [{ k: 'corner-kitten', a: 't', x: 54, y: 16, w: 32, r: 0 }, { k: 'airmail-waves', a: 't', x: 6, y: 3, w: 26, r: -4 }, { k: 'heart-wax', a: 'b', x: 66, y: 3, w: 14, r: 6 }] } },
  { id: 'pocketlist', name: '随身清单', defaultFont: 'handwrite', deskBg: '#D8DFD2', navBg: '#D8DFD2', navText: '#000000', paperBg: '#FFF8EB', inkColor: '#3F4D5C', accentColor: '#5F83AE', mutedColor: '#9AA8B2', ruled: 'none', linePitchPx: 32, thumbType: 'pocketlist', isDarkPaper: false,
    slice: { key: 'pocket-list', ext: 'jpg', full: true, width: 1066, topH: 450, bottomH: 204, left: 13.7, right: 17.1, top: 36.1, bottom: 20.1, metaY: 29.8, decor: [{ k: 'steamy-coffee', a: 't', x: 7, y: 1, w: 17, r: 0 }, { k: 'striped-socks', a: 't', x: 62, y: 0, w: 17, r: 6 }, { k: 'ink-paw-trail', a: 'b', x: 64, y: 2, w: 16, r: 0 }] } },
  { id: 'openjournal', name: '手账对页', defaultFont: 'handwrite', deskBg: '#CFDEEA', navBg: '#CFDEEA', navText: '#000000', paperBg: '#FFF8EB', inkColor: '#524650', accentColor: '#B0687F', mutedColor: '#B6A1A8', ruled: 'none', linePitchPx: 32, thumbType: 'openjournal', isDarkPaper: false,
    slice: { key: 'open-journal', ext: 'jpg', full: true, width: 1066, topH: 460, bottomH: 244, left: 33, right: 8.8, top: 38, bottom: 6.9, metaY: 32.4, decor: [{ k: 'stretch-dog', a: 't', x: 3, y: 12, w: 26, r: 0 }, { k: 'grumpy-yarn-kitten', a: 't', x: 4, y: 50, w: 24, r: 0 }, { k: 'cotton-knot', a: 'b', x: 3, y: 9, w: 26, r: -6 }] } },
  { id: 'photojournal', name: '照片手账', defaultFont: 'handwrite', deskBg: '#EDE1D3', navBg: '#EDE1D3', navText: '#000000', paperBg: '#FFF8EB', inkColor: '#4A4358', accentColor: '#B0687F', mutedColor: '#B6A1A8', ruled: 'none', linePitchPx: 32, thumbType: 'photojournal', isDarkPaper: false,
    slice: { key: 'photo-journal', ext: 'jpg', full: true, width: 1066, topH: 680, bottomH: 232, left: 10.9, right: 14.4, top: 63, bottom: 19.9, metaY: 56.8, decor: [{ k: 'ribbon-dog', a: 't', x: 58, y: 5, w: 34, r: 0 }, { k: 'tiny-stars', a: 't', x: 60, y: 29, w: 14, r: 8 }], photo: { x: 18.2, y: 6, w: 35.9, h: 29.8, r: -7.8 } } },
];

/** 便签切片类模板 id 列表（letter-card / poster-canvas 共用同一套绘制） */
const SLICE_IDS = TEMPLATES.filter(function (t) { return t.slice; }).map(function (t) { return t.id; });

const TEMPLATE_MAP = Object.create(null);
TEMPLATES.forEach(function (t) { TEMPLATE_MAP[t.id] = t; });

const MONTH_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// 以 Date.getDay() 为下标：0 = 周日
const WEEK_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SEASONS = [
  { en: 'WINTER', cn: '冬', label: 'Snow falls softly on the quiet days.' },
  { en: 'SPRING', cn: '春', label: 'Blossoms wake the sleepy streets.' },
  { en: 'SUMMER', cn: '夏', label: 'Long days hum with warm light.' },
  { en: 'AUTUMN', cn: '秋', label: 'The leaves whisper stories of the year.' },
];

function resolveTemplateId(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(TEMPLATE_MAP, id)
    ? id
    : DEFAULT_TEMPLATE_ID;
}

function getTemplate(id) {
  return TEMPLATE_MAP[resolveTemplateId(id)];
}

function resolveAlign(align) {
  return align === 'center' ? 'center' : 'left';
}

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

function pad4(n) {
  const s = String(Math.max(0, Math.floor(Number(n) || 0)));
  if (s.length >= 4) return s;
  return ('0000' + s).slice(-4);
}

function seasonOf(month0) {
  if (month0 === 11 || month0 <= 1) return SEASONS[0];
  if (month0 <= 4) return SEASONS[1];
  if (month0 <= 7) return SEASONS[2];
  return SEASONS[3];
}

/** 把记录日期拆成各个模板版头要用的片段。 */
function formatLetterDate(dateStr, startDate) {
  const d = time.parseDate(dateStr) || time.startOfDay(new Date());
  const y = d.getFullYear();
  const m0 = d.getMonth();
  const day = d.getDate();
  const wd = d.getDay();
  const season = seasonOf(m0);
  const ticketDays = [];
  for (let i = -2; i <= 2; i += 1) {
    ticketDays.push({ key: 'w' + i, text: WEEK_EN[(wd + i + 7) % 7].toUpperCase(), active: i === 0 });
  }
  const start = time.parseDate(startDate);
  let together = 0;
  if (start) {
    const diff = time.daysBetween(start, d);
    together = diff >= 0 ? diff + 1 : 0;
  }
  return {
    year: y,
    month: m0 + 1,
    monthPad: pad2(m0 + 1),
    day: day,
    dayPad: pad2(day),
    monthEnShort: MONTH_EN[m0],
    monthEnUpper: MONTH_EN[m0].toUpperCase(),
    weekdayEnShort: WEEK_EN[wd],
    weekdayEnUpper: WEEK_EN[wd].toUpperCase(),
    slashDate: y + '/' + pad2(m0 + 1) + '/' + pad2(day),
    dotDate: y + '.' + pad2(m0 + 1) + pad2(day),
    dotFullDate: y + '.' + pad2(m0 + 1) + '.' + pad2(day),
    dashDate: y + '-' + pad2(m0 + 1) + '-' + pad2(day),
    envelopeDate: MONTH_EN[m0] + '.' + pad2(day) + '/' + y,
    cnMonthDay: (m0 + 1) + '月' + day + '日',
    cnFullDate: y + '年' + (m0 + 1) + '月' + day + '日',
    seasonEn: season.en,
    seasonCn: season.cn,
    seasonLabel: season.label,
    weekdayIndex: time.weekdayIndex(d),
    ticketDays: ticketDays,
    daysTogether: together,
    ticketNo: 'NO.' + pad4(together > 0 ? together : day),
  };
}

/** 列表 / 阅读页共用：给一条时光记录补齐信纸字段，兼容老数据。 */
function buildLetterViewModel(item, profile, fontCssFn) {
  const it = item || {};
  const p = profile || {};
  const templateId = resolveTemplateId(it.templateId);
  const tpl = TEMPLATE_MAP[templateId];
  const fontId = it.fontId || tpl.defaultFont;
  return {
    templateId: templateId,
    templateName: tpl.name,
    fontId: fontId,
    fontCss: typeof fontCssFn === 'function' ? fontCssFn(fontId) : '',
    align: resolveAlign(it.align),
    paperBg: tpl.paperBg,
    deskBg: tpl.deskBg,
    letterDate: formatLetterDate(it.date, p.startDate),
  };
}

module.exports = {
  MOODS: MOODS,
  DEFAULT_TEMPLATE_ID: DEFAULT_TEMPLATE_ID,
  TEMPLATES: TEMPLATES,
  SLICE_IDS: SLICE_IDS,
  TEMPLATE_MAP: TEMPLATE_MAP,
  resolveTemplateId: resolveTemplateId,
  getTemplate: getTemplate,
  resolveAlign: resolveAlign,
  formatLetterDate: formatLetterDate,
  buildLetterViewModel: buildLetterViewModel,
};
