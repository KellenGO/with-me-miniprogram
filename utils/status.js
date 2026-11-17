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
STATUS_GROUPS.forEach(function (g) {
  g.items.forEach(function (it) {
    STATUS_OPTIONS.push(it);
  });
});

/** 按 kind 取状态定义。 */
function findStatus(kind) {
  return (
    STATUS_OPTIONS.filter(function (o) {
      return o.kind === kind;
    })[0] || null
  );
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
 * @param {{kind:string,text?:string,note?:string}} opt
 * @returns {{kind:string,text:string,note?:string,icon:string,at:number,expireAt:number}}
 */
function makeStatus(opt) {
  const def = findStatus(opt.kind) || {};
  const at = Date.now();
  const note = opt.note !== undefined ? String(opt.note).trim() : '';
  const out = {
    kind: opt.kind,
    // 听歌这类带自定义内容的用用户填的，其余用状态名
    text: opt.text !== undefined && opt.text !== '' ? opt.text : def.text || '',
    icon: def.icon || 'sun',
    at: at,
    expireAt: at + TTL_MS,
  };
  if (note) out.note = note;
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
function remainingText(st) {
  const ms = remaining(st);
  if (ms === 0) return '';
  const hours = Math.floor(ms / 3600000);
  if (hours >= 1) return '还剩 ' + hours + ' 小时';
  const mins = Math.max(1, Math.floor(ms / 60000));
  return '还剩 ' + mins + ' 分钟';
}

/**
 * 往历史里追加一条，只保留最近 HISTORY_MAX 条。
 *
 * 不修改原数组，返回新数组 —— 调用方直接拿去存。
 *
 * @param {Array} history
 * @param {{who:string, kind:string, text:string, icon:string, at:number}} entry
 */
function pushHistory(history, entry) {
  const list = (history || []).slice();
  const row = {
    who: entry.who,
    kind: entry.kind,
    text: entry.text || '',
    icon: entry.icon || 'sun',
    at: entry.at || Date.now(),
  };
  if (entry.note) row.note = String(entry.note).trim();
  list.push(row);
  // 只留最近的
  return list.slice(-HISTORY_MAX);
}

module.exports = {
  STATUS_GROUPS: STATUS_GROUPS,
  STATUS_OPTIONS: STATUS_OPTIONS,
  findStatus: findStatus,
  TTL_MS: TTL_MS,
  HISTORY_MAX: HISTORY_MAX,
  makeStatus: makeStatus,
  isAlive: isAlive,
  remaining: remaining,
  remainingText: remainingText,
  pushHistory: pushHistory,
};
