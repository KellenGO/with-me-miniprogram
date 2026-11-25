/**
 * 节次作息：两个学校两套时间。
 *
 * 以前的 time.js 用「一个 LESSON_MINUTES 常量 + 一组开始时间」描述课表，
 * 但两个人的作息并不一样：节数不同（11 vs 10）、每节长度不同（50 vs 45 分钟）、
 * 课间也不一样。所以把作息抽成一份**每节都有开始和结束**的数据。
 *
 * 数据结构：
 *   Schedule = Array<{ start: number, end: number }>
 *   start / end 都是从 0 点算起的分钟数，例如 08:00 是 480。
 *
 * 为什么存 end 而不是只存 start：两节课之间的大课间（20 分钟）位置不固定，
 * 只用「开始 + 固定时长」推不出来。存成区间最省事，也让「还有几分钟下课」
 * 这类计算不用猜。
 */

/** 课后大课间（分钟）。仅用于默认作息生成，用户在「我的」里可以改具体时间。 */
var LONG_BREAK = 20;
var SHORT_BREAK = 10;
var courseWeeks = require('./course-weeks.js');

/**
 * 按「上午一段 / 下午一段 / 晚上一段」拼出默认作息。
 *
 * @param {Array<{start:number, count:number, lesson:number, breaks:number[]}>} blocks
 *        breaks 是每两节之间的间隔，长度应为 count-1；给少了用默认值补。
 * @returns {Array<{start:number,end:number}>}
 */
function build(blocks) {
  var out = [];
  for (var b = 0; b < blocks.length; b += 1) {
    var block = blocks[b];
    var cursor = block.start;
    for (var i = 0; i < block.count; i += 1) {
      out.push({ start: cursor, end: cursor + block.lesson });
      cursor += block.lesson;
      if (i < block.count - 1) {
        var gap = block.breaks && block.breaks[i];
        cursor += typeof gap === 'number' ? gap : SHORT_BREAK;
      }
    }
  }
  return out;
}

/**
 * 我（momo）的作息。
 *
 * 原始信息：上午 8:00-12:00 四节，下午 14:00-18:00 四节，
 * 晚上 18:30-21:20 三节，每节 50 分钟，其中有 20 分钟的大课间。
 *
 * 校验：4×50 + 10 + 20 + 10 = 240 分，正好铺满 8:00-12:00，
 * 所以大课间落在第 2、3 节之间。
 */
var SCHEDULE_MOMO = build([
  { start: 8 * 60, count: 4, lesson: 50, breaks: [SHORT_BREAK, LONG_BREAK, SHORT_BREAK] },
  { start: 14 * 60, count: 4, lesson: 50, breaks: [SHORT_BREAK, LONG_BREAK, SHORT_BREAK] },
  { start: 18 * 60 + 30, count: 3, lesson: 50, breaks: [SHORT_BREAK, SHORT_BREAK] },
]);

/**
 * Ta 的作息。
 *
 * 原始信息：8:10-11:50 四节，14:00-17:40 四节，
 * 晚上 19:00-20:40 两节，每节 45 分钟。
 *
 * 校验：4×45 + 10 + 20 + 10 = 220 分 = 3h40m，正好 8:10-11:50。
 */
var SCHEDULE_TA = build([
  { start: 8 * 60 + 10, count: 4, lesson: 45, breaks: [SHORT_BREAK, LONG_BREAK, SHORT_BREAK] },
  { start: 14 * 60, count: 4, lesson: 45, breaks: [SHORT_BREAK, LONG_BREAK, SHORT_BREAK] },
  { start: 19 * 60, count: 2, lesson: 45, breaks: [SHORT_BREAK] },
]);

/** who -> 默认作息。 */
var DEFAULTS = {
  momo: SCHEDULE_MOMO,
  ta: SCHEDULE_TA,
};

/** 深拷贝一份默认作息，避免页面改到共享常量。 */
function defaultSchedule(who) {
  var src = DEFAULTS[who === 'ta' ? 'ta' : 'momo'];
  return src.map(function (p) {
    return { start: p.start, end: p.end };
  });
}

