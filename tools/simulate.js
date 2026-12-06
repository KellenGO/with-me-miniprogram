/**
 * 模拟跑一遍「我的」页：真的去调它的方法，验证改数据能落库。
 *
 * 为什么要有这个：unit test 只测了 store，没有覆盖页面本身。
 * 而「改不了日期」这种 bug 恰恰出在页面层（按钮挡住、方法没触发）。
 * 这里用一个假的 Page() / wx 把页面跑起来，按用户的操作顺序调用方法，
 * 最后检查数据到底有没有存进去。
 *
 * 用法：node tools/simulate.js
 */

const path = require('path');
const courseColors = require('../utils/course-colors.js');
const theme = require('../utils/theme.js');

// ======================================================================
// 一、搭一个最小的微信运行时
// ======================================================================

let storage = {};
let toasts = [];
let savedFiles = [];

function createWx() {
  return {
    getStorageSync: function (k) {
      return storage[k] === undefined ? '' : storage[k];
    },
    setStorageSync: function (k, v) {
      storage[k] = JSON.parse(JSON.stringify(v));
    },
    showToast: function (o) {
      toasts.push(o && o.title);
    },
    showLoading: function () {},
    hideLoading: function () {},
    showModal: function (o) {
      if (o && o.success) o.success({ confirm: true });
    },
    saveFile: function (o) {
      savedFiles.push(o.tempFilePath);
      if (o.success) o.success({ savedFilePath: 'saved://' + o.tempFilePath });
    },
    getFileSystemManager: function () {
      return {
        saveFile: function (o) {
          const fp = o.tempFilePath || o.filePath;
          if (o.success) o.success({ savedFilePath: 'saved://' + fp });
        },
      };
    },
    cloud: null,
    navigateTo: function () {},
    switchTab: function () {},
    reLaunch: function () {},
    stopPullDownRefresh: function () {},
  };
}

let captured = null;
let capturedComp = null;
global.Behavior = function (config) {
  return config;
};
global.Page = function (config) {
  captured = config;
  capturedComp = null;
};
global.Component = function (config) {
  capturedComp = config;
  captured = null;
};
global.getApp = function () {
  return { globalData: { profile: null, cloudReady: false } };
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

function instantiate(config) {
  if (capturedComp) {
    const cfg = capturedComp;
    const mergedData = {};
    const inst = {};
    (cfg.behaviors || []).forEach(function (b) {
      Object.assign(mergedData, JSON.parse(JSON.stringify(b.data || {})));
      Object.assign(inst, b.methods || {});
    });
    Object.assign(mergedData, JSON.parse(JSON.stringify(cfg.data || {})));
    Object.assign(inst, cfg.methods || {});
    inst.data = mergedData;
    inst.setData = function (patch, cb) {
      applySetData(inst.data, patch, cb);
    };
    inst.triggerEvent = function () {};
    inst.onLoad = function () {
      if (cfg.lifetimes && typeof cfg.lifetimes.attached === 'function') {
        cfg.lifetimes.attached.call(inst);
      }
    };
    return inst;
  }
  const page = Object.assign({}, config);
  page.data = JSON.parse(JSON.stringify(config.data || {}));
  page.setData = function (patch, cb) {
    applySetData(page.data, patch, cb);
  };
  return page;
}

/** 模拟一次事件对象。 */
function ev(dataset, detail) {
  return { currentTarget: { dataset: dataset || {} }, detail: detail || {} };
}

// ======================================================================
// 二、跑
// ======================================================================

let passed = 0;
let failed = 0;

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    passed += 1;
    console.log('  ✔ ' + name);
  } else {
    failed += 1;
    console.log('  ✘ ' + name);
    console.log('      实际 = ' + JSON.stringify(actual));
    console.log('      期望 = ' + JSON.stringify(expected));
  }
}

async function checkPairConfirmation(mine) {
  const store = require('../utils/store.js');
  const getCoupleId = store.getCoupleId;
  const leaveSpace = store.leaveSpace;
  const previousWx = global.wx;
  const dialogs = [];
  const routes = [];
  let departures = 0;
  global.wx = {
    ...previousWx,
    showModal: (options) => dialogs.push(options),
    reLaunch: ({ url }) => routes.push(url),
  };
  store.getCoupleId = () => 'space-a';
  store.leaveSpace = async () => { departures += 1; };

  try {
    mine.setData({ cloudReady: true, partnerJoined: true });
    let action = mine.leaveSpace();
    await mine.leaveSpace();
    check('解除配对连续点击只打开一个警告', dialogs.length, 1);
    dialogs.shift().success({ confirm: false });
    await action;
    check('取消警告不解除配对', [dialogs.length, departures], [0, 0]);

    const rejected = [
      { confirm: false, content: '确定解除配对' },
      { confirm: true, content: '' },
      { confirm: true, content: '解除配对' },
      { confirm: true, content: '确定解除配对 ' },
    ];
    for (const response of rejected) {
      action = mine.leaveSpace();
      dialogs.shift().success({ confirm: true });
      await tick();
      dialogs.shift().success(response);
      await action;
    }
    check('取消输入、确认语为空、少字或含额外空格均不解除配对', departures, 0);

    action = mine.leaveSpace();
    dialogs.shift().success({ confirm: true });
    await tick();
    const input = dialogs.shift();
    check('第二步是空白输入框', [input.editable, input.content, input.placeholderText], [true, undefined, '确定解除配对']);
    input.success({ confirm: true, content: '确定解除配对' });
    await action;
    check('输入完整确认语后才解除并回到配对引导', [departures, routes], [1, ['/pages/pair/pair']]);
  } finally {
    store.getCoupleId = getCoupleId;
    store.leaveSpace = leaveSpace;
    global.wx = previousWx;
  }
}

