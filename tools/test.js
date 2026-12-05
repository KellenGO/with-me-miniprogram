/**
 * 逻辑自测：不需要微信环境，直接跑纯函数和小程序之外的部分。
 *
 * 覆盖三件容易出错的事：
 *   1. 两套作息时间是否和用户给的完全一致
 *   2. 状态判断（上课/课间/午休/下课）在一天各时刻是否正确
 *   3. 日期计算（在一起多少天、纪念日倒计时）
 *
 * 用法：node tools/test.js
 */

const assert = require('assert');
const periods = require('../utils/periods.js');
const time = require('../utils/time.js');

let passed = 0;
let failed = 0;
/** 收集异步用例，最后统一 await —— 不这么做的话 async 用例会「假通过」。 */
const asyncCases = [];

function ok(name, fn) {
  if (fn && fn.constructor && fn.constructor.name === 'AsyncFunction') {
    asyncCases.push({ name: name, fn: fn });
    return;
  }
  try {
    fn();
    passed += 1;
    console.log('  ✔ ' + name);
  } catch (e) {
    failed += 1;
    console.log('  ✘ ' + name + '\n      ' + e.message);
  }
}

async function runAsyncCases() {
  for (const c of asyncCases) {
    try {
      await c.fn();
      passed += 1;
      console.log('  ✔ ' + c.name);
    } catch (e) {
      failed += 1;
      console.log('  ✘ ' + c.name + '\n      ' + e.message);
    }
  }
}

function eq(actual, expected, msg) {
  assert.strictEqual(actual, expected, (msg || '') + ' 实际=' + actual + ' 期望=' + expected);
}

function deepEq(actual, expected, msg) {
  assert.deepStrictEqual(actual, expected, msg);
}

// ======================================================================
console.log('\n【作息】');
// ======================================================================

ok('我的作息共 11 节', function () {
  eq(periods.SCHEDULE_MOMO.length, 11);
});

ok('Ta 的作息共 10 节', function () {
  eq(periods.SCHEDULE_TA.length, 10);
});

ok('我的上午 8:00-12:00 四节', function () {
  const m = periods.SCHEDULE_MOMO;
  eq(periods.hhmm(m[0].start), '08:00');
  eq(periods.hhmm(m[3].end), '12:00');
});

ok('我的下午 14:00-18:00 四节', function () {
  const m = periods.SCHEDULE_MOMO;
  eq(periods.hhmm(m[4].start), '14:00');
  eq(periods.hhmm(m[7].end), '18:00');
});

ok('我的晚上 18:30-21:20 三节', function () {
  const m = periods.SCHEDULE_MOMO;
  eq(periods.hhmm(m[8].start), '18:30');
  eq(periods.hhmm(m[10].end), '21:20');
});

ok('我每节都是 50 分钟', function () {
  periods.SCHEDULE_MOMO.forEach(function (p, i) {
    eq(p.end - p.start, 50, '第' + (i + 1) + '节');
  });
});

ok('Ta 的上午 8:10-11:50 四节', function () {
  const t = periods.SCHEDULE_TA;
  eq(periods.hhmm(t[0].start), '08:10');
  eq(periods.hhmm(t[3].end), '11:50');
});

ok('Ta 的下午 14:00-17:40 四节', function () {
  const t = periods.SCHEDULE_TA;
  eq(periods.hhmm(t[4].start), '14:00');
  eq(periods.hhmm(t[7].end), '17:40');
});

ok('Ta 的晚上 19:00-20:40 两节', function () {
  const t = periods.SCHEDULE_TA;
  eq(periods.hhmm(t[8].start), '19:00');
  eq(periods.hhmm(t[9].end), '20:40');
});

ok('Ta 每节都是 45 分钟', function () {
  periods.SCHEDULE_TA.forEach(function (p, i) {
    eq(p.end - p.start, 45, '第' + (i + 1) + '节');
  });
});

ok('大课间是 20 分钟（第2、3节之间）', function () {
  const m = periods.SCHEDULE_MOMO;
  eq(m[2].start - m[1].end, 20);
  eq(m[6].start - m[5].end, 20);
});

ok('作息前后不重叠、按时间递增', function () {
  [periods.SCHEDULE_MOMO, periods.SCHEDULE_TA].forEach(function (list) {
    for (let i = 1; i < list.length; i += 1) {
      assert.ok(
        list[i].start >= list[i - 1].end,
        '第' + i + '节和前一节重叠了'
      );
    }
  });
});

ok('默认作息是深拷贝，改一份不影响另一份', function () {
  const a = periods.defaultSchedule('momo');
  a[0].start = 999;
  const b = periods.defaultSchedule('momo');
  eq(b[0].start, 480);
});

ok('generateSchedule 复现预设并支持自定义节数与时长', function () {
  const p11 = periods.generateSchedule(periods.SCHEDULE_PRESETS[0]);
  deepEq(p11, periods.SCHEDULE_MOMO, '11节·50分 预设');
  const p10 = periods.generateSchedule(periods.SCHEDULE_PRESETS[1]);
  deepEq(p10, periods.SCHEDULE_TA, '10节·45分 预设');
  const custom = periods.generateSchedule({
    morningCount: 3,
    morningStart: '08:20',
    afternoonCount: 2,
    afternoonStart: '14:30',
    eveningCount: 0,
    lessonMinutes: 40,
    breakMinutes: 10,
    bigBreakMinutes: 20,
  });
  eq(custom.length, 5);
  eq(periods.hhmm(custom[0].start), '08:20');
  eq(periods.hhmm(custom[0].end), '09:00');
  eq(periods.hhmm(custom[3].start), '14:30');
});

ok('validateSchedule 拦截无效与重叠时间', function () {
  eq(periods.validateSchedule([]).ok, false);
  eq(periods.validateSchedule([{ start: 500, end: 480 }]).ok, false);
  eq(periods.validateSchedule([{ start: 480, end: 530 }, { start: 520, end: 570 }]).ok, false);
  eq(periods.validateSchedule([{ start: 480, end: 530 }, { start: 540, end: 590 }]).ok, true);
});

ok('inferBuilderDefaults 反推现有作息参数', function () {
  const d = periods.inferBuilderDefaults(periods.SCHEDULE_TA);
  eq(d.morningCount, 4);
  eq(d.afternoonCount, 4);
  eq(d.eveningCount, 2);
  eq(d.lessonMinutes, 45);
});

// ======================================================================
console.log('\n【此刻状态】');
// ======================================================================

function at(h, m) {
  return new Date(2026, 10, 16, h, m);
}

ok('07:30 还没上课', function () {
  const s = periods.periodState(periods.SCHEDULE_MOMO, at(7, 30));
  eq(s.state, 'before');
  eq(s.left, 30);
});

ok('08:20 第 1 节，还有 30 分钟', function () {
  const s = periods.periodState(periods.SCHEDULE_MOMO, at(8, 20));
  eq(s.state, 'class');
  eq(s.index, 1);
  eq(s.left, 30);
});

ok('09:55 课间（10 分钟），不是午休', function () {
  const s = periods.periodState(periods.SCHEDULE_MOMO, at(9, 55));
  eq(s.state, 'break');
});

ok('10:05 大课间里，还有 5 分钟上课', function () {
  const s = periods.periodState(periods.SCHEDULE_MOMO, at(10, 5));
  eq(s.state, 'break');
  eq(s.left, 5);
});

ok('12:10 午休，不是课间', function () {
  const s = periods.periodState(periods.SCHEDULE_MOMO, at(12, 10));
  eq(s.state, 'rest');
  eq(periods.stateText(s).indexOf('午休'), 0);
});

ok('Ta 在 18:00 是晚饭，不是午休', function () {
  const s = periods.periodState(periods.SCHEDULE_TA, at(18, 0));
  eq(s.state, 'rest');
  eq(periods.stateText(s).indexOf('晚饭'), 0);
});

ok('21:00 我还在第 11 节，Ta 已经下课', function () {
  eq(periods.periodState(periods.SCHEDULE_MOMO, at(21, 0)).state, 'class');
  eq(periods.periodState(periods.SCHEDULE_TA, at(21, 0)).state, 'after');
});

ok('22:30 两个人都下课了', function () {
  eq(periods.periodState(periods.SCHEDULE_MOMO, at(22, 30)).state, 'after');
  eq(periods.periodState(periods.SCHEDULE_TA, at(22, 30)).state, 'after');
});

ok('空作息返回 off，不抛错', function () {
  eq(periods.periodState([], at(10, 0)).state, 'off');
});

ok('currentIndex 只在课上返回节次', function () {
  eq(periods.currentIndex(periods.SCHEDULE_MOMO, at(8, 20)), 1);
  eq(periods.currentIndex(periods.SCHEDULE_MOMO, at(9, 55)), 0);
});

// ======================================================================
console.log('\n【课程查找】');
// ======================================================================

const courses = [
  { _id: 'c1', who: 'momo', name: '高等数学', room: '教三201', day: 0, start: 1, end: 2 },
  { _id: 'c2', who: 'ta', name: '英语', room: '', day: 0, start: 1, end: 1 },
];

ok('周一第 1 节找到高等数学', function () {
  // 2026-11-16 是周一
  const c = periods.courseNow(courses, 'momo', periods.SCHEDULE_MOMO, at(8, 20));
  assert.ok(c, '应该找到课');
  eq(c.name, '高等数学');
});

ok('跨节的课在第 2 节也找得到', function () {
  const c = periods.courseNow(courses, 'momo', periods.SCHEDULE_MOMO, at(9, 20));
  assert.ok(c, '第 2 节应该还在这门课里');
  eq(c.name, '高等数学');
});

ok('没课时返回 undefined', function () {
  eq(periods.courseNow(courses, 'momo', periods.SCHEDULE_MOMO, at(14, 30)), undefined);
});

ok('dayList 按节次排序并标状态', function () {
  const list = periods.dayList(courses, 'momo', periods.SCHEDULE_MOMO, at(8, 20), 0);
  eq(list.length, 1);
  eq(list[0].status, 'now');
  eq(list[0].timeText, '08:00-09:50');
});

ok('dayList 把上完的课标成 done', function () {
  const list = periods.dayList(courses, 'momo', periods.SCHEDULE_MOMO, at(13, 0), 0);
  eq(list[0].status, 'done');
});

// ======================================================================
console.log('\n【作息数据清洗】');
// ======================================================================

ok('脏数据退回默认作息', function () {
  eq(periods.normalize(null, 'momo').length, 11);
  eq(periods.normalize([], 'ta').length, 10);
  eq(periods.normalize([{ start: 100, end: 50 }], 'momo').length, 11) // end < start 视为脏;
});

ok('合法数据原样保留', function () {
  const raw = [{ start: 480, end: 530 }];
  deepEq(periods.normalize(raw, 'momo'), raw);
});

// ======================================================================
console.log('\n【日期】');
// ======================================================================

ok('daysTogether 开始当天算第 1 天', function () {
  eq(time.daysTogether('2026-11-16', new Date(2026, 10, 16)), 1);
  eq(time.daysTogether('2026-11-16', new Date(2026, 10, 17)), 2);
  eq(time.daysTogether('2025-11-16', new Date(2026, 10, 16)), 366);
});

