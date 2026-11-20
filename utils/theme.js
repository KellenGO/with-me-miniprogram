/**
 * 暖纸复古手账主题皮肤定义（纯函数为主，wx.* 调用均有环境兜底）。
 *
 * 5 套主题皮肤：
 * - oat（奶油手账，默认）
 * - caramel（秋日焦糖）
 * - matcha（作业本绿）
 * - rose（樱花信笺）
 * - mist（蓝灰信封）
 *
 * 兼容旧版 8 色主题键自动迁移至对应皮肤。
 */

const DEFAULT_SKIN = 'oat';
const LOCAL_SKIN_KEY = 'withme_skin_v1';

const PINK_SEMANTIC = {
  pink: '#C4757B',
  pinkDeep: '#944D53',
  pinkSoft: '#F9ECEC',
  pinkLine: '#E8CCCE',
};

const SKINS = {
  oat: {
    key: 'oat',
    name: '奶油手账',
    tint: 'oat',
    taTint: 'rose',
    navBg: '#F5EFE4',
    bg: '#F5EFE4',
    bgDot: 'rgba(140, 118, 98, 0.22)',
    surface: '#FFFDF7',
    surfaceSoft: '#EFE7D8',
    surfacePink: '#FBF2F2',
    line: '#E3D9C8',
    lineStrong: '#CFC1AC',
    paperShadow: 'rgba(116, 94, 72, 0.14)',
    shadow: 'rgba(61, 49, 43, 0.06)',
    shadowDeep: 'rgba(61, 49, 43, 0.14)',
    ink: '#3D312B',
    inkMid: '#7A6C63',
    inkSoft: '#A39488',
    primary: '#8C6249',
    deep: '#684531',
    soft: '#F3EAE0',
    primaryLine: '#DECBB7',
    rgb: '140, 98, 73',
    gradA: '#A4785E',
    gradB: '#8C6249',
    btnA: '#9B6F56',
    btnB: '#8C6249',
    ta: '#C4757B',
    taDeep: '#944D53',
    taSoft: '#F9ECEC',
    taLine: '#E8CCCE',
    taRgb: '196, 117, 123',
    taGradA: '#D68D93',
    taGradB: '#C4757B',
    previewDesk: '#F5EFE4',
    previewPaper: '#FFFDF7',
    previewAccent: '#8C6249',
    previewSub: '#C4757B',
  },
  caramel: {
    key: 'caramel',
    name: '秋日焦糖',
    tint: 'caramel',
    taTint: 'rose',
    navBg: '#F4E5CE',
    bg: '#F4E5CE',
    bgDot: 'rgba(148, 96, 56, 0.22)',
    surface: '#FFFBF2',
    surfaceSoft: '#EEDAC0',
    surfacePink: '#FBEEEB',
    line: '#E2CEB3',
    lineStrong: '#CEB28E',
    paperShadow: 'rgba(130, 82, 42, 0.15)',
    shadow: 'rgba(71, 46, 30, 0.06)',
    shadowDeep: 'rgba(71, 46, 30, 0.14)',
    ink: '#472E1E',
    inkMid: '#7E5F4B',
    inkSoft: '#AA8D78',
    primary: '#B56537',
    deep: '#884620',
    soft: '#F9ECDC',
    primaryLine: '#E7C8AB',
    rgb: '181, 101, 55',
    gradA: '#CA7D4E',
    gradB: '#B56537',
    btnA: '#C17142',
    btnB: '#B56537',
    ta: '#C4756B',
    taDeep: '#954D45',
    taSoft: '#FAECEA',
    taLine: '#E9C8C4',
    taRgb: '196, 117, 107',
    taGradA: '#D58D84',
    taGradB: '#C4756B',
    previewDesk: '#F4E5CE',
    previewPaper: '#FFFBF2',
    previewAccent: '#B56537',
    previewSub: '#C4756B',
  },
  matcha: {
    key: 'matcha',
    name: '作业本绿',
    tint: 'matcha',
    taTint: 'caramel',
    navBg: '#ECF0E4',
    bg: '#ECF0E4',
    bgDot: 'rgba(85, 127, 90, 0.22)',
    surface: '#FDFDF7',
    surfaceSoft: '#E2E8D8',
    surfacePink: '#FBF0EE',
    line: '#D4DEC9',
    lineStrong: '#BAC8AC',
    paperShadow: 'rgba(74, 106, 78, 0.14)',
    shadow: 'rgba(49, 59, 50, 0.06)',
    shadowDeep: 'rgba(49, 59, 50, 0.14)',
    ink: '#313B32',
    inkMid: '#647266',
    inkSoft: '#919E92',
    primary: '#557F5A',
    deep: '#3B5F40',
    soft: '#EAF1E6',
    primaryLine: '#C2D5BE',
    rgb: '85, 127, 90',
    gradA: '#6F9974',
    gradB: '#557F5A',
    btnA: '#628C67',
    btnB: '#557F5A',
    ta: '#C47D6E',
    taDeep: '#955447',
    taSoft: '#FAEEEB',
    taLine: '#E9CDC7',
    taRgb: '196, 125, 110',
    taGradA: '#D49487',
    taGradB: '#C47D6E',
    previewDesk: '#ECF0E4',
    previewPaper: '#FDFDF7',
    previewAccent: '#557F5A',
    previewSub: '#C47D6E',
  },
  rose: {
    key: 'rose',
    name: '樱花信笺',
    tint: 'rose',
    taTint: 'mist',
    navBg: '#F6EAE8',
    bg: '#F6EAE8',
    bgDot: 'rgba(185, 111, 123, 0.22)',
    surface: '#FFFCF9',
    surfaceSoft: '#EFE0DE',
    surfacePink: '#F9ECEE',
    line: '#E8D4D2',
    lineStrong: '#D6B8B6',
    paperShadow: 'rgba(150, 92, 100, 0.14)',
    shadow: 'rgba(69, 49, 52, 0.06)',
    shadowDeep: 'rgba(69, 49, 52, 0.14)',
    ink: '#453134',
    inkMid: '#7D6568',
    inkSoft: '#A68E91',
    primary: '#B96F7B',
    deep: '#8D4B56',
    soft: '#F9ECEE',
    primaryLine: '#E9C8CE',
    rgb: '185, 111, 123',
    gradA: '#CC8792',
    gradB: '#B96F7B',
    btnA: '#C37B87',
    btnB: '#B96F7B',
    ta: '#6A84A4',
    taDeep: '#4B627E',
    taSoft: '#EDF2F7',
    taLine: '#CBD7E5',
    taRgb: '106, 132, 164',
    taGradA: '#839CB9',
    taGradB: '#6A84A4',
    previewDesk: '#F6EAE8',
    previewPaper: '#FFFCF9',
    previewAccent: '#B96F7B',
    previewSub: '#6A84A4',
  },
  mist: {
    key: 'mist',
    name: '蓝灰信封',
    tint: 'mist',
    taTint: 'rose',
    navBg: '#EAEFF4',
    bg: '#EAEFF4',
    bgDot: 'rgba(94, 126, 164, 0.22)',
    surface: '#FFFDF8',
    surfaceSoft: '#E1E8EF',
    surfacePink: '#FBF0F1',
    line: '#D2DCE6',
    lineStrong: '#B8C7D6',
    paperShadow: 'rgba(74, 98, 126, 0.14)',
    shadow: 'rgba(49, 57, 70, 0.06)',
    shadowDeep: 'rgba(49, 57, 70, 0.14)',
    ink: '#313946',
    inkMid: '#646F7F',
    inkSoft: '#919CAB',
    primary: '#5E7EA4',
    deep: '#415D80',
    soft: '#ECF1F6',
    primaryLine: '#C4D4E5',
    rgb: '94, 126, 164',
    gradA: '#7896B9',
    gradB: '#5E7EA4',
    btnA: '#6B8AAF',
    btnB: '#5E7EA4',
    ta: '#C27A86',
    taDeep: '#92515D',
    taSoft: '#F9ECEE',
    taLine: '#E8CBD0',
    taRgb: '194, 122, 134',
    taGradA: '#D3919C',
    taGradB: '#C27A86',
    previewDesk: '#EAEFF4',
    previewPaper: '#FFFDF8',
    previewAccent: '#5E7EA4',
    previewSub: '#C27A86',
  },
};

