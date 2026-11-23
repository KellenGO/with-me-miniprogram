/**
 * 课程周次与学期开学周纯函数工具（无微信 API 依赖）。
 *
 * 约定：
 * - weeks === [] 表示「每周都有」，兼容所有未设置周次的历史课程。
 * - weeks 为 1..MAX_WEEKS 的升序去重整数数组时，表示仅在这些教学周上课。
 * - termStart 为对齐到某周一的 YYYY-MM-DD 字符串；'' 表示未设置开学日期。
 */

var time = require('./time.js');

var MAX_WEEKS = 24;
var DEFAULT_TOTAL_WEEKS = 20;

function totalLimit(totalWeeks) {
  var n = Number(totalWeeks);
  return Number.isInteger(n) && n >= 1 && n <= MAX_WEEKS ? n : DEFAULT_TOTAL_WEEKS;
}

function dedupSortWeeks(arr) {
  var seen = Object.create(null);
  var out = [];
  for (var i = 0; i < arr.length; i += 1) {
    var w = Number(arr[i]);
    if (!Number.isInteger(w) || w < 1 || w > MAX_WEEKS || seen[w]) continue;
    seen[w] = true;
    out.push(w);
  }
  out.sort(function (a, b) {
    return a - b;
  });
  return out;
}

function rangeWeeks(start, end, parity) {
  var s = Math.max(1, start);
  var e = Math.min(MAX_WEEKS, end);
  var out = [];
  for (var w = s; w <= e; w += 1) {
    if (parity === 'odd' && w % 2 === 0) continue;
    if (parity === 'even' && w % 2 === 1) continue;
    out.push(w);
  }
  return out;
}

/**
 * 解析中文/常见教务周次字符串，例如：
 * "1-8周"、"1-16周(单)"、"单周"、"双周"、"3,6,9周"、"1-4,8-12周(双)"、"每周"。
 *
 * @param {string} text
 * @param {number} [totalWeeks]
 * @returns {number[]}
 */
function parseWeeksText(text, totalWeeks) {
  var limit = totalLimit(totalWeeks);
  var raw = String(text === undefined || text === null ? '' : text).trim();
  if (!raw) return [];
  if (/^(?:每周|全周|全学期|all)$/i.test(raw)) return [];

  var normalized = raw
    .replace(/[，、；]+/g, ',')
    .replace(/[（【\[]/g, '(')
    .replace(/[）】\]]/g, ')')
    .replace(/[～~—–至到]+/g, '-')
    .replace(/第/g, '')
    .replace(/\s+/g, '');

  if (/^单周?$/.test(normalized)) return rangeWeeks(1, limit, 'odd');
  if (/^双周?$/.test(normalized)) return rangeWeeks(1, limit, 'even');

  var defaultParity = '';
  var prefixMatch = /^(单|双)周?(?=\d)/.exec(normalized);
  if (prefixMatch) {
    defaultParity = prefixMatch[1] === '单' ? 'odd' : 'even';
    normalized = normalized.slice(prefixMatch[0].length);
  }

  var segments = normalized.split(',').filter(Boolean);
  var collected = [];

  for (var i = 0; i < segments.length; i += 1) {
    var seg = segments[i];
    var parity = defaultParity;
    if (seg.indexOf('单') >= 0) parity = 'odd';
    else if (seg.indexOf('双') >= 0) parity = 'even';

    var cleanSeg = seg.replace(/(?:周次|周|单|双|\(|\))/g, '');
    if (!cleanSeg) continue;

    var rangeMatch = /^(\d+)-(\d+)$/.exec(cleanSeg);
    if (rangeMatch) {
      var a = Number(rangeMatch[1]);
      var b = Number(rangeMatch[2]);
      if (a >= 1 && b >= a && a <= MAX_WEEKS) {
        collected = collected.concat(rangeWeeks(a, b, parity));
      }
      continue;
    }

    if (/^\d+$/.test(cleanSeg)) {
      var single = Number(cleanSeg);
      if (single >= 1 && single <= MAX_WEEKS) {
        if (parity === 'odd' && single % 2 === 0) continue;
        if (parity === 'even' && single % 2 === 1) continue;
        collected.push(single);
      }
    }
  }

  return dedupSortWeeks(collected);
}

