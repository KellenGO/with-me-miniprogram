/**
 * 日常记账纯函数、记账分包页与首页记账入口的模拟测试。
 *
 * 运行：node tools/test-ledger.js
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ledgerIcons = require('../utils/ledger-icons.js');
const ledgerUtil = require('../utils/ledger.js');

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log('  ✔ ' + name);
    passed += 1;
  } catch (error) {
    console.log('  ✘ ' + name + '\n      ' + error.message);
    failed += 1;
  }
}

function createRuntime() {
  const storage = {};
  const toasts = [];
  const navigated = [];
  let modalAnswer = true;
  let capturedPage = null;
  let capturedComp = null;

  global.Behavior = function (cfg) { return cfg; };
  global.Page = function (cfg) { capturedPage = cfg; capturedComp = null; };
  global.Component = function (cfg) { capturedComp = cfg; capturedPage = null; };
  global.getApp = function () { return { globalData: { profile: null, cloudReady: false } }; };
  global.getCurrentPages = function () { return [{}, {}]; };

  global.wx = {
    getStorageSync: function (k) {
      return storage[k] === undefined ? '' : JSON.parse(JSON.stringify(storage[k]));
    },
    setStorageSync: function (k, v) {
      storage[k] = JSON.parse(JSON.stringify(v));
    },
    removeStorageSync: function (k) {
      delete storage[k];
    },
    showToast: function (o) { toasts.push(o && o.title); },
    showLoading: function () {},
    hideLoading: function () {},
    stopPullDownRefresh: function () {},
    setNavigationBarColor: function () {},
    setNavigationBarTitle: function () {},
    navigateTo: function (o) { navigated.push(o && o.url); },
    reLaunch: function () {},
    vibrateShort: function () {},
    nextTick: function (fn) { setTimeout(fn, 0); },
    showModal: function (o) {
      if (o && o.success) o.success({ confirm: modalAnswer });
    },
    cloud: null,
  };

  function applySetData(data, patch, cb) {
    Object.keys(patch).forEach(function (k) {
      if (k.indexOf('.') >= 0 || k.indexOf('[') >= 0) {
        const parts = k.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
        let target = data;
        for (let i = 0; i < parts.length - 1; i += 1) {
          target = target[parts[i]];
        }
        target[parts[parts.length - 1]] = patch[k];
      } else {
        data[k] = patch[k];
      }
    });
    if (typeof cb === 'function') cb();
  }

  function instantiatePage(relPath) {
    const abs = path.resolve(__dirname, '..', relPath);
    delete require.cache[abs];
    require(abs);
    if (capturedComp) {
      const cfg = capturedComp;
      const data = {};
      const inst = {};
      (cfg.behaviors || []).forEach(function (b) {
        Object.assign(data, JSON.parse(JSON.stringify(b.data || {})));
        Object.assign(inst, b.methods || {});
      });
      Object.assign(data, JSON.parse(JSON.stringify(cfg.data || {})));
      Object.assign(inst, cfg.methods || {});
      inst.data = data;
      inst.setData = function (patch, cb) { applySetData(inst.data, patch, cb); };
      inst.triggerEvent = function () {};
      return inst;
    }
    const page = Object.assign({}, capturedPage);
    page.data = JSON.parse(JSON.stringify(capturedPage.data || {}));
    page.setData = function (patch, cb) { applySetData(page.data, patch, cb); };
    return page;
  }

  function ev(dataset, value) {
    return {
      currentTarget: { dataset: dataset || {} },
      detail: { value: value },
    };
  }

  return {
    storage,
    toasts,
    navigated,
    setModalAnswer: function (ans) { modalAnswer = ans; },
    instantiatePage,
    ev,
  };
}

async function main() {
  console.log('\n【记账纯函数与图标库】');

  check('记账图标库包含 60 个唯一图标且分包 PNG 全部存在', function () {
    assert.strictEqual(ledgerIcons.LEDGER_ICONS.length, 60);
    assert.strictEqual(new Set(ledgerIcons.LEDGER_ICONS).size, 60);
    ledgerIcons.LEDGER_ICONS.forEach(function (id) {
      const p = path.resolve(__dirname, '..', 'pages', 'ledger', 'icons', id + '.png');
      assert.ok(fs.existsSync(p), '缺少图标 ' + id);
    });
  });

  check('parseAmountToCents 精准解析整数分并拦截非法金额', function () {
    assert.strictEqual(ledgerUtil.parseAmountToCents('18.5'), 1850);
    assert.strictEqual(ledgerUtil.parseAmountToCents('18.50'), 1850);
    assert.strictEqual(ledgerUtil.parseAmountToCents('0.01'), 1);
    assert.strictEqual(ledgerUtil.parseAmountToCents('¥1,200.09'), 120009);
    assert.strictEqual(ledgerUtil.parseAmountToCents('￥99'), 9900);
    assert.strictEqual(ledgerUtil.parseAmountToCents('0'), 0);
    assert.strictEqual(ledgerUtil.parseAmountToCents('-5'), 0);
    assert.strictEqual(ledgerUtil.parseAmountToCents('1.234'), 0);
    assert.strictEqual(ledgerUtil.parseAmountToCents('abc'), 0);
    assert.strictEqual(ledgerUtil.parseAmountToCents('10000000'), 0);
  });

  check('金额格式化与跨年切月正确', function () {
    assert.strictEqual(ledgerUtil.formatCents(1850), '18.50');
    assert.strictEqual(ledgerUtil.formatSignedYuan(1850, 'expense'), '-¥18.50');
    assert.strictEqual(ledgerUtil.formatSignedYuan(50000, 'income'), '+¥500.00');
    assert.strictEqual(ledgerUtil.formatBalanceYuan(-350), '-¥3.50');
    assert.strictEqual(ledgerUtil.shiftMonth('2026-01', -1), '2025-12');
    assert.strictEqual(ledgerUtil.shiftMonth('2026-12', 1), '2027-01');
    assert.strictEqual(ledgerUtil.formatMonthLabel('2026-11'), '2026年11月');
  });

  check('buildMonthView 正确计算汇总、分类占比、虚拟未分类与首页摘要', function () {
    const now = new Date(2026, 10, 24);
    const docs = [
      { _id: 'c1', kind: 'category', who: 'momo', name: '餐饮', icon: 'utensils', color: 'peach', private: false, _createdAt: 10 },
      { _id: 'c2', kind: 'category', who: 'momo', name: '秘密', icon: 'gift', color: 'pink', private: true, _createdAt: 20 },
      { _id: 'e1', kind: 'entry', who: 'momo', type: 'expense', amountCents: 3000, title: '午饭', date: '2026-11-24', categoryId: 'c1', private: false, _createdAt: 30 },
      { _id: 'e2', kind: 'entry', who: 'momo', type: 'expense', amountCents: 1000, title: '礼物', date: '2026-11-24', categoryId: 'c2', private: false, _createdAt: 40 },
      { _id: 'e3', kind: 'entry', who: 'momo', type: 'income', amountCents: 10000, title: '兼职', date: '2026-11-20', categoryId: '', categoryName: '旧分类', private: false, _createdAt: 50 },
      { _id: 'e4', kind: 'entry', who: 'momo', type: 'expense', amountCents: 9900, title: '上月', date: '2026-10-15', categoryId: 'c1', private: false, _createdAt: 60 },
      { _id: 't1', kind: 'entry', who: 'ta', type: 'expense', amountCents: 8800, title: 'Ta的花销', date: '2026-11-24', categoryId: '', private: false, _createdAt: 70 },
    ];

    const view = ledgerUtil.buildMonthView(docs, 'momo', '2026-11', 'all', '', now);
    assert.strictEqual(view.summary.expenseCents, 4000);
    assert.strictEqual(view.summary.incomeCents, 10000);
    assert.strictEqual(view.summary.balanceCents, 6000);
    assert.strictEqual(view.summary.balanceText, '¥60.00');
    assert.strictEqual(view.dayGroups.length, 2);
    const giftItem = view.dayGroups[0].items.find(function (x) { return x._id === 'e2'; });
    assert.strictEqual(giftItem.isPrivate, true);
    const foodFolder = view.folders.find(function (f) { return f._id === 'c1'; });
    assert.strictEqual(foodFolder.ratioPercent, 75);
    const uncat = view.folders.find(function (f) { return f._id === ledgerUtil.UNCATEGORIZED_ID; });
    assert.ok(uncat && uncat.virtual === true && uncat.monthCount === 1);

    const homeSum = ledgerUtil.summarizeForHome(docs, now);
    assert.strictEqual(homeSum.entryCount, 3);
    assert.strictEqual(homeSum.countText, '11月 · 3笔');
    assert.strictEqual(homeSum.summaryText, '支出 ¥40.00 · 收入 ¥100.00');
  });

  console.log('\n【记账页：冷启动内联建类、收支筛选、分类钻取、删类留账与 Ta 只读】');
  const rt = createRuntime();
  delete require.cache[require.resolve('../utils/store.js')];
  const store = require('../utils/store.js');
  store.initCloud();

  const curMonth = ledgerUtil.currentMonthKey(new Date());
  const todayStr = curMonth + '-18';

  rt.storage.couple_local_state = {
    ledger: [
      { _id: 'ta_cat', kind: 'category', who: 'ta', name: '出行', icon: 'bus', color: 'blue', private: false, _createdAt: 10 },
      { _id: 'ta_ent', kind: 'entry', who: 'ta', type: 'expense', amountCents: 600, title: '地铁', date: todayStr, categoryId: 'ta_cat', private: false, _createdAt: 20 },
    ],
  };

  const page = rt.instantiatePage('pages/ledger/ledger.js');
  page.onLoad();
  await new Promise(function (r) { setTimeout(r, 40); });

  check('零分类冷启动打开记一笔自动展开内联新建分类', function () {
    assert.strictEqual(page.data.loading, false);
    assert.strictEqual(page.data.categories.length, 0);
    page.openAddEntry();
    assert.strictEqual(page.data.entrySheet, true);
    assert.strictEqual(page.data.creatingInlineCat, true);
  });

  page.setEntryType(rt.ev({ type: 'expense' }));
  page.onEntryAmountInput(rt.ev({}, '36.50'));
  page.onInlineCatNameInput(rt.ev({}, '零食'));
  page.pickInlineCatColor(rt.ev({ key: 'amber' }));
  page.pickInlineCatIcon(rt.ev({ id: 'coffee' }));
  page.onEntryTitleInput(rt.ev({}, '燕麦拿铁'));
  page.onEntryDateChange(rt.ev({}, todayStr));
  page.toggleEntryPrivate();
  await page.saveEntry();

  check('内联建分类并保存私密支出后分类夹与流水同步更新', function () {
    assert.strictEqual(page.data.entrySheet, false);
    assert.strictEqual(page.data.categories.length, 1);
    assert.strictEqual(page.data.categories[0].name, '零食');
    assert.strictEqual(page.data.summary.expenseCents, 3650);
    assert.strictEqual(page.data.dayGroups[0].items[0].displayTitle, '燕麦拿铁');
    assert.strictEqual(page.data.dayGroups[0].items[0].isPrivate, true);
  });

  // 记一笔收入并验证筛选
  page.openAddEntry();
  page.setEntryType(rt.ev({ type: 'income' }));
  page.onEntryAmountInput(rt.ev({}, '200'));
  page.onEntryTitleInput(rt.ev({}, '退款'));
  page.onEntryDateChange(rt.ev({}, todayStr));
  await page.saveEntry();

  page.switchFilterType(rt.ev({ type: 'income' }));
  check('收支筛选仅展示对应方向记录，汇总保持全月收支', function () {
    assert.strictEqual(page.data.dayGroups[0].items.length, 1);
    assert.strictEqual(page.data.dayGroups[0].items[0].type, 'income');
    assert.strictEqual(page.data.summary.expenseCents, 3650);
    assert.strictEqual(page.data.summary.incomeCents, 20000);
  });
  page.switchFilterType(rt.ev({ type: 'income' }));
  page.switchViewMode(rt.ev({ mode: 'folders' }));
  page.switchFilterType(rt.ev({ type: 'expense' }));
  check('再次点击汇总列取消筛选，在分类夹目录点支出自动切换流水筛选', function () {
    assert.strictEqual(page.data.viewMode, 'list');
    assert.strictEqual(page.data.filterType, 'expense');
    assert.strictEqual(page.data.dayGroups[0].items.length, 1);
    assert.strictEqual(page.data.dayGroups[0].items[0].type, 'expense');
  });
  page.switchFilterType(rt.ev({ type: 'expense' }));
  assert.strictEqual(page.data.filterType, 'all');

  // 分类夹钻取与删除分类保留历史账目
  const snackCatId = page.data.categories[0]._id;
  page.switchViewMode(rt.ev({ mode: 'folders' }));
  page.openFolder(rt.ev({ id: snackCatId }));
  check('点开分类夹进入对应分类内流水', function () {
    assert.strictEqual(page.data.activeFolder._id, snackCatId);
    assert.strictEqual(page.data.dayGroups[0].items.length, 2);
  });

  await store.mutateLedger('updateCategory', snackCatId, { name: '零食', icon: 'coffee', color: 'amber', private: true });
  page.openEditCategory(rt.ev({ id: snackCatId }));
  rt.setModalAnswer(true);
  page.removeCategoryById();
  await new Promise(function (r) { setTimeout(r, 40); });
  check('删除私密分类夹后历史账目移到未分类夹并保持私密', function () {
    assert.strictEqual(page.data.categories.length, 0);
    assert.strictEqual(page.data.summary.expenseCents, 3650);
    assert.strictEqual(page.data.folders[0]._id, ledgerUtil.UNCATEGORIZED_ID);
    assert.strictEqual(page.data.folders[0].monthCount, 2);
    assert.strictEqual(page.data.dayGroups[0].items.filter(item => item.isPrivate).length, 2);
  });

  // 保存失败保留草稿与弹层
  const origMutate = store.mutateLedger;
  page.openAddEntry();
  page.onEntryAmountInput(rt.ev({}, '12.34'));
  page.onInlineCatNameInput(rt.ev({}, '失败分类'));
  store.mutateLedger = async function () {
    throw new Error('network error');
  };
  await page.saveEntry();
  store.mutateLedger = origMutate;
  check('保存失败时保留表单草稿与弹层开启', function () {
    assert.strictEqual(page.data.entrySheet, true);
    assert.strictEqual(page.data.entryAmount, '12.34');
    assert.strictEqual(rt.toasts[rt.toasts.length - 1], '保存失败');
  });
  page.closeEntrySheet();

  // 加密密钥不可用等具体云端错误码直接透出给用户
  page.openAddCategory();
  page.onCatNameInput(rt.ev({}, '餐饮'));
  store.mutateLedger = async function () {
    throw Object.assign(new Error('服务端加密密钥暂不可用，请稍后重试'), { code: 'STORAGE_KEY_UNAVAILABLE' });
  };
  await page.saveCategory();
  store.mutateLedger = origMutate;
  check('加密密钥不可用时保存分类保留弹层并透出具体原因', function () {
    assert.strictEqual(page.data.categorySheet, true);
    assert.strictEqual(page.data.catName, '餐饮');
    assert.strictEqual(rt.toasts[rt.toasts.length - 1], '服务端加密密钥暂不可用，请稍后重试');
  });
  page.closeCategorySheet();

  // 切换 Ta 只读视角
  page.switchWho(rt.ev({ who: 'ta' }));
  page.openAddEntry();
  page.openAddCategory();
  page.openEditEntry(rt.ev({ id: 'ta_ent' }));
  page.openEditCategory(rt.ev({ id: 'ta_cat' }));
  check('切换 Ta 视角展示 Ta 的账目且完全拦截编辑弹层', function () {
    assert.strictEqual(page.data.viewWho, 'ta');
    assert.strictEqual(page.data.summary.expenseCents, 600);
    assert.strictEqual(page.data.entrySheet, false);
    assert.strictEqual(page.data.categorySheet, false);
  });

  console.log('\n【首页：记账入口汇总、移除最近的时光与安全降级】');
  const home = rt.instantiatePage('components/tab-home/tab-home.js');
  await home.refresh();
  home.goLedger();
  check('首页汇总本人当月记账数据并支持跳转记账页，且不再包含 recent', function () {
    assert.strictEqual(home.data.loading, false);
    assert.strictEqual(home.data.recent, undefined);
    assert.strictEqual(home.data.hasRecent, undefined);
    assert.strictEqual(home.data.ledgerSummary.entryCount, 2);
    assert.strictEqual(home.data.ledgerSummary.summaryText, '支出 ¥36.50 · 收入 ¥200.00');
    assert.strictEqual(rt.navigated.includes('/pages/ledger/ledger'), true);
  });

  const origFetchAll = store.fetchAll;
  store.fetchAll = async function (name) {
    if (name === 'ledger') {
      const err = new Error('collection not exist');
      err.code = 'INVALID_COLLECTION';
      throw err;
    }
    return origFetchAll(name);
  };
  await home.refresh();
  store.fetchAll = origFetchAll;
  check('ledger 集合未创建时首页仍正常加载且安全降级', function () {
    assert.strictEqual(home.data.loading, false);
    assert.strictEqual(home.data.errorText, '');
    assert.strictEqual(home.data.ledgerSummary.entryCount, 0);
    assert.strictEqual(home.data.ledgerSummary.summaryText, '');
  });

  console.log('\n' + '='.repeat(50));
  console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项');
  if (failed > 0) process.exitCode = 1;
}

main().catch(function (err) {
  console.error(err);
  process.exitCode = 1;
});
