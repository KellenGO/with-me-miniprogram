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
 * 在一起多少天，开始当天算第 1 天。
 *
 * @param {string} startDate YYYY-MM-DD
 * @param {Date} [now]
 */
function daysTogether(startDate, now) {
  const start = parseDate(startDate);
  if (start === undefined) return 0;
  return Math.max(0, daysBetween(start, now || new Date()) + 1);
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
 * 不重复的日子方向是确定的，自动判断即可。
 * 每年重复的日子麻烦一点 —— 它同时有两个数字：
 *   「下次还有多少天」和「从最初那天算起已经多少天」
 * 主数字显示哪个由 item.dir 决定（生日看还有多久，纪念日看已经多久）。
 *
 * @param {{date: string, repeat: boolean, dir: string}} item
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
 *   subText: string,
 * } | undefined}
 */
function dayInfo(item, now) {
  const base = parseDate(item && item.date);
  if (base === undefined) return undefined;

  const today = startOfDay(now || new Date());
  const start = startOfDay(base);
  const repeat = Boolean(item && item.repeat);
  const wantBackward = (item && item.dir) === 'backward';

  // 从最初那天到今天过了多少天。负数代表那天还没到。
  const passed = daysBetween(start, today);

  // 每年重复：下一次（含今天）落在哪天。
  const occurrence = repeat ? nextOccurrence(item, today) : null;

  const isToday = repeat
    ? occurrence.isToday
    : passed === 0;

  // 主数字往哪边算。
  // 不重复：已经过去就是「已经」，还没到就是「还有」，当天按用户选择的 dir。
  // 重复：听用户的，但如果日期本身还没到，「已经」就没意义，退回「还有」。
  let backward = repeat
    ? wantBackward
    : passed === 0
      ? wantBackward
      : passed > 0;
  if (backward && passed < 0) backward = false;

  const forwardDays = repeat ? occurrence.days : -passed;
  const mainDays = Math.abs(backward ? passed : forwardDays);

  // 显示哪个日期、周几
  const target = repeat ? occurrence.next : start;
  const weekday = weekdayText(target);

  const out = {
    dir: backward ? 'backward' : 'forward',
    days: mainDays,
    isToday: isToday,
    repeat: repeat,
    dateText: repeat ? monthDayText(formatDate(target)) : fullDateText(start),
    weekdayText: weekday,
    // 今天也用一个小字「就是」，这样每张卡片都有同一个位置的那行字，
    // 列表看起来才对得齐（空着会让卡片高低不齐）
    dirText: isToday ? '就是' : backward ? '已经' : '还有',
    mainText: isToday ? '今天' : String(mainDays),
    unit: isToday ? '' : '天',
    subText: '',
  };

  // 「已经多少天」只对纪念类有意义。
  // 生日这类起点是出生那天的日子，算出来是一万天，没人关心。
  // 超过 tenYears 天就不摆那个数字了，改说下次还有多久。
  if (repeat && backward && passed > 3650) {
    out.dir = 'forward';
    out.days = forwardDays;
    if (!isToday) {
      out.dirText = '还有';
      out.mainText = String(forwardDays);
      out.unit = '天';
    }
    out.subText = '';
    return out;
  }

  // 副信息：把另一个方向的天数也告诉用户，「每年」的日子才完整。
  // 但「已经多少天」只对纪念类有意义 —— 生日算出来是一万天，纯噪音，不显示。
  if (!isToday && repeat && passed > 0 && passed <= 3650) {
    out.subText = backward
      ? '下次还有 ' + forwardDays + ' 天'
      : '已经 ' + passed + ' 天';
  }

  return out;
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