/**
 * 清洗周次字段：数组或字符串均转为规范整数数组，[] 表示每周。
 *
 * @param {any} raw
 * @param {number} [totalWeeks]
 * @returns {number[]}
 */
function normalizeWeeks(raw, totalWeeks) {
  if (raw === undefined || raw === null || raw === '') return [];
  if (typeof raw === 'string') return parseWeeksText(raw, totalWeeks);
  if (!Array.isArray(raw)) return [];
  return dedupSortWeeks(raw);
}

function isStepSequence(arr, step) {
  if (arr.length < 2) return false;
  for (var i = 1; i < arr.length; i += 1) {
    if (arr[i] - arr[i - 1] !== step) return false;
  }
  return true;
}

/**
 * 格式化周次为简洁可读文本，[] 返回 ''。
 *
 * @param {any} raw
 * @returns {string}
 */
function formatWeeks(raw) {
  var list = normalizeWeeks(raw);
  if (list.length === 0) return '';

  if (list.length === 10 && list[0] === 1 && list[9] === 19 && isStepSequence(list, 2)) {
    return '单周';
  }
  if (list.length === 10 && list[0] === 2 && list[9] === 20 && isStepSequence(list, 2)) {
    return '双周';
  }
  if (isStepSequence(list, 2)) {
    return list[0] + '-' + list[list.length - 1] + '周(' + (list[0] % 2 === 1 ? '单' : '双') + ')';
  }

  var parts = [];
  var start = list[0];
  var prev = list[0];
  for (var i = 1; i <= list.length; i += 1) {
    var cur = list[i];
    if (cur === prev + 1) {
      prev = cur;
      continue;
    }
    parts.push(start === prev ? String(start) : start + '-' + prev);
    start = cur;
    prev = cur;
  }
  return parts.join(',') + '周';
}

/**
 * 两组周次是否存在交集（任一为 [] 即每周都有，必然重叠）。
 *
 * @param {any} a
 * @param {any} b
 * @returns {boolean}
 */
function weeksOverlap(a, b) {
  var listA = normalizeWeeks(a);
  var listB = normalizeWeeks(b);
  if (listA.length === 0 || listB.length === 0) return true;
  var setA = Object.create(null);
  for (var i = 0; i < listA.length; i += 1) setA[listA[i]] = true;
  for (var j = 0; j < listB.length; j += 1) {
    if (setA[listB[j]]) return true;
  }
  return false;
}

/**
 * 判断某门课在指定教学周是否上课。
 * - week === 0 / undefined / null：不过滤（未设置开学日期的默认兼容态）。
 * - week < 0：已设开学日期但尚未开学，仅保留「每周」课程。
 * - week > 0：该周在课程周次内或课程为「每周」。
 *
 * @param {object} course
 * @param {number} [week]
 * @returns {boolean}
 */
function isCourseInWeek(course, week) {
  if (week === undefined || week === null || week === 0) return true;
  var w = normalizeWeeks(course && course.weeks);
  if (week < 0) return w.length === 0;
  return w.length === 0 || w.indexOf(Number(week)) >= 0;
}

/**
 * 将 YYYY-MM-DD 对齐到所在周的周一 YYYY-MM-DD；无效返回 ''。
 *
 * @param {any} dateStr
 * @returns {string}
 */
function toMondayStr(dateStr) {
  var d = time.parseDate(dateStr);
  if (!d) return '';
  var offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  return time.formatDate(d);
}

/**
 * 计算当前日期相对开学周一的教学周信息。
 *
 * @param {string} termStart
 * @param {Date} [now]
 */