/**
 * 把任意来源的作息洗成干净的 Schedule。
 * 遇到脏数据（负数、end <= start）就退回默认作息，页面不会因此白屏。
 *
 * @param {any} raw
 * @param {string} who
 * @returns {Array<{start:number,end:number}>}
 */
function normalize(raw, who) {
  if (!Array.isArray(raw) || raw.length === 0) return defaultSchedule(who);
  var out = [];
  for (var i = 0; i < raw.length; i += 1) {
    var p = raw[i] || {};
    if (p.start === null || p.start === '' || p.end === null || p.end === '') {
      return defaultSchedule(who);
    }
    var start = Number(p.start);
    var end = Number(p.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > 24 * 60 - 1 || end <= start) {
      return defaultSchedule(who);
    }
    if (i > 0 && start < out[i - 1].end) return defaultSchedule(who);
    out.push({ start: start, end: end });
  }
  return out;
}

/** 分钟数 -> HH:MM。 */
function hhmm(minutes) {
  var m = Math.max(0, Math.round(Number(minutes) || 0));
  var h = Math.floor(m / 60);
  var mm = m % 60;
  return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm;
}

/** 一节的时间段文字，例如 08:00-08:50。 */
function rangeText(period) {
  return hhmm(period.start) + '-' + hhmm(period.end);
}

/**
 * 现在这个时刻处于什么状态。
 *
 * state:
 *   'class' 上课中，index 是第几节（1 起），left 是距下课分钟数
 *   'break' 课间，index 是刚上完的那节，left 是距下节上课分钟数
 *   'rest'  长间隔（午休或晚饭），index 是刚上完的那节
 *   'before' 还没开始上课
 *   'after' 今天的课上完了
 *   'off' 作息数据不可用
 *
 * 「长间隔」的判定：课间隔得比一节课还久，就不是「课间」而是「休息」。
 * 60 分钟的阈值意味着：早上 20 分钟的大课间仍算课间，
 * 而 11:50→14:00（130 分钟）、17:40→19:00（80 分钟）都算休息。
 *
 * @param {Array<{start:number,end:number}>} schedule
 * @param {Date} [now]
 */
var MEAL_GAP = 60;

function periodState(schedule, now) {
  var list = schedule || [];
  if (list.length === 0) return { state: 'off' };

  var date = now || new Date();
  var minutes = date.getHours() * 60 + date.getMinutes();

  if (minutes < list[0].start) {
    return { state: 'before', next: 1, left: list[0].start - minutes };
  }

  for (var i = 0; i < list.length; i += 1) {
    var p = list[i];
    if (minutes >= p.start && minutes < p.end) {
      return { state: 'class', index: i + 1, left: p.end - minutes, period: p };
    }
    var next = list[i + 1];
    if (next && minutes >= p.end && minutes < next.start) {
      var gap = next.start - p.end;
      return {
        state: gap >= MEAL_GAP ? 'rest' : 'break',
        index: i + 1,
        left: next.start - minutes,
        next: i + 2,
        // 下次上课的时刻，用来区分午休和晚饭
        nextStart: next.start,
        period: p,
      };
    }
  }
  return { state: 'after' };
}

/**
 * 课表页顶部那句状态，直接用中文说完整，不拼碎句子。
 *
 * @returns {string}
 */
function stateText(state) {
  if (!state || state.state === 'off') return '还没有作息';
  if (state.state === 'class')
    return '第 ' + state.index + ' 节 · 还有 ' + state.left + ' 分钟';
  if (state.state === 'break')
    return '课间 · 还有 ' + state.left + ' 分钟上课';
  if (state.state === 'rest') {
    // 下午 6 点前重新上课算午休，之后算晚饭
    var label = (state.nextStart || 0) < 18 * 60 ? '午休' : '晚饭';
    return label + ' · ' + state.left + ' 分钟后上课';
  }
  if (state.state === 'before')
    return '还没上课 · ' + state.left + ' 分钟后开始';
  return '今天的课上完了';
}

