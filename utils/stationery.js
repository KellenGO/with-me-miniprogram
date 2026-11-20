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
  { id: 'notebook', name: '作业本', defaultFont: 'cute', deskBg: '#EDF2E6', navBg: '#EDF2E6', navText: '#000000', paperBg: '#FDFDF6', inkColor: '#3D463E', accentColor: '#3C7A47', mutedColor: '#7B9B7E', ruled: 'solid', linePitchPx: 32, thumbType: 'notebook', isDarkPaper: false },
  { id: 'autumn', name: '手账', defaultFont: 'serif', deskBg: '#F2B46D', navBg: '#F2B46D', navText: '#000000', paperBg: '#FAF6EE', inkColor: '#6F3B20', accentColor: '#8B3E16', mutedColor: '#A97954', ruled: 'none', linePitchPx: 32, thumbType: 'autumn', isDarkPaper: false },
  { id: 'postcard', name: '明信片', defaultFont: 'handwrite', deskBg: '#F4DFB0', navBg: '#F4DFB0', navText: '#000000', paperBg: '#FCE7B8', inkColor: '#1F1B18', accentColor: '#C45335', mutedColor: '#B39B74', ruled: 'none', linePitchPx: 32, thumbType: 'postcard', isDarkPaper: false },
  { id: 'grid', name: '方格本', defaultFont: 'cute', deskBg: '#DCE6F4', navBg: '#DCE6F4', navText: '#000000', paperBg: '#FBFCFF', inkColor: '#2B3A4E', accentColor: '#4A76B8', mutedColor: '#8B9EB8', ruled: 'grid', linePitchPx: 32, thumbType: 'grid', isDarkPaper: false },
  { id: 'ticket', name: '车票', defaultFont: 'serif', deskBg: '#EEDAD6', navBg: '#EEDAD6', navText: '#000000', paperBg: '#FFF8F5', inkColor: '#422B29', accentColor: '#B84D52', mutedColor: '#A88284', ruled: 'none', linePitchPx: 32, thumbType: 'ticket', isDarkPaper: false },
  { id: 'polaroid', name: '拍立得', defaultFont: 'handwrite', deskBg: '#DFE3E8', navBg: '#DFE3E8', navText: '#000000', paperBg: '#FFFFFF', inkColor: '#2D3138', accentColor: '#5B6C86', mutedColor: '#909AA8', ruled: 'none', linePitchPx: 32, thumbType: 'polaroid', isDarkPaper: false },
  { id: 'botanical', name: '花笺', defaultFont: 'xiaowei', deskBg: '#DCE7DF', navBg: '#DCE7DF', navText: '#000000', paperBg: '#FCFBF7', inkColor: '#2E3D34', accentColor: '#598268', mutedColor: '#8CA394', ruled: 'dotted', linePitchPx: 32, thumbType: 'botanical', isDarkPaper: false },
  { id: 'night', name: '夜信', defaultFont: 'serif', deskBg: '#151B2E', navBg: '#151B2E', navText: '#ffffff', paperBg: '#1E2640', inkColor: '#EEF2FA', accentColor: '#E6C47A', mutedColor: '#98A4C6', ruled: 'none', linePitchPx: 32, thumbType: 'night', isDarkPaper: true },
  { id: 'scrapbook', name: '便利贴', defaultFont: 'ballpoint', deskBg: '#EAE1D2', navBg: '#EAE1D2', navText: '#000000', paperBg: '#FFF9D6', inkColor: '#3A3428', accentColor: '#B85C76', mutedColor: '#A39478', ruled: 'solid', linePitchPx: 32, thumbType: 'scrapbook', isDarkPaper: false },
];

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
  TEMPLATE_MAP: TEMPLATE_MAP,
  resolveTemplateId: resolveTemplateId,
  getTemplate: getTemplate,
  resolveAlign: resolveAlign,
  formatLetterDate: formatLetterDate,
  buildLetterViewModel: buildLetterViewModel,
};