function weekInfo(termStart, now) {
  var mondayStr = toMondayStr(termStart);
  if (!mondayStr) {
    return {
      configured: false,
      week: 0,
      activeWeek: 0,
      displayWeek: 1,
      status: 'unset',
      daysUntil: 0,
    };
  }

  var monday = time.parseDate(mondayStr);
  var diff = time.daysBetween(monday, now || new Date());
  if (diff < 0) {
    return {
      configured: true,
      week: 0,
      activeWeek: -1,
      displayWeek: 1,
      status: 'before',
      daysUntil: -diff,
    };
  }

  var w = Math.floor(diff / 7) + 1;
  return {
    configured: true,
    week: w,
    activeWeek: w,
    displayWeek: Math.min(MAX_WEEKS, w),
    status: w > MAX_WEEKS ? 'after' : 'active',
    daysUntil: 0,
  };
}

/**
 * 计算指定教学周（或本周）的周一至周日展示区间。
 *
 * @param {string} termStart
 * @param {number} [viewWeek]
 * @param {Date} [now]
 * @returns {string}
 */
function weekDateRange(termStart, viewWeek, now) {
  var mondayStr = toMondayStr(termStart);
  var monday;
  if (mondayStr && Number(viewWeek) >= 1) {
    monday = time.parseDate(mondayStr);
    monday.setDate(monday.getDate() + (Number(viewWeek) - 1) * 7);
  } else {
    var base = time.startOfDay(now || new Date());
    monday = new Date(base);
    monday.setDate(base.getDate() - ((base.getDay() + 6) % 7));
  }
  var sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return (
    (monday.getMonth() + 1) + '月' + monday.getDate() + '日 – ' +
    (sunday.getMonth() + 1) + '月' + sunday.getDate() + '日'
  );
}

function hasAnyWeekScoped(courses) {
  return (courses || []).some(function (c) {
    return normalizeWeeks(c && c.weeks).length > 0;
  });
}

function maxWeekOfCourses(courses) {
  var maxW = DEFAULT_TOTAL_WEEKS;
  (courses || []).forEach(function (c) {
    var list = normalizeWeeks(c && c.weeks);
    if (list.length > 0) {
      var tail = list[list.length - 1];
      if (tail > maxW) maxW = tail;
    }
  });
  return Math.min(MAX_WEEKS, maxW);
}

function presetWeeks(presetKey, totalWeeks) {
  var limit = totalLimit(totalWeeks);
  if (presetKey === 'all') return [];
  if (presetKey === 'odd') return rangeWeeks(1, limit, 'odd');
  if (presetKey === 'even') return rangeWeeks(1, limit, 'even');
  if (presetKey === 'first') return rangeWeeks(1, Math.min(8, limit), '');
  if (presetKey === 'second') return rangeWeeks(9, Math.min(16, limit), '');
  return [];
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (var i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function detectPreset(weeks, totalWeeks) {
  var norm = normalizeWeeks(weeks);
  if (norm.length === 0) return 'all';
  if (arraysEqual(norm, presetWeeks('odd', totalWeeks))) return 'odd';
  if (arraysEqual(norm, presetWeeks('even', totalWeeks))) return 'even';
  return 'custom';
}

function buildWeekGrid(selectedWeeks, totalWeeks) {
  var limit = totalLimit(totalWeeks);
  var norm = normalizeWeeks(selectedWeeks);
  var out = [];
  for (var w = 1; w <= limit; w += 1) {
    out.push({
      num: w,
      on: norm.indexOf(w) >= 0,
    });
  }
  return out;
}

module.exports = {
  MAX_WEEKS: MAX_WEEKS,
  DEFAULT_TOTAL_WEEKS: DEFAULT_TOTAL_WEEKS,
  parseWeeksText: parseWeeksText,
  normalizeWeeks: normalizeWeeks,
  formatWeeks: formatWeeks,
  weeksOverlap: weeksOverlap,
  isCourseInWeek: isCourseInWeek,
  toMondayStr: toMondayStr,
  weekInfo: weekInfo,
  weekDateRange: weekDateRange,
  hasAnyWeekScoped: hasAnyWeekScoped,
  maxWeekOfCourses: maxWeekOfCourses,
  presetWeeks: presetWeeks,
  detectPreset: detectPreset,
  buildWeekGrid: buildWeekGrid,
};