ok('parseDate 不会被时区坑', function () {
  const d = time.parseDate('2026-11-16');
  eq(d.getDate(), 16);
  eq(d.getMonth(), 10);
});

ok('日期拒绝不存在的月日，闰年的 2 月 29 日有效', function () {
  eq(time.parseDate('2026-02-29'), undefined, '平年 2 月 29 日');
  eq(time.parseDate('2026-04-31'), undefined, '4 月 31 日');
  eq(time.formatDate(time.parseDate('2028-02-29')), '2028-02-29', '有效闰日');
});

ok('每年重复从原始日期起算，闰年恢复 2 月 29 日', function () {
  const future = { date: '2027-11-20', repeat: true, dir: 'forward' };
  const today = new Date(2026, 10, 20);
  eq(time.dayInfo(future, today).days, 365, '起始日之前不能提前重复');
  const leap = { date: '2020-02-29', repeat: true };
  eq(time.formatDate(time.nextOccurrence(leap, new Date(2027, 2, 2)).next), '2028-02-29', '下一个闰年');
});

ok('nextOccurrence 每年重复的滚到今年', function () {
  const occ = time.nextOccurrence({ date: '2020-11-20', repeat: true }, new Date(2026, 10, 16));
  eq(occ.days, 4);
});

ok('nextOccurrence 当年的日子已过就滚到明年', function () {
  const occ = time.nextOccurrence({ date: '2020-11-01', repeat: true }, new Date(2026, 10, 16));
  eq(occ.days, 350);
});

ok('humanDays 说人话', function () {
  eq(time.humanDays(0), '今天');
  eq(time.humanDays(1), '明天');
  eq(time.humanDays(2), '后天');
  eq(time.humanDays(5), '5 天后');
});

ok('weekdayIndex 周一为 0', function () {
  eq(time.weekdayIndex(new Date(2026, 10, 16)), 0); // 周一
  eq(time.weekdayIndex(new Date(2026, 10, 22)), 6); // 周日
});

ok('relativeDayText 说今天/昨天', function () {
  const now = new Date(2026, 10, 16);
  eq(time.relativeDayText('2026-11-16', now), '今天');
  eq(time.relativeDayText('2026-11-15', now), '昨天');
  eq(time.relativeDayText('2026-11-14', now), '前天');
  eq(time.relativeDayText('2026-11-01', now), '11月1日');
});

ok('monthDayText', function () {
  eq(time.monthDayText('2026-11-09'), '11月9日');
});

ok('fullDateText', function () {
  eq(time.fullDateText('2026-11-09'), '2026年11月9日');
});

// ======================================================================
console.log('\n【日子：纪念日 + 倒数日】');
// ======================================================================

var TODAY = new Date(2026, 10, 16); // 2026-11-16 周一

function info(item) {
  return time.dayInfo(item, TODAY);
}

/** 拼成 "还有4天" 这种，方便断言。 */
function brief(item) {
  const d = info(item);
  return d.dirText + d.mainText + d.unit;
}

ok('不重复·未来 → 还有', function () {
  eq(brief({ date: '2026-11-20', repeat: false }), '还有4天');
});

ok('不重复·过去 → 已经', function () {
  eq(brief({ date: '2026-11-01', repeat: false }), '已经15天');
});

ok('不重复·当天 → 就是今天，保留纪念日/倒数日归属', function () {
  eq(brief({ date: '2026-11-16' }), '就是今天');
  eq(info({ date: '2026-11-16', repeat: false, dir: 'backward' }).dir, 'backward');
  eq(info({ date: '2026-11-16', repeat: false, dir: 'forward' }).dir, 'forward');
  eq(info({ date: '2026-11-16', repeat: true, dir: 'backward' }).dir, 'backward');
});

ok('数字永远是正数（不说「-1 天」）', function () {
  eq(info({ date: '2026-11-15', repeat: false }).mainText, '1');
  eq(info({ date: '2026-11-15', repeat: false }).dir, 'backward');
});

ok('每年·倒数型 → 还有下一个', function () {
  eq(brief({ date: '1999-03-14', repeat: true, dir: 'forward' }), '还有118天');
});

ok('每年·纪念型 → 已经多少天', function () {
  const d = info({ date: '2025-11-09', repeat: true, dir: 'backward' });
  eq(d.dir, 'backward');
  eq(d.mainText, '372');
});

ok('每年·纪念型 副标题给下次还有多久', function () {
  const d = info({ date: '2025-11-09', repeat: true, dir: 'backward' });
  eq(d.subText, '下次还有 358 天');
});

ok('每年·倒数型 副标题给已经多少天', function () {
  const d = info({ date: '2025-11-09', repeat: true, dir: 'forward' });
  eq(d.dir, 'forward');
  eq(d.subText, '已经 372 天');
});

ok('生日起点超过十年时，不显示「已经一万天」', function () {
  const d = info({ date: '1999-03-14', repeat: true, dir: 'backward' });
  eq(d.dir, 'forward');
  eq(d.mainText, '118');
  eq(d.dirText, '还有');
  eq(d.subText, '');
});

ok('日期在未来时，「已经」自动退回「还有」', function () {
  const d = info({ date: '2027-03-14', repeat: true, dir: 'backward' });
  eq(d.dir, 'forward');
});

ok('每年·当天 → 就是今天', function () {
  const d = info({ date: '2020-11-16', repeat: true, dir: 'forward' });
  eq(d.isToday, true);
  eq(d.mainText, '今天');
  eq(d.dirText, '就是');
});

ok('repeat 的日子显示「11月9日」，不重复显示完整年份', function () {
  eq(info({ date: '2025-11-09', repeat: true }).dateText, '11月9日');
  eq(info({ date: '2025-11-09', repeat: false }).dateText, '2025年11月9日');
});

ok('日期非法返回 undefined，页面能跳过', function () {
  eq(info({ date: 'abc' }), undefined);
  eq(info({ date: '' }), undefined);
});

ok('周几算对', function () {
  eq(info({ date: '2026-11-16', repeat: false }).weekdayText, '周一');
  eq(info({ date: '2026-11-22', repeat: false }).weekdayText, '周日');
});


// ======================================================================
console.log('\n【数据层】');
// ======================================================================

// store 需要 wx，这里造一个最小替身来测 normalizeProfile
global.wx = {
  getStorageSync: function () {
    return null;
  },
  setStorageSync: function () {},
  cloud: null,
};

const store = require('../utils/store.js');

ok('normalizeProfile 补齐两个人作息', function () {
  const p = store.normalizeProfile(null);
  eq(p.scheduleMomo.length, 11);
  eq(p.scheduleTa.length, 10);
});

ok('normalizeProfile 清掉老的 periods 字段', function () {
  const p = store.normalizeProfile({ periods: [480, 535] });
  eq(p.periods, undefined);
  eq(p.scheduleMomo.length, 11);
});

ok('normalizeProfile 保留用户自定义作息', function () {
  const custom = [{ start: 500, end: 550 }];
  const p = store.normalizeProfile({ scheduleMomo: custom });
  eq(p.scheduleMomo.length, 1);
  eq(p.scheduleMomo[0].start, 500);
});

ok('normalizeProfile 在 B 视角下不把 A 的默认课表当成自己的蓝方课表', function () {
  const pB = store.normalizeProfile({ myRole: 'B', scheduleMomo: null, scheduleTa: null });
  eq(pB.scheduleMomo.length, 10, 'B 自己的课表默认按 B 的作息');
  eq(pB.scheduleTa.length, 11, 'B 看到的 Ta 课表默认按 A 的作息');
  eq(pB.momoTheme, 'oat', 'B 使用相同的默认皮肤');
  eq(pB.taTheme, 'rose', '默认皮肤使用玫瑰副色');
});

ok('主题皮肤迁移旧色，独立于性别，并提供整套纸面颜色', function () {
  const themeMod = require('../utils/theme.js');
  eq(themeMod.THEME_LIST.length, 5);
  eq(themeMod.defaultThemeForGender('male'), 'oat');
  eq(themeMod.defaultThemeForGender('female'), 'oat');
  const legacy = { blue: 'mist', teal: 'mist', pink: 'rose', berry: 'rose',
    mint: 'matcha', amber: 'caramel', peach: 'caramel', lavender: 'oat' };
  Object.keys(legacy).forEach(function (key) {
    eq(store.normalizeProfile({ momoTheme: key }).momoTheme, legacy[key]);
  });
  themeMod.THEME_LIST.forEach(function (skin) {
    const applied = themeMod.applyFromProfile({ momoTheme: skin.key, taTheme: 'mist' });
    eq(applied.myTint, skin.key);
    eq(applied.taTint, skin.taTint);
    assert.ok(applied.themeStyle.includes('--bg:' + skin.bg + ';'));
    assert.ok(applied.themeStyle.includes('--surface:' + skin.surface + ';'));
    assert.ok(applied.themeStyle.includes('--primary:' + skin.primary + ';'));
    assert.ok(applied.themeStyle.includes('--ta:' + skin.ta + ';'));
  });
});

ok('旧版云端数据兼容本机配色与皮肤，合法的云端值优先', function () {
  const themeMod = require('../utils/theme.js');
  const savedWx = global.wx;
  const storage = {};
  global.wx = {
    getStorageSync: function (key) { return storage[key]; },
    setStorageSync: function (key, value) { storage[key] = value; },
  };
  try {
    themeMod.writeLocalTheme('caramel');
    themeMod.writeLocalSkin('stickers');
    const oldProfile = store.normalizeProfile({ momoTheme: 'blue' });
    eq(oldProfile.momoTheme, 'caramel');
    eq(oldProfile.momoSkin, 'stickers');
    eq(themeMod.applyFromProfile(null).myTheme, 'caramel');
    const current = store.normalizeProfile({ momoTheme: 'matcha', momoSkin: 'village' });
    eq(current.momoTheme, 'matcha');
    eq(current.momoSkin, 'village');
  } finally {
    global.wx = savedWx;
  }
});

ok('五套皮肤分别兼容五种主题色，下线的皮肤回到猫狗贴纸册', function () {
  const themeMod = require('../utils/theme.js');
  const oldProfile = themeMod.applyFromProfile({ momoTheme: 'mist' });
  eq(oldProfile.myTheme, 'mist');
  eq(oldProfile.skinKey, 'stickers');
  eq(themeMod.resolveSkin('mist'), 'stickers');
  eq(themeMod.SKIN_LIST.map(function (skin) { return skin.key; }).join(','),
    'village,press,comic,fridge,stickers');
  ['journal', 'notebook', 'airmail'].forEach(function (key) {
    eq(themeMod.isValidSkin(key), false);
    const migrated = store.normalizeProfile({ momoSkin: key, momoTheme: 'rose' });
    eq(migrated.momoSkin, 'stickers');
    eq(migrated.momoTheme, 'rose');
  });
  themeMod.SKIN_LIST.forEach(function (skin) {
    themeMod.THEME_LIST.forEach(function (color) {
      const applied = themeMod.applyFromProfile({ momoTheme: color.key, momoSkin: skin.key });
      eq(applied.skinKey, skin.key);
      eq(applied.myTint, color.tint);
      eq(applied.themeStyle, themeMod.buildThemeStyle(color.key));
    });
  });
});

