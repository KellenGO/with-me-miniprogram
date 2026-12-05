function isVisible(item, now) {
  if (!item) return false;
  if (item.who !== 'ta') return true;
  if (item.visibility === 'self') return false;
  const visibleAt = Number(item.visibleAt) || 0;
  const ts = now === undefined ? Date.now() : Number(now);
  return visibleAt <= 0 || ts >= visibleAt;
}

function newestFirst(a, b) {
  const first = String(a.date || '');
  const second = String(b.date || '');
  if (first !== second) return first < second ? 1 : -1;
  return (b._createdAt || 0) - (a._createdAt || 0);
}

function hashString(str) {
  let hash = 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    hash = ((hash << 5) - hash + s.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/**
 * 决定时光卡片底色：
 * - 足迹等共同编辑记录：按记录 ID 稳定随机分配 green / pink
 * - 普通记录：男方写 -> green，女方写 -> pink（性别未设置时兜底）
 */
function cardTone(item, profile) {
  if (!item) return 'green';
  if (item.kind === 'footprint' || item.isFootprint) {
    const seed = item._id || (String(item.date || '') + ':' + String(item.place || item.title || ''));
    return hashString(seed) % 2 === 0 ? 'green' : 'pink';
  }
  const p = profile || {};
  const who = item.who === 'ta' ? 'ta' : 'momo';
  const momoGender = p.momoGender === 'male' || p.momoGender === 'female' ? p.momoGender : '';
  const taGender = p.taGender === 'male' || p.taGender === 'female' ? p.taGender : '';
  const authorGender = who === 'ta'
    ? (taGender || (momoGender === 'male' ? 'female' : momoGender === 'female' ? 'male' : ''))
    : (momoGender || (taGender === 'male' ? 'female' : taGender === 'female' ? 'male' : ''));
  if (authorGender === 'female') return 'pink';
  if (authorGender === 'male') return 'green';
  return who === 'ta' ? 'pink' : 'green';
}

function parseMonthValue(key) {
  const m = /^(\d{4})-(\d{1,2})$/.exec(String(key || '').trim());
  if (!m) return -1;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (!(month >= 1 && month <= 12)) return -1;
  return year * 12 + month;
}

/** 默认定位到本月；本月暂无记录时取不晚于本月的最近月份，否则取首组。 */
function defaultMonthIndex(groups, now) {
  if (!Array.isArray(groups) || groups.length === 0) return 0;
  const d = now instanceof Date ? now : new Date(now === undefined ? Date.now() : now);
  if (isNaN(d.getTime())) return 0;
  const targetYear = d.getFullYear();
  const targetMonth = d.getMonth() + 1;
  const targetKey = targetYear + '-' + targetMonth;
  const exact = groups.findIndex(function (g) { return g && g.key === targetKey; });
  if (exact >= 0) return exact;
  const targetVal = targetYear * 12 + targetMonth;
  const nearestPast = groups.findIndex(function (g) {
    const val = g ? parseMonthValue(g.key) : -1;
    return val > 0 && val <= targetVal;
  });
  return nearestPast >= 0 ? nearestPast : 0;
}

module.exports = { isVisible, newestFirst, cardTone, defaultMonthIndex };
