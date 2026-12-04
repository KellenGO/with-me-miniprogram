/**
 * 状态定义：两个人此刻在干嘛。
 *
 * 拆成四组，面板里分组显示 —— 一次给 36 个图标不分组的密密麻麻，
 * 分组之后能先想「我现在是哪一类」，再在这一类里挑，快得多。
 *
 * 每组里的 icon 字段对应 images/st/<icon>-accent.png（自己）
 * 和 images/st/<icon>-pink.png（Ta）。
 *
 * 维护提醒：这里加/删图标，要同步改 tools/fetch_icons.js 的 STATUS_ICONS，
 * 否则图标文件不会生成（tools/check.js 会报出来）。
 */

/** @type {Array<{title: string, items: Array<{kind:string,text:string,icon:string}>}>} */
const STATUS_GROUPS = [
  {
    title: '在做',
    items: [
      { kind: 'class', text: '上课', icon: 'school' },
      { kind: 'study', text: '学习', icon: 'book' },
      { kind: 'homework', text: '写作业', icon: 'pencil' },
      { kind: 'work', text: '工作', icon: 'briefcase' },
      { kind: 'code', text: '写代码', icon: 'code' },
      { kind: 'meeting', text: '开会', icon: 'users' },
    ],
  },
  {
    title: '在玩',
    items: [
      { kind: 'music', text: '听歌', icon: 'music' },
      { kind: 'headphones', text: '戴耳机', icon: 'headphones' },
      { kind: 'game', text: '打游戏', icon: 'device-gamepad-2' },
      { kind: 'movie', text: '看剧', icon: 'movie' },
      { kind: 'tv', text: '刷视频', icon: 'device-tv' },
      { kind: 'camera', text: '拍照', icon: 'camera' },
    ],
  },
  {
    title: '在忙',
    items: [
      { kind: 'sport', text: '运动', icon: 'run' },
      { kind: 'basketball', text: '打球', icon: 'ball-basketball' },
      { kind: 'walk', text: '走路', icon: 'walk' },
      { kind: 'bike', text: '骑车', icon: 'bike' },
      { kind: 'bus', text: '在路上', icon: 'bus' },
      { kind: 'shopping', text: '逛街', icon: 'shopping-cart' },
    ],
  },
  {
    title: '在休息',
    items: [
      { kind: 'eat', text: '吃饭', icon: 'soup' },
      { kind: 'coffee', text: '喝点东西', icon: 'coffee' },
      { kind: 'snack', text: '吃零食', icon: 'cake' },
      { kind: 'bath', text: '洗澡', icon: 'bath' },
      { kind: 'sleep', text: '睡觉', icon: 'zzz' },
      { kind: 'nap', text: '午睡', icon: 'bed' },
      { kind: 'home', text: '宅着', icon: 'plant-2' },
      { kind: 'cat', text: '撸猫', icon: 'cat' },
    ],
  },
  {
    title: '心情',
    items: [
      { kind: 'miss', text: '想你', icon: 'heart' },
      { kind: 'happy', text: '很开心', icon: 'mood-crazy-happy' },
      { kind: 'chat', text: '想聊聊', icon: 'message-dots' },
      { kind: 'tired', text: '累了', icon: 'moon-stars' },
      { kind: 'excited', text: '超期待', icon: 'sparkles' },
      { kind: 'busy', text: '别打扰', icon: 'flame' },
      { kind: 'idle', text: '空闲', icon: 'sun' },
    ],
  },
];

/** 拍平成一张表，方便按 kind 查。 */
const STATUS_OPTIONS = [];
const STATUS_MAP = Object.create(null);
const STATUS_ICONS = [];
const ICON_MAP = Object.create(null);
STATUS_GROUPS.forEach(function (g) {
  g.items.forEach(function (it) {
    STATUS_OPTIONS.push(it);
    STATUS_MAP[it.kind] = it;
    if (it.icon && !ICON_MAP[it.icon]) {
      ICON_MAP[it.icon] = true;
      STATUS_ICONS.push(it.icon);
    }
  });
});