ok('旧云函数保留本机新皮肤，新云函数同步有效选择', function () {
  const themeMod = require('../utils/theme.js');
  const savedWx = global.wx;
  global.wx = { getStorageSync: function (key) { return key === 'withme_layout_v1' ? 'fridge' : ''; } };
  try {
    const legacy = store.normalizeProfile({ myRole: 'A', momoTheme: 'mist', momoSkin: 'airmail' });
    eq(legacy.momoSkin, 'fridge');
    eq(legacy.momoTheme, 'mist');
    const current = store.normalizeProfile({ myRole: 'A', momoTheme: 'mist', momoSkin: 'stickers', skinVersion: 2 });
    eq(current.momoSkin, 'stickers');
  } finally {
    global.wx = savedWx;
  }
});

// 改资料是用户最常做的事，必须能存进去再读回来
ok('改在一起的日子能存住并读回', async function () {
  let storage = {};
  const savedWx = global.wx;
  global.wx = {
    getStorageSync: function (k) {
      return storage[k] || null;
    },
    setStorageSync: function (k, v) {
      storage[k] = JSON.parse(JSON.stringify(v));
    },
    cloud: null,
  };

  // 重新加载一份干净的 store（它内部有模块级状态）
  delete require.cache[require.resolve('../utils/store.js')];
  const s2 = require('../utils/store.js');

  const p = await s2.loadProfile();
  p.startDate = '2024-05-20';
  p.momoName = '木木';
  await s2.saveProfile(p);

  const back = await s2.loadProfile();
  eq(back.startDate, '2024-05-20', '日期');
  eq(back.momoName, '木木', '昵称');
  // 存完之后两个人作息不能被弄丢
  eq(back.scheduleMomo.length, 11, '我的作息');
  eq(back.scheduleTa.length, 10, 'Ta 的作息');

  global.wx = savedWx;
  delete require.cache[require.resolve('../utils/store.js')];
});


// 云不可用时必须退回本地，否则页面每次保存都会失败
ok('云不可用时 ensureMode 返回 false', async function () {
  const savedWx = global.wx;
  let storage = {};
  global.wx = {
    getStorageSync: function (k) {
      return storage[k] === undefined ? '' : storage[k];
    },
    setStorageSync: function (k, v) {
      storage[k] = JSON.parse(JSON.stringify(v));
    },
    cloud: {
      init: function () {},
      database: function () {
        return {
          collection: function () {
            return {
              doc: function () {
                return {
                  get: async function () {
                    throw { errMsg: 'cloud init error: env not found' };
                  },
                };
              },
            };
          },
        };
      },
    },
  };
  delete require.cache[require.resolve('../utils/store.js')];
  const s3 = require('../utils/store.js');
  s3.initCloud();
  eq(await s3.ensureMode(), false, '云不可用');

  // 而且数据要能存住
  const p = await s3.loadProfile();
  p.startDate = '2024-05-20';
  await s3.saveProfile(p);
  const back = await s3.loadProfile();
  eq(back.startDate, '2024-05-20', '退回本地后仍能保存');

  global.wx = savedWx;
  delete require.cache[require.resolve('../utils/store.js')];
});

ok('云正常时 ensureMode 返回 true（文档不存在也算通）', async function () {
  const savedWx = global.wx;
  let storage = {};
  global.wx = {
    getStorageSync: function (k) {
      return storage[k] === undefined ? '' : storage[k];
    },
    setStorageSync: function (k, v) {
      storage[k] = JSON.parse(JSON.stringify(v));
    },
    cloud: {
      init: function () {},
      database: function () {
        return {
          collection: function () {
            return {
              doc: function () {
                return {
                  get: async function () {
                    throw { errMsg: 'collection.get:fail cannot find document' };
                  },
                  update: async function () {
                    return { stats: { updated: 1 } };
                  },
                };
              },
            };
          },
        };
      },
    },
  };
  delete require.cache[require.resolve('../utils/store.js')];
  const s4 = require('../utils/store.js');
  s4.initCloud();
  eq(await s4.ensureMode(), true, '云可用');
  await assert.rejects(s4.saveProfile({ momoBio: '模拟资料' }, true), /需要连接配对服务/);
  await assert.rejects(s4.addItem('timeline', { text: '模拟正文' }), /需要连接配对服务/);
  await assert.rejects(s4.fetchAll('timeline'), /需要连接配对服务/);

  global.wx = savedWx;
  delete require.cache[require.resolve('../utils/store.js')];
});


// ======================================================================
console.log('\n【状态：24 小时过期 + 历史】');
// ======================================================================

const statusMod = require('../utils/status.js');

ok('新建状态的过期时间是 24 小时后', function () {
  const st = statusMod.makeStatus({ kind: 'study' });
  eq(st.expireAt - st.at, 24 * 3600 * 1000);
});

ok('新状态存活', function () {
  const st = statusMod.makeStatus({ kind: 'study' });
  eq(statusMod.isAlive(st), true);
});

ok('过了 23 小时还活着', function () {
  const st = statusMod.makeStatus({ kind: 'study' });
  eq(statusMod.isAlive(st, st.at + 23 * 3600 * 1000), true);
});

ok('过了 25 小时就消失了', function () {
  const st = statusMod.makeStatus({ kind: 'study' });
  eq(statusMod.isAlive(st, st.at + 25 * 3600 * 1000), false);
});

ok('老数据（没有 expireAt）也按 24 小时算', function () {
  const old = { kind: 'study', text: '学习', at: Date.now() - 30 * 3600 * 1000 };
  eq(statusMod.isAlive(old), false);
});

ok('idle 不算有效状态', function () {
  eq(statusMod.isAlive({ kind: 'idle', at: Date.now() }), false);
  eq(statusMod.isAlive(null), false);
});

ok('剩余时间的说法', function () {
  const st = statusMod.makeStatus({ kind: 'study' });
  eq(statusMod.remainingText(st).indexOf('还剩') === 0, true);
});

ok('听歌这类能带自定义内容', function () {
  const st = statusMod.makeStatus({ kind: 'music', text: '晴天' });
  eq(st.text, '晴天');
});

ok('没填自定义内容就用状态名', function () {
  const st = statusMod.makeStatus({ kind: 'study' });
  eq(st.text, '学习');
});

ok('历史会追加，最新的在最后', function () {
  let h = [];
  h = statusMod.pushHistory(h, { who: 'momo', kind: 'study', text: '学习', icon: 'book' });
  h = statusMod.pushHistory(h, { who: 'ta', kind: 'eat', text: '吃饭', icon: 'soup' });
  eq(h.length, 2);
  eq(h[1].text, '吃饭');
});

ok('历史超过上限时丢掉最老的', function () {
  let h = [];
  for (let i = 0; i < 70; i += 1) {
    h = statusMod.pushHistory(h, { who: 'momo', kind: 'study', text: 'n' + i });
  }
  eq(h.length, statusMod.HISTORY_MAX);
  eq(h[h.length - 1].text, 'n69', '最新那条还在');
  eq(h[0].text, 'n10', '最老的被挤掉了');
});

ok('自动状态：默认关闭且不产生假状态', function () {
  const cfg = statusMod.defaultAutoConfig();
  eq(cfg.classEnabled, false);
  eq(cfg.rules.length, 0);
  const res = statusMod.resolveAutoStatus(cfg, [], 'momo', periods.defaultSchedule('momo'), new Date(2026, 3, 13, 10, 5));
  eq(res, null);
});

ok('自动状态：同日区间与跨午夜区间匹配', function () {
  eq(statusMod.inTimeRange(12 * 60 + 30, '12:00', '14:00'), true);
  eq(statusMod.inTimeRange(14 * 60, '12:00', '14:00'), false, '结束时刻半开区间不包含');
  eq(statusMod.inTimeRange(23 * 60 + 30, '23:00', '07:30'), true, '跨午夜夜间命中');
  eq(statusMod.inTimeRange(6 * 60 + 45, '23:00', '07:30'), true, '跨午夜凌晨命中');
  eq(statusMod.inTimeRange(8 * 60, '23:00', '07:30'), false, '跨午夜白天不命中');
});

ok('自动状态：自定义时段规则匹配与关闭过滤', function () {
  const cfg = {
    classEnabled: false,
    rules: [
      { id: 'r1', start: '23:00', end: '07:30', kind: 'sleep', note: '晚安', enabled: true },
      { id: 'r2', start: '09:00', end: '11:00', kind: 'work', enabled: false },
    ],
  };
  const night = statusMod.resolveAutoStatus(cfg, [], 'momo', periods.defaultSchedule('momo'), new Date(2026, 3, 13, 23, 15));
  eq(night.kind, 'sleep');
  eq(night.note, '晚安');
  const offRule = statusMod.resolveAutoStatus(cfg, [], 'momo', periods.defaultSchedule('momo'), new Date(2026, 3, 13, 9, 30));
  eq(offRule, null, '关闭的规则不应生效');
});

ok('自动状态：上课时段开关按课表匹配', function () {
  // 2026-04-13 是周一 (day=0)，10:15 处于 momo 第 3 节 (10:10-11:00)
  const monMorning = new Date(2026, 3, 13, 10, 15);
  const courses = [{ who: 'momo', day: 0, start: 3, end: 4, name: '高数', room: 'A201' }];
  const sched = periods.defaultSchedule('momo');
  eq(statusMod.resolveAutoStatus({ classEnabled: false, rules: [] }, courses, 'momo', sched, monMorning), null);
  const active = statusMod.resolveAutoStatus({ classEnabled: true, rules: [] }, courses, 'momo', sched, monMorning);
  eq(active.kind, 'class');
  eq(active.text, '高数');
  eq(active.note, 'A201');
});

ok('resolvePersonStatus 综合手动与自动状态', function () {
  const monMorning = new Date(2026, 3, 13, 10, 15);
  const sched = periods.defaultSchedule('momo');
  const courses = [{ who: 'momo', day: 0, start: 3, end: 4, name: '高数', room: 'A201' }];
  const manual = statusMod.makeStatus({ kind: 'eat', note: '食堂' });
  const rManual = statusMod.resolvePersonStatus(
    { statusMomo: manual, scheduleMomo: sched, statusAutoMomo: { classEnabled: true, rules: [] } },
    courses,
    'momo',
    monMorning
  );
  eq(rManual.hasStatus, true);
  eq(rManual.isManual, true);
  eq(rManual.text, '吃饭');
  eq(rManual.note, '食堂');

  const rAuto = statusMod.resolvePersonStatus(
    { statusMomo: { kind: 'idle', text: '', at: 0 }, scheduleMomo: sched, statusAutoMomo: { classEnabled: true, rules: [] } },
    courses,
    'momo',
    monMorning
  );
  eq(rAuto.hasStatus, true);
  eq(rAuto.isManual, false);
  eq(rAuto.text, '高数');
  eq(rAuto.autoTag, '课表');
});