const SKIN_LIST = [
  SKINS.oat,
  SKINS.caramel,
  SKINS.matcha,
  SKINS.rose,
  SKINS.mist,
];

const LEGACY_SKIN_MAP = {
  blue: 'mist',
  teal: 'mist',
  pink: 'rose',
  berry: 'rose',
  mint: 'matcha',
  amber: 'caramel',
  peach: 'caramel',
  lavender: 'oat',
};

function isValidTheme(key) {
  return Boolean(key && Object.prototype.hasOwnProperty.call(SKINS, key));
}

function getTheme(key) {
  return isValidTheme(key) ? SKINS[key] : SKINS[DEFAULT_SKIN];
}

function defaultThemeForGender(_gender, fallback) {
  if (isValidTheme(fallback)) return fallback;
  if (fallback && Object.prototype.hasOwnProperty.call(LEGACY_SKIN_MAP, fallback)) {
    return LEGACY_SKIN_MAP[fallback];
  }
  return DEFAULT_SKIN;
}

function resolveTheme(themeKey, _gender, fallback) {
  if (isValidTheme(themeKey)) return themeKey;
  if (themeKey && Object.prototype.hasOwnProperty.call(LEGACY_SKIN_MAP, themeKey)) {
    return LEGACY_SKIN_MAP[themeKey];
  }
  return defaultThemeForGender(_gender, fallback);
}

function tintOf(themeKey) {
  return getTheme(resolveTheme(themeKey, '', DEFAULT_SKIN)).tint;
}