/**
 * 现在正在上第几节（没有就是 0）。
 *
 * @param {Array} schedule
 * @param {Date} [now]
 */
function currentIndex(schedule, now) {
  var s = periodState(schedule, now);
  return s.state === 'class' ? s.index : 0;
}

/**
 * 当天在上的那门课。
 *
 * @param {Array} courses 课程列表，字段 who/day/start/end
 * @param {string} who
 * @param {Array} schedule 该人的作息
 * @param {Date} [now]
 */
function courseNow(courses, who, schedule, now, week) {
  var date = now || new Date();
  var index = currentIndex(schedule, date);
  if (index === 0) return undefined;
  // JS 的 getDay：0 是周日。这里统一成 0 是周一。
  var day = (date.getDay() + 6) % 7;
  return (courses || []).filter(function (c) {
    return (
      c.who === who &&
      Number(c.day) === day &&
      index >= Number(c.start) &&
      index <= Number(c.end || c.start) &&
      courseWeeks.isCourseInWeek(c, week)
    );
  })[0];
}

/**
 * 某个人某天的课，按节次排好，每门带上状态。
 *
 * status:
 *   'done' 已经上完
 *   'now'  正在上
 *   'next' 还没到
 *
 * 判断「上完没」不能只看 currentIndex —— 课间和午休时它返回 0，
 * 那样上午的课会被误标成「还没到」。所以改用当前时刻和这节的时间段比较：
 * 已经过了结束时间就是 done。
 *
 * @param {Array} courses
 * @param {string} who
 * @param {Array} schedule
 * @param {Date} [now]
 * @param {number} [dayIndex] 0 是周一；不给就用 now 的星期
 */
function dayList(courses, who, schedule, now, dayIndex, week) {
  var date = now || new Date();
  var today = (date.getDay() + 6) % 7;
  var day = typeof dayIndex === 'number' ? dayIndex : today;

  // 只有看今天时，「上完没」才有意义；别的日子一律算没上
  var isToday = day === today;
  var minutes = date.getHours() * 60 + date.getMinutes();
  var cur = isToday ? currentIndex(schedule, date) : 0;

  return (courses || [])
    .filter(function (c) {
      return c.who === who && Number(c.day) === day && courseWeeks.isCourseInWeek(c, week);
    })
    .map(function (c) {
      var start = Number(c.start) || 1;
      var end = Number(c.end || c.start) || start;

      var status = 'next';
      if (isToday) {
        if (cur >= start && cur <= end) {
          status = 'now';
        } else {
          var period = schedule[end - 1];
          // 这节课的结束时刻已经过去 => 上完了
          if (period && minutes >= period.end) status = 'done';
        }
      }

      var first = schedule[start - 1];
      var last = schedule[end - 1];
      var weeks = courseWeeks.normalizeWeeks(c.weeks);
      return {
        _id: c._id,
        name: c.name || '',
        room: c.room || '',
        start: start,
        end: end,
        weeks: weeks,
        weeksText: courseWeeks.formatWeeks(weeks),
        status: status,
        timeText:
          first && last ? hhmm(first.start) + '-' + hhmm(last.end) : '',
      };
    })
    .sort(function (a, b) {
      return a.start - b.start;
    });
}

/** 课程在格子里显示的文字：18 个字太长，截一下。 */
function shortName(name, max) {
  var text = String(name || '');
  var limit = max || 12;
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
}

