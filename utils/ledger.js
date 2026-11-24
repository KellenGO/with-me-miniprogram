/**
 * 日常记账纯函数工具（不碰 wx.* API，供页面、首页摘要与单测复用）。
 *
 * 约定：
 * - 金额以整数分（amountCents）存储，禁止浮点乘 100。
 * - 分类夹（kind: 'category'）与账目（kind: 'entry'）存于同一 ledger 集合/本地数组。
 */

const time = require('./time.js');
const courseColors = require('./course-colors.js');
const ledgerIcons = require('./ledger-icons.js');

const MAX_AMOUNT_CENTS = 999999999;
const UNCATEGORIZED_ID = '__uncategorized__';

function validDate(dateStr) {
  const clean = String(dateStr === undefined || dateStr === null ? '' : dateStr).trim();
  return time.parseDate(clean) ? clean : '';
}

function parseAmountToCents(raw) {
  const cleaned = String(raw === undefined || raw === null ? '' : raw)
    .trim()
    .replace(/^[¥￥]\s*/, '')
    .replace(/,/g, '');
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!m) return 0;
  const yuan = Number(m[1]);
  const fracRaw = m[2] || '';
  const fen = fracRaw.length === 0 ? 0 : fracRaw.length === 1 ? Number(fracRaw) * 10 : Number(fracRaw);
  const cents = yuan * 100 + fen;
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_AMOUNT_CENTS) return 0;
  return cents;
}

function formatCents(cents) {
  const n = Math.max(0, Math.floor(Number(cents) || 0));
  const yuan = Math.floor(n / 100);
  const fen = n % 100;
  return String(yuan) + '.' + (fen < 10 ? '0' : '') + String(fen);
}

function formatSignedYuan(cents, type) {
  const sign = type === 'income' ? '+' : '-';
  return sign + '¥' + formatCents(cents);
}

function formatBalanceYuan(balanceCents) {
  const n = Math.round(Number(balanceCents) || 0);
  return n < 0 ? '-¥' + formatCents(-n) : '¥' + formatCents(n);
}

function currentMonthKey(now) {
  const d = now instanceof Date ? now : new Date();
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  return String(y) + '-' + (m < 10 ? '0' : '') + String(m);
}

function parseMonthKey(monthKey) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(monthKey || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (year < 1970 || year > 2100 || month < 1 || month > 12) return null;
  return { year: year, month: month };
}

function monthKeyOf(dateStr) {
  const valid = validDate(dateStr);
  return valid ? valid.slice(0, 7) : '';
}

function shiftMonth(monthKey, delta) {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return currentMonthKey();
  const total = parsed.year * 12 + (parsed.month - 1) + Number(delta || 0);
  const year = Math.floor(total / 12);
  const month = (total % 12 + 12) % 12 + 1;
  return String(year) + '-' + (month < 10 ? '0' : '') + String(month);
}

function formatMonthLabel(monthKey) {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return '';
  return parsed.year + '年' + parsed.month + '月';
}

function resolveColor(colorKey, fallbackName) {
  if (courseColors.isValidColor(colorKey)) {
    return courseColors.getColor(colorKey);
  }
  return courseColors.resolveCourseColor({ name: fallbackName || '' });
}

function normalizeCategory(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const name = String(src.name || '').trim().slice(0, 16);
  const icon = ledgerIcons.isValidLedgerIcon(src.icon) ? src.icon : ledgerIcons.DEFAULT_LEDGER_ICON;
  const color = courseColors.isValidColor(src.color) ? src.color : resolveColor('', name).key;
  const palette = resolveColor(color, name);
  return {
    _id: String(src._id || ''),
    kind: 'category',
    who: src.who === 'ta' ? 'ta' : 'momo',
    name: name,
    icon: icon,
    iconSrc: ledgerIcons.iconSrc(icon),
    color: palette.key,
    colorBg: palette.bg,
    colorBorder: palette.border,
    colorSolid: palette.solid,
    colorText: palette.text,
    private: Boolean(src.private),
    _createdAt: Number(src._createdAt) || 0,
    _updatedAt: Number(src._updatedAt) || 0,
  };
}