function normalizeGender(val) {
  return val === 'male' || val === 'female' ? val : '';
}

function readLocalSkin() {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      const val = wx.getStorageSync(LOCAL_SKIN_KEY);
      if (isValidTheme(val)) return val;
    }
  } catch (e) {
    /* 忽略本地读取异常 */
  }
  return '';
}

function writeLocalSkin(key) {
  if (!isValidTheme(key)) return;
  try {
    if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
      wx.setStorageSync(LOCAL_SKIN_KEY, key);
    }
  } catch (e) {
    /* 忽略本地写入异常 */
  }
}

function buildThemeStyle(skinKey) {
  const s = getTheme(resolveTheme(skinKey, '', DEFAULT_SKIN));
  return [
    '--bg:' + s.bg,
    '--bg-dot:' + s.bgDot,
    '--surface:' + s.surface,
    '--surface-soft:' + s.surfaceSoft,
    '--surface-pink:' + s.surfacePink,
    '--line:' + s.line,
    '--line-strong:' + s.lineStrong,
    '--paper-shadow:' + s.paperShadow,
    '--shadow:' + s.shadow,
    '--shadow-deep:' + s.shadowDeep,
    '--ink:' + s.ink,
    '--ink-mid:' + s.inkMid,
    '--ink-soft:' + s.inkSoft,
    '--primary:' + s.primary,
    '--primary-deep:' + s.deep,
    '--primary-soft:' + s.soft,
    '--primary-line:' + s.primaryLine,
    '--primary-rgb:' + s.rgb,
    '--primary-grad-a:' + s.gradA,
    '--primary-grad-b:' + s.gradB,
    '--primary-btn-a:' + s.btnA,
    '--primary-btn-b:' + s.btnB,
    '--primary-shadow:rgba(' + s.rgb + ',0.22)',
    '--primary-glow:rgba(' + s.rgb + ',0.08)',
    '--primary-border:rgba(' + s.rgb + ',0.44)',
    '--ta:' + s.ta,
    '--ta-deep:' + s.taDeep,
    '--ta-soft:' + s.taSoft,
    '--ta-line:' + s.taLine,
    '--ta-rgb:' + s.taRgb,
    '--ta-grad-a:' + s.taGradA,
    '--ta-grad-b:' + s.taGradB,
    '--ta-shadow:rgba(' + s.taRgb + ',0.22)',
    '--ta-glow:rgba(' + s.taRgb + ',0.08)',
    '--ta-border:rgba(' + s.taRgb + ',0.44)',
    '--pink:' + PINK_SEMANTIC.pink,
    '--pink-deep:' + PINK_SEMANTIC.pinkDeep,
    '--pink-soft:' + PINK_SEMANTIC.pinkSoft,
    '--pink-line:' + PINK_SEMANTIC.pinkLine,
  ].join(';') + ';';
}

function applyFromProfile(profile) {
  const p = profile || {};
  let skinKey = DEFAULT_SKIN;
  if (isValidTheme(p.momoTheme)) {
    skinKey = p.momoTheme;
  } else {
    const localSkin = readLocalSkin();
    if (isValidTheme(localSkin)) {
      skinKey = localSkin;
    } else {
      skinKey = resolveTheme(p.momoTheme, '', DEFAULT_SKIN);
    }
  }
  const skin = getTheme(skinKey);
  return {
    skinKey: skin.key,
    myTheme: skin.key,
    taTheme: skin.taTint,
    myTint: skin.tint,
    taTint: skin.taTint,
    navBg: skin.navBg,
    themeStyle: buildThemeStyle(skin.key),
  };
}

function syncNavBar(skinKey) {
  const skin = getTheme(resolveTheme(skinKey, '', DEFAULT_SKIN));
  try {
    if (typeof wx !== 'undefined' && typeof wx.setNavigationBarColor === 'function') {
      wx.setNavigationBarColor({
        frontColor: '#000000',
        backgroundColor: skin.navBg,
        animation: { duration: 160, timingFunc: 'easeIn' },
      });
    }
  } catch (e) {
    /* 忽略导航栏颜色同步异常 */
  }
}

module.exports = {
  DEFAULT_SKIN: DEFAULT_SKIN,
  SKINS: SKINS,
  THEMES: SKINS,
  SKIN_LIST: SKIN_LIST,
  THEME_LIST: SKIN_LIST,
  LEGACY_SKIN_MAP: LEGACY_SKIN_MAP,
  isValidTheme: isValidTheme,
  getTheme: getTheme,
  defaultThemeForGender: defaultThemeForGender,
  resolveTheme: resolveTheme,
  tintOf: tintOf,
  normalizeGender: normalizeGender,
  readLocalSkin: readLocalSkin,
  writeLocalSkin: writeLocalSkin,
  buildThemeStyle: buildThemeStyle,
  applyFromProfile: applyFromProfile,
  syncNavBar: syncNavBar,
};
