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

module.exports = { isVisible, newestFirst, cardTone };