function normalizeEntry(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const centsNum = Number(src.amountCents);
  const amountCents = Number.isFinite(centsNum) && centsNum > 0
    ? Math.min(MAX_AMOUNT_CENTS, Math.floor(centsNum))
    : 0;
  const type = src.type === 'income' ? 'income' : 'expense';
  const catName = String(src.categoryName || '').trim().slice(0, 16);
  const catIcon = ledgerIcons.isValidLedgerIcon(src.categoryIcon)
    ? src.categoryIcon
    : ledgerIcons.DEFAULT_LEDGER_ICON;
  const catColor = courseColors.isValidColor(src.categoryColor) ? src.categoryColor : '';
  return {
    _id: String(src._id || ''),
    kind: 'entry',
    who: src.who === 'ta' ? 'ta' : 'momo',
    type: type,
    amountCents: amountCents,
    title: String(src.title || '').trim().slice(0, 30),
    note: String(src.note || '').trim().slice(0, 120),
    date: validDate(src.date),
    categoryId: String(src.categoryId || '').trim(),
    categoryName: catName,
    categoryIcon: catIcon,
    categoryColor: catColor,
    private: Boolean(src.private),
    _createdAt: Number(src._createdAt) || 0,
    _updatedAt: Number(src._updatedAt) || 0,
  };
}

function splitLedgerDocs(rawList, who) {
  const targetWho = who === 'ta' ? 'ta' : 'momo';
  const categories = [];
  const entries = [];
  (Array.isArray(rawList) ? rawList : []).forEach(function (doc) {
    if (!doc || typeof doc !== 'object') return;
    const itemWho = doc.who === 'ta' ? 'ta' : 'momo';
    if (itemWho !== targetWho) return;
    if (doc.kind === 'category') {
      const cat = normalizeCategory(doc);
      if (cat.name) categories.push(cat);
      return;
    }
    if (doc.kind === 'entry') {
      const entry = normalizeEntry(doc);
      if (entry.amountCents > 0 && entry.date) entries.push(entry);
    }
  });

  categories.sort(function (a, b) {
    return a._createdAt - b._createdAt;
  });
  entries.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return b._createdAt - a._createdAt;
  });

  return { categories: categories, entries: entries };
}

function decorateEntry(entry, categoryMap) {
  const cat = entry.categoryId && categoryMap[entry.categoryId] ? categoryMap[entry.categoryId] : null;
  const categoryName = cat ? cat.name : (entry.categoryName || '未分类');
  const categoryIcon = cat ? cat.icon : (entry.categoryIcon || ledgerIcons.DEFAULT_LEDGER_ICON);
  const colorKey = cat ? cat.color : entry.categoryColor;
  const palette = resolveColor(colorKey, categoryName);
  const displayTitle = entry.title || categoryName;
  const subtitle = entry.title ? categoryName : '';
  return Object.assign({}, entry, {
    categoryName: categoryName,
    categoryIcon: categoryIcon,
    iconSrc: ledgerIcons.iconSrc(categoryIcon),
    colorKey: palette.key,
    colorBg: palette.bg,
    colorBorder: palette.border,
    colorSolid: palette.solid,
    colorText: palette.text,
    displayTitle: displayTitle,
    subtitle: subtitle,
    signedAmountText: formatSignedYuan(entry.amountCents, entry.type),
    amountYuanText: formatCents(entry.amountCents),
    isPrivate: Boolean(entry.private || (cat && cat.private)),
  });
}

function buildDayGroups(entries, now) {
  const refNow = now instanceof Date ? now : new Date();
  const groupMap = Object.create(null);
  const order = [];

  entries.forEach(function (item) {
    if (!groupMap[item.date]) {
      const parsed = time.parseDate(item.date);
      const rel = time.relativeDayText(item.date, refNow);
      const md = time.monthDayText(item.date);
      const wk = parsed ? time.weekdayText(parsed) : '';
      const dateLabel = rel === md ? (md + (wk ? ' · ' + wk : '')) : (rel + ' · ' + md);
      groupMap[item.date] = {
        date: item.date,
        dateLabel: dateLabel,
        expenseCents: 0,
        incomeCents: 0,
        expenseText: '',
        incomeText: '',
        items: [],
      };
      order.push(groupMap[item.date]);
    }
    const grp = groupMap[item.date];
    if (item.type === 'income') grp.incomeCents += item.amountCents;
    else grp.expenseCents += item.amountCents;
    grp.items.push(item);
  });

  order.forEach(function (grp) {
    grp.expenseText = grp.expenseCents > 0 ? '支 ¥' + formatCents(grp.expenseCents) : '';
    grp.incomeText = grp.incomeCents > 0 ? '收 ¥' + formatCents(grp.incomeCents) : '';
  });

  return order;
}

function buildRatioMeta(partExpenseCents, totalExpenseCents, colorSolid) {
  const ratioPercent = totalExpenseCents > 0 && partExpenseCents > 0
    ? Math.max(4, Math.min(100, Math.round((partExpenseCents / totalExpenseCents) * 100)))
    : 0;
  return {
    ratioPercent: ratioPercent,
    ratioStyle: 'width:' + ratioPercent + '%;background:' + (colorSolid || '') + ';',
  };
}

