/**
 * 课表课程配色方案（纯函数，不依赖 wx.*）。
 *
 * 目标：
 * 1. 采用柔和莫兰迪蜡笔手账色纸质感：低饱和哑光纸底、清晰色边、深墨文字高对比易读。
 * 2. 同名课程自动保持同色，不同课程尽量错开不撞色；支持编辑时手动指定或恢复「自动」。
 */

const COURSE_COLORS = [
  {
    key: 'blue',
    name: '雾蓝',
    rgb: '104, 134, 174',
    bg: '#EAF0F6',
    border: '#B8C9DF',
    solid: '#6886AE',
    gradA: '#809CC2',
    gradB: '#6886AE',
    text: '#2F4666',
    roomText: '#496182',
  },
  {
    key: 'pink',
    name: '樱粉',
    rgb: '196, 117, 123',
    bg: '#F8ECEC',
    border: '#E5BEC1',
    solid: '#C4757B',
    gradA: '#D58C91',
    gradB: '#C4757B',
    text: '#7A383E',
    roomText: '#914B51',
  },
  {
    key: 'mint',
    name: '鼠尾草',
    rgb: '96, 138, 102',
    bg: '#EAF2EA',
    border: '#B9D1BC',
    solid: '#608A66',
    gradA: '#78A17E',
    gradB: '#608A66',
    text: '#2E5133',
    roomText: '#45684A',
  },
  {
    key: 'lavender',
    name: '丁香紫',
    rgb: '138, 118, 168',
    bg: '#F1EEF7',
    border: '#CDC0E0',
    solid: '#8A76A8',
    gradA: '#A08DBE',
    gradB: '#8A76A8',
    text: '#473663',
    roomText: '#5F4D7D',
  },
  {
    key: 'peach',
    name: '杏桃橘',
    rgb: '196, 122, 82',
    bg: '#F9EEE7',
    border: '#E4C2AE',
    solid: '#C47A52',
    gradA: '#D5906A',
    gradB: '#C47A52',
    text: '#7A3E1D',
    roomText: '#915230',
  },
  {
    key: 'teal',
    name: '青瓷',
    rgb: '82, 138, 146',
    bg: '#E8F2F3',
    border: '#B3D1D5',
    solid: '#528A92',
    gradA: '#6AA1A9',
    gradB: '#528A92',
    text: '#255057',
    roomText: '#3C676E',
  },
  {
    key: 'amber',
    name: '蜂蜜黄',
    rgb: '184, 138, 66',
    bg: '#F8F2E4',
    border: '#E0CD9E',
    solid: '#B88A42',
    gradA: '#CAA05C',
    gradB: '#B88A42',
    text: '#6A4B16',
    roomText: '#825F26',
  },
  {
    key: 'moss',
    name: '抹茶',
    rgb: '124, 144, 78',
    bg: '#EFF2E4',
    border: '#C8D2A7',
    solid: '#7C904E',
    gradA: '#94A767',
    gradB: '#7C904E',
    text: '#42521D',
    roomText: '#596A30',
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
  const map = Object.create(null);
  const used = Object.create(null);
  const pendingNames = Object.create(null);

  (courses || []).forEach(function (c) {
    if (!c) return;
    const n = normalizeName(c.name);
    if (!n) return;
    if (isValidColor(c.color)) {
      used[c.color] = true;
      if (!Object.prototype.hasOwnProperty.call(map, n)) map[n] = COLOR_MAP[c.color];
    } else {
      pendingNames[n] = true;
    }
  });

  const list = Object.keys(pendingNames).sort();
  const len = COURSE_COLORS.length;
  list.forEach(function (n) {
    if (Object.prototype.hasOwnProperty.call(map, n)) return;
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
  if (n && colorMap && Object.prototype.hasOwnProperty.call(colorMap, n)) {
    return colorMap[n];
  }
  return COURSE_COLORS[hashName(n) % COURSE_COLORS.length];
}

function blockStyleOf(color, isNow) {
  const c = color || COURSE_COLORS[0];
  const borderColor = isNow ? c.solid : c.border;
  const shadow = isNow
    ? '0 4rpx 0 rgba(' + c.rgb + ', 0.22), 0 6rpx 14rpx rgba(' + c.rgb + ', 0.16)'
    : '0 2rpx 0 rgba(' + c.rgb + ', 0.14)';
  return (
    'background: ' +
    c.bg +
    '; border-color: ' +
    borderColor +
    '; box-shadow: ' +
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
