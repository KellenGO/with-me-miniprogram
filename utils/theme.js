/**
 * 主题色与性别默认配色定义（纯函数，不依赖 wx.*）。
 *
 * 规则：
 * - 男生默认：天空蓝（blue，图标后缀 accent）
 * - 女生默认：樱花粉（pink，图标后缀 pink）
 * - 用户可随时从 8 种预设主题色中选择自己的主色；
 *   另一半视角会自动将该颜色映射为 Ta 的专属色（--ta-* 与 taTint）。
 */

const THEMES = {
  blue: {
    key: 'blue',
    name: '天空蓝',
    tint: 'accent',
    primary: '#5b8fd9',
    deep: '#3d6399',
    soft: '#eef3fb',
    line: '#dce6f5',
    rgb: '91, 143, 217',
    gradA: '#7ca9ea',
    gradB: '#5b8fd9',
    btnA: '#6c9ee4',
    btnB: '#5b8fd9',
  },
  pink: {
    key: 'pink',
    name: '樱花粉',
    tint: 'pink',
    primary: '#e48ca5',
    deep: '#b8607b',
    soft: '#fbf1f5',
    line: '#f3dde5',
    rgb: '228, 140, 165',
    gradA: '#f5a8c0',
    gradB: '#e48ca5',
    btnA: '#f09cb4',
    btnB: '#e48ca5',
  },
  mint: {
    key: 'mint',
    name: '薄荷绿',
    tint: 'mint',
    primary: '#4eb393',
    deep: '#2f7d64',
    soft: '#ebf8f3',
    line: '#d4efe6',
    rgb: '78, 179, 147',
    gradA: '#6ccbb0',
    gradB: '#4eb393',
    btnA: '#5fc1a2',
    btnB: '#4eb393',
  },
  lavender: {
    key: 'lavender',
    name: '香芋紫',
    tint: 'lavender',
    primary: '#947ce0',
    deep: '#664fb3',
    soft: '#f3f0fc',
    line: '#e3dcf7',
    rgb: '148, 124, 224',
    gradA: '#ad98ee',
    gradB: '#947ce0',
    btnA: '#a28de9',
    btnB: '#947ce0',
  },
  peach: {
    key: 'peach',
    name: '奶油橘',
    tint: 'peach',
    primary: '#e88b68',
    deep: '#b85d3d',
    soft: '#fcf2ee',
    line: '#f5dfd6',
    rgb: '232, 139, 104',
    gradA: '#f3a586',
    gradB: '#e88b68',
    btnA: '#ee9978',
    btnB: '#e88b68',
  },
  teal: {
    key: 'teal',
    name: '雾海青',
    tint: 'teal',
    primary: '#4ea4b8',
    deep: '#2e7384',
    soft: '#ecf7f9',
    line: '#d3ebf0',
    rgb: '78, 164, 184',
    gradA: '#6bbad0',
    gradB: '#4ea4b8',
    btnA: '#5db0c4',
    btnB: '#4ea4b8',
  },
  amber: {
    key: 'amber',
    name: '暖杏黄',
    tint: 'amber',
    primary: '#d89b3c',
    deep: '#9e6c1c',
    soft: '#fcf6ea',
    line: '#f2e4c7',
    rgb: '216, 155, 60',
    gradA: '#e6b25e',
    gradB: '#d89b3c',
    btnA: '#dfa64d',
    btnB: '#d89b3c',
  },
  berry: {
    key: 'berry',
    name: '莓果红',
    tint: 'berry',
    primary: '#d96a82',
    deep: '#a64057',
    soft: '#fceff2',
    line: '#f5d7de',
    rgb: '217, 106, 130',
    gradA: '#e7859b',
    gradB: '#d96a82',
    btnA: '#e0778e',
    btnB: '#d96a82',
  },
};

const THEME_LIST = [
  THEMES.blue,
  THEMES.pink,
  THEMES.mint,
  THEMES.lavender,
  THEMES.peach,
  THEMES.teal,
  THEMES.amber,
  THEMES.berry,
];

function isValidTheme(key) {
  return Boolean(key && Object.prototype.hasOwnProperty.call(THEMES, key));
}

function getTheme(key) {
  return isValidTheme(key) ? THEMES[key] : THEMES.blue;
}

function defaultThemeForGender(gender, fallback) {
  if (gender === 'male') return 'blue';
  if (gender === 'female') return 'pink';
  return isValidTheme(fallback) ? fallback : 'blue';
}

function resolveTheme(themeKey, gender, fallback) {
  if (isValidTheme(themeKey)) return themeKey;
  return defaultThemeForGender(gender, fallback);
}

function tintOf(themeKey) {
  return getTheme(themeKey).tint;
}

function normalizeGender(val) {
  return val === 'male' || val === 'female' ? val : '';
}

function buildThemeStyle(myThemeKey, taThemeKey) {
  const me = getTheme(myThemeKey || 'blue');
  const ta = getTheme(taThemeKey || 'pink');
  return [
    '--primary:' + me.primary,
    '--primary-deep:' + me.deep,
    '--primary-soft:' + me.soft,
    '--primary-line:' + me.line,
    '--primary-rgb:' + me.rgb,
    '--primary-grad-a:' + me.gradA,
    '--primary-grad-b:' + me.gradB,
    '--primary-btn-a:' + me.btnA,
    '--primary-btn-b:' + me.btnB,
    '--primary-shadow:rgba(' + me.rgb + ',0.26)',
    '--primary-glow:rgba(' + me.rgb + ',0.085)',
    '--primary-border:rgba(' + me.rgb + ',0.44)',
    '--ta:' + ta.primary,
    '--ta-deep:' + ta.deep,
    '--ta-soft:' + ta.soft,
    '--ta-line:' + ta.line,
    '--ta-rgb:' + ta.rgb,
    '--ta-grad-a:' + ta.gradA,
    '--ta-grad-b:' + ta.gradB,
    '--ta-shadow:rgba(' + ta.rgb + ',0.26)',
    '--ta-glow:rgba(' + ta.rgb + ',0.08)',
    '--ta-border:rgba(' + ta.rgb + ',0.44)',
  ].join(';') + ';';
}

function applyFromProfile(profile) {
  const p = profile || {};
  const isRoleB = p.myRole === 'B';
  const myGender = normalizeGender(p.momoGender);
  const taGender = normalizeGender(p.taGender);
  const myTheme = resolveTheme(p.momoTheme, myGender, isRoleB ? 'pink' : 'blue');
  const taTheme = resolveTheme(p.taTheme, taGender, isRoleB ? 'blue' : 'pink');
  return {
    myTheme: myTheme,
    taTheme: taTheme,
    myTint: tintOf(myTheme),
    taTint: tintOf(taTheme),
    themeStyle: buildThemeStyle(myTheme, taTheme),
  };
}

module.exports = {
  THEMES: THEMES,
  THEME_LIST: THEME_LIST,
  isValidTheme: isValidTheme,
  getTheme: getTheme,
  defaultThemeForGender: defaultThemeForGender,
  resolveTheme: resolveTheme,
  tintOf: tintOf,
  normalizeGender: normalizeGender,
  buildThemeStyle: buildThemeStyle,
  applyFromProfile: applyFromProfile,
};