function buildMonthView(rawList, who, monthKey, filterType, activeFolderId, now) {
  const targetMonth = parseMonthKey(monthKey) ? monthKey : currentMonthKey(now);
  const split = splitLedgerDocs(rawList, who);
  const categoryMap = Object.create(null);
  split.categories.forEach(function (cat) {
    if (cat._id) categoryMap[cat._id] = cat;
  });

  const monthEntries = split.entries
    .filter(function (e) {
      return monthKeyOf(e.date) === targetMonth;
    })
    .map(function (e) {
      return decorateEntry(e, categoryMap);
    });

  let expenseCents = 0;
  let incomeCents = 0;
  monthEntries.forEach(function (e) {
    if (e.type === 'income') incomeCents += e.amountCents;
    else expenseCents += e.amountCents;
  });
  const balanceCents = incomeCents - expenseCents;

  const summary = {
    monthKey: targetMonth,
    monthLabel: formatMonthLabel(targetMonth),
    expenseCents: expenseCents,
    incomeCents: incomeCents,
    balanceCents: balanceCents,
    expenseText: '¥' + formatCents(expenseCents),
    incomeText: '¥' + formatCents(incomeCents),
    balanceText: formatBalanceYuan(balanceCents),
    entryCount: monthEntries.length,
  };

  // 各分类夹历史总笔数与当月统计
  const totalCountByCat = Object.create(null);
  let uncategorizedTotal = 0;
  split.entries.forEach(function (e) {
    if (e.categoryId && categoryMap[e.categoryId]) {
      totalCountByCat[e.categoryId] = (totalCountByCat[e.categoryId] || 0) + 1;
    } else {
      uncategorizedTotal += 1;
    }
  });

  const monthStatsByCat = Object.create(null);
  const uncategorizedMonth = { count: 0, expenseCents: 0, incomeCents: 0 };
  monthEntries.forEach(function (e) {
    if (e.categoryId && categoryMap[e.categoryId]) {
      if (!monthStatsByCat[e.categoryId]) {
        monthStatsByCat[e.categoryId] = { count: 0, expenseCents: 0, incomeCents: 0 };
      }
      monthStatsByCat[e.categoryId].count += 1;
      if (e.type === 'income') monthStatsByCat[e.categoryId].incomeCents += e.amountCents;
      else monthStatsByCat[e.categoryId].expenseCents += e.amountCents;
    } else {
      uncategorizedMonth.count += 1;
      if (e.type === 'income') uncategorizedMonth.incomeCents += e.amountCents;
      else uncategorizedMonth.expenseCents += e.amountCents;
    }
  });

  const folders = split.categories.map(function (cat) {
    const st = monthStatsByCat[cat._id] || { count: 0, expenseCents: 0, incomeCents: 0 };
    const ratio = buildRatioMeta(st.expenseCents, expenseCents, cat.colorSolid);
    return Object.assign({}, cat, {
      virtual: false,
      totalCount: totalCountByCat[cat._id] || 0,
      monthCount: st.count,
      monthExpenseCents: st.expenseCents,
      monthIncomeCents: st.incomeCents,
      monthExpenseText: st.expenseCents > 0 ? '¥' + formatCents(st.expenseCents) : '',
      monthIncomeText: st.incomeCents > 0 ? '+¥' + formatCents(st.incomeCents) : '',
      monthSummaryText: st.count === 0
        ? '本月无记录'
        : (st.expenseCents > 0 ? '支出 ¥' + formatCents(st.expenseCents) : '') +
          (st.expenseCents > 0 && st.incomeCents > 0 ? ' · ' : '') +
          (st.incomeCents > 0 ? '收入 ¥' + formatCents(st.incomeCents) : ''),
      ratioPercent: ratio.ratioPercent,
      ratioStyle: ratio.ratioStyle,
    });
  });

  if (uncategorizedTotal > 0) {
    const uPalette = resolveColor('blue', '未分类');
    const ratio = buildRatioMeta(uncategorizedMonth.expenseCents, expenseCents, uPalette.solid);
    folders.push({
      _id: UNCATEGORIZED_ID,
      kind: 'category',
      who: who === 'ta' ? 'ta' : 'momo',
      name: '未分类',
      icon: ledgerIcons.DEFAULT_LEDGER_ICON,
      iconSrc: ledgerIcons.iconSrc(ledgerIcons.DEFAULT_LEDGER_ICON),
      color: uPalette.key,
      colorBg: uPalette.bg,
      colorBorder: uPalette.border,
      colorSolid: uPalette.solid,
      colorText: uPalette.text,
      private: false,
      virtual: true,
      totalCount: uncategorizedTotal,
      monthCount: uncategorizedMonth.count,
      monthExpenseCents: uncategorizedMonth.expenseCents,
      monthIncomeCents: uncategorizedMonth.incomeCents,
      monthExpenseText: uncategorizedMonth.expenseCents > 0 ? '¥' + formatCents(uncategorizedMonth.expenseCents) : '',
      monthIncomeText: uncategorizedMonth.incomeCents > 0 ? '+¥' + formatCents(uncategorizedMonth.incomeCents) : '',
      monthSummaryText: uncategorizedMonth.count === 0
        ? '本月无记录'
        : (uncategorizedMonth.expenseCents > 0 ? '支出 ¥' + formatCents(uncategorizedMonth.expenseCents) : '') +
          (uncategorizedMonth.expenseCents > 0 && uncategorizedMonth.incomeCents > 0 ? ' · ' : '') +
          (uncategorizedMonth.incomeCents > 0 ? '收入 ¥' + formatCents(uncategorizedMonth.incomeCents) : ''),
      ratioPercent: ratio.ratioPercent,
      ratioStyle: ratio.ratioStyle,
    });
  }

  // 本月有记账的分类夹排在前面，其次保持创建时间顺序
  folders.sort(function (a, b) {
    if (a.virtual !== b.virtual) return a.virtual ? 1 : -1;
    if (b.monthExpenseCents !== a.monthExpenseCents) return b.monthExpenseCents - a.monthExpenseCents;
    if (b.monthCount !== a.monthCount) return b.monthCount - a.monthCount;
    return (a._createdAt || 0) - (b._createdAt || 0);
  });

  const activeFolder = activeFolderId
    ? folders.find(function (f) { return f._id === activeFolderId; }) || null
    : null;

  let filteredEntries = monthEntries;
  if (activeFolder) {
    filteredEntries = filteredEntries.filter(function (e) {
      if (activeFolder.virtual) {
        return !e.categoryId || !categoryMap[e.categoryId];
      }
      return e.categoryId === activeFolder._id;
    });
  }
  if (filterType === 'expense' || filterType === 'income') {
    filteredEntries = filteredEntries.filter(function (e) {
      return e.type === filterType;
    });
  }

  return {
    summary: summary,
    categories: split.categories,
    folders: folders,
    activeFolder: activeFolder,
    dayGroups: buildDayGroups(filteredEntries, now),
    filteredCount: filteredEntries.length,
  };
}