ok('自定义状态支持自选 icon、名称与自动规则', function () {
  assert.ok(statusMod.STATUS_ICONS.indexOf('coffee') >= 0);
  assert.strictEqual(statusMod.isValidIcon('coffee'), true);
  assert.strictEqual(statusMod.isValidIcon('not-an-icon'), false);

  const prof = {};
  const applied = statusMod.applyManualStatus(prof, 'momo', { kind: 'custom', text: '去图书馆', icon: 'book' }, '三楼靠窗');
  eq(applied.next.kind, 'custom');
  eq(applied.next.text, '去图书馆');
  eq(applied.next.icon, 'book');
  eq(applied.next.note, '三楼靠窗');

  const resolved = statusMod.resolveManualStatus(prof.statusMomo);
  eq(resolved.isIdle, false);
  eq(resolved.kind, 'custom');
  eq(resolved.text, '去图书馆');
  eq(resolved.icon, 'book');
  eq(resolved.note, '三楼靠窗');

  const autoCfg = statusMod.normalizeAutoConfig({
    classEnabled: false,
    rules: [{ start: '09:00', end: '11:30', kind: 'custom', icon: 'coffee', text: '早咖', note: '美式' }],
  });
  eq(autoCfg.rules.length, 1);
  eq(autoCfg.rules[0].kind, 'custom');
  eq(autoCfg.rules[0].icon, 'coffee');
  eq(autoCfg.rules[0].text, '早咖');

  const autoRes = statusMod.resolvePersonStatus(
    { statusMomo: { kind: 'idle', text: '', at: 0 }, statusAutoMomo: autoCfg },
    [],
    'momo',
    new Date(2026, 3, 13, 10, 0)
  );
  eq(autoRes.hasStatus, true);
  eq(autoRes.icon, 'coffee');
  eq(autoRes.text, '早咖');
  eq(autoRes.note, '美式');
});

ok('状态背景图片：随状态保存并在记录中留存，过期/自动/清除后当前状态不带背景图', function () {
  const bg = 'cloud://env/couples/c1/status/bg1.jpg';
  const prof = { statusAutoMomo: { classEnabled: false, rules: [{ start: '00:00', end: '23:59', kind: 'sleep', enabled: true }] } };
  const applied = statusMod.applyManualStatus(prof, 'momo', { kind: 'happy' }, '开心', ' ' + bg + ' ');
  eq(applied.next.bgImage, bg);
  eq(prof.statusMomo.bgImage, bg);
  eq(prof.statusHistory.length, 1);
  eq(prof.statusHistory[0].bgImage, bg);

  const alive = statusMod.resolveManualStatus(prof.statusMomo, prof.statusMomo.at + 3600 * 1000);
  eq(alive.bgImage, bg);

  const expired = statusMod.resolveManualStatus(prof.statusMomo, prof.statusMomo.at + 25 * 3600 * 1000);
  eq(expired.isIdle, true);
  eq(expired.bgImage, '');

  const personAlive = statusMod.resolvePersonStatus(prof, [], 'momo', new Date(prof.statusMomo.at + 3600 * 1000));
  eq(personAlive.bgImage, bg);

  const personExpiredAuto = statusMod.resolvePersonStatus(prof, [], 'momo', new Date(prof.statusMomo.at + 25 * 3600 * 1000));
  eq(personExpiredAuto.hasStatus, true);
  eq(personExpiredAuto.isManual, false);
  eq(personExpiredAuto.bgImage, '');

  statusMod.clearManualStatus(prof, 'momo');
  eq(prof.statusMomo.bgImage, undefined);
  eq(prof.statusHistory[0].bgImage, bg, '清除当前状态不影响历史记录里的背景图');
});

ok('PICKER_GROUPS 排除 idle，recentStatuses 按人过滤并去重倒序', function () {
  const hasIdleInPicker = statusMod.PICKER_GROUPS.some(function (g) {
    return g.items.some(function (it) { return it.kind === 'idle'; });
  });
  eq(hasIdleInPicker, false);
  eq(statusMod.findStatus('idle').kind, 'idle');

  const history = [
    { who: 'momo', kind: 'idle', text: '空闲', icon: 'sun', at: 100 },
    { who: 'momo', kind: 'study', text: '学习', icon: 'book', at: 200 },
    { who: 'ta', kind: 'coffee', text: '喝点东西', icon: 'coffee', at: 300 },
    { who: 'momo', kind: 'custom', text: ' ', icon: 'sparkles', at: 350 },
    { who: 'momo', kind: 'music', text: '听歌', icon: 'music', at: 400 },
    { who: 'momo', kind: 'study', text: '学习', icon: 'book', at: 500 },
    { who: 'momo', kind: 'custom', text: '自习室', icon: 'bad-icon', at: 500 },
  ];
  const momoRecents = statusMod.recentStatuses(history, 2, 'momo');
  eq(momoRecents.length, 2);
  eq(momoRecents[0].text, '自习室', '同时间戳靠后的在最前');
  eq(momoRecents[0].icon, 'sun', '非法图标回退默认');
  eq(momoRecents[1].text, '学习', '重复项保留最新一条');
  const taRecents = statusMod.recentStatuses(history, 6, 'ta');
  eq(taRecents.length, 1);
  eq(taRecents[0].kind, 'coffee');
});


// ======================================================================
console.log('\n【波纹：跟手定位】');
// ======================================================================

const ripple = require('../utils/ripple.js');

ok('波纹从触点位置扩散（不是元素中心）', function () {
  const r = ripple.makeRipple({ touches: [{ offsetX: 60, offsetY: 20 }] }, 200);
  assert.ok(r, '应该生成波纹');
  // 圆心在 (60,20)，直径 200 => left = 60-100 = -40
  eq(r.style.indexOf('left:-40rpx'), 0, '水平位置跟手：' + r.style);
  assert.ok(r.style.indexOf('top:-80rpx') >= 0, '垂直位置跟手：' + r.style);
});

ok('不同触点位置产生不同波纹', function () {
  const a = ripple.makeRipple({ touches: [{ offsetX: 10, offsetY: 10 }] }, 100);
  const b = ripple.makeRipple({ touches: [{ offsetX: 80, offsetY: 60 }] }, 100);
  assert.notStrictEqual(a.style, b.style, '两次点的位置不同，波纹位置也该不同');
});

ok('每次波纹有唯一 key（连点也能重新播放）', function () {
  const a = ripple.makeRipple({ touches: [{ offsetX: 1, offsetY: 1 }] }, 100);
  const b = ripple.makeRipple({ touches: [{ offsetX: 1, offsetY: 1 }] }, 100);
  assert.notStrictEqual(a.key, b.key, 'key 必须不同，否则动画不会重播');
});

ok('没有触摸信息时返回 null，不崩', function () {
  eq(ripple.makeRipple({}), null);
  eq(ripple.makeRipple(null), null);
});

ok('波纹数量有上限，连点不会堆一堆', function () {
  let list = [];
  for (let i = 0; i < 10; i += 1) {
    list = ripple.pushRipple(list, ripple.makeRipple({ touches: [{ offsetX: i, offsetY: i }] }, 100));
  }
  eq(list.length, ripple.MAX_RIPPLES);
});

// ======================================================================
console.log('\n【课程配色：自动分配与手动覆盖】');
// ======================================================================

const courseColors = require('../utils/course-colors.js');

ok('课程配色表包含 8 种高辨识度颜色', function () {
  eq(courseColors.COURSE_COLORS.length, 8);
});

ok('同名课程自动同色，不同课程尽量错开不撞色', function () {
  const list = [
    { name: '高等数学' },
    { name: '大学物理' },
    { name: '程序设计' },
    { name: '英语' },
    { name: '体育' },
    { name: '高等数学' },
    { name: '数据库' },
  ];
  const map = courseColors.buildColorMap(list);
  const c1 = courseColors.resolveCourseColor({ name: '高等数学' }, map);
  const c2 = courseColors.resolveCourseColor({ name: '高等数学' }, map);
  eq(c1.key, c2.key, '同名课程颜色一致');

  const uniqueKeys = {};
  ['高等数学', '大学物理', '程序设计', '英语', '体育', '数据库'].forEach(function (n) {
    uniqueKeys[courseColors.resolveCourseColor({ name: n }, map).key] = true;
  });
  eq(Object.keys(uniqueKeys).length, 6, '6 门不同课程分到 6 种不同颜色');
});

ok('手动指定颜色优先于自动分配', function () {
  const map = courseColors.buildColorMap([{ name: '高等数学', color: 'amber' }, { name: '英语' }]);
  eq(courseColors.resolveCourseColor({ name: '高等数学', color: 'amber' }, map).key, 'amber');
  const amber = courseColors.getColor('amber');
  const style = courseColors.blockStyleOf(amber, true);
  assert.ok(style.includes('background: ' + amber.bg + ';'));
  assert.ok(style.includes('border-color: ' + amber.solid + ';'));
});

// ======================================================================
console.log('\n【信纸模板、云端字体与海报测算】');
// ======================================================================

const stationery = require('../utils/stationery.js');
const fontsMod = require('../utils/fonts.js');
const posterCanvas = require('../utils/poster-canvas.js');

ok('24 套信纸模板与 14 款可爱/手写为主的字体齐全且包含默认回退', function () {
  assert.deepStrictEqual(
    stationery.TEMPLATES.map(function (t) { return t.id; }),
    [
      'envelope', 'calendar', 'lined', 'notebook', 'autumn', 'postcard',
      'grid', 'ticket', 'polaroid', 'botanical', 'night', 'scrapbook',
      'cloudnote', 'pinknote', 'clipnote', 'indexnote', 'tapenote', 'listnote',
      'pinkcollage', 'bluenote', 'lilacvellum', 'envpage', 'pocketlist', 'photojournal',
    ]
  );
  assert.deepStrictEqual(
    fontsMod.FONT_LIST.map(function (f) { return f.id; }),
    [
      'default',
      'cute', 'handwrite', 'xiaolai', 'kuaile', 'marker', 'ballpoint', 'serif',
      'en-cute', 'en-doodle', 'en-bubble', 'en-cream', 'en-hand', 'en-script',
    ]
  );
  eq(stationery.resolveTemplateId('unknown'), 'lined');
  eq(stationery.resolveTemplateId('openjournal'), 'lined');
  eq(stationery.resolveTemplateId(''), 'lined');
  eq(stationery.resolveAlign('center'), 'center');
  eq(stationery.resolveAlign('other'), 'left');
});

ok('formatLetterDate 正确拆解日期、星期、四季与在一起天数', function () {
  const d = stationery.formatLetterDate('2026-10-29', '2025-11-09');
  eq(d.envelopeDate, 'Oct.29/2026');
  eq(d.monthEnUpper, 'OCT');
  eq(d.weekdayEnUpper, 'THU');
  eq(d.slashDate, '2026/10/29');
  eq(d.dotDate, '2026.1029');
  eq(d.cnMonthDay, '10月29日');
  eq(d.seasonEn, 'AUTUMN');
  eq(d.seasonCn, '秋');
  eq(d.ticketDays.length, 5);
  eq(d.ticketDays[2].text, 'THU');
  eq(d.ticketDays[2].active, true);
  eq(d.daysTogether, 355);

  eq(stationery.formatLetterDate('2026-01-15').seasonEn, 'WINTER');
  eq(stationery.formatLetterDate('2026-04-15').seasonEn, 'SPRING');
  eq(stationery.formatLetterDate('2026-07-15').seasonEn, 'SUMMER');
  eq(stationery.formatLetterDate('2025-11-08', '2025-11-09').daysTogether, 0);
});

