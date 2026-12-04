/**
 * 主题色提供配色，皮肤提供版式。旧主题键继续作为配色读取。
 */

const DEFAULT_THEME = 'oat';
const DEFAULT_SKIN = 'stickers';
const RETIRED_SKINS = ['journal', 'notebook', 'airmail'];
const LOCAL_THEME_KEY = 'withme_skin_v1'; // 保留已发布版本的本机配色
const LOCAL_SKIN_KEY = 'withme_layout_v1';

const PINK_SEMANTIC = {
  pink: '#C4757B',
  pinkDeep: '#944D53',
  pinkSoft: '#F9ECEC',
  pinkLine: '#E8CCCE',
};

const THEMES = {
  oat: {
    key: 'oat',
    name: '奶油',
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
  },
  caramel: {
    key: 'caramel',
    name: '焦糖',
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
  },
  matcha: {
    key: 'matcha',
    name: '抹茶',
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
  },
  rose: {
    key: 'rose',
    name: '玫瑰',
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
  },
  mist: {
    key: 'mist',
    name: '雾蓝',
    tint: 'mist',
    taTint: 'rose',
    navBg: '#EFF2F5',
    bg: '#EFF2F5',
    bgDot: 'rgba(94, 126, 164, 0.22)',
    surface: '#FCFDFE',
    surfaceSoft: '#E7ECF1',
    surfacePink: '#FBF0F1',
    line: '#DAE1E8',
    lineStrong: '#C3CDD7',
    paperShadow: 'rgba(74, 98, 126, 0.14)',
    shadow: 'rgba(49, 57, 70, 0.06)',
    shadowDeep: 'rgba(49, 57, 70, 0.14)',
    ink: '#313946',
    inkMid: '#646F7F',
    inkSoft: '#919CAB',
    primary: '#5E7EA4',
    deep: '#415D80',
    soft: '#EAF0F6',
    primaryLine: '#C2D2E3',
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
  },
};

const THEME_LIST = [THEMES.oat, THEMES.caramel, THEMES.matcha, THEMES.rose, THEMES.mist];
const NEW_SKINS = [
  { key: 'village', name: '宠物村', art: '/images/journal/umbrella-pets.png' },
  { key: 'press', name: '双人画报', art: '/images/journal/camera-dog.png' },
  { key: 'comic', name: '猫狗漫画', art: '/images/journal/back-to-back.png' },
  { key: 'fridge', name: '冰箱贴', art: '/images/journal/envelope-kitten.png' },
];
const SKIN_LIST = NEW_SKINS.concat([
  { key: 'stickers', name: '猫狗贴纸册', art: '/images/journal/back-to-back.png' },
]);

const LEGACY_THEME_MAP = {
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
  return Boolean(key && Object.prototype.hasOwnProperty.call(THEMES, key));
}

function getTheme(key) {
  return isValidTheme(key) ? THEMES[key] : THEMES[DEFAULT_THEME];
}

function defaultThemeForGender(_gender, fallback) {
  if (isValidTheme(fallback)) return fallback;
  if (fallback && Object.prototype.hasOwnProperty.call(LEGACY_THEME_MAP, fallback)) {
    return LEGACY_THEME_MAP[fallback];
  }
  return DEFAULT_THEME;
}

function resolveTheme(themeKey, _gender, fallback) {
  if (isValidTheme(themeKey)) return themeKey;
  if (themeKey && Object.prototype.hasOwnProperty.call(LEGACY_THEME_MAP, themeKey)) {
    return LEGACY_THEME_MAP[themeKey];
  }
  return defaultThemeForGender(_gender, fallback);
}

function tintOf(themeKey) {
  return getTheme(resolveTheme(themeKey, '', DEFAULT_THEME)).tint;
}

function normalizeGender(val) {
  return val === 'male' || val === 'female' ? val : '';
}

function isValidSkin(key) {
  return SKIN_LIST.some(function (skin) { return skin.key === key; });
}

