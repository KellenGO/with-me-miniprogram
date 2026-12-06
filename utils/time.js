/**
 * 时间和日期相关的纯函数。
 *
 * 课节相关的计算已经搬到 utils/periods.js —— 两个人的作息不一样，
 * 不能用「一个每节课时长」来概括。这里只留日期部分。
 *
 * 不碰 wx.* API，方便单独测。
 */

/**
 * 解析 YYYY-MM-DD 为本地时间的零点。
 *
 * `new Date("2026-01-01")` 会按 UTC 零点解析，和本地零点不同。
 *
 * @param {string} text
 * @returns {Date | undefined}
 */
function parseDate(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text == null ? '' : text).trim());
  if (m === null) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const date = new Date(0);
  date.setFullYear(year, month, day);
  date.setHours(0, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) return undefined;
  return date;
}

/** 抹掉时分秒和毫秒，只留当天零点。 */
function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** 两个本地零点之间相差的整天数（b - a）。 */
function daysBetween(a, b) {
  const ms = startOfDay(b).getTime() - startOfDay(a).getTime();
  return Math.round(ms / 86400000);
}

/**
 * 在一起已经过了多少天，开始当天为 0 天。
 *
 * @param {string} startDate YYYY-MM-DD
 * @param {Date} [now]
 */
function daysTogether(startDate, now) {
  const start = parseDate(startDate);
  if (start === undefined) return 0;
  return Math.max(0, daysBetween(start, now || new Date()));
}

/**
 * 距离下一个纪念日还有多少天。
 *
 * 每年重复的取今年或明年的下一次；不重复的只算原日期（可能已过）。
 *
 * @param {{date: string, repeat: boolean}} milestone
 * @param {Date} [now]
 * @returns {{next: Date, days: number, isToday: boolean} | undefined}
 */
function nextOccurrence(milestone, now) {
  const base = parseDate(milestone && milestone.date);
  if (base === undefined) return undefined;

  const today = startOfDay(now || new Date());
  const target = startOfDay(base);
  const repeat = Boolean(milestone && milestone.repeat);

  if (!repeat || target >= today) {
    const days = daysBetween(today, target);
    return { next: target, days: days, isToday: days === 0 };
  }

  // 每次从原始月日计算，避免平年的 3 月 1 日覆盖闰年的 2 月 29 日。
  target.setFullYear(today.getFullYear());
  if (target < today) {
    target.setFullYear(today.getFullYear() + 1, base.getMonth(), base.getDate());
  }
  const days = daysBetween(today, target);
  return { next: target, days: days, isToday: days === 0 };
}

/** 把天数说成「明天」「3 天后」这种。 */
function humanDays(days) {
  if (days < 0) return '已过 ' + Math.abs(days) + ' 天';
  if (days === 0) return '今天';
  if (days === 1) return '明天';
  if (days === 2) return '后天';
  return days + ' 天后';
}

/** 分钟数换成 HH:MM。 */
function minutesToHHMM(minutes) {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
}