ok('buildLetterViewModel 兼容历史无信纸字段的记录', function () {
  const vm = stationery.buildLetterViewModel({ date: '2026-10-29', text: '旧日记' }, { startDate: '2026-10-01' });
  eq(vm.templateId, 'lined');
  eq(vm.fontId, 'cute');
  eq(vm.align, 'left');
  eq(vm.letterDate.daysTogether, 29);
});

ok('fonts 未配置云端地址时优雅退回系统字体，配置后通过 cloud:// 加载并缓存', async function () {
  fontsMod.resetFontCache();
  const orig = {
    handwrite: { fileID: fontsMod.getFont('handwrite').fileID, url: fontsMod.getFont('handwrite').url },
    cute: { fileID: fontsMod.getFont('cute').fileID, url: fontsMod.getFont('cute').url },
    serif: { fileID: fontsMod.getFont('serif').fileID, url: fontsMod.getFont('serif').url },
  };
  assert.ok(orig.handwrite.fileID.indexOf('cloud://') === 0 && orig.cute.fileID.indexOf('cloud://') === 0 && orig.serif.fileID.indexOf('cloud://') === 0);

  fontsMod.configureFontSources({ handwrite: { fileID: '', url: '' } });
  const r0 = await fontsMod.ensureFontLoaded('handwrite');
  eq(r0.status, 'fallback');

  const savedWx = global.wx;
  let loadCalls = 0;
  let tempCalls = 0;
  let capturedScopes = null;
  global.wx = {
    cloud: {
      getTempFileURL: async function () {
        tempCalls += 1;
        return { fileList: [{ tempFileURL: 'https://cdn.example.com/hw.woff2' }] };
      },
    },
    loadFontFace: function (opts) {
      loadCalls += 1;
      capturedScopes = opts.scopes;
      opts.success();
    },
  };
  fontsMod.configureFontSources({ handwrite: { fileID: 'cloud://env/fonts/hw.woff2', url: '' } });
  const r1 = await fontsMod.ensureFontLoaded('handwrite');
  const r2 = await fontsMod.ensureFontLoaded('handwrite');
  eq(r1.status, 'loaded');
  eq(r2.status, 'loaded');
  eq(tempCalls, 1);
  eq(loadCalls, 1);
  assert.deepStrictEqual(capturedScopes, ['webview', 'native']);
  assert.ok(fontsMod.getFontFamilyCss('handwrite').indexOf('"WithMeHandwrite"') === 0);

  // 客户端直连无权限时自动降级走 coupleSync 云函数签名换链
  let cfCalls = 0;
  fontsMod.configureFontSources({ serif: { fileID: 'cloud://env/fonts/serif.woff2', url: '' } });
  global.wx.cloud = {
    getTempFileURL: async function () { return { fileList: [{ tempFileURL: '', status: -503002 }] }; },
    callFunction: async function (opts) {
      cfCalls += 1;
      eq(opts.name, 'coupleSync');
      eq(opts.data.action, 'getFontUrls');
      return { result: { ok: true, fileList: [{ tempFileURL: 'https://cdn.example.com/serif.woff2' }] } };
    },
  };
  global.wx.loadFontFace = function (opts) { opts.success(); };
  const rCf = await fontsMod.ensureFontLoaded('serif');
  eq(rCf.status, 'loaded');
  eq(cfCalls, 1);

  // 加载失败时回退不抛错
  fontsMod.configureFontSources({ cute: { fileID: '', url: 'https://bad.example.com/cute.woff2' } });
  global.wx.loadFontFace = function (opts) { opts.fail({ errMsg: 'network error' }); };
  const rBad = await fontsMod.ensureFontLoaded('cute');
  eq(rBad.status, 'failed');
  assert.strictEqual(fontsMod.getFontFamilyCss('cute').indexOf('"WithMeCute"'), -1);

  fontsMod.configureFontSources(orig);
  fontsMod.resetFontCache();
  global.wx = savedWx;
});

ok('poster-canvas 折行与长图高度测算正确', function () {
  const measure = function (s) { return s.length * 10; };
  assert.deepStrictEqual(posterCanvas.wrapTextLines(measure, '', 100), []);
  const lines = posterCanvas.wrapTextLines(measure, '你好世界\n\nSupercalifragilisticexpialidocious', 80);
  eq(lines[0], '你好世界');
  eq(lines[1], '');
  assert.ok(lines.slice(2).every(function (ln) { return measure(ln) <= 80; }), '长单词拆断后每行不超宽');

  stationery.TEMPLATES.forEach(function (t) {
    const hShort = posterCanvas.measurePosterHeight({ templateId: t.id, text: '短句' });
    assert.ok(hShort >= posterCanvas.MIN_HEIGHT, t.id + ' 最小高度 >= 520');
  });
  const longText = Array(45).fill('这是一段足够长用来自动撑高长图的文字。').join('');
  const hLong = posterCanvas.measurePosterHeight({ templateId: 'lined', title: '标题', text: longText });
  const hWithPhoto = posterCanvas.measurePosterHeight({ templateId: 'lined', title: '标题', text: longText, photoUrl: 'a.jpg', photoHeight: 200 });
  assert.ok(hLong > 800, '长文高度动态扩展');
  assert.ok(hWithPhoto > hLong, '含配图时高度更大');

  const dualNotes = [
    { name: '木木', text: '傍晚吹着海风散步，浪拍在脚踝上。', fontId: 'handwrite', whoClass: 'momo' },
    { name: '小弦', text: '', fontId: 'serif', whoClass: 'ta' },
  ];
  const hPlaceOnly = posterCanvas.measurePosterHeight({ templateId: 'lined', place: '海南 · 万宁', dualNotes: [], measureFn: measure });
  const hOneNote = posterCanvas.measurePosterHeight({ templateId: 'lined', place: '海南 · 万宁', dualNotes: dualNotes, measureFn: measure });
  const hBothNotes = posterCanvas.measurePosterHeight({
    templateId: 'lined',
    place: '海南 · 万宁',
    dualNotes: [
      dualNotes[0],
      { name: '小弦', text: Array(35).fill('拾到一枚小贝壳放进口袋。').join(''), fontId: 'serif', whoClass: 'ta' },
    ],
    measureFn: measure,
  });
  assert.ok(hPlaceOnly >= posterCanvas.MIN_HEIGHT, '足迹无正文时满足最小海报高度');
  assert.ok(hOneNote >= hPlaceOnly, '足迹单人留言自动忽略空段');
  assert.ok(hBothNotes > hOneNote && hBothNotes > 700, '足迹双人长留言按各自区块动态增高');

  const customJournal = {
    version: 2,
    paperId: 'sage',
    textOffset: 0,
    head: { size: 20, paperId: 'clear' },
    tail: { size: 12, paperId: 'same' },
    left: { size: 0, paperId: 'same' },
    right: { size: 0, paperId: 'same' },
    layers: [{ key: 'k1', stickerId: 'flower-kitten', x: 50, y: 20, size: 26, rotation: 0 }],
  };
  const hCustomDual = posterCanvas.measurePosterHeight({
    templateId: 'custom',
    place: '南京 · 颐和路',
    dualNotes: [dualNotes[0], { name: '小弦', text: Array(20).fill('梧桐树影落在墙面上。').join(''), fontId: 'serif', whoClass: 'ta' }],
    journal: customJournal,
    measureFn: measure,
  });
  assert.ok(hCustomDual > hOneNote, '自定义手帐底板 + 双人文字正确动态计算高度');
});

// ======================================================================
console.log('\n【动效工具】');
// ======================================================================

const motion = require('../utils/motion.js');

ok('computeHeroTransform 计算等比缩放与圆角裁剪', function () {
  const hero = motion.computeHeroTransform({ left: 16, top: 120, width: 170, height: 220 }, 375, 812, 14);
  eq(hero.valid, true);
  assert.ok(hero.scale > 0.45 && hero.scale < 0.46, 'scale 约等于 170/375');
  eq(hero.tx, 16);
  eq(hero.ty, 120);
  assert.ok(hero.bottomClip > 300, 'bottomClip 裁掉下方多余高度');
  assert.ok(hero.transform.indexOf('translate3d(16px,120px,0)') === 0);
  assert.ok(hero.clipPath.indexOf('inset(0px 0px ') === 0 && hero.clipPath.indexOf(' round ') > 0);
  assert.ok(hero.style.indexOf('transform:') === 0 && hero.style.indexOf(';clip-path:') > 0);

  const narrow = motion.computeHeroTransform({ left: 0, top: 0, width: 20, height: 100 }, 400, 800);
  eq(narrow.scale, 0.22, '超窄卡片 scale 钳制到 0.22');

  const invalid = motion.computeHeroTransform(null, 375, 812);
  eq(invalid.valid, false);
  eq(invalid.style, '');

  const zero = motion.computeHeroTransform({ left: 0, top: 0, width: 0, height: 100 }, 375, 812);
  eq(zero.valid, false);
});

ok('openSheet 与 closeSheet 时序正确且防止快速重开竞态', async function () {
  const inst = {
    data: { editing: false, editingMounted: false, editingVisible: false, title: '' },
    setData: function (patch) {
      Object.assign(this.data, patch);
    },
  };

  motion.openSheet(inst, 'editing', { title: '纪念日' });
  eq(inst.data.editing, true);
  eq(inst.data.editingMounted, true);
  eq(inst.data.editingVisible, false);
  eq(inst.data.title, '纪念日');

  await new Promise(function (resolve) { setTimeout(resolve, 40); });
  eq(inst.data.editingVisible, true);

  motion.closeSheet(inst, 'editing', null, 60);
  eq(inst.data.editing, false);
  eq(inst.data.editingVisible, false);
  eq(inst.data.editingMounted, true);

  // 关闭尚未完成时立即重开，应取消卸载定时器
  await new Promise(function (resolve) { setTimeout(resolve, 25); });
  motion.openSheet(inst, 'editing', { title: '重开' });
  eq(inst.data.editing, true);
  eq(inst.data.editingMounted, true);

  await new Promise(function (resolve) { setTimeout(resolve, 75); });
  eq(inst.data.editingMounted, true);
  eq(inst.data.editingVisible, true);
  eq(inst.data.title, '重开');

  // 完整关闭并清理
  motion.closeSheet(inst, 'editing', null, 40);
  await new Promise(function (resolve) { setTimeout(resolve, 60); });
  eq(inst.data.editingMounted, false);
  eq(inst.data.editingVisible, false);

  // clearTimers 后不会继续执行回调
  motion.openSheet(inst, 'editing');
  motion.clearTimers(inst);
  await new Promise(function (resolve) { setTimeout(resolve, 40); });
  eq(inst.data.editingVisible, false);
});