const PICKER_GROUPS = STATUS_GROUPS
  .map(function (g) {
    return {
      title: g.title,
      items: g.items.filter(function (it) { return it.kind !== 'idle'; }),
    };
  })
  .filter(function (g) { return g.items.length > 0; });

/** 按 kind 取状态定义。 */
function findStatus(kind) {
  return (kind && Object.prototype.hasOwnProperty.call(STATUS_MAP, kind)) ? STATUS_MAP[kind] : null;
}

/** 图标名是否在状态图标库中。 */
function isValidIcon(icon) {
  return Boolean(icon && Object.prototype.hasOwnProperty.call(ICON_MAP, icon));
}

/**
 * 从状态历史里提取最近使用过的状态（按最新时间倒序去重）。
 *
 * @param {Array} history
 * @param {number} [max]
 * @param {'momo'|'ta'} [who]
 * @returns {Array<{key:string,kind:string,text:string,icon:string}>}
 */
function recentStatuses(history, max, who) {
  const list = Array.isArray(history) ? history : [];
  const limit = Number(max) > 0 ? Math.floor(Number(max)) : 6;
  const wantTa = who === 'ta';
  const indexed = [];
  for (let i = 0; i < list.length; i += 1) {
    const entry = list[i];
    if (!entry || typeof entry !== 'object') continue;
    const isTa = entry.who === 'ta';
    if (wantTa !== isTa) continue;
    if (!entry.kind || entry.kind === 'idle') continue;
    const text = String(entry.text || '').trim();
    if (!text) continue;
    indexed.push({ entry: entry, idx: i });
  }
  indexed.sort(function (a, b) {
    const diff = (Number(b.entry.at) || 0) - (Number(a.entry.at) || 0);
    return diff !== 0 ? diff : (b.idx - a.idx);
  });

  const out = [];
  const seen = Object.create(null);
  for (let i = 0; i < indexed.length; i += 1) {
    const e = indexed[i].entry;
    const def = findStatus(e.kind) || {};
    const icon = isValidIcon(e.icon) ? e.icon : (def.icon || 'sun');
    const text = String(e.text).trim();
    const key = e.kind + '|' + text + '|' + icon;
    if (Object.prototype.hasOwnProperty.call(seen, key)) continue;
    seen[key] = true;
    out.push({ key: key, kind: e.kind, text: text, icon: icon });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 状态最多活 24 小时，到点自动消失。
 *
 * 为什么不做成手动清除：人不会记得去清，最后状态就永远是三天前那个。
 * 24 小时是个自然的尺度 —— 今天干了什么，明天就该过去了。
 * 这期间随时可以改（改了重新计时）。
 */
const TTL_MS = 24 * 3600 * 1000;

/** 历史最多留多少条。太长没意义，也太占存储。 */
const HISTORY_MAX = 60;

/**
 * 造一条新状态。
 *
 * @param {{kind:string,text?:string,icon?:string,note?:string,bgImage?:string}} opt
 * @returns {{kind:string,text:string,note?:string,bgImage?:string,icon:string,at:number,expireAt:number}}
 */
function makeStatus(opt) {
  const def = findStatus(opt.kind) || {};
  const at = Date.now();
  const note = opt.note !== undefined ? String(opt.note).trim() : '';
  const bgImage = typeof opt.bgImage === 'string' ? opt.bgImage.trim() : '';
  const text = opt.text !== undefined && String(opt.text).trim() !== ''
    ? String(opt.text).trim()
    : (def.text || '');
  const icon = isValidIcon(opt.icon) ? opt.icon : (def.icon || 'sun');
  const out = {
    kind: opt.kind,
    // 听歌这类带自定义内容的用用户填的，其余用状态名
    text: text,
    icon: icon,
    at: at,
    expireAt: at + TTL_MS,
  };
  if (note) out.note = note;
  if (bgImage) out.bgImage = bgImage;
  return out;
}

/**
 * 这条状态现在还作数吗。
 *
 * 兼容老数据：没有 expireAt 的（以前只有 at）按 at + 24h 算。
 *
 * @param {any} st
 * @param {number} [now]
 */
function isAlive(st, now) {
  if (!st || !st.kind || st.kind === 'idle') return false;
  if (!st.at) return false;
  const now2 = now || Date.now();
  const expireAt = Number(st.expireAt) || Number(st.at) + TTL_MS;
  return now2 < expireAt;
}

/** 还剩多少毫秒过期（已过期返回 0）。 */
function remaining(st, now) {
  if (!isAlive(st, now)) return 0;
  const expireAt = Number(st.expireAt) || Number(st.at) + TTL_MS;
  return Math.max(0, expireAt - (now || Date.now()));
}

/**
 * 剩余时间的说法：「还剩 3 小时」。
 *
 * @param {any} st
 */
function remainingText(st, now) {
  const ms = remaining(st, now);
  if (ms === 0) return '';
  const hours = Math.floor(ms / 3600000);
  if (hours >= 1) return '还剩 ' + hours + ' 小时';
  const mins = Math.max(1, Math.floor(ms / 60000));
  return '还剩 ' + mins + ' 分钟';
}

const periods = require('./periods.js');
const courseWeeks = require('./course-weeks.js');

/**
 * 往历史里追加一条，只保留最近 HISTORY_MAX 条。
 *
 * 不修改原数组，返回新数组 —— 调用方直接拿去存。
 *
 * @param {Array} history
 * @param {{who:string, kind:string, text:string, icon:string, at:number, note?:string, bgImage?:string}} entry
 */
function pushHistory(history, entry) {
  const list = Array.isArray(history) ? history.slice() : [];
  const row = {
    who: entry.who,
    kind: entry.kind,
    text: entry.text || '',
    icon: entry.icon || 'sun',
    at: entry.at || Date.now(),
  };
  if (entry.note) row.note = String(entry.note).trim();
  if (typeof entry.bgImage === 'string' && entry.bgImage.trim()) row.bgImage = entry.bgImage.trim();
  list.push(row);
  // 只留最近的
  return list.slice(-HISTORY_MAX);
}

/** HH:MM -> 分钟数，格式不对返回 -1。 */
function parseHHMM(str) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || '').trim());
  if (!m) return -1;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (h < 0 || h > 23 || mm < 0 || mm > 59) return -1;
  return h * 60 + mm;
}

