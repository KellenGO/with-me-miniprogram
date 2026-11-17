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
          if (o.success) o.success({ savedFilePath: 'fs://' + o.filePath });
        },
      };
    },
    cloud: null,
    navigateTo: function () {},
    switchTab: function () {},
    stopPullDownRefresh: function () {},
  };
}

// Page() 在这里只是把配置对象交出来
let captured = null;
global.Page = function (config) {
  captured = config;
};
global.getApp = function () {
  return { globalData: { profile: null, cloudReady: false } };
};

/**
 * 造一个能跑页面方法的实例。
 * 模拟 setData 的同步语义（真机是异步的，但这里要方便断言）。
 */
function instantiate(config) {
  const page = Object.assign({}, config);
  page.data = JSON.parse(JSON.stringify(config.data || {}));
  page.setData = function (patch) {
    Object.keys(patch).forEach(function (k) {
      page.data[k] = patch[k];
    });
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

  // ---------- 3. 改昵称（失焦保存） ----------
  mine.onMomoNameInput(ev({}, { value: '木木' }));
  mine.onTaNameInput(ev({}, { value: '小弦' }));
  await mine.saveName();
  await tick();

  const afterName = global.wx.getStorageSync('couple_local_state');
  check('昵称写进了本地存储', [
    afterName.profile.momoName,
    afterName.profile.taName,
  ], ['木木', '小弦']);
  check('昵称回填到页面', [mine.data.momoName, mine.data.taName], ['木木', '小弦']);

  // ---------- 4. 空昵称不该把名字清掉 ----------
  mine.onMomoNameInput(ev({}, { value: '   ' }));
  await mine.saveName();
  await tick();
  const afterEmpty = global.wx.getStorageSync('couple_local_state');
  check(
    '空昵称被忽略，原名字还在',
    afterEmpty.profile.momoName,
    '木木'
  );
  mine.onMomoNameInput(ev({}, { value: '木木' }));

  // 个性签名可改、可清
  mine.onMomoBioInput(ev({}, { value: '早睡早起' }));
  await mine.saveBio();
  await tick();
  const afterBio = global.wx.getStorageSync('couple_local_state');
  check('个性签名写进了本地存储', afterBio.profile.momoBio, '早睡早起');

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
    mine2.data.draftTaName,
  ], ['木木', '小弦']);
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

  // 把第 1 节改成 08:30 开始
  mine2.onPeriodStart(ev({ i: 0 }, { value: '08:30' }));
  check('第 1 节开始时间改了', mine2.data.scheduleRows[0].startText, '08:30');
  check(
    '第 1 节结束时间跟着推（保持 50 分钟）',
    mine2.data.scheduleRows[0].endText,
    '09:20'
  );

  await mine2.saveSchedule();
  await tick();
  const afterSchedule = global.wx.getStorageSync('couple_local_state');
  check(
    '改完的作息存住了',
    afterSchedule.profile.scheduleMomo[0].start,
    8 * 60 + 30
  );
  check('弹层关掉了', mine2.data.editingSchedule, '');

  // 作息显示摘要要跟着变
  check(
    '作息摘要跟着更新',
    mine2.data.momoMeta,
    '08:30 起 · 每节 50 分钟'
  );

  // ---------- 9. 清状态 ----------
  await mine2.clearStatus(ev({ who: 'momo' }));
  await tick();
  const afterClear = global.wx.getStorageSync('couple_local_state');
  check('状态被清成空闲', afterClear.profile.statusMomo.kind, 'idle');

  
// ======================================================================
// 时光页：可见性 / 定时 / 编辑
// ======================================================================