// ======================================================================
console.log('\n【课表导入】');
// ======================================================================

const scheduleImport = require('../utils/schedule-import.js');

ok('extractJsonPayload 支持纯 JSON、代码围栏与包裹文本', function () {
  deepEq(scheduleImport.extractJsonPayload('{"courses":[{"name":"高数"}]}'), { courses: [{ name: '高数' }] });
  deepEq(
    scheduleImport.extractJsonPayload('识别结果如下：\n```json\n{"courses":[{"name":"线代","day":1,"start":3,"end":4}]}\n```\n完成'),
    { courses: [{ name: '线代', day: 1, start: 3, end: 4 }] }
  );
  deepEq(scheduleImport.extractJsonPayload('前文说明 [{"name":"英语"}] 后文说明'), [{ name: '英语' }]);
  deepEq(scheduleImport.extractJsonPayload({ courses: [] }), { courses: [] });
  eq(scheduleImport.extractJsonPayload('没有json'), null);
});

ok('parseDayIndex 正确解析数字与中英文星期', function () {
  eq(scheduleImport.parseDayIndex(0), 0);
  eq(scheduleImport.parseDayIndex(6), 6);
  eq(scheduleImport.parseDayIndex(7), -1);
  eq(scheduleImport.parseDayIndex(-1), -1);
  eq(scheduleImport.parseDayIndex('周一'), 0);
  eq(scheduleImport.parseDayIndex('星期三'), 2);
  eq(scheduleImport.parseDayIndex('天'), 6);
  eq(scheduleImport.parseDayIndex('星期日'), 6);
  eq(scheduleImport.parseDayIndex('Thu'), 3);
  eq(scheduleImport.parseDayIndex('Sunday'), 6);
  eq(scheduleImport.parseDayIndex('未知'), -1);
});

ok('normalizeParsedResult 完成去重、排序、截断与清理 @ 前缀', function () {
  const longName = '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸超长后缀';
  const res = scheduleImport.normalizeParsedResult({
    courses: [
      { name: '数据结构', room: '@计科楼 301', day: '周三', start: 3, end: 4, note: '1-16周' },
      { name: '数据结构', room: '＠计科楼 301', day: 2, start: 3, end: 4, weeks: '1-16周' },
      { name: longName, room: '  ＠A101  ', day: 0, start: 1, end: 0 },
      { name: '', day: 0, start: 1, end: 2 },
      { name: '越界星期', day: 9, start: 1, end: 2 },
    ],
  });
  eq(res.courses.length, 2, '重复和无效项被清理');
  eq(res.maxPeriod, 4);
  eq(res.courses[0].day, 0);
  eq(res.courses[0].name.length, 20);
  eq(res.courses[0].room, 'A101');
  eq(res.courses[0].end, 1, '无效 end 回退为 start');
  eq(res.courses[0].uid, 'imp_0');
  eq(res.courses[0].checked, true);
  eq(res.courses[1].day, 2);
  eq(res.courses[1].room, '计科楼 301');
  eq(res.courses[1].weeksText, '1-16周');
  eq(res.courses[1].weeks.length, 16);
  eq(res.courses[1].note, '');
});

ok('annotateDrafts 正确标注超节、批次内冲突、追加冲突并忽略未勾选项', function () {
  const existing = [
    { _id: 'e1', who: 'momo', name: '物理', day: 0, start: 1, end: 2 },
    { _id: 'e2', who: 'ta', name: '对方课', day: 1, start: 1, end: 2 },
  ];
  const drafts = [
    { uid: 'a', name: '高数', room: 'A1', day: 0, start: 1, end: 2, checked: true },
    { uid: 'b', name: '英语', room: 'B1', day: 2, start: 3, end: 4, checked: true },
    { uid: 'c', name: '体育', room: '操场', day: 2, start: 4, end: 5, checked: true },
    { uid: 'd', name: '夜课', room: '', day: 3, start: 11, end: 12, checked: true },
    { uid: 'e', name: '未勾选冲突', room: '', day: 0, start: 1, end: 2, checked: false },
  ];

  const replaceState = scheduleImport.annotateDrafts(drafts, existing, 'replace', 11);
  eq(replaceState.selectedCount, 4);
  eq(replaceState.issueCount, 3);
  eq(replaceState.canImport, false);
  eq(replaceState.items[0].errorText, '', 'replace 不与现有 momo 课程冲突');
  eq(replaceState.items[1].errorText, '时段冲突');
  eq(replaceState.items[2].errorText, '时段冲突');
  eq(replaceState.items[3].errorText, '超出 11 节');
  eq(replaceState.items[4].errorText, '', '未勾选项不报错');

  const appendState = scheduleImport.annotateDrafts([drafts[0]], existing, 'append', 11);
  eq(appendState.issueCount, 1);
  eq(appendState.items[0].errorText, '与现有冲突');

  const cleanDrafts = [
    { uid: 'ok1', name: '算法', room: 'C202', day: 1, start: 1, end: 2, checked: true },
    { uid: 'skip', name: '忽略', room: '', day: 1, start: 1, end: 2, checked: false },
  ];
  const okState = scheduleImport.annotateDrafts(cleanDrafts, existing, 'append', 11);
  eq(okState.canImport, true, '只与 ta 同槽不冲突，且忽略未勾选项');
  deepEq(scheduleImport.toCoursePayloads(okState.items), [
    { who: 'momo', name: '算法', room: 'C202', day: 1, start: 1, end: 2, weeks: [], color: '' },
  ]);
});

ok('schedule-import 支持同节次不同周次并存并拦截交叉周次冲突', function () {
  const parsed = scheduleImport.normalizeParsedResult({
    courses: [
      { name: '上半学期课', room: 'A101', day: '周一', start: 1, end: 2, weeks: '1-8周' },
      { name: '下半学期课', room: 'A102', day: '周一', start: 1, end: 2, note: '9-16周' },
    ],
  });
  eq(parsed.courses.length, 2);
  deepEq(parsed.courses[0].weeks, [1, 2, 3, 4, 5, 6, 7, 8]);
  deepEq(parsed.courses[1].weeks, [9, 10, 11, 12, 13, 14, 15, 16]);
  eq(parsed.courses[1].note, '');

  const noConflict = scheduleImport.annotateDrafts(parsed.courses, [], 'replace', 11);
  eq(noConflict.issueCount, 0);
  eq(noConflict.canImport, true);

  const overlapParsed = scheduleImport.normalizeParsedResult({
    courses: [
      { name: '全学期课', day: 0, start: 1, end: 2, weeks: '1-16周' },
      { name: '交叉周次课', day: 0, start: 1, end: 2, weeks: '5-8周' },
    ],
  });
  const conflict = scheduleImport.annotateDrafts(overlapParsed.courses, [], 'replace', 11);
  eq(conflict.issueCount, 2);
  eq(conflict.items[0].errorText, '时段冲突');
  eq(conflict.canImport, false);
});

// ======================================================================
console.log('\n【课程周次与开学周】');
// ======================================================================

const courseWeeks = require('../utils/course-weeks.js');