/** 常见学校作息预设，供自定义起点参考。 */
var SCHEDULE_PRESETS = [
  {
    key: '11-50',
    label: '11节 · 50分',
    morningCount: 4,
    morningStart: '08:00',
    afternoonCount: 4,
    afternoonStart: '14:00',
    eveningCount: 3,
    eveningStart: '18:30',
    lessonMinutes: 50,
    breakMinutes: 10,
    bigBreakMinutes: 20,
  },
  {
    key: '10-45',
    label: '10节 · 45分',
    morningCount: 4,
    morningStart: '08:10',
    afternoonCount: 4,
    afternoonStart: '14:00',
    eveningCount: 2,
    eveningStart: '19:00',
    lessonMinutes: 45,
    breakMinutes: 10,
    bigBreakMinutes: 20,
  },
  {
    key: '8-45',
    label: '8节 · 45分',
    morningCount: 4,
    morningStart: '08:00',
    afternoonCount: 4,
    afternoonStart: '14:00',
    eveningCount: 0,
    eveningStart: '19:00',
    lessonMinutes: 45,
    breakMinutes: 10,
    bigBreakMinutes: 20,
  },
  {
    key: '12-45',
    label: '12节 · 45分',
    morningCount: 4,
    morningStart: '08:00',
    afternoonCount: 4,
    afternoonStart: '14:00',
    eveningCount: 4,
    eveningStart: '19:00',
    lessonMinutes: 45,
    breakMinutes: 10,
    bigBreakMinutes: 20,
  },
];

function parseTimeMinutes(val) {
  if (typeof val === 'number' && isFinite(val)) {
    return Math.max(0, Math.min(24 * 60 - 1, Math.round(val)));
  }
  var m = /^(\d{1,2}):(\d{2})$/.exec(String(val || '').trim());
  if (!m) return -1;
  var h = Number(m[1]);
  var mm = Number(m[2]);
  if (h < 0 || h > 23 || mm < 0 || mm > 59) return -1;
  return h * 60 + mm;
}