async function main() {
  // 每次跑之前清干净
  storage = {};
  toasts = [];
  savedFiles = [];
  global.wx = createWx();

  delete require.cache[require.resolve('../utils/store.js')];
  delete require.cache[require.resolve('../pages/mine/mine.js')];
  require('../pages/mine/mine.js');
  const mine = instantiate(captured);

  console.log('\n【我的页：改数据能不能存住】');

  // ---------- 1. 首次进入 ----------
  mine.onLoad();
  await tick();
  check('首次进入能加载', mine.data.loading, false);
  check('拿到默认的开始日期', mine.data.draftStartDate !== '', true);

  // ---------- 2. 改「在一起的第一天」 ----------
  const originalDate = mine.data.draftStartDate;
  const persist = wx.setStorageSync;
  wx.setStorageSync = function () { throw new Error('storage unavailable'); };
  try {
    await mine.onStartDateChange(ev({}, { value: '2024-05-20' }));
    check('日期保存失败时保留原值', mine.data.draftStartDate, originalDate);
  } finally {
    wx.setStorageSync = persist;
  }
  await mine.onStartDateChange(ev({}, { value: '2024-05-20' }));
  await tick();

  const afterDate = global.wx.getStorageSync('couple_local_state');
  check(
    '日期写进了本地存储',
    afterDate.profile && afterDate.profile.startDate,
    '2024-05-20'
  );
  // 天数会随着"今天"变，所以按当前时间算，别写死
  const expectDays = require('../utils/time.js').daysTogether('2024-05-20', new Date());
  check('页面上的天数跟着变了', mine.data.daysTogether, expectDays);
  check('页面上的日期文案跟着变了', mine.data.startDateText, '2024年5月20日');

  // ---------- 3. 在资料弹层改昵称 ----------
  const partnerName = mine.data.taName;
  mine.openProfileSheet();
  mine.onMomoNameInput(ev({}, { value: '木木' }));
  await mine.saveProfileSheet();
  await tick();

  const afterName = global.wx.getStorageSync('couple_local_state');
  check('昵称写进了本地存储', [
    afterName.profile.momoName,
    afterName.profile.taName,
  ], ['木木', partnerName]);
  check('昵称回填到页面', [mine.data.momoName, mine.data.taName], ['木木', partnerName]);

  // ---------- 4. 空昵称不该把名字清掉 ----------
  mine.openProfileSheet();
  mine.onMomoNameInput(ev({}, { value: '   ' }));
  await mine.saveProfileSheet();
  await tick();
  const afterEmpty = global.wx.getStorageSync('couple_local_state');
  check(
    '空昵称被忽略，原名字还在',
    afterEmpty.profile.momoName,
    '木木'
  );
  mine.onMomoNameInput(ev({}, { value: '木木' }));

  // 修改签名并保存资料
  mine.onMomoBioInput(ev({}, { value: '早睡早起' }));
  await mine.saveProfileSheet();
  await tick();
  const afterBio = global.wx.getStorageSync('couple_local_state');
  check('个性签名写进了本地存储', afterBio.profile.momoBio, '早睡早起');

  // 通过资料弹层修改与取消
  mine.openProfileSheet();
  check('打开资料编辑弹层', mine.data.editingProfile, true);
  mine.onMomoNameInput(ev({}, { value: '临时名' }));
  mine.closeProfileSheet();
  check('关闭资料弹层不落库', mine.data.momoName, '木木');
  mine.openProfileSheet();
  mine.onMomoNameInput(ev({}, { value: '木木' }));
  mine.onMomoBioInput(ev({}, { value: '天天开心' }));
  mine.pickDraftGender(ev({ gender: 'female' }));
  await mine.saveProfileSheet();
  await tick();
  check('资料弹层保存后关闭', mine.data.editingProfile, false);
  check('资料弹层保存后签名更新', mine.data.momoBio, '天天开心');
  check('资料弹层保存后性别更新', mine.data.momoGender, 'female');
  check('资料弹层选女生后保留默认皮肤', mine.data.myTheme, 'oat');
  mine.openProfileSheet();
  mine.onMomoBioInput(ev({}, { value: '早睡早起' }));
  await mine.saveProfileSheet();
  await tick();

  // ---------- 5. 重新进入页面，数据要还在 ----------
  delete require.cache[require.resolve('../pages/mine/mine.js')];
  require('../pages/mine/mine.js');
  const mine2 = instantiate(captured);
  mine2.onLoad();
  await tick();

  check('重进页面，日期还在', mine2.data.draftStartDate, '2024-05-20');
  check('重进页面，签名还在', mine2.data.draftMomoBio, '早睡早起');
  check('重进页面，昵称还在', [
    mine2.data.draftMomoName,
    mine2.data.taName,
  ], ['木木', partnerName]);
  check('重进页面，天数正确', mine2.data.daysTogether, expectDays);

  // ---------- 6. 存完资料不能把作息弄丢 ----------
  const final = global.wx.getStorageSync('couple_local_state');
  check('我的作息还在', final.profile.scheduleMomo.length, 11);
  check('Ta 的作息还在', final.profile.scheduleTa.length, 10);

  // ---------- 7. 换头像（本地模式） ----------
  toasts = [];
  await mine2.onChooseAvatar(ev({ who: 'momo' }, { avatarUrl: 'tmp://a.jpg' }));
  await tick();
  const afterAvatar = global.wx.getStorageSync('couple_local_state');
  check(
    '本地模式下头像也存住了',
    afterAvatar.profile.momoAvatar,
    'saved://tmp://a.jpg'
  );

  // ---------- 8. 改作息 ----------
  mine2.editSchedule(ev({ who: 'momo' }));
  check('打开作息弹层', mine2.data.editingSchedule, 'momo');
  check('列出 11 节', mine2.data.scheduleRows.length, 11);

  // 把第 1 节改成 08:30 开始（自动保持 50 分钟到 09:20，与第 2 节 09:00 重叠会被校验拦截）
  mine2.onPeriodStart(ev({ i: 0 }, { value: '08:30' }));
  check('第 1 节开始时间改了', mine2.data.scheduleRows[0].startText, '08:30');
  check(
    '第 1 节结束时间跟着推（保持 50 分钟）',
    mine2.data.scheduleRows[0].endText,
    '09:20'
  );
  await mine2.saveSchedule();
  await tick();
  check('重叠时间不会被保存并保持弹层打开', mine2.data.editingSchedule, 'momo');

  // 改成不与第 2 节重叠的 08:10 开始（08:10-09:00）就能正常保存
  mine2.onPeriodStart(ev({ i: 0 }, { value: '08:10' }));
  await mine2.saveSchedule();
  await tick();
  const afterSchedule = global.wx.getStorageSync('couple_local_state');
  check(
    '改完的作息存住了',
    afterSchedule.profile.scheduleMomo[0].start,
    8 * 60 + 10
  );
  check('弹层关掉了', mine2.data.editingSchedule, '');

  // 作息显示摘要要跟着变
  check(
    '作息摘要跟着更新',
    mine2.data.momoMeta,
    '08:10 起 · 每节 50 分钟'
  );

  // ---------- 9. 清状态 ----------
  await mine2.clearStatus(ev({ who: 'momo' }));
  await tick();
  const afterClear = global.wx.getStorageSync('couple_local_state');
  check('状态被清成空闲', afterClear.profile.statusMomo.kind, 'idle');
  check('我的页状态展示同步变为未设置', mine2.data.myStatus.hasStatus, false);
  check('我的页状态清除后不再显示手动状态标记', mine2.data.myStatus.isManual, false);

  // 我的页载入时能展示当前状态
  const preMine = global.wx.getStorageSync('couple_local_state');
  preMine.profile.statusMomo = require('../utils/status.js').makeStatus({ kind: 'study', note: '图书馆' });
  preMine.profile.statusTa = require('../utils/status.js').makeStatus({ kind: 'eat' });
  global.wx.setStorageSync('couple_local_state', preMine);
  await mine2.refresh();
  await tick();
  check('我的页展示我的当前状态', mine2.data.myStatus.text, '学习');
  check('我的页展示我的状态备注', mine2.data.myStatus.meta.indexOf('图书馆') === 0, true);
  check('我的页展示手动状态可清除标记', mine2.data.myStatus.isManual, true);
  check('我的页展示 Ta 的当前状态', mine2.data.taStatus.text, '吃饭');
  await mine2.clearStatus(ev({ who: 'momo' }));
  await tick();
  check('我的页点清除后状态恢复未设置', mine2.data.myStatus.text, '未设置');

  // 我的页直接打开状态编辑弹层设状态并清除
  mine2.openStatusSheet(ev({ who: 'momo' }));
  check('我的页打开状态编辑弹层', mine2.data.editingStatus, true);
  mine2.selectStatus(ev({ kind: 'eat' }));
  mine2.onStatusNoteInput(ev({}, { value: '食堂' }));
  await mine2.saveStatus();
  await tick();
  check('我的页保存状态后关掉弹层', mine2.data.editingStatus, false);
  check('我的页保存状态后更新展示', mine2.data.myStatus.text, '吃饭');
  check('我的页保存状态后更新备注', mine2.data.myStatus.note, '食堂');
  await mine2.clearStatus();
  await tick();
  check('我的页清除后恢复未设置', mine2.data.myStatus.text, '未设置');

  // ---------- 10. 性别与主题皮肤 ----------
  await mine2.pickTheme(ev({ key: 'caramel' }));
  const afterCaramel = global.wx.getStorageSync('couple_local_state');
  check('主题色写入存储', afterCaramel.profile.momoTheme, 'caramel');
  check('页面立即应用焦糖色', mine2.data.themeStyle, theme.buildThemeStyle('caramel'));

  await mine2.pickSkin(ev({ key: 'comic' }));
  const afterSkin = global.wx.getStorageSync('couple_local_state');
  check('皮肤写入存储', afterSkin.profile.momoSkin, 'comic');
  check('换皮肤保留之前选好的颜色', afterSkin.profile.momoTheme, 'caramel');
  check('换皮肤保留昵称', afterSkin.profile.momoName, afterCaramel.profile.momoName);
  await mine2.pickTheme(ev({ key: 'mist' }));
  check('换色保留之前选好的皮肤', mine2.data.skinKey, 'comic');

  mine2.openProfileSheet();
  mine2.pickDraftGender(ev({ gender: 'male' }));
  await mine2.saveProfileSheet();
  await mine2.refresh();
  const afterGender = global.wx.getStorageSync('couple_local_state');
  check('性别改为男生', afterGender.profile.momoGender, 'male');
  check('改性别后重读仍保留所选颜色', mine2.data.myTint, 'mist');
  check('改性别后重读仍保留所选皮肤', mine2.data.skinKey, 'comic');

  // ---------- 11. 我的页增删节次自定义 ----------
  mine2.editSchedule(ev({ who: 'momo' }));
  mine2.addPeriodRow();
  check('增加一节后变成 12 节', mine2.data.scheduleRows.length, 12);
  mine2.removePeriodRow(ev({ i: 11 }));
  check('删除第 12 节后变回 11 节', mine2.data.scheduleRows.length, 11);
  await mine2.saveSchedule();
  await tick();

  
// ======================================================================
// 时光页 + 独立信笺页：模板 / 字体 / 对齐 / 可见性 / 定时 / 编辑
// ======================================================================

function openLetterPage(query) {
  delete require.cache[require.resolve('../pages/letter/letter.js')];
  require('../pages/letter/letter.js');
  const p = instantiate(captured);
  p.onLoad(query || {});
  return p;
}

async function runTimeline() {
  console.log('\n【时光页与信笺页：信纸模板、可见性、定时、编辑】');

  storage = {};
  toasts = [];
  const navUrls = [];
  let navBacks = 0;
  let navColor = null;
  global.wx = createWx();
  global.wx.previewImage = function () {};
  global.wx.navigateTo = function (o) { navUrls.push(o && o.url); };
  global.wx.navigateBack = function () { navBacks += 1; };
  global.wx.setNavigationBarColor = function (o) { navColor = o; };
  global.wx.setNavigationBarTitle = function () {};

  delete require.cache[require.resolve('../utils/store.js')];
  delete require.cache[require.resolve('../components/tab-timeline/tab-timeline.js')];
  require('../components/tab-timeline/tab-timeline.js');
  const tl = instantiate(captured);

  tl.onLoad();
  await tick();

  // 时光页点击新增跳往独立信笺页
  tl.openCompose();
  check('点击写信跳往信笺页', navUrls[navUrls.length - 1], '/pages/letter/letter?mode=compose');

  // 1. 写一条默认的（并选模板、字体、居中对齐）
  const c1 = openLetterPage({ mode: 'compose' });
  await tick();
  check('写信页默认模板为 lined', c1.data.templateId, 'lined');
  const editorNavColor = navColor && navColor.backgroundColor;
  c1.pickTemplate(ev({ id: 'envelope' }));
  check('切到信封模板后仍在同一个布置界面', [c1.data.templateId, c1.data.journalStep, navColor && navColor.backgroundColor], ['envelope', 'layout', editorNavColor]);
  c1.pickFont(ev({ id: 'serif' }));
  c1.toggleAlign();
  c1.pickSticker(ev({ id: 'flower-kitten' }));
  c1.moveJournalSticker(ev({}, { key: c1.data.journalSelection, x: 24, y: 40 }));
  c1.onTitleInput(ev({}, { value: '秋日来信' }));
  c1.onTextInput(ev({}, { value: '今天很开心' }));
  await c1.submit();
  await tick();

  let saved = global.wx.getStorageSync('couple_local_state');
  check('新写的一条存住了', saved.timeline.length, 1);
  check('存下了信纸模板、字体与居中对齐', [saved.timeline[0].templateId, saved.timeline[0].fontId, saved.timeline[0].align], ['envelope', 'serif', 'center']);
  check('存下了贴纸和位置', [saved.timeline[0].stickerId, saved.timeline[0].stickerSide, saved.timeline[0].journal.layers[0].x], ['flower-kitten', 'left', 24]);
  check('默认两个人可见', saved.timeline[0].visibility, 'both');
  check('默认不定时', saved.timeline[0].visibleAt, 0);
  check('保存后自动返回列表', navBacks, 1);

  // 2. 写一条只有自己可见
  const c2 = openLetterPage({ mode: 'compose' });
  await tick();
  c2.pickTemplate(ev({ id: 'autumn' }));
  c2.onTextInput(ev({}, { value: '只想自己知道' }));
  c2.toggleVisibility();
  await c2.submit();
  await tick();

  saved = global.wx.getStorageSync('couple_local_state');
  check('私密那条标成了 self', saved.timeline[1].visibility, 'self');
  check('新记录默认没有贴纸', saved.timeline[1].stickerId, '');

  // 3. 私密 + 定时：定时应当被清掉（自己可见不需要定时）
  const c3 = openLetterPage({ mode: 'compose' });
  await tick();
  c3.onTextInput(ev({}, { value: '测试' }));
  c3.toggleVisibility();
  c3.onVisibleAtChange(ev({}, { value: '2026-12-24' }));
  check('选了时间，页面有值', c3.data.formVisibleAt > 0, true);
  await c3.submit();
  await tick();
  saved = global.wx.getStorageSync('couple_local_state');
  check(
    '私密时不落定时时间（避免脏数据）',
    saved.timeline[saved.timeline.length - 1].visibleAt,
    0
  );

  // 4. 定时可见
  const c4 = openLetterPage({ mode: 'compose' });
  await tick();
  c4.onTextInput(ev({}, { value: '等生日那天给你看' }));
  c4.onVisibleAtChange(ev({}, { value: '2026-12-24' }));
  await c4.submit();
  await tick();
  saved = global.wx.getStorageSync('couple_local_state');
  const pending = saved.timeline[saved.timeline.length - 1];
  check('定时的那条存下了时间', pending.visibleAt > 0, true);
  check('定时的那条是两个人可见', pending.visibility, 'both');

  // 5. 列表刷新：检查 A2 墙跳转与视图模型
  await tl.refresh();
  await tick();
  const first = tl.data.list.filter(function (x) {
    return x.text === '今天很开心';
  })[0];
  check('列表卡片带出信纸模板字段', first.templateId, 'envelope');
  check('列表卡片显示选择的贴纸和位置', [first.stickerSrc, first.stickerSide], ['/images/journal/flower-kitten.png', 'left']);

  const fonts = require('../utils/fonts.js');
  let finishFont;
  fonts.setFontUrlOverride('serif', 'https://example.test/serif.woff2');
  wx.loadFontFace = function (opts) { finishFont = opts.success; };
  try {
    await tl.refresh();
    await tick();
    const entry = function () {
      return tl.data.displayGroups[0].items.find(function (item) { return item._id === first._id; });
    };
    check('时光列表加载字体期间使用回退字体', entry().fontCss.includes('WithMeSerif'), false);
    if (finishFont) finishFont();
    await tick();
    check('时光列表在字体加载成功后显示日记所选字体', entry().fontCss.includes('WithMeSerif'), true);
  } finally {
    fonts.setFontUrlOverride('serif', '');
    delete wx.loadFontFace;
  }
  tl.openEntry(ev({ id: first._id }));
  await tick();
  check('从时光卡片打开阅读浮层并保留预设上的贴纸', [tl.data.readerItem._id, tl.data.readerJournal.layers[0].x], [first._id, 24]);
  tl.editReader();
  check('点击浮层编辑进入统一编辑页', navUrls[navUrls.length - 1], '/pages/letter/letter?id=' + first._id + '&mode=edit');
  tl.closeReader();
  check('关闭时光阅读浮层立即复位状态', tl.data.readerOpen, false);

  // 6. 打开阅读态 -> 切编辑改字并保存
  const v1 = openLetterPage({ id: first._id });
  await tick();
  check('打开记录默认进入阅读态', v1.data.mode, 'view');
  v1.enterEdit();
  check('点击编辑进入编辑态', v1.data.mode, 'edit');
  check('内容与标题回填了', [v1.data.formTitle, v1.data.formText, v1.data.templateId], ['秋日来信', '今天很开心', 'envelope']);
  check('编辑回填原贴纸和位置', [v1.data.journal.layers[0].stickerId, v1.data.journal.layers[0].x], ['flower-kitten', 24]);
  v1.onTextInput(ev({}, { value: '今天非常开心' }));
  await v1.submit();
  await tick();

  saved = global.wx.getStorageSync('couple_local_state');
  const edited = saved.timeline.filter(function (x) {
    return x._id === first._id;
  })[0];
  check('编辑真的改到了原来那条', edited.text, '今天非常开心');
  check('编辑没有新增一条', saved.timeline.length, 4);
  check('只改正文时原贴纸仍保留', edited.stickerId, 'flower-kitten');
  check('阅读态触发编辑保存后回到阅读态', v1.data.mode, 'view');

  // 7. 编辑文字、可见性与贴纸
  const e2 = openLetterPage({ id: first._id, mode: 'edit' });
  await tick();
  e2.openJournalWriting();
  check('已有信封记录也能打开统一文字编辑器', e2.data.journalStep, 'text');
  e2.setJournalStep('layout');
  e2.toggleVisibility();
  e2.selectJournalSticker(ev({}, { key: e2.data.journal.layers[0].key }));
  e2.changeJournalSticker(ev({ action: 'remove' }));
  await e2.submit();
  await tick();
  saved = global.wx.getStorageSync('couple_local_state');
  const nowSelf = saved.timeline.filter(function (x) {
    return x._id === first._id;
  })[0];
  check('可见性也能改', nowSelf.visibility, 'self');
  check('编辑可清除贴纸', nowSelf.stickerId, '');

  // 8. 对方写的记录只读保护
  const taRec = await require('../utils/store.js').addItem('timeline', {
    who: 'ta', date: '2026-11-16', text: '想你啦', templateId: 'postcard',
  });
  const taPage = openLetterPage({ id: taRec._id, mode: 'edit' });
  await tick();
  check('Ta 的记录即使带 edit 参数也强制只读', [taPage.data.mode, taPage.data.isMine], ['view', false]);
  taPage.enterEdit();
  check('Ta 的记录点编辑被拦截', taPage.data.mode, 'view');

  // 9. 装饰：待揭晓标记
  await tl.refresh();
  await tick();
  check('移除贴纸后列表没有回退到自动贴纸', tl.data.list.find((x) => x._id === first._id).stickerSrc, '');
  check('没有贴纸字段的旧记录仍有自动贴纸', Boolean(tl.data.list.find((x) => x._id === taRec._id).stickerSrc), true);
  const pendItem = tl.data.list.filter(function (x) {
    return x.text === '等生日那天给你看';
  })[0];
  check('待揭晓被标记出来', pendItem.isPending, true);
  check('待揭晓有时间文案', pendItem.pendingText.indexOf('才可见') > 0, true);
}


// ======================================================================
// 留言页
// ======================================================================

async function runMessage() {
  console.log('\n【留言页：收发、已读、删除】');

  storage = {};
  global.wx = createWx();
  global.setInterval = function () { return 0; };
  global.clearInterval = function () {};

  delete require.cache[require.resolve('../utils/store.js')];
  delete require.cache[require.resolve('../pages/message/message.js')];
  require('../pages/message/message.js');
  const msg = instantiate(captured);
  const store2 = require('../utils/store.js');

  msg.onLoad();
  await tick();
  check('留言页首次可见时才加载', msg.data.loading, true);
  msg.onShow();
  await tick();
  check('空留言能加载', msg.data.loading, false);
  check('初始没有消息', msg.data.list.length, 0);

  msg.onInput(ev({}, { value: '在干嘛' }));
  await msg.send();
  await tick();

  let saved = global.wx.getStorageSync('couple_local_state');
  check('消息存住了', saved.message.length, 1);
  check('消息内容对', saved.message[0].text, '在干嘛');
  check('发送者是自己', saved.message[0].from, 'momo');
  check('发完清空输入框', msg.data.draft, '');

  await msg.refresh();
  await tick();
  check('自己的便签进入已读列表', msg.data.readList.length, 1);
  check('自己的消息标记为 mine', msg.data.readList[0].mine, true);

  const receivedAt = saved.message[0].at + 1;
  await store2.addItem('message', { from: 'ta', text: '在上课', at: receivedAt });
  await msg.refresh();
  await tick();
  check('收到对方的消息', msg.data.list.length, 2);
  check('对方的新便签进入未读列表', msg.data.unreadList.length, 1);
  check('对方的消息不是 mine', msg.data.unreadList[0].mine, false);

  const beforeCount = global.wx.getStorageSync('couple_local_state').message.length;
  msg.onInput(ev({}, { value: '   ' }));
  await msg.send();
  await tick();
  check(
    '空白内容不发送',
    global.wx.getStorageSync('couple_local_state').message.length,
    beforeCount
  );

  toasts = [];
  const taMsg = msg.data.list.filter(function (m) {
    return !m.mine;
  })[0];
  msg.deleteMsg(ev({ id: taMsg._id }));
  await tick();
  check(
    '删不掉对方的留言',
    global.wx.getStorageSync('couple_local_state').message.length,
    beforeCount
  );
  check('删除对方消息时给了提示', toasts.length > 0, true);

  const myMsg = msg.data.list.filter(function (m) {
    return m.mine;
  })[0];
  msg.deleteMsg(ev({ id: myMsg._id }));
  await tick();
  await tick();
  check(
    '能删自己的留言',
    global.wx.getStorageSync('couple_local_state').message.length,
    beforeCount - 1
  );

  const old = msg.data.list[0];
  const newAt = receivedAt + 1;
  await store2.removeItem('message', old._id);
  await store2.addItem('message', { from: 'ta', text: '下课了', at: newAt });
  await msg.refresh(true);
  check('刷新能更新数量相同的新留言', msg.data.unreadList[0].text, '下课了');
  check('刷新后保留未拆封状态', store2.getMessageSeenAt(), 0);
  await msg.unsealMsg(ev({ id: msg.data.unreadList[0]._id }));
  check('拆开便签后更新已读时间', store2.getMessageSeenAt(), newAt);

  const fetchAll = store2.fetchAll;
  const routes = [];
  wx.reLaunch = ({ url }) => routes.push(url);
  const notPaired = Object.assign(new Error('未配对'), { code: 'NOT_PAIRED' });
  let rejectFetch;
  try {
    store2.fetchAll = () => new Promise((resolve, reject) => { rejectFetch = reject; });
    const outdated = msg.refresh(true);
    msg.onHide();
    rejectFetch(notPaired);
    await outdated;
    check('离开留言页后忽略过期请求的未配对结果', routes, []);

    store2.fetchAll = () => Promise.reject(notPaired);
    msg.onShow();
    await tick();
    check('当前留言页收到未配对结果仍回到配对引导', routes, ['/pages/pair/pair']);
  } finally {
    store2.fetchAll = fetchAll;
    msg.onHide();
  }
}


// ======================================================================
// 首页：设状态 -> 记历史
// ======================================================================

async function runHomeStatus() {
  console.log('\n【首页：设状态并记入历史】');

  storage = {};
  toasts = [];
  global.wx = createWx();

  delete require.cache[require.resolve('../utils/store.js')];
  delete require.cache[require.resolve('../components/tab-home/tab-home.js')];
  require('../components/tab-home/tab-home.js');
  const home = instantiate(captured);

  function setStatus(kind) {
    home.openStatusSheet(ev({ who: 'momo' }));
    home.selectStatus(ev({ kind: kind }));
    home.onStatusNoteInput(ev({}, { value: '' }));
    home.saveStatus();
  }

  home.onLoad();
  await tick();
  check('首页能加载', home.data.loading, false);

  // 设一个状态
  setStatus('study');
  await tick();
  await tick();

  let saved = global.wx.getStorageSync('couple_local_state');
  check('状态存住了', saved.profile.statusMomo.kind, 'study');
  check('状态带了过期时间', saved.profile.statusMomo.expireAt > 0, true);
  check(
    '过期时间是 24 小时后',
    saved.profile.statusMomo.expireAt - saved.profile.statusMomo.at,
    24 * 3600 * 1000
  );

  // 历史记下来了
  check('历史里有一条', saved.profile.statusHistory.length, 1);
  check('历史记的是谁', saved.profile.statusHistory[0].who, 'momo');
  check('历史记的是哪个状态', saved.profile.statusHistory[0].kind, 'study');

  // 再改一次，历史变成两条
  setStatus('eat');
  await tick();
  await tick();
  saved = global.wx.getStorageSync('couple_local_state');
  check('改状态后历史有两条', saved.profile.statusHistory.length, 2);
  check('最新的一条是吃饭', saved.profile.statusHistory[1].text, '吃饭');

  // 页面上的文字
  await home.refresh();
  await tick();
  check('首页显示状态文字', home.data.myStatusText, '吃饭');
  check('首页显示了剩余时间', home.data.myStatusRemain.indexOf('还剩') === 0, true);

  // 过期后主页不再显示这个状态
  saved.profile.statusMomo.at = Date.now() - 25 * 3600 * 1000;
  saved.profile.statusMomo.expireAt = Date.now() - 1 * 3600 * 1000;
  global.wx.setStorageSync('couple_local_state', saved);
  await home.refresh();
  await tick();
  check('过期后状态不再显示', home.data.myStatusText, '没设状态');
  check('未开自动规则时不显示假状态', home.data.myStatusHas, false);

  // 开启自定义时段规则：未设手动状态时自动显示，但不能顶掉主动设置
  const now = new Date();
  const sMin = now.getHours() * 60 + now.getMinutes();
  const hh = function (m) {
    const mm = ((m % 1440) + 1440) % 1440;
    const h = Math.floor(mm / 60);
    const n = mm % 60;
    return (h < 10 ? '0' : '') + h + ':' + (n < 10 ? '0' : '') + n;
  };
  saved = global.wx.getStorageSync('couple_local_state');
  saved.profile.statusAutoMomo = {
    classEnabled: false,
    rules: [{ id: 'r1', start: hh(sMin), end: hh(sMin + 60), kind: 'sleep', note: '小憩', enabled: true }],
  };
  global.wx.setStorageSync('couple_local_state', saved);
  await home.refresh();
  await tick();
  check('空窗期命中自动规则显示状态', home.data.myStatusHas, true);
  check('空窗期显示规则状态名', home.data.myStatusText, '睡觉');
  check('空窗期带出规则备注', home.data.myStatusNote, '小憩');

  // 主动设状态后，不能被自动规则顶掉
  setStatus('eat');
  await tick();
  await tick();
  await home.refresh();
  await tick();
  check('主动状态不被自动规则顶掉', home.data.myStatusText, '吃饭');

  // 编辑页直接清除状态：关闭弹层、清空手动状态、若无自动规则则显示没设状态，有自动规则则回落自动状态
  home.openStatusSheet(ev({ who: 'momo' }));
  check('打开编辑页时识别到当前有手动状态', home.data.myStatusKind, 'eat');
  await home.clearStatus();
  await tick();
  await tick();
  saved = global.wx.getStorageSync('couple_local_state');
  check('编辑页直接清除后存储变为 idle', saved.profile.statusMomo.kind, 'idle');
  check('编辑页直接清除后关闭弹层', home.data.statusSheet, false);
  check('清除手动状态后命中自动规则则回落自动状态', home.data.myStatusText, '睡觉');

  // 无自动规则时直接清除状态后回到未设状态
  saved.profile.statusAutoMomo = { classEnabled: false, rules: [] };
  global.wx.setStorageSync('couple_local_state', saved);
  setStatus('study');
  await tick();
  await tick();
  await home.clearStatus();
  await tick();
  await tick();
  check('无自动规则时清除状态后不显示状态', home.data.myStatusHas, false);
  check('无自动规则时清除状态后 kind 恢复 idle', home.data.myStatusKind, 'idle');

  const store = require('../utils/store.js');
  const saveProfile = store.saveProfile;
  let signalSave;
  const saveStarted = new Promise((resolve) => { signalSave = resolve; });
  let releaseSave;
  store.saveProfile = async function (patch, partial) {
    if (patch.statusAutoMomo && !releaseSave) {
      await new Promise((resolve) => {
        releaseSave = resolve;
        signalSave();
      });
    }
    return saveProfile(patch, partial);
  };
  try {
    home.onRuleStartChange(ev({}, { value: '07:30' }));
    home.onRuleEndChange(ev({}, { value: '08:30' }));
    const adding = home.addAutoRule();
    await saveStarted;
    const duplicate = home.addAutoRule();
    const toggling = home.toggleAutoClass();
    releaseSave();
    await Promise.all([adding, duplicate, toggling]);
    const config = (await store.loadProfile()).statusAutoMomo;
    check('连点新增并切换上课开关，两项修改都保留且规则只添加一次', [
      config.classEnabled, config.rules.length,
    ], [true, 1]);

    home.onRuleStartChange(ev({}, { value: '09:30' }));
    home.onRuleEndChange(ev({}, { value: '10:30' }));
    await home.addAutoRule();
    const [first, second] = home.data.autoRules;
    await Promise.all([
      home.removeAutoRule(ev({ id: first.id })),
      home.toggleAutoRule(ev({ id: second.id })),
    ]);
    const remaining = (await store.loadProfile()).statusAutoMomo.rules;
    check('删除前一条时，排队的开关仍修改原本点击的规则', remaining.map((rule) => [
      rule.id, rule.enabled,
    ]), [[second.id, false]]);
  } finally {
    store.saveProfile = saveProfile;
  }

  saved = global.wx.getStorageSync('couple_local_state');
  saved.message = [
    { text: '同一时间的前一条', from: 'momo', at: 30, _createdAt: 4 },
    { text: '最新留言', who: 'ta', at: '30', _createdAt: 3 },
    { text: '已读留言', from: 'ta', at: 20, _createdAt: 2 },
    { text: '自己的留言', from: 'momo', at: 25, _createdAt: 1 },
  ];
  global.wx.setStorageSync('couple_local_state', saved);
  store.setMessageSeenAt(20);
  await home.refresh();
  check('首页按留言时间取最新，同时间显示靠后的留言', home.data.lastMessage.text, '最新留言');
  check('首页未读兼容旧发送方字段，只统计对方新留言', home.data.unreadCount, 1);
}

async function runStatusBgLifecycle() {
  console.log('\n【状态背景：取消、重开与上传回调】');
  const images = require('../utils/images.js');
  const previousWx = global.wx;
  const saveImage = images.save;
  const removeImage = images.remove;
  const previewImage = images.previewUploaded;
  try {
    for (const [label, pagePath] of [
      ['首页', '../components/tab-home/tab-home.js'],
      ['我的', '../pages/mine/mine.js'],
    ]) {
      delete require.cache[require.resolve(pagePath)];
      require(pagePath);
      const editor = instantiate(captured);
      let loading = 0;
      const uploads = [];
      const removed = [];
      const previews = [];
      global.wx = {
        ...previousWx,
        chooseMedia: async () => ({ tempFiles: [{ tempFilePath: 'local-test.jpg' }] }),
        showLoading() { loading += 1; },
        hideLoading() { loading -= 1; },
      };
      images.save = () => new Promise((resolve) => { uploads.push(resolve); });
      images.remove = async (fileId) => { removed.push(fileId); };
      images.previewUploaded = (fileId, path) => {
        previews.push(fileId);
        return previewImage(fileId, path);
      };
      const openEditor = () => {
        editor.openStatusSheet(ev({ who: 'momo' }));
        editor.selectStatus(ev({ kind: 'study' }));
      };

      openEditor();
      const oldUpload = editor.chooseStatusBg();
      await tick();
      editor.closeStatusSheet();
      openEditor();
      const newUpload = editor.chooseStatusBg();
      await tick();
      uploads[0]('saved://old.jpg');
      await oldUpload;
      check(label + '重开时旧背景会清理且新上传状态不受影响', [
        editor.data.statusDraftBg, editor.data.statusBgUploading, removed, previews, loading,
      ], ['', true, ['saved://old.jpg'], [], 1]);
      uploads[1]('saved://new.jpg');
      await newUpload;
      check(label + '新背景上传完成后可预览且加载提示关闭', [
        editor.data.statusDraftBgPreview, editor.data.statusBgUploading, previews, loading,
      ], ['saved://new.jpg', false, ['saved://new.jpg'], 0]);
      editor.closeStatusSheet();

      let finishPicking;
      wx.chooseMedia = () => new Promise((resolve) => { finishPicking = resolve; });
      let saveCalls = 0;
      images.save = async () => { saveCalls += 1; return 'saved://discarded.jpg'; };
      openEditor();
      const picking = editor.chooseStatusBg();
      editor.closeStatusSheet();
      finishPicking({ tempFiles: [{ tempFilePath: 'local-test.jpg' }] });
      await picking;
      check(label + '关闭编辑后收到选图结果时跳过保存', [saveCalls, loading], [0, 0]);

      let finishCompressing;
      wx.chooseMedia = async () => ({ tempFiles: [{ tempFilePath: 'local-test.jpg' }] });
      wx.compressImage = (options) => { finishCompressing = options.success; };
      openEditor();
      const compressing = editor.chooseStatusBg();
      await tick();
      editor.closeStatusSheet();
      const savesBefore = saveCalls;
      finishCompressing({ tempFilePath: 'local-compressed.jpg' });
      await compressing;
      check(label + '关闭编辑后收到压缩结果时跳过保存', [saveCalls - savesBefore, loading], [0, 0]);
      require('../utils/motion.js').clearTimers(editor);
    }
  } finally {
    images.save = saveImage;
    images.remove = removeImage;
    images.previewUploaded = previewImage;
    global.wx = previousWx;
  }
}

async function runSchedule() {
  console.log('\n【课表页：连排多节合并展示与自定义作息】');
  global.wx.setStorageSync('couple_local_state', null);
  delete require.cache[require.resolve('../components/tab-schedule/tab-schedule.js')];
  require('../components/tab-schedule/tab-schedule.js');
  const sched = instantiate(captured);
  sched.onLoad();
  await tick();

  sched.openAdd();
  sched.onNameInput(ev({}, { value: '机械设计基础' }));
  sched.onDayChange(ev({}, { value: 1 }));
  sched.onStartChange(ev({}, { value: 1 }));
  check('结束节次选择器从开始节次列出有效选项', sched.data.endOptions[0].startsWith('第2节'), true);
  sched.onEndChange(ev({}, { value: 2 }));
  sched.pickCourseColor(ev({ key: 'lavender' }));
  await sched.save();
  await tick();

  const g = sched.data.grid;
  check('第 2 节为起始格', Boolean(g[1][1] && g[1][1].isStart && g[1][1].showText), true);
  check('第 3 节也被占满', Boolean(g[2][1] && !g[2][1].isStart && !g[2][1].isEnd), true);
  check('第 4 节为结束格', Boolean(g[3][1] && g[3][1].isEnd), true);
  check('连续 3 节 span 为 3', g[1][1] && g[1][1].span, 3);
  check('跨 3 节合并高度为 308rpx', g[1][1] && g[1][1].blockHeight, 308);
  const lavender = courseColors.getColor('lavender');
  check('课程颜色写进网格并使用便签纸色', Boolean(g[1][1] && g[1][1].color === 'lavender' &&
    g[1][1].blockStyle.includes('background: ' + lavender.bg + ';')), true);
  const conceptRows = sched.data.conceptRows;
  const conceptCourse = conceptRows[1].cells[1];
  check('概念皮肤课表保留手动颜色', conceptCourse.colorStyle.includes(lavender.bg), true);
  check('概念皮肤课表将第 2 至 4 节合成一个格子', [conceptCourse.name, conceptCourse.span], ['机械设计基础', 3]);
  check('续节不重复显示课程名，其余星期保留原列号', [2, 3].map(function (i) {
    return conceptRows[i].cells.map(function (cell) { return cell.key; });
  }), [[0, 2, 3, 4, 5, 6], [0, 2, 3, 4, 5, 6]]);

  sched.openAdd();
  sched.onNameInput(ev({}, { value: '冲突课程' }));
  sched.onDayChange(ev({}, { value: 1 }));
  sched.onStartChange(ev({}, { value: 3 }));
  await sched.save();
  check('重叠课程保留表单供修改', sched.data.editing, true);
  check('重叠课程不写入存储', wx.getStorageSync('couple_local_state').course.length, 1);
  sched.closeForm();

  // 点击第 4 节也能打开编辑并回填 2-4 节
  sched.openEdit(ev({ day: 1, period: 3 }));
  check('点末尾格也能打开编辑', sched.data.editing, true);
  check('开始节次回填第 2 节', sched.data.formStartIndex, 1);
  check('结束节次回填第 4 节', sched.data.formEndIndex, 3);
  check('课程颜色回填 lavender', sched.data.formColor, 'lavender');
  sched.closeForm();

  // 课表页直接自定义作息（选 8 节预设并加一节 -> 保存后网格同步变为 9 行）
  sched.openScheduleEditor();
  check('打开作息自定义弹层', sched.data.editingSchedule, true);
  sched.pickSchedPreset(ev({ key: '8-45' }));
  check('选 8 节预设后变为 8 行', sched.data.scheduleRows.length, 8);
  sched.addPeriodRow();
  check('再添 1 节变成 9 行', sched.data.scheduleRows.length, 9);
  await sched.saveSchedule();
  await tick();
  check('保存后课表网格变为 9 节', sched.data.rows.length, 9);
  check('本地存储保留自定义作息', global.wx.getStorageSync('couple_local_state').profile.scheduleMomo.length, 9);

  const saved = global.wx.getStorageSync('couple_local_state');
  saved.course = [
    { _id: 'first', name: '跨午休课程', who: 'momo', day: '1', start: '4', end: '6', _createdAt: 2 },
    { _id: 'second', name: '旧的重叠课程', who: 'momo', day: 1, start: 5, end: 7, _createdAt: 1 },
    { _id: 'middle', name: '中间一节', who: 'momo', day: 2, start: 5, end: 5, _createdAt: 2 },
    { _id: 'split', name: '中间重叠的旧课程', who: 'momo', day: 2, start: 4, end: 6, _createdAt: 1 },
  ];
  global.wx.setStorageSync('couple_local_state', saved);
  await sched.refresh();
  const oldRows = sched.data.grid.slice(3, 7).map((row) => row[1]);
  check('旧课程支持字符串节次，重叠格优先使用列表中第一门课', oldRows.map((cell) => cell && cell._id), [
    'first', 'first', 'first', 'second',
  ]);
  check('跨午休连排的起始格保留间隔高度', oldRows[0].blockHeight, 326);
  const remaining = oldRows[3] || {};
  const conceptTail = sched.data.conceptRows[6].cells.find((cell) => cell.key === 1) || {};
  check('旧课程未重叠的节次在两种布局都显示为单节', [
    remaining.showText, remaining.blockHeight, conceptTail.name, conceptTail.span,
  ], [true, 100, '旧的重叠课程', 1]);
  check('旧课程中间遇到冲突时，两侧空位分别显示', sched.data.grid.slice(3, 6).map((row) => {
    const cell = row[2];
    return cell && [cell._id, cell.span, cell.showText];
  }), [['split', 1, true], ['middle', 1, true], ['split', 1, true]]);
  sched.openEdit(ev({ day: 1, period: 6 }));
  check('点击未重叠节次仍能编辑原课程的完整节次', [
    sched.data.formId, sched.data.formStartIndex, sched.data.formEndIndex,
  ], ['second', 4, 6]);
  sched.closeForm();

  sched.openAdd();
  sched.pickWeeksPreset(ev({ target: 'form', preset: 'custom' }));
  check('新增课程可自选第 21 至 24 周', sched.data.formWeekChips.slice(20).map((chip) => chip.num), [21, 22, 23, 24]);
  for (let num = 1; num <= 20; num += 1) {
    sched.toggleWeekChip(ev({ target: 'form', num }));
  }
  check('只选第 1 至 20 周时不扩展为每周', sched.data.formWeeks, Array.from({ length: 20 }, (_, i) => i + 1));
  for (let num = 21; num <= 24; num += 1) {
    sched.toggleWeekChip(ev({ target: 'form', num }));
  }
  check('全选 24 周后仍可设为每周', [sched.data.formWeeks, sched.data.formWeeksPreset], [[], 'all']);
  sched.closeForm();

  sched.setData({ importDrafts: [{ name: '导入课程', day: 0, start: 1, end: 1, weeks: [24] }] });
  sched.editImportItem(ev({ index: 0 }));
  sched.pickWeeksPreset(ev({ target: 'importForm', preset: 'custom' }));
  sched.toggleWeekChip(ev({ target: 'importForm', num: 24 }));
  check('导入课程取消第 24 周后仍可重新选中', sched.data.importWeekChips[23], { num: 24, on: false });
  sched.toggleWeekChip(ev({ target: 'importForm', num: 24 }));
  sched.saveImportEdit();
  check('导入课程可重新保存第 24 周', sched.data.importDrafts[0].weeks, [24]);

  const ActualDate = global.Date;
  let now = new ActualDate(2026, 8, 14, 8);
  global.Date = class extends ActualDate {
    constructor(...args) {
      super(...(args.length ? args : [now.getTime()]));
    }
    static now() {
      return now.getTime();
    }
  };
  try {
    saved.profile.termStartMomo = '2026-09-07';
    saved.course = [
      { _id: 'week2', name: '第二周课程', who: 'momo', day: 0, start: 1, end: 1, weeks: [2] },
      { _id: 'week3', name: '第三周课程', who: 'momo', day: 0, start: 1, end: 1, weeks: [3] },
    ];
    wx.setStorageSync('couple_local_state', saved);
    await sched.refresh();
    check('已打开的课表补填开学日期后显示对应教学周', [
      sched.data.viewWeek, sched.data.grid[0][0] && sched.data.grid[0][0]._id,
    ], [2, 'week2']);

    now = new ActualDate(2026, 8, 21, 8);
    await sched.refresh();
    check('跨周刷新会更新本周和显示的课程', [
      sched.data.viewWeek, sched.data.grid[0][0] && sched.data.grid[0][0]._id,
    ], [3, 'week3']);

    sched.onWeekPick(ev({}, { value: 1 }));
    now = new ActualDate(2026, 8, 28, 8);
    await sched.refresh();
    check('主动浏览其他教学周时跨周刷新保留所选周次', [
      sched.data.viewWeek, sched.data.currentWeek, sched.data.isCurrentWeek,
    ], [2, 4, false]);

    sched.backToCurrentWeek();
    now = new ActualDate(2026, 9, 5, 8);
    await sched.refresh();
    check('点击本周后恢复自动跟随', [sched.data.viewWeek, sched.data.currentWeek], [5, 5]);
  } finally {
    global.Date = ActualDate;
  }
}

async function runScheduleImportLifecycle() {
  console.log('\n【课表截图识别：离开后忽略迟到结果】');
  const sched = instantiate(captured);
  const store = require('../utils/store.js');
  const parseScheduleImage = store.parseScheduleImage;
  const previousWx = global.wx;
  const modals = [];
  let loading = 0;
  global.wx = {
    ...previousWx,
    showLoading() { loading += 1; },
    hideLoading() { loading -= 1; },
    showModal(options) { modals.push(options.title); },
  };
  sched.setData({ loading: false, active: true, schedule: store.DEFAULT_PROFILE.scheduleMomo });
  sched.chooseScheduleImage = async () => ({ tempFilePath: 'local-test.jpg', size: 100 });

  async function deferRecognition(isRepick) {
    const started = new Promise((signal) => {
      store.parseScheduleImage = () => new Promise((resolve, reject) => signal({ resolve, reject }));
    });
    const task = sched.pickAndRecognizeSchedule(isRepick);
    const result = await Promise.race([started, task.then(() => null)]);
    if (!result) throw new Error('截图识别未启动');
    return { ...result, task };
  }

  try {
    store.parseScheduleImage = async () => ({ courses: [{ name: '当前课程', day: 0, start: 1, end: 1 }] });
    await sched.pickAndRecognizeSchedule(false);
    check('识别成功时预览照常打开', [sched.data.importing, sched.data.importDrafts[0]?.name], [true, '当前课程']);

    const repick = await deferRecognition(true);
    sched.closeImport();
    repick.resolve({ courses: [{ name: '迟到的结果', day: 0, start: 1, end: 1 }] });
    await repick.task;
    check('关闭导入预览后，迟到的识别结果不会重开弹层', [
      sched.data.importing, sched.data.importDrafts[0]?.name, loading,
    ], [false, '当前课程', 0]);

    const prepareUploadImage = sched.prepareUploadImage;
    let finishPreparing;
    sched.prepareUploadImage = () => new Promise((resolve) => { finishPreparing = resolve; });
    let requests = 0;
    store.parseScheduleImage = async () => { requests += 1; return { courses: [] }; };
    const preparing = sched.pickAndRecognizeSchedule(false);
    await tick();
    sched.setData({ active: false });
    finishPreparing('local-test.jpg');
    await preparing;
    check('图片准备期间切走课表时跳过上传', [requests, modals, loading], [0, [], 0]);
    sched.setData({ active: true });
    sched.prepareUploadImage = prepareUploadImage;

    const initial = await deferRecognition(false);
    capturedComp.lifetimes.detached.call(sched);
    initial.reject(new Error('模拟识别失败'));
    await initial.task;
    check('离开课表后，迟到的失败不会弹窗且加载提示会关闭', [modals, loading], [[], 0]);
  } finally {
    store.parseScheduleImage = parseScheduleImage;
    global.wx = previousWx;
  }
}

async function runMainShell() {
  console.log('\n【主壳页：单页 swiper 与 WXS 底栏联动】');
  const fs = require('fs');
  const vm = require('vm');
  const wxsPath = path.join(__dirname, '..', 'pages/main/tabbar.wxs');
  const wxsSrc = fs.readFileSync(wxsPath, 'utf8');
  const mod = { exports: {} };
  vm.runInNewContext(wxsSrc, {
    module: mod,
    exports: mod.exports,
    parseFloat: parseFloat,
    parseInt: parseInt,
    isNaN: isNaN,
    Number: undefined,
    String: undefined,
    Boolean: undefined,
  });
  const wxs = mod.exports;
  check('tabbar.wxs 语法与导出完整', [
    typeof wxs.onTouchStart,
    typeof wxs.onTransition,
    typeof wxs.onTouchEnd,
    typeof wxs.onAnimationFinish,
    typeof wxs.onTapTab,
    typeof wxs.onProgrammaticSwitch,
  ], ['function', 'function', 'function', 'function', 'function', 'function']);

  // 验证 WXS 跟手滑块平移计算与点击跳转逻辑（含字符串 dataset 与禁掉 Number 构造函数的沙箱）
  const lensStyles = [];
  const calledMethods = [];
  const stateObj = {};
  const fakeOwner = {
    getState: function () { return stateObj; },
    selectComponent: function () {
      return { setStyle: function (s) { lensStyles.push(s); } };
    },
    callMethod: function (name, arg) { calledMethods.push([name, arg]); },
  };
  wxs.onTouchStart(ev({ width: '400', current: '0' }), fakeOwner);
  wxs.onTransition(ev({}, { dx: 200 }), fakeOwner);
  check('手指滑动半屏时透镜平滑跟到 50%', lensStyles[lensStyles.length - 1].transform, 'translate3d(50.000%, 0, 0)');
  wxs.onAnimationFinish(ev({}, { current: 1 }), fakeOwner);
  check('落定第 2 页时回调 onSwiperSettled', calledMethods[calledMethods.length - 1], ['onSwiperSettled', { current: 1 }]);
  wxs.onTapTab(ev({ index: '4', current: '1' }), fakeOwner);
  check('点击第 5 个标签时透镜过渡到 400%', [
    lensStyles[lensStyles.length - 1].transform,
    lensStyles[lensStyles.length - 1].transition.indexOf('transform') === 0,
  ], ['translate3d(400.000%, 0, 0)', true]);
  wxs.onProgrammaticSwitch({ index: 2, seq: 1 }, null, fakeOwner);
  check('程序化切换属性监听生效', lensStyles[lensStyles.length - 1].transform, 'translate3d(200.000%, 0, 0)');

  // 运行 pages/main/main.js
  storage = {};
  global.wx = createWx();
  global.wx.getWindowInfo = function () { return { windowWidth: 414 }; };
  let navTitle = '';
  global.wx.setNavigationBarTitle = function (o) { navTitle = o && o.title; };
  delete require.cache[require.resolve('../utils/store.js')];
  delete require.cache[require.resolve('../pages/main/main.js')];
  require('../pages/main/main.js');
  const shell = instantiate(captured);
  const refreshed = [];
  const scrolled = [];
  shell.selectComponent = function (sel) {
    return {
      refresh: function () { refreshed.push(sel); },
      scrollToTop: function () { scrolled.push(sel); },
    };
  };
  shell.onLoad({});
  await tick();
  check('main 读取窗口宽度', shell.data.winWidth, 414);
  check('main 默认第 0 页已挂载', shell.data.mounted[0], true);

  shell.onReady();
  await new Promise(function (r) { setTimeout(r, 150); });
  check('onReady 后其余标签静默预挂载完成', shell.data.mounted, [true, true, true, true, true]);

  shell.onSwiperChange(ev({}, { source: 'touch', current: 2 }));
  check('手势切到时光页更新 activeTab 与标题', [shell.data.activeTab, navTitle], [2, '时光']);
  shell.onSwiperSettled({ current: 2 });
  check('落定同步 swiperCurrent', shell.data.swiperCurrent, 2);

  shell.onChildSwitchTab(ev({}, { index: 4 }));
  check('子组件触发跳转课表页', [shell.data.activeTab, shell.data.swiperCurrent, shell.data.tapSignal.index], [4, 4, 4]);
  shell.onTapActiveTab({ index: 4 });
  check('再次点击当前标签触发回到顶部', scrolled[scrolled.length - 1], '#tab-4');

  shell.onModalChange(ev({}, { open: true }));
  check('弹窗打开时锁住滑动并隐藏底栏', [shell.data.modalOpen, shell.data.tabBarHidden], [true, true]);
  shell.onModalChange(ev({}, { open: false }));
  check('弹窗关闭时恢复滑动与底栏', [shell.data.modalOpen, shell.data.tabBarHidden], [false, false]);

  shell.onProfileChange(ev({}, {
    source: 'mine',
    profile: { myRole: 'A', momoTheme: 'matcha', taTheme: 'mist', momoSkin: 'stickers' },
  }));
  check('资料变更后即时更新主壳皮肤与配套图标',
    [shell.data.skinKey, shell.data.myTint, shell.data.taTint], ['stickers', 'matcha', 'caramel']);

  shell.onProfileChange({ detail: {
    profile: { momoName: '木木', taName: '小弦', momoTheme: 'mist', momoSkin: 'press' },
  } });
  check('双人画报进入独立排版和报头', [shell.data.conceptLayout, shell.data.coverNames], [true, '木木 & 小弦']);
  check('画报报头接管页面标题', navTitle, '');

  const OriginalDate = Date;
  const setTimer = global.setTimeout;
  const clearTimer = global.clearTimeout;
  let now = new OriginalDate(2026, 11, 6, 23, 59, 59);
  let delay;
  let rollover;
  try {
    global.Date = class extends OriginalDate {
      constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
    };
    global.setTimeout = function (callback, ms) { rollover = callback; delay = ms; return 1; };
    global.clearTimeout = function (id) { if (id === 1) rollover = null; };
    shell.setData({ activeTab: 1 });
    shell.onShow();
    check('主界面在下一次本地午夜刷新', delay, 1000);
    now = new OriginalDate(2026, 11, 7);
    rollover();
    check('跨天刷新当前日子页和报头日期', [refreshed[refreshed.length - 1], shell.data.coverDate], ['#tab-1', '2026.12.07　周一']);
    shell.onHide();
    check('主界面隐藏后取消下一次跨天刷新', rollover, null);
  } finally {
    global.Date = OriginalDate;
    global.setTimeout = setTimer;
    global.clearTimeout = clearTimer;
  }
}

  await checkPairConfirmation(mine2);
  await runHomeStatus();
  await runStatusBgLifecycle();
  await runTimeline();
  await runMessage();
  await runSchedule();
  await runScheduleImportLifecycle();
  await runMainShell();

  // ==================================================================
  console.log('\n' + '='.repeat(52));
  console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项');
  if (failed > 0) process.exitCode = 1;
}

/** 让出一次事件循环，等 await 链跑完。 */
function tick() {
  return new Promise(function (r) {
    setTimeout(r, 0);
  });
}

main().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