ok('parseWeeksText 与 formatWeeks 正确处理常见周次写法', function () {
  deepEq(courseWeeks.parseWeeksText('1-8周'), [1, 2, 3, 4, 5, 6, 7, 8]);
  deepEq(courseWeeks.parseWeeksText('1-16周(单)'), [1, 3, 5, 7, 9, 11, 13, 15]);
  deepEq(courseWeeks.parseWeeksText('单周'), [1, 3, 5, 7, 9, 11, 13, 15, 17, 19]);
  deepEq(courseWeeks.parseWeeksText('双周'), [2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
  deepEq(courseWeeks.parseWeeksText('3,6,9周'), [3, 6, 9]);
  deepEq(courseWeeks.parseWeeksText('1-4,8-12周(双)'), [1, 2, 3, 4, 8, 10, 12]);
  deepEq(courseWeeks.parseWeeksText('每周'), []);

  eq(courseWeeks.formatWeeks([]), '');
  eq(courseWeeks.formatWeeks([1, 2, 3, 4, 5, 6, 7, 8]), '1-8周');
  eq(courseWeeks.formatWeeks(courseWeeks.parseWeeksText('单周')), '单周');
  eq(courseWeeks.formatWeeks(courseWeeks.parseWeeksText('双周')), '双周');
  eq(courseWeeks.formatWeeks([1, 3, 5, 7]), '1-7周(单)');
  eq(courseWeeks.formatWeeks([3, 6, 9]), '3,6,9周');
});

ok('weeksOverlap 与 isCourseInWeek 正确判定周次交集', function () {
  eq(courseWeeks.weeksOverlap([1, 2, 3, 4, 5, 6, 7, 8], [9, 10, 11, 12]), false);
  eq(courseWeeks.weeksOverlap([1, 3, 5, 7], [2, 4, 6, 8]), false);
  eq(courseWeeks.weeksOverlap([], [1, 2, 3]), true);
  eq(courseWeeks.weeksOverlap([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [8, 9, 10, 11]), true);

  const scoped = { weeks: [1, 3, 5] };
  const weekly = { weeks: [] };
  eq(courseWeeks.isCourseInWeek(scoped, 0), true, '未设开学日期时不过滤');
  eq(courseWeeks.isCourseInWeek(scoped, -1), false, '未开学时不激活限周课程');
  eq(courseWeeks.isCourseInWeek(weekly, -1), true, '未开学时保留每周课程');
  eq(courseWeeks.isCourseInWeek(scoped, 3), true);
  eq(courseWeeks.isCourseInWeek(scoped, 4), false);
});

ok('toMondayStr 与 weekInfo 正确对齐周一并判定教学周状态', function () {
  eq(courseWeeks.toMondayStr('2026-09-02'), '2026-08-31', '周三自动对齐周一');
  eq(courseWeeks.toMondayStr('2026-02-30'), '', '非法日期返回空');

  const unset = courseWeeks.weekInfo('', new Date(2026, 8, 7));
  eq(unset.configured, false);
  eq(unset.activeWeek, 0);

  const before = courseWeeks.weekInfo('2026-09-07', new Date(2026, 8, 1));
  eq(before.status, 'before');
  eq(before.activeWeek, -1);

  const w1 = courseWeeks.weekInfo('2026-09-07', new Date(2026, 8, 7));
  eq(w1.status, 'active');
  eq(w1.week, 1);

  const w3 = courseWeeks.weekInfo('2026-09-07', new Date(2026, 8, 23));
  eq(w3.status, 'active');
  eq(w3.week, 3);

  const after = courseWeeks.weekInfo('2026-09-07', new Date(2027, 2, 1));
  eq(after.status, 'after');
});

ok('periods 与 status.resolvePersonStatus 按双方各自开学日期过滤单双周课程', function () {
  const sched = periods.defaultSchedule('momo');
  const courses = [
    { _id: 'c1', who: 'momo', name: '高数上', room: 'A1', day: 0, start: 3, end: 4, weeks: [1, 3, 5] },
    { _id: 'c2', who: 'momo', name: '高数下', room: 'A2', day: 0, start: 3, end: 4, weeks: [2, 4, 6] },
    { _id: 'c3', who: 'ta', name: 'Ta实验', room: 'B1', day: 0, start: 3, end: 4, weeks: [1] },
  ];
  // 2026-09-14 周一 10:15（第3节）：momo 09-07开学 -> 第2周；ta 09-14开学 -> 第1周
  const mon = new Date(2026, 8, 14, 10, 15);
  eq(periods.courseNow(courses, 'momo', sched, mon, 1).name, '高数上');
  eq(periods.courseNow(courses, 'momo', sched, mon, 2).name, '高数下');
  eq(periods.dayList(courses, 'momo', sched, mon, 0, 2).length, 1);
  eq(periods.dayList(courses, 'momo', sched, mon, 0, 2)[0].weeksText, '2-6周(双)');

  const profile = {
    scheduleMomo: sched,
    scheduleTa: sched,
    termStartMomo: '2026-09-07',
    termStartTa: '2026-09-14',
    statusMomo: { kind: 'idle', text: '', at: 0 },
    statusTa: { kind: 'idle', text: '', at: 0 },
    statusAutoMomo: { classEnabled: true, rules: [] },
    statusAutoTa: { classEnabled: true, rules: [] },
  };
  const stMomo = statusMod.resolvePersonStatus(profile, courses, 'momo', mon);
  const stTa = statusMod.resolvePersonStatus(profile, courses, 'ta', mon);
  eq(stMomo.text, '高数下');
  eq(stTa.text, 'Ta实验');

  // 尚未开学时（2026-09-01），限周课程不触发自动上课
  const pre = statusMod.resolvePersonStatus(profile, courses, 'momo', new Date(2026, 8, 1, 10, 15));
  eq(pre.hasStatus, false);
});

ok('store.importCourses 本地模式支持替换保留 Ta 课程与追加防冲突', async function () {
  const savedWx = global.wx;
  const storage = {
    couple_local_state: {
      course: [
        { _id: 'old_momo', who: 'momo', name: '旧课', room: '101', day: 0, start: 1, end: 2 },
        { _id: 'keep_ta', who: 'ta', name: 'Ta的课', room: '202', day: 0, start: 1, end: 2 },
      ],
    },
  };
  global.wx = {
    getStorageSync: function (k) {
      return storage[k] === undefined ? '' : storage[k];
    },
    setStorageSync: function (k, v) {
      storage[k] = JSON.parse(JSON.stringify(v));
    },
  };
  delete require.cache[require.resolve('../utils/store.js')];
  const localStore = require('../utils/store.js');
  localStore.initCloud();

  const replaced = await localStore.importCourses(
    [{ name: '新课A', room: '教一', day: 0, start: 1, end: 2 }],
    'replace'
  );
  eq(replaced.importedCount, 1);
  eq(replaced.removedCount, 1);
  let allCourses = await localStore.fetchAll('course');
  eq(allCourses.some(function (c) { return c._id === 'keep_ta'; }), true, '保留 Ta 课程');
  eq(allCourses.some(function (c) { return c._id === 'old_momo'; }), false, '清理旧 momo 课程');
  eq(allCourses.some(function (c) { return c.name === '新课A'; }), true);

  await assert.rejects(
    localStore.importCourses([{ name: '冲突课', room: '', day: 0, start: 2, end: 3 }], 'append'),
    { code: 'COURSE_CONFLICT' }
  );

  await localStore.importCourses([{ name: '新课B', room: '教二', day: 2, start: 3, end: 4 }], 'append');
  allCourses = await localStore.fetchAll('course');
  eq(allCourses.filter(function (c) { return c.who === 'momo'; }).length, 2);

  global.wx = savedWx;
  delete require.cache[require.resolve('../utils/store.js')];
});

// ======================================================================
console.log('\n【约定：状态、排序与首页摘要】');
// ======================================================================

const promiseUtil = require('../utils/promise.js');

ok('getState、formatDotDate、排序与首页摘要逻辑正确', function () {
  eq(promiseUtil.formatDotDate('2026-11-24'), '2026.11.24');
  eq(promiseUtil.formatDotDate('2026-02-30'), '');

  eq(promiseUtil.getState({ myAgreed: false, taAgreed: true, done: false }), 'need_my_agree');
  eq(promiseUtil.getState({ myAgreed: true, taAgreed: false, done: false }), 'need_ta_agree');
  eq(promiseUtil.getState({ myAgreed: true, taAgreed: true, done: false }), 'agreed');
  eq(promiseUtil.getState({ myAgreed: false, taAgreed: false, done: true }), 'done');

  const raw = [
    { _id: 'p1', title: '一般待兑现', myAgreed: true, taAgreed: true, pinnedAt: 0, _createdAt: 300 },
    { _id: 'p2', title: '置顶待兑现', myAgreed: true, taAgreed: false, pinnedAt: 10, _createdAt: 100 },
    { _id: 'p3', title: '等我拉钩', myAgreed: false, taAgreed: true, pinnedAt: 0, _createdAt: 50 },
    { _id: 'p4', title: '早完成', done: true, doneDate: '2026-11-01', pinnedAt: 0, _createdAt: 400 },
    { _id: 'p5', title: '新完成', done: true, doneDate: '2026-11-20', pinnedAt: 0, _createdAt: 200 },
    { _id: 'p6', title: '置顶已完成', done: true, doneDate: '2026-10-01', pinnedAt: 20, _createdAt: 10 },
  ];

  const split = promiseUtil.splitLists(raw);
  deepEq(split.pending.map(function (x) { return x._id; }), ['p3', 'p2', 'p1']);
  deepEq(split.done.map(function (x) { return x._id; }), ['p6', 'p5', 'p4']);
  deepEq(split.counts, { pending: 3, done: 3, total: 6, needMyAgree: 1 });

  const summary = promiseUtil.summarizeForHome(raw);
  eq(summary.highlightTitle, '等我拉钩');
  eq(summary.highlightState, 'need_my_agree');
  eq(summary.needMyAgreeCount, 1);
  eq(summary.progressText, '3/6');

  const doneOnly = promiseUtil.summarizeForHome([raw[3], raw[4]]);
  eq(doneOnly.highlightTitle, '新完成');
  eq(doneOnly.highlightState, 'done');
  eq(doneOnly.progressText, '2/2');

  const emptySummary = promiseUtil.summarizeForHome([]);
  eq(emptySummary.highlightTitle, '');
  eq(emptySummary.highlightState, 'empty');
  eq(emptySummary.progressText, '');
});

ok('computeFlipOffsets 正确计算 FLIP 位移（含不等高与冰箱旋转）', function () {
  deepEq(
    promiseUtil.computeFlipOffsets(
      ['a', 'b'],
      ['b', 'a'],
      [
        { dataset: { id: 'a' }, top: 0, height: 80 },
        { dataset: { id: 'b' }, top: 100, height: 80 },
      ]
    ),
    { b: 100, a: -100 }
  );

  deepEq(
    promiseUtil.computeFlipOffsets(
      ['a', 'b', 'c'],
      ['b', 'a', 'c'],
      [
        { dataset: { id: 'a' }, top: 0, height: 70 },
        { dataset: { id: 'b' }, top: 90, height: 110 },
        { dataset: { id: 'c' }, top: 220, height: 80 },
      ]
    ),
    { b: 90, a: -130, c: 0 }
  );

  // fridge 皮肤 rotate(±1deg) 导致外框高度略增、负/小表观间距，应互相抵消
  deepEq(
    promiseUtil.computeFlipOffsets(
      ['a', 'b', 'c'],
      ['b', 'c', 'a'],
      [
        { dataset: { id: 'a' }, top: 10, height: 86 },
        { dataset: { id: 'b' }, top: 110, height: 86 },
        { dataset: { id: 'c' }, top: 210, height: 86 },
      ]
    ),
    { b: 100, c: 100, a: -200 }
  );

  eq(
    promiseUtil.computeFlipOffsets(
      ['a', 'b'],
      ['a', 'b'],
      [
        { dataset: { id: 'a' }, top: 0, height: 80 },
        { dataset: { id: 'b' }, top: 100, height: 80 },
      ]
    ),
    null
  );

  eq(
    promiseUtil.computeFlipOffsets(
      ['a', 'b'],
      ['b', 'x'],
      [
        { dataset: { id: 'a' }, top: 0, height: 80 },
        { dataset: { id: 'b' }, top: 100, height: 80 },
      ]
    ),
    null
  );
});

ok('store.mutatePromise 本地模式支持完整生命周期与伴侣一句互不覆盖', async function () {
  const savedWx = global.wx;
  const storage = {};
  global.wx = {
    getStorageSync: function (k) {
      return storage[k] === undefined ? '' : storage[k];
    },
    setStorageSync: function (k, v) {
      storage[k] = JSON.parse(JSON.stringify(v));
    },
  };
  delete require.cache[require.resolve('../utils/store.js')];
  const localStore = require('../utils/store.js');
  localStore.initCloud();

  const created = await localStore.mutatePromise('create', '', {
    title: '冬天一起去滑雪',
    note: '崇礼',
    pinnedAt: 0,
    createdDate: '2026-11-24',
  });
  eq(created.ok, true);
  eq(created.item.title, '冬天一起去滑雪');
  eq(created.item.myAgreed, true);
  eq(created.item.taAgreed, false);

  // 模拟对方发起的一条待我拉钩
  storage.couple_local_state.promise.push({
    _id: 'ta_p1',
    who: 'ta',
    title: '看海上日出',
    note: '',
    pinnedAt: 0,
    createdDate: '2026-11-23',
    myAgreed: false,
    taAgreed: true,
    done: false,
    doneDate: '',
    donePhoto: '',
    doneNotes: { momo: '', ta: '' },
    _createdAt: 100,
  });
  const agreed = await localStore.mutatePromise('agree', 'ta_p1');
  eq(agreed.item.myAgreed, true);
  eq(agreed.item.taAgreed, true);

  const edited = await localStore.mutatePromise('edit', created.item._id, {
    title: '冬天去崇礼滑雪',
    note: '带上护具',
    pinnedAt: 12345,
  });
  eq(edited.item.title, '冬天去崇礼滑雪');
  eq(edited.item.pinnedAt, 12345);

  // 预置对方留念，验证 fulfill 与 note 不覆盖对方的话
  storage.couple_local_state.promise[0].doneNotes = { momo: '', ta: '记得带暖宝宝' };
  const fulfilled = await localStore.mutatePromise('fulfill', created.item._id, {
    doneDate: '2026-11-25',
    donePhoto: 'saved://ski-1.jpg',
    myNote: '摔了三跤但开心',
  });
  eq(fulfilled.item.done, true);
  eq(fulfilled.item.donePhoto, 'saved://ski-1.jpg');
  deepEq(fulfilled.item.doneNotes, { momo: '摔了三跤但开心', ta: '记得带暖宝宝' });

  const noted = await localStore.mutatePromise('note', created.item._id, { myNote: '下次冲中级道' });
  deepEq(noted.item.doneNotes, { momo: '下次冲中级道', ta: '记得带暖宝宝' });

  const replaced = await localStore.mutatePromise('edit', created.item._id, {
    title: '冬天去崇礼滑雪',
    note: '带上护具',
    pinnedAt: 12345,
    doneDate: '2026-11-25',
    donePhoto: 'saved://ski-2.jpg',
    myNote: '下次冲中级道',
  });
  eq(replaced.retiredPhoto, 'saved://ski-1.jpg');

  const reopened = await localStore.mutatePromise('reopen', created.item._id);
  eq(reopened.retiredPhoto, 'saved://ski-2.jpg');
  eq(reopened.item.done, false);
  eq(reopened.item.donePhoto, '');
  deepEq(reopened.item.doneNotes, { momo: '', ta: '' });

  await localStore.mutatePromise('fulfill', created.item._id, {
    doneDate: '2026-11-26',
    donePhoto: 'saved://ski-3.jpg',
    myNote: '再滑一次',
  });
  const deleted = await localStore.mutatePromise('delete', created.item._id);
  eq(deleted.retiredPhoto, 'saved://ski-3.jpg');
  const left = await localStore.fetchAll('promise');
  eq(left.length, 1);

  global.wx = savedWx;
  delete require.cache[require.resolve('../utils/store.js')];
});

// ======================================================================
console.log('\n【日常维护回归测试】');
// ======================================================================

ok('超过 10 年的重复生日在当天仍显示「就是 今天」', function () {
  const info = time.dayInfo({ date: '2000-05-20', repeat: true, dir: 'backward' }, new Date(2026, 4, 20, 10, 0, 0));
  eq(info.isToday, true);
  eq(info.dirText, '就是');
  eq(info.mainText, '今天');
  eq(info.unit, '');
});

ok('作息编辑器支持接近午夜边界而不回退冲突', function () {
  const scheduleEditor = require('../utils/schedule-editor.js');
  const savedWx = global.wx;
  let toastTitle = '';
  global.wx = Object.assign({}, savedWx, {
    showToast: function (o) { toastTitle = o && o.title; },
  });
  try {
    const ctx = {
      data: scheduleEditor.buildEditorState([{ start: 23 * 60 + 30, end: 23 * 60 + 45 }], '2026-09-01'),
      setData: function (patch) { Object.assign(this.data, patch); },
    };
    scheduleEditor.methods.addPeriodRow.call(ctx);
    eq(ctx.data.scheduleRows.length, 2);
    eq(ctx.data.scheduleRows[1].start, 23 * 60 + 55);
    eq(ctx.data.scheduleRows[1].end, 23 * 60 + 59);
    scheduleEditor.methods.addPeriodRow.call(ctx);
    eq(ctx.data.scheduleRows.length, 2);
    eq(toastTitle, '时间已到当天末尾');
    scheduleEditor.methods.onPeriodStart.call(ctx, { currentTarget: { dataset: { i: 0 } }, detail: { value: '23:59' } });
    eq(ctx.data.scheduleRows[0].start, 23 * 60 + 54);
    eq(ctx.data.scheduleRows[0].end, 23 * 60 + 59);
  } finally {
    global.wx = savedWx;
  }
});

ok('periods 校验与生成器在非法/极端输入下保持健壮', function () {
  eq(periods.hhmm(-10), '00:00');
  eq(periods.normalize([{ start: null, end: '' }], 'momo').length, periods.SCHEDULE_MOMO.length);
  const v = periods.validateSchedule([{ start: 100, end: 150 }, { start: 140, end: 190 }]);
  eq(v.ok, false);
  eq(v.index, 1);
  eq(v.message, '第 2 节与上一节重叠');
  const gen = periods.generateSchedule({ morningCount: 0, afternoonCount: 0, eveningCount: 0, morningStart: '23:55', lessonMinutes: 45 });
  assert(gen.length > 0 && gen[0].end <= 24 * 60 - 1);
  const inferred = periods.inferBuilderDefaults([{ start: 8 * 60, end: 8 * 60 + 45 }]);
  eq(inferred.morningCount, 1);
});

ok('status.resolveManualStatus 使用传入 now 计算剩余小时', function () {
  const statusUtil = require('../utils/status.js');
  const baseNow = 1700000000000;
  const st = { kind: 'study', text: '自习', at: baseNow, expireAt: baseNow + 5 * 3600 * 1000 };
  const resolved = statusUtil.resolveManualStatus(st, baseNow + 3600 * 1000);
  eq(resolved.remain, '还剩 4 小时');
});

ok('schedule-import 跳过前置方括号噪声并标记 end < start', function () {
  const importer = require('../utils/schedule-import.js');
  const parsed = importer.extractJsonPayload('[1] {"courses":[{"name":"高数","day":1,"start":1,"end":2}]}');
  assert(parsed && Array.isArray(parsed.courses));
  eq(parsed.courses[0].name, '高数');
  const checked = importer.annotateDrafts([{ name: '误', day: 1, start: 4, end: 2, weeks: [1], checked: true }], [], 11, 'replace');
  eq(checked.issueCount, 1);
  eq(checked.items[0].errorText, '节次无效');
  eq(checked.canImport, false);
});

ok('schedule-import 清理课程名末尾 @ 并在 room 为空时拆分 @ 教室', function () {
  const importer = require('../utils/schedule-import.js');
  const parsed = importer.normalizeParsedResult({
    courses: [
      { name: '毛泽东思想和中国特色社会主义理论体系概论@', room: '', day: 0, start: 3, end: 4 },
      { name: '教育心理学@睿智楼302', room: '', day: 4, start: 1, end: 2 },
      { name: '@', room: '', day: 1, start: 1, end: 2 },
    ],
  });
  eq(parsed.courses.length, 2);
  eq(parsed.courses[0].name, '毛泽东思想和中国特色社会主义理论体系概论');
  eq(parsed.courses[0].name.length, 20);
  eq(parsed.courses[0].room, '');
  eq(parsed.courses[1].name, '教育心理学');
  eq(parsed.courses[1].room, '睿智楼302');
});

ok('course-colors 不因 constructor 等原型属性名冲突报错', function () {
  const cc = require('../utils/course-colors.js');
  const map = cc.buildColorMap([{ name: 'constructor' }, { name: 'toString' }]);
  assert(map.constructor && map.constructor.key);
  assert(map.tostring && map.tostring.key);
});

ok('timeline.isVisible 省略 now 默认当前时间，timeline-photos.coverSize 防御非法比例', function () {
  const tl = require('../utils/timeline.js');
  const photosUtil = require('../utils/timeline-photos.js');
  eq(tl.isVisible({ who: 'ta', visibility: 'both', visibleAt: Date.now() + 60000 }), false);
  eq(tl.isVisible({ who: 'ta', visibility: 'both', visibleAt: Date.now() - 1000 }), true);
  deepEq(photosUtil.coverSize(0), { width: 100, height: 100 });
  deepEq(photosUtil.fromRecord(null), []);
});

ok('time.formatChatTime 区分今天/昨天/前天/同年/跨年与非法时间', function () {
  const now = new Date(2026, 11, 5, 13, 46, 0);
  eq(time.formatChatTime(new Date(2026, 11, 5, 8, 5, 0).getTime(), now), '今天 08:05');
  eq(time.formatChatTime(new Date(2026, 11, 4, 23, 24, 0).getTime(), now), '昨天 23:24');
  eq(time.formatChatTime(new Date(2026, 11, 3, 17, 10, 0).getTime(), now), '前天 17:10');
  eq(time.formatChatTime(new Date(2026, 10, 21, 18, 44, 0).getTime(), now), '11月21日 18:44');
  eq(time.formatChatTime(new Date(2025, 10, 21, 9, 2, 0).getTime(), now), '2025年11月21日 09:02');
  eq(time.formatChatTime(0, now), '');
  eq(time.formatChatTime('bad', now), '');
});

ok('timeline.defaultMonthIndex 默认定位本月，无本月时取最近非未来月份', function () {
  const tl = require('../utils/timeline.js');
  const now = new Date(2026, 11, 5, 12, 0, 0);
  const groupsWithFutureAndCurrent = [
    { key: '2027-1', title: '2027年1月' },
    { key: '2026-12', title: '2026年12月' },
    { key: '2026-11', title: '2026年11月' },
  ];
  eq(tl.defaultMonthIndex(groupsWithFutureAndCurrent, now), 1);

  const groupsWithoutCurrent = [
    { key: '2027-1', title: '2027年1月' },
    { key: '2026-11', title: '2026年11月' },
    { key: '2026-10', title: '2026年10月' },
  ];
  eq(tl.defaultMonthIndex(groupsWithoutCurrent, now), 1);

  const allFuture = [
    { key: '2027-2', title: '2027年2月' },
    { key: '2027-1', title: '2027年1月' },
  ];
  eq(tl.defaultMonthIndex(allFuture, now), 0);
  eq(tl.defaultMonthIndex([], now), 0);
});

// ======================================================================
console.log('\n【动效：切换动画交替与清理】');
// ======================================================================

const motionUtil = require('../utils/motion.js');

ok('triggerSwitchAnim 连续同向交替返回 a/b 类名且不同字段独立计数', function () {
  const inst = { data: { schedAnimClass: '', listAnimClass: '' }, setData: function (p) { Object.assign(this.data, p); } };
  const c1 = motionUtil.triggerSwitchAnim(inst, 'schedAnimClass', 'next', 80);
  const c2 = motionUtil.triggerSwitchAnim(inst, 'schedAnimClass', 'next', 80);
  const c3 = motionUtil.triggerSwitchAnim(inst, 'listAnimClass', 'prev', 80);
  eq(c1, 'fx-switch--next-a');
  eq(c2, 'fx-switch--next-b');
  eq(c3, 'fx-switch--prev-a');
  motionUtil.clearTimers(inst);
});

asyncCases.push({
  name: 'triggerSwitchAnim 超时自动清除且 clearTimers 取消未到期定时器',
  fn: async function () {
    const inst = {
      data: { animA: '', animB: '' },
      setData: function (p) { Object.assign(this.data, p); },
    };
    const clsA = motionUtil.triggerSwitchAnim(inst, 'animA', 'next', 20);
    inst.data.animA = clsA;
    // 在到期前被覆盖为新类名时，到期不清理新类名
    const clsA2 = motionUtil.triggerSwitchAnim(inst, 'animA', 'prev', 40);
    inst.data.animA = clsA2;
    await new Promise(function (r) { setTimeout(r, 25); });
    eq(inst.data.animA, clsA2);
    await new Promise(function (r) { setTimeout(r, 30); });
    eq(inst.data.animA, '');

    const clsB = motionUtil.triggerSwitchAnim(inst, 'animB', 'fade', 25);
    inst.data.animB = clsB;
    motionUtil.clearTimers(inst);
    await new Promise(function (r) { setTimeout(r, 40); });
    eq(inst.data.animB, clsB);
  },
});

// ======================================================================

runAsyncCases().then(function () {
  console.log('\n' + '='.repeat(50));
  console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项');
  if (failed > 0) process.exitCode = 1;
});
