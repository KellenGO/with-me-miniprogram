function isVisible(item, now) {
  if (!item) return false;
  if (item.who !== 'ta') return true;
  if (item.visibility === 'self') return false;
  const visibleAt = Number(item.visibleAt) || 0;
  return visibleAt <= 0 || now >= visibleAt;
}

function newestFirst(a, b) {
  const first = String(a.date || '');
  const second = String(b.date || '');
  if (first !== second) return first < second ? 1 : -1;
  return (b._createdAt || 0) - (a._createdAt || 0);
}

module.exports = { isVisible, newestFirst };