/** 格式化为两位 HH:MM。 */
function formatHHMM(str) {
  const mins = parseHHMM(str);
  if (mins < 0) return '';
  return periods.hhmm(mins);
}

/** 分钟数是否落入 [start, end)（支持跨午夜，如 23:00-07:30）。 */
function inTimeRange(nowMinutes, startStr, endStr) {
  const s = parseHHMM(startStr);
  const e = parseHHMM(endStr);
  if (s < 0 || e < 0 || s === e) return false;
  if (s < e) return nowMinutes >= s && nowMinutes < e;
  return nowMinutes >= s || nowMinutes < e;
}

function defaultAutoConfig() {
  return {
    classEnabled: false,
    rules: [],
  };
}

/** 清洗自动状态配置。 */
function normalizeAutoConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rules = Array.isArray(src.rules) ? src.rules : [];
  const cleanRules = [];
  for (let i = 0; i < rules.length; i += 1) {
    const r = rules[i];
    if (!r || typeof r !== 'object') continue;
    const start = formatHHMM(r.start);
    const end = formatHHMM(r.end);
    if (!start || !end || start === end) continue;
    const isCustom = r.kind === 'custom';
    const def = isCustom ? null : findStatus(r.kind);
    if (!isCustom && !def) continue;
    const note = r.note !== undefined ? String(r.note).trim().slice(0, 30) : '';
    const text = r.text ? String(r.text).trim().slice(0, 12) : (def ? def.text : '自定义');
    const icon = isValidIcon(r.icon) ? r.icon : (def ? def.icon : 'sparkles');
    cleanRules.push({
      id: r.id ? String(r.id) : 'rule_' + i + '_' + start + '_' + end,
      start: start,
      end: end,
      kind: isCustom ? 'custom' : def.kind,
      icon: icon,
      text: text,
      note: note,
      enabled: r.enabled !== false,
    });
  }
  return {
    classEnabled: Boolean(src.classEnabled),
    rules: cleanRules,
  };
}

