/**
 * 课表课程配色方案（纯函数，不依赖 wx.*）。
 *
 * 目标：
 * 1. 采用带透明度的 Liquid Glass 彩色玻璃质感：柔和通透、色相清晰、深色文字高对比易读。
 * 2. 同名课程自动保持同色，不同课程尽量错开不撞色；支持编辑时手动指定或恢复「自动」。
 */

const COURSE_COLORS = [
  {
    key: 'blue',
    name: '海盐蓝',
    rgb: '59, 130, 246',
    solid: 'rgba(59, 130, 246, 0.84)',
    gradA: 'rgba(59, 130, 246, 0.72)',
    gradB: 'rgba(59, 130, 246, 0.88)',
    text: '#1b4488',
    roomText: '#2a569e',
  },
  {
    key: 'pink',
    name: '樱桃粉',
    rgb: '236, 72, 153',
    solid: 'rgba(236, 72, 153, 0.82)',
    gradA: 'rgba(236, 72, 153, 0.70)',
    gradB: 'rgba(236, 72, 153, 0.86)',
    text: '#8c194e',
    roomText: '#a32860',
  },
  {
    key: 'mint',
    name: '翡翠绿',
    rgb: '16, 185, 129',
    solid: 'rgba(16, 185, 129, 0.84)',
    gradA: 'rgba(16, 185, 129, 0.72)',
    gradB: 'rgba(16, 185, 129, 0.88)',
    text: '#0d5940',
    roomText: '#186e51',
  },
  {
    key: 'lavender',
    name: '星云紫',
    rgb: '139, 92, 246',
    solid: 'rgba(139, 92, 246, 0.84)',
    gradA: 'rgba(139, 92, 246, 0.72)',
    gradB: 'rgba(139, 92, 246, 0.88)',
    text: '#47248f',
    roomText: '#5934a3',
  },
  {
    key: 'peach',
    name: '落日橘',
    rgb: '249, 115, 22',
    solid: 'rgba(249, 115, 22, 0.84)',
    gradA: 'rgba(249, 115, 22, 0.72)',
    gradB: 'rgba(249, 115, 22, 0.88)',
    text: '#8c350d',
    roomText: '#a34419',
  },
  {
    key: 'teal',
    name: '晴空青',
    rgb: '6, 182, 212',
    solid: 'rgba(6, 182, 212, 0.84)',
    gradA: 'rgba(6, 182, 212, 0.72)',
    gradB: 'rgba(6, 182, 212, 0.88)',
    text: '#0d5466',
    roomText: '#18677a',
  },
  {
    key: 'amber',
    name: '琥珀金',
    rgb: '234, 179, 8',
    solid: 'rgba(234, 179, 8, 0.88)',
    gradA: 'rgba(234, 179, 8, 0.76)',
    gradB: 'rgba(234, 179, 8, 0.92)',
    text: '#704905',
    roomText: '#87590c',
  },
  {
    key: 'moss',
    name: '青草绿',
    rgb: '101, 163, 13',
    solid: 'rgba(101, 163, 13, 0.84)',
    gradA: 'rgba(101, 163, 13, 0.72)',
    gradB: 'rgba(101, 163, 13, 0.88)',
    text: '#345c09',
    roomText: '#447013',
  },
];

const COLOR_MAP = {};
COURSE_COLORS.forEach(function (c) {
  COLOR_MAP[c.key] = c;
});

function isValidColor(key) {
  return Boolean(key && Object.prototype.hasOwnProperty.call(COLOR_MAP, key));
}

function getColor(key) {
  return isValidColor(key) ? COLOR_MAP[key] : null;
}

function normalizeName(name) {
  return String(name || '').trim().toLowerCase();
}

function hashName(name) {
  const s = normalizeName(name);
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 为一组课程构建「规范化课程名 -> 配色」映射：
 * - 先保留手动指定的颜色，减少自动分配撞色；
 * - 未指定的按排序后课程名哈希 + 线性探测避开已占槽位，保证同课同色、异课尽量不同色。
 */
function buildColorMap(courses) {
  const map = {};
  const used = {};
  const pendingNames = {};

  (courses || []).forEach(function (c) {
    if (!c) return;
    const n = normalizeName(c.name);
    if (!n) return;
    if (isValidColor(c.color)) {
      used[c.color] = true;
      if (!map[n]) map[n] = COLOR_MAP[c.color];
    } else {
      pendingNames[n] = true;
    }
  });

  const list = Object.keys(pendingNames).sort();
  const len = COURSE_COLORS.length;
  list.forEach(function (n) {
    if (map[n]) return;
    const base = hashName(n) % len;
    let picked = null;
    for (let step = 0; step < len; step += 1) {
      const candidate = COURSE_COLORS[(base + step) % len];
      if (!used[candidate.key]) {
        picked = candidate;
        used[candidate.key] = true;
        break;
      }
    }
    map[n] = picked || COURSE_COLORS[base];
  });

  return map;
}

function resolveCourseColor(course, colorMap) {
  if (course && isValidColor(course.color)) {
    return COLOR_MAP[course.color];
  }
  const n = normalizeName(course && course.name);
  if (n && colorMap && colorMap[n]) {
    return colorMap[n];
  }
  return COURSE_COLORS[hashName(n) % COURSE_COLORS.length];
}

function blockStyleOf(color, isNow) {
  const c = color || COURSE_COLORS[0];
  const a1 = isNow ? 0.28 : 0.19;
  const a2 = isNow ? 0.36 : 0.27;
  const borderAlpha = isNow ? 0.85 : 0.36;
  const shadow = isNow
    ? '0 6rpx 16rpx rgba(' + c.rgb + ', 0.24), inset 0 1.5rpx 2rpx rgba(255, 255, 255, 0.78)'
    : '0 4rpx 12rpx rgba(' + c.rgb + ', 0.12), inset 0 1.5rpx 2rpx rgba(255, 255, 255, 0.72)';
  return (
    'background: linear-gradient(155deg, rgba(' +
    c.rgb +
    ', ' +
    a1 +
    '), rgba(' +
    c.rgb +
    ', ' +
    a2 +
    ')); border-color: rgba(' +
    c.rgb +
    ', ' +
    borderAlpha +
    '); box-shadow: ' +
    shadow +
    ';'
  );
}

module.exports = {
  COURSE_COLORS: COURSE_COLORS,
  isValidColor: isValidColor,
  getColor: getColor,
  buildColorMap: buildColorMap,
  resolveCourseColor: resolveCourseColor,
  blockStyleOf: blockStyleOf,
};
