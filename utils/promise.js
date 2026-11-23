/**
 * 约定（愿望清单 + 共同成就）纯函数工具。
 *
 * 不碰 wx.* API，供页面、首页摘要和单测复用。
 */

const time = require('./time.js');

const STATES = {
  NEED_MY_AGREE: 'need_my_agree',
  NEED_TA_AGREE: 'need_ta_agree',
  AGREED: 'agreed',
  DONE: 'done',
};

function validDate(dateStr) {
  const clean = String(dateStr === undefined || dateStr === null ? '' : dateStr).trim();
  return time.parseDate(clean) ? clean : '';
}

function formatDotDate(dateStr) {
  const clean = validDate(dateStr);
  return clean ? clean.replace(/-/g, '.') : '';
}

function getState(item) {
  if (item && item.done === true) return STATES.DONE;
  if (!item || !item.myAgreed) return STATES.NEED_MY_AGREE;
  if (!item.taAgreed) return STATES.NEED_TA_AGREE;
  return STATES.AGREED;
}

function normalizeItem(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const done = src.done === true;
  const notes = src.doneNotes && typeof src.doneNotes === 'object' ? src.doneNotes : {};
  const pinnedAt = Number(src.pinnedAt);
  const myAgreedAt = Number(src.myAgreedAt);
  const taAgreedAt = Number(src.taAgreedAt);
  return {
    _id: String(src._id || ''),
    title: String(src.title || '').trim(),
    note: String(src.note || '').trim(),
    pinnedAt: Number.isFinite(pinnedAt) && pinnedAt > 0 ? Math.floor(pinnedAt) : 0,
    createdDate: validDate(src.createdDate),
    who: src.who === 'ta' ? 'ta' : 'momo',
    myAgreed: Boolean(src.myAgreed),
    taAgreed: Boolean(src.taAgreed),
    myAgreedAt: Number.isFinite(myAgreedAt) && myAgreedAt > 0 ? Math.floor(myAgreedAt) : 0,
    taAgreedAt: Number.isFinite(taAgreedAt) && taAgreedAt > 0 ? Math.floor(taAgreedAt) : 0,
    done: done,
    doneDate: done ? validDate(src.doneDate) : '',
    donePhoto: done && typeof src.donePhoto === 'string' ? src.donePhoto : '',
    doneNotes: {
      momo: done ? String(notes.momo || '').trim() : '',
      ta: done ? String(notes.ta || '').trim() : '',
    },
    _createdAt: Number(src._createdAt) || 0,
    _updatedAt: Number(src._updatedAt) || 0,
  };
}

function decorateItem(raw) {
  const item = normalizeItem(raw);
  return Object.assign(item, {
    state: getState(item),
    createdDateDot: formatDotDate(item.createdDate),
    doneDateDot: item.done ? formatDotDate(item.doneDate) : '',
  });
}

function sortPending(list) {
  return (Array.isArray(list) ? list : []).slice().sort(function (a, b) {
    const aNeed = getState(a) === STATES.NEED_MY_AGREE ? 1 : 0;
    const bNeed = getState(b) === STATES.NEED_MY_AGREE ? 1 : 0;
    if (aNeed !== bNeed) return bNeed - aNeed;
    const pinDiff = (Number(b && b.pinnedAt) || 0) - (Number(a && a.pinnedAt) || 0);
    if (pinDiff) return pinDiff;
    return (Number(b && b._createdAt) || 0) - (Number(a && a._createdAt) || 0);
  });
}

function sortDone(list) {
  return (Array.isArray(list) ? list : []).slice().sort(function (a, b) {
    const pinDiff = (Number(b && b.pinnedAt) || 0) - (Number(a && a.pinnedAt) || 0);
    if (pinDiff) return pinDiff;
    const ad = String((a && a.doneDate) || '');
    const bd = String((b && b.doneDate) || '');
    if (ad !== bd) return ad < bd ? 1 : -1;
    return (Number((b && (b._updatedAt || b._createdAt)) || 0)) - (Number((a && (a._updatedAt || a._createdAt)) || 0));
  });
}

function splitLists(rawList) {
  const items = (Array.isArray(rawList) ? rawList : [])
    .filter(function (item) {
      return Boolean(item && typeof item === 'object');
    })
    .map(decorateItem);

  const pendingRaw = [];
  const doneRaw = [];
  items.forEach(function (item) {
    if (item.done) doneRaw.push(item);
    else pendingRaw.push(item);
  });

  const pending = sortPending(pendingRaw);
  const done = sortDone(doneRaw);
  const needMyAgree = pending.filter(function (item) {
    return item.state === STATES.NEED_MY_AGREE;
  }).length;

  return {
    pending: pending,
    done: done,
    counts: {
      pending: pending.length,
      done: done.length,
      total: pending.length + done.length,
      needMyAgree: needMyAgree,
    },
  };
}

function summarizeForHome(rawList) {
  const split = splitLists(rawList);
  const firstPending = split.pending[0] || null;
  const firstDone = split.done[0] || null;
  const totalCount = split.counts.total;
  const doneCount = split.counts.done;
  return {
    totalCount: totalCount,
    pendingCount: split.counts.pending,
    doneCount: doneCount,
    needMyAgreeCount: split.counts.needMyAgree,
    highlightTitle: firstPending ? firstPending.title : (firstDone ? firstDone.title : ''),
    highlightState: firstPending ? firstPending.state : (firstDone ? STATES.DONE : 'empty'),
    progressText: totalCount > 0 ? doneCount + '/' + totalCount : '',
  };
}

module.exports = {
  STATES: STATES,
  formatDotDate: formatDotDate,
  getState: getState,
  normalizeItem: normalizeItem,
  sortPending: sortPending,
  sortDone: sortDone,
  splitLists: splitLists,
  summarizeForHome: summarizeForHome,
};