async function runTimeline() {
  console.log('\n【时光页：可见性、定时、编辑】');

  storage = {};
  toasts = [];
  global.wx = createWx();
  // 需要 chooseMedia / uploadFile 的场合这里不测，只测纯页面逻辑
  global.wx.previewImage = function () {};

  delete require.cache[require.resolve('../utils/store.js')];
  delete require.cache[require.resolve('../pages/timeline/timeline.js')];
  require('../pages/timeline/timeline.js');
  const tl = instantiate(captured);

  tl.onLoad();
  await tick();

  // 写一条默认的（两个人可见）
  tl.openCompose();
  tl.onTextInput(ev({}, { value: '今天很开心' }));
  await tl.submit();
  await tick();

  let saved = global.wx.getStorageSync('couple_local_state');
  check('新写的一条存住了', saved.timeline.length, 1);
  check('默认两个人可见', saved.timeline[0].visibility, 'both');
  check('默认不定时', saved.timeline[0].visibleAt, 0);

  // 写一条只有自己可见
  tl.openCompose();
  tl.onTextInput(ev({}, { value: '只想自己知道' }));
  tl.toggleVisibility();
  await tl.submit();
  await tick();

  saved = global.wx.getStorageSync('couple_local_state');
  check('私密那条标成了 self', saved.timeline[1].visibility, 'self');

  // 私密 + 定时：定时应当被清掉（自己可见不需要定时）
  tl.openCompose();
  tl.onTextInput(ev({}, { value: '测试' }));
  tl.toggleVisibility();
  tl.onVisibleAtChange(ev({}, { value: '2026-12-24' }));
  check('选了时间，页面有值', tl.data.formVisibleAt > 0, true);
  await tl.submit();
  await tick();
  saved = global.wx.getStorageSync('couple_local_state');
  check(
    '私密时不落定时时间（避免脏数据）',
    saved.timeline[saved.timeline.length - 1].visibleAt,
    0
  );

  // 定时可见
  tl.openCompose();
  tl.onTextInput(ev({}, { value: '等生日那天给你看' }));
  tl.onVisibleAtChange(ev({}, { value: '2026-12-24' }));
  await tl.submit();
  await tick();
  saved = global.wx.getStorageSync('couple_local_state');
  const pending = saved.timeline[saved.timeline.length - 1];
  check('定时的那条存下了时间', pending.visibleAt > 0, true);
  check('定时的那条是两个人可见', pending.visibility, 'both');

  // 编辑：改文字
  tl.refresh();
  await tick();
  const first = tl.data.list.filter(function (x) {
    return x.text === '今天很开心';
  })[0];
  tl.openEdit(ev({ id: first._id }));
  check('进入编辑态', tl.data.editId, first._id);
  check('内容回填了', tl.data.formText, '今天很开心');
  tl.onTextInput(ev({}, { value: '今天非常开心' }));
  await tl.submit();
  await tick();

  saved = global.wx.getStorageSync('couple_local_state');
  const edited = saved.timeline.filter(function (x) {
    return x._id === first._id;
  })[0];
  check('编辑真的改到了原来那条', edited.text, '今天非常开心');
  // 一共写了 4 条（开心 / 私密 / 私密+定时 / 定时）
  check('编辑没有新增一条', saved.timeline.length, 4);

  // 编辑可见性
  tl.refresh();
  await tick();
  const target = tl.data.list.filter(function (x) {
    return x.text === '今天非常开心';
  })[0];
  tl.openEdit(ev({ id: target._id }));
  tl.toggleVisibility();
  await tl.submit();
  await tick();
  saved = global.wx.getStorageSync('couple_local_state');
  const nowSelf = saved.timeline.filter(function (x) {
    return x._id === target._id;
  })[0];
  check('可见性也能改', nowSelf.visibility, 'self');

  // 装饰：待揭晓标记
  tl.refresh();
  await tick();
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

  msg._lastAt = 0;
  await msg.refresh();
  await tick();
  check('自己的气泡在右边', msg.data.list[0].side, 'right');
  check('自己的消息标记为 mine', msg.data.list[0].mine, true);

  await store2.addItem('message', { from: 'ta', text: '在上课', at: Date.now() });
  msg._lastAt = 0;
  await msg.refresh();
  await tick();
  check('收到对方的消息', msg.data.list.length, 2);
  check('对方的气泡在左边', msg.data.list[1].side, 'left');
  check('对方的消息不是 mine', msg.data.list[1].mine, false);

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
  delete require.cache[require.resolve('../pages/home/home.js')];
  require('../pages/home/home.js');
  const home = instantiate(captured);

  home.onLoad();
  await tick();
  check('首页能加载', home.data.loading, false);

  // 设一个状态
  home.pickStatus(ev({ kind: 'study' }));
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
  home.pickStatus(ev({ kind: 'eat' }));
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
  home.pickStatus(ev({ kind: 'eat' }));
  await tick();
  await tick();
  await home.refresh();
  await tick();
  check('主动状态不被自动规则顶掉', home.data.myStatusText, '吃饭');
}

async function runSchedule() {
  console.log('\n【课表页：连排多节合并展示与回填】');
  global.wx.setStorageSync('couple_local_state', null);
  delete require.cache[require.resolve('../pages/schedule/schedule.js')];
  require('../pages/schedule/schedule.js');
  const sched = instantiate(captured);
  sched.onLoad();
  await tick();

  sched.openAdd();
  sched.onNameInput(ev({}, { value: '机械设计基础' }));
  sched.onDayChange(ev({}, { value: 1 }));
  sched.onStartChange(ev({}, { value: 1 }));
  sched.onEndChange(ev({}, { value: 3 }));
  await sched.save();
  await tick();

  const g = sched.data.grid;
  check('第 2 节为起始格', Boolean(g[1][1] && g[1][1].isStart && g[1][1].showText), true);
  check('第 3 节也被占满', Boolean(g[2][1] && !g[2][1].isStart && !g[2][1].isEnd), true);
  check('第 4 节为结束格', Boolean(g[3][1] && g[3][1].isEnd), true);
  check('连续 3 节 span 为 3', g[1][1] && g[1][1].span, 3);
  check('跨 3 节合并高度为 272rpx', g[1][1] && g[1][1].blockHeight, 272);

  // 点击第 4 节也能打开编辑并回填 2-4 节
  sched.openEdit(ev({ day: 1, period: 3 }));
  check('点末尾格也能打开编辑', sched.data.editing, true);
  check('开始节次回填第 2 节', sched.data.formStartIndex, 1);
  check('结束节次回填第 4 节', sched.data.formEndIndex, 3);
}

  await runHomeStatus();
  await runTimeline();
  await runMessage();
  await runSchedule();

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