function summarizeForHome(rawList, now) {
  const refNow = now instanceof Date ? now : new Date();
  const monthKey = currentMonthKey(refNow);
  const parsed = parseMonthKey(monthKey);
  const monthLabel = parsed ? parsed.month + '月' : '';
  const split = splitLedgerDocs(rawList, 'momo');

  let entryCount = 0;
  let expenseCents = 0;
  let incomeCents = 0;
  split.entries.forEach(function (e) {
    if (monthKeyOf(e.date) !== monthKey) return;
    entryCount += 1;
    if (e.type === 'income') incomeCents += e.amountCents;
    else expenseCents += e.amountCents;
  });

  const expenseText = expenseCents > 0 ? '¥' + formatCents(expenseCents) : '';
  const incomeText = incomeCents > 0 ? '¥' + formatCents(incomeCents) : '';
  let summaryText = '';
  if (expenseCents > 0 && incomeCents > 0) {
    summaryText = '支出 ¥' + formatCents(expenseCents) + ' · 收入 ¥' + formatCents(incomeCents);
  } else if (expenseCents > 0) {
    summaryText = '支出 ¥' + formatCents(expenseCents);
  } else if (incomeCents > 0) {
    summaryText = '收入 ¥' + formatCents(incomeCents);
  }

  return {
    monthKey: monthKey,
    monthLabel: monthLabel,
    entryCount: entryCount,
    expenseCents: expenseCents,
    incomeCents: incomeCents,
    expenseText: expenseText,
    incomeText: incomeText,
    countText: entryCount > 0 ? monthLabel + ' · ' + entryCount + '笔' : '',
    summaryText: summaryText,
  };
}

module.exports = {
  MAX_AMOUNT_CENTS: MAX_AMOUNT_CENTS,
  UNCATEGORIZED_ID: UNCATEGORIZED_ID,
  parseAmountToCents: parseAmountToCents,
  formatCents: formatCents,
  formatSignedYuan: formatSignedYuan,
  formatBalanceYuan: formatBalanceYuan,
  currentMonthKey: currentMonthKey,
  monthKeyOf: monthKeyOf,
  shiftMonth: shiftMonth,
  formatMonthLabel: formatMonthLabel,
  normalizeCategory: normalizeCategory,
  normalizeEntry: normalizeEntry,
  splitLedgerDocs: splitLedgerDocs,
  buildMonthView: buildMonthView,
  summarizeForHome: summarizeForHome,
};