/** «2026年11月9日» */
function fullDateText(date) {
  const d = date instanceof Date ? date : parseDate(date);
  if (d === undefined || isNaN(d.getTime())) return '';
  return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

/**
 * 算出一个「日子」该怎么展示。
 *
 * 这是这个模块的核心。一个日子相对今天只有三种处境：
 *   还有 N 天 / 就是今天 / 已经 N 天
 *
 * 单次日子从当天起归入纪念，每年重复的日子始终倒数到下一次。
 *
 * @param {{date: string, repeat: boolean}} item
 * @param {Date} [now]
 * @returns {{
 *   dir: 'forward'|'backward',
 *   days: number,
 *   isToday: boolean,
 *   repeat: boolean,
 *   dateText: string,
 *   weekdayText: string,
 *   dirText: string,
 *   mainText: string,
 *   unit: string,
 * } | undefined}
 */
function dayInfo(item, now) {
  const occurrence = nextOccurrence(item, now);
  if (!occurrence) return undefined;

  const repeat = Boolean(item.repeat);
  const { next, days, isToday } = occurrence;
  const backward = !repeat && days <= 0;
  const mainDays = Math.abs(days);

  return {
    dir: backward ? 'backward' : 'forward',
    days: mainDays,
    isToday: isToday,
    repeat: repeat,
    dateText: repeat ? monthDayText(formatDate(next)) : fullDateText(next),
    weekdayText: weekdayText(next),
    // 今天也用一个小字「就是」，这样每张卡片都有同一个位置的那行字，
    // 列表看起来才对得齐（空着会让卡片高低不齐）
    dirText: isToday ? '就是' : backward ? '已经' : '还有',
    mainText: isToday ? '今天' : String(mainDays),
    unit: isToday ? '' : '天',
  };
}

/** Date 换成 YYYY-MM-DD。 */
function formatDate(date) {
  const d = date instanceof Date ? date : new Date(date);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

/** YYYY-MM-DD 换成「11月16日」。 */
function monthDayText(text) {
  const d = parseDate(text);
  if (d === undefined) return String(text || '');
  return d.getMonth() + 1 + '月' + d.getDate() + '日';
}

/** 周几，0 是周一。 */
function weekdayIndex(date) {
  return ((date || new Date()).getDay() + 6) % 7;
}

var WEEK_SHORT = ['一', '二', '三', '四', '五', '六', '日'];

/** 「周日」这种。 */
function weekdayText(date) {
  return '周' + WEEK_SHORT[weekdayIndex(date)];
}

/** 今天 / 昨天 / 11月14日 —— 时光列表里的日期分隔用。 */
function relativeDayText(text, now) {
  const d = parseDate(text);
  if (d === undefined) return String(text || '');
  const today = startOfDay(now || new Date());
  const diff = daysBetween(d, today);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  if (diff === 2) return '前天';
  return monthDayText(text);
}

/** 留言聊天时间戳：带日期 + HH:MM（今天 / 昨天 / 前天 / M月D日 / YYYY年M月D日）。 */
function formatChatTime(timestamp, now) {
  const at = timestamp instanceof Date ? timestamp : new Date(Number(timestamp) || 0);
  if (isNaN(at.getTime()) || !(at.getTime() > 0)) return '';
  const ref = now instanceof Date ? now : new Date();
  const hhmm = minutesToHHMM(at.getHours() * 60 + at.getMinutes());
  const diff = daysBetween(at, ref);
  if (diff === 0) return '今天 ' + hhmm;
  if (diff === 1) return '昨天 ' + hhmm;
  if (diff === 2) return '前天 ' + hhmm;
  if (at.getFullYear() === ref.getFullYear()) {
    return (at.getMonth() + 1) + '月' + at.getDate() + '日 ' + hhmm;
  }
  return fullDateText(at) + ' ' + hhmm;
}

/** 某年某月的第一天。既接受 (year, month0) 也接受 Date。 */
function monthStart(year, month0) {
  if (year instanceof Date) return new Date(year.getFullYear(), year.getMonth(), 1);
  return new Date(year, month0, 1);
}

/** 月份标题：「2026年11月」。 */
function monthText(year, month0) {
  return year + '年' + (month0 + 1) + '月';
}

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

module.exports = {
  parseDate: parseDate,
  startOfDay: startOfDay,
  daysBetween: daysBetween,
  daysTogether: daysTogether,
  nextOccurrence: nextOccurrence,
  dayInfo: dayInfo,
  humanDays: humanDays,
  minutesToHHMM: minutesToHHMM,
  formatDate: formatDate,
  fullDateText: fullDateText,
  monthDayText: monthDayText,
  weekdayIndex: weekdayIndex,
  weekdayText: weekdayText,
  relativeDayText: relativeDayText,
  formatChatTime: formatChatTime,
  monthStart: monthStart,
  monthText: monthText,
  WEEK_SHORT: WEEK_SHORT,
};