/**
 * 在没有主动设置（或已过期）时，解析用户的自动状态规则。
 * 优先级：已录入课表的当前课程 > 开启的自定义时段规则 > 未录课表时的作息上课时段。
 *
 * @returns {{kind:string,icon:string,text:string,note:string,source:'class'|'rule',rangeText?:string}|null}
 */
function resolveAutoStatus(autoCfg, courses, who, schedule, now, week) {
  const cfg = normalizeAutoConfig(autoCfg);
  const date = now || new Date();
  const mins = date.getHours() * 60 + date.getMinutes();

  if (cfg.classEnabled) {
    const course = periods.courseNow(courses, who, schedule, date, week);
    if (course) {
      return {
        kind: 'class',
        icon: 'school',
        text: course.name,
        note: course.room || '',
        source: 'class',
      };
    }
  }

  for (let i = 0; i < cfg.rules.length; i += 1) {
    const r = cfg.rules[i];
    if (!r.enabled) continue;
    if (inTimeRange(mins, r.start, r.end)) {
      const def = findStatus(r.kind) || {};
      return {
        kind: r.kind,
        icon: isValidIcon(r.icon) ? r.icon : (def.icon || 'sun'),
        text: r.text || def.text || '',
        note: r.note || '',
        source: 'rule',
        rangeText: r.start + '-' + r.end,
      };
    }
  }

  if (cfg.classEnabled) {
    const state = periods.periodState(schedule, date);
    if (state.state === 'class' && !(courses || []).some(function (c) { return c.who === who; })) {
      return {
        kind: 'class',
        icon: 'school',
        text: '上课',
        note: '第 ' + state.index + ' 节',
        source: 'class',
      };
    }
  }

  return null;
}

/**
 * 解析手动状态字段。
 *
 * @param {any} st
 * @param {number} [now]
 */
function resolveManualStatus(st, now) {
  if (!isAlive(st, now)) {
    return { kind: 'idle', icon: 'sun', text: '没设状态', note: '', bgImage: '', isIdle: true, remain: '' };
  }
  const opt = findStatus(st.kind);
  const icon = st.icon || (opt ? opt.icon : 'sun');
  const baseText = opt ? opt.text : (st.text || '');
  const legacyCustom = !st.note && opt && st.text && st.text !== opt.text ? st.text : '';
  const note = st.note || legacyCustom || '';
  const bgImage = typeof st.bgImage === 'string' ? st.bgImage.trim() : '';
  return {
    kind: st.kind || 'idle',
    icon: icon,
    text: baseText,
    note: note,
    bgImage: bgImage,
    isIdle: false,
    remain: remainingText(st, now),
  };
}

/**
 * 综合手动状态与自动规则，解析某位成员此刻展示的状态。
 *
 * @param {any} profile
 * @param {Array} courses
 * @param {'momo'|'ta'} who
 * @param {Date} [now]
 */