function hasConceptLayout(key) {
  return NEW_SKINS.some(function (skin) { return skin.key === key; });
}

function readLocalChoice(storageKey, isValid) {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      const val = wx.getStorageSync(storageKey);
      if (isValid(val)) return val;
    }
  } catch (e) {
    /* 忽略本地读取异常 */
  }
  return '';
}

function writeLocalChoice(storageKey, key, isValid) {
  if (!isValid(key)) return;
  try {
    if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
      wx.setStorageSync(storageKey, key);
    }
  } catch (e) {
    /* 忽略本地写入异常 */
  }
}

function readLocalTheme() { return readLocalChoice(LOCAL_THEME_KEY, isValidTheme); }
function writeLocalTheme(key) { writeLocalChoice(LOCAL_THEME_KEY, key, isValidTheme); }
function readLocalSkin() { return readLocalChoice(LOCAL_SKIN_KEY, isValidSkin); }
function writeLocalSkin(key) { writeLocalChoice(LOCAL_SKIN_KEY, key, isValidSkin); }

function resolveProfileTheme(key) {
  return isValidTheme(key) ? key : readLocalTheme() || resolveTheme(key);
}

function resolveSkin(key, legacyCloud) {
  if (isValidSkin(key) && !legacyCloud) return key;
  const local = readLocalSkin();
  // 旧云函数会返回上一次同步的皮肤，四套新皮肤仍能从本机读取。
  if (legacyCloud && hasConceptLayout(local)) return local;
  if (RETIRED_SKINS.indexOf(key) >= 0) return DEFAULT_SKIN;
  return isValidSkin(key) ? key : local || DEFAULT_SKIN;
}

const THEME_STYLE_CACHE = Object.create(null);

function buildThemeStyle(themeKey) {
  const resolved = resolveTheme(themeKey);
  if (Object.prototype.hasOwnProperty.call(THEME_STYLE_CACHE, resolved)) {
    return THEME_STYLE_CACHE[resolved];
  }
  const s = getTheme(resolved);
  const style = [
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
  THEME_STYLE_CACHE[resolved] = style;
  return style;
}

function applyFromProfile(profile) {
  const p = profile || {};
  const palette = getTheme(resolveProfileTheme(p.momoTheme));
  return {
    skinKey: resolveSkin(p.momoSkin),
    myTheme: palette.key,
    taTheme: palette.taTint,
    myTint: palette.tint,
    taTint: palette.taTint,
    navBg: palette.navBg,
    themeStyle: buildThemeStyle(palette.key),
  };
}

function syncNavBar(themeKey) {
  const palette = getTheme(resolveTheme(themeKey));
  try {
    if (typeof wx !== 'undefined' && typeof wx.setNavigationBarColor === 'function') {
      wx.setNavigationBarColor({
        frontColor: '#000000',
        backgroundColor: palette.navBg,
        animation: { duration: 280, timingFunc: 'easeOut' },
      });
    }
  } catch (e) {
    /* 忽略导航栏颜色同步异常 */
  }
}

module.exports = {
  DEFAULT_SKIN: DEFAULT_SKIN,
  THEMES: THEMES,
  SKIN_LIST: SKIN_LIST,
  THEME_LIST: THEME_LIST,
  isValidTheme: isValidTheme,
  isValidSkin: isValidSkin,
  hasConceptLayout: hasConceptLayout,
  getTheme: getTheme,
  defaultThemeForGender: defaultThemeForGender,
  resolveTheme: resolveTheme,
  tintOf: tintOf,
  normalizeGender: normalizeGender,
  resolveProfileTheme: resolveProfileTheme,
  resolveSkin: resolveSkin,
  writeLocalTheme: writeLocalTheme,
  readLocalSkin: readLocalSkin,
  writeLocalSkin: writeLocalSkin,
  buildThemeStyle: buildThemeStyle,
  applyFromProfile: applyFromProfile,
  syncNavBar: syncNavBar,
};