function clampInt(val, min, max, fallback) {
  var n = Math.round(Number(val));
  if (!isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function makeBreaks(count, shortGap, bigGap, useBig) {
  var breaks = [];
  for (var i = 0; i < count - 1; i += 1) {
    breaks.push(useBig && count >= 3 && i === 1 ? bigGap : shortGap);
  }
  return breaks;
}

/**
 * 按「上午 / 下午 / 晚上节数 + 每节时长 + 课间」生成作息表。
 *
 * @param {object} opts
 * @returns {Array<{start:number,end:number}>}
 */
function generateSchedule(opts) {
  var o = opts || {};
  var lesson = clampInt(o.lessonMinutes, 15, 180, 45);
  var shortGap = clampInt(o.breakMinutes, 0, 60, SHORT_BREAK);
  var bigGap = clampInt(o.bigBreakMinutes, shortGap, 60, Math.max(shortGap, LONG_BREAK));

  var mCount = clampInt(o.morningCount, 0, 8, 4);
  var aCount = clampInt(o.afternoonCount, 0, 8, 4);
  var eCount = clampInt(o.eveningCount, 0, 6, 2);

  var mStart = parseTimeMinutes(o.morningStart);
  if (mStart < 0) mStart = 8 * 60;
  var aStart = parseTimeMinutes(o.afternoonStart);
  if (aStart < 0) aStart = 14 * 60;
  var eStart = parseTimeMinutes(o.eveningStart);
  if (eStart < 0) eStart = 19 * 60;

  var blocks = [];
  if (mCount > 0) {
    blocks.push({
      start: mStart,
      count: mCount,
      lesson: lesson,
      breaks: makeBreaks(mCount, shortGap, bigGap, true),
    });
  }
  if (aCount > 0) {
    blocks.push({
      start: aStart,
      count: aCount,
      lesson: lesson,
      breaks: makeBreaks(aCount, shortGap, bigGap, true),
    });
  }
  if (eCount > 0) {
    blocks.push({
      start: eStart,
      count: eCount,
      lesson: lesson,
      breaks: makeBreaks(eCount, shortGap, shortGap, false),
    });
  }

  if (blocks.length === 0) {
    blocks.push({ start: mStart, count: 1, lesson: lesson, breaks: [] });
  }

  var raw = build(blocks);
  var out = [];
  for (var i = 0; i < raw.length; i += 1) {
    var s = raw[i].start;
    var e = Math.min(24 * 60 - 1, raw[i].end);
    if (s >= 24 * 60 - 1 || e <= s) break;
    if (out.length > 0 && s < out[out.length - 1].end) {
      s = out[out.length - 1].end;
      e = Math.min(24 * 60 - 1, s + lesson);
      if (e <= s) break;
    }
    out.push({ start: s, end: e });
  }
  if (out.length === 0) {
    var endCap = 24 * 60 - 1;
    out.push({ start: endCap - Math.min(lesson, 15), end: endCap });
  }
  return out;
}

/** 从现有作息反推快捷生成器的初始参数。 */
function inferBuilderDefaults(schedule) {
  var list = Array.isArray(schedule) && schedule.length > 0 ? schedule : SCHEDULE_MOMO;
  var morning = [];
  var afternoon = [];
  var evening = [];
  for (var i = 0; i < list.length; i += 1) {
    var p = list[i];
    if (p.start < 12 * 60 + 30) morning.push(p);
    else if (p.start < 18 * 60) afternoon.push(p);
    else evening.push(p);
  }
  var first = list[0];
  var lesson = first ? clampInt(first.end - first.start, 15, 180, 45) : 45;
  var shortGap = 10;
  for (var g = 0; g < list.length - 1; g += 1) {
    var gap = list[g + 1].start - list[g].end;
    if (gap >= 0 && gap < 60) {
      shortGap = clampInt(gap, 0, 60, 10);
      break;
    }
  }
  var bigGap = list.length >= 3 && list[2].start - list[1].end > shortGap && list[2].start - list[1].end < 60
    ? clampInt(list[2].start - list[1].end, shortGap, 60, 20)
    : Math.max(shortGap, 20);

  return {
    morningCount: morning.length,
    morningStart: morning.length > 0 ? hhmm(morning[0].start) : '08:00',
    afternoonCount: afternoon.length,
    afternoonStart: afternoon.length > 0 ? hhmm(afternoon[0].start) : '14:00',
    eveningCount: evening.length,
    eveningStart: evening.length > 0 ? hhmm(evening[0].start) : '19:00',
    lessonMinutes: lesson,
    breakMinutes: shortGap,
    bigBreakMinutes: bigGap,
  };
}

/** 校验作息数组：至少 1 节，结束晚于开始且时间递增不重叠。 */
function validateSchedule(schedule) {
  if (!Array.isArray(schedule) || schedule.length === 0) {
    return { ok: false, index: 0, message: '至少保留 1 节课' };
  }
  for (var i = 0; i < schedule.length; i += 1) {
    var p = schedule[i] || {};
    var invalidType = p.start === null || p.start === '' || p.end === null || p.end === '';
    var start = Number(p.start);
    var end = Number(p.end);
    if (invalidType || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > 24 * 60 - 1 || end <= start) {
      return { ok: false, index: i, message: '第 ' + (i + 1) + ' 节时间无效' };
    }
    if (i > 0 && start < Number(schedule[i - 1].end)) {
      return { ok: false, index: i, message: '第 ' + (i + 1) + ' 节与上一节重叠' };
    }
  }
  return { ok: true, index: -1, message: '' };
}

module.exports = {
  SCHEDULE_MOMO: SCHEDULE_MOMO,
  SCHEDULE_TA: SCHEDULE_TA,
  SCHEDULE_PRESETS: SCHEDULE_PRESETS,
  defaultSchedule: defaultSchedule,
  normalize: normalize,
  hhmm: hhmm,
  rangeText: rangeText,
  periodState: periodState,
  stateText: stateText,
  currentIndex: currentIndex,
  courseNow: courseNow,
  dayList: dayList,
  shortName: shortName,
  parseTimeMinutes: parseTimeMinutes,
  generateSchedule: generateSchedule,
  inferBuilderDefaults: inferBuilderDefaults,
  validateSchedule: validateSchedule,
};