function resolvePersonStatus(profile, courses, who, now) {
  const p = profile || {};
  const date = now || new Date();
  const schedule = who === 'ta' ? p.scheduleTa : p.scheduleMomo;
  const rawStatus = (who === 'ta' ? p.statusTa : p.statusMomo) || {};
  const autoCfg = who === 'ta' ? p.statusAutoTa : p.statusAutoMomo;

  const st = resolveManualStatus(rawStatus, date.getTime());
  let hasStatus = !st.isIdle;
  let icon = st.icon;
  let text = st.text;
  let note = st.note;
  let bgImage = st.bgImage || '';
  let remain = st.remain || '';
  let autoTag = '';

  if (st.isIdle) {
    const termStart = who === 'ta' ? p.termStartTa : p.termStartMomo;
    const activeWeek = courseWeeks.weekInfo(termStart, date).activeWeek;
    const auto = resolveAutoStatus(autoCfg, courses, who, schedule, date, activeWeek);
    if (auto) {
      hasStatus = true;
      icon = auto.icon;
      text = auto.text;
      note = auto.note || '';
      bgImage = '';
      autoTag = auto.source === 'class' ? '课表' : (auto.rangeText || '自动');
    }
  }

  return {
    manualKind: st.kind,
    isManual: !st.isIdle,
    hasStatus: hasStatus,
    icon: icon,
    text: text,
    note: note,
    bgImage: bgImage,
    remain: remain,
    autoTag: autoTag,
  };
}

/**
 * 将手动状态写入 profile 并追加一条历史，返回 { profile, next }。
 *
 * @param {any} profile
 * @param {'momo'|'ta'} who
 * @param {{kind:string,text?:string,icon?:string,bgImage?:string}} opt
 * @param {string} [note]
 * @param {string} [bgImage]
 */
function applyManualStatus(profile, who, opt, note, bgImage) {
  const p = profile || {};
  const targetWho = who === 'ta' ? 'ta' : 'momo';
  const key = targetWho === 'ta' ? 'statusTa' : 'statusMomo';
  const cleanNote = String(note || '').trim();
  const rawBg = bgImage !== undefined ? bgImage : (opt && opt.bgImage);
  const cleanBg = typeof rawBg === 'string' ? rawBg.trim() : '';
  const next = makeStatus({
    kind: opt.kind,
    text: opt.text,
    icon: opt.icon,
    note: cleanNote,
    bgImage: cleanBg,
  });
  p[key] = next;
  p.statusHistory = pushHistory(p.statusHistory, {
    who: targetWho,
    kind: next.kind,
    text: next.text,
    note: next.note || '',
    bgImage: next.bgImage || '',
    icon: next.icon,
    at: next.at,
  });
  return { profile: p, next: next };
}

/**
 * 清空指定成员的手动状态为 idle，返回 profile。
 *
 * @param {any} profile
 * @param {'momo'|'ta'} who
 */
function clearManualStatus(profile, who) {
  const p = profile || {};
  const key = who === 'ta' ? 'statusTa' : 'statusMomo';
  p[key] = { kind: 'idle', text: '', at: 0 };
  return p;
}

module.exports = {
  STATUS_GROUPS: STATUS_GROUPS,
  PICKER_GROUPS: PICKER_GROUPS,
  STATUS_OPTIONS: STATUS_OPTIONS,
  STATUS_ICONS: STATUS_ICONS,
  findStatus: findStatus,
  isValidIcon: isValidIcon,
  recentStatuses: recentStatuses,
  TTL_MS: TTL_MS,
  HISTORY_MAX: HISTORY_MAX,
  makeStatus: makeStatus,
  isAlive: isAlive,
  remaining: remaining,
  remainingText: remainingText,
  pushHistory: pushHistory,
  parseHHMM: parseHHMM,
  inTimeRange: inTimeRange,
  defaultAutoConfig: defaultAutoConfig,
  normalizeAutoConfig: normalizeAutoConfig,
  resolveAutoStatus: resolveAutoStatus,
  resolveManualStatus: resolveManualStatus,
  resolvePersonStatus: resolvePersonStatus,
  applyManualStatus: applyManualStatus,
  clearManualStatus: clearManualStatus,
};
