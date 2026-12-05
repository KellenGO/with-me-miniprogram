/** 弹窗 / 底部弹层统一键盘避让测试。运行：node tools/test-keyboard.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let passed = 0;

function wait(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

async function check(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✔ ' + name);
}

function createRuntime(opts) {
  const options = opts || {};
  const storage = options.storage || {};
  const listeners = new Set();
  let hideKeyboardCalls = 0;
  let pageConfig;
  let compConfig;
  const app = { globalData: {} };

  global.getApp = function () { return app; };
  global.Behavior = function (config) { return config; };
  global.Page = function (config) { pageConfig = config; compConfig = null; };
  global.Component = function (config) { compConfig = config; pageConfig = null; };
  global.wx = {
    cloud: null,
    getWindowInfo: function () { return { windowWidth: 390, windowHeight: options.windowHeight || 844 }; },
    getStorageSync: function (key) { return storage[key] || ''; },
    setStorageSync: function (key, value) { storage[key] = JSON.parse(JSON.stringify(value)); },
    showLoading: function () {},
    hideLoading: function () {},
    showToast: function () {},
    showModal: function (cfg) { if (cfg && typeof cfg.success === 'function') cfg.success({ confirm: true }); },
    onKeyboardHeightChange: function (fn) { listeners.add(fn); },
    offKeyboardHeightChange: function (fn) { listeners.delete(fn); },
    hideKeyboard: function () { hideKeyboardCalls += 1; },
    getFileSystemManager: function () {
      return {
        saveFile: function (cfg) { if (cfg && cfg.success) cfg.success({ savedFilePath: 'saved/x.jpg' }); },
        removeSavedFile: function (cfg) { if (cfg && cfg.success) cfg.success({}); },
      };
    },
  };

  [
    '../utils/keyboard.js',
    '../utils/motion.js',
    '../utils/tab-behavior.js',
    '../utils/store.js',
    '../utils/images.js',
  ].forEach(function (mod) {
    delete require.cache[require.resolve(mod)];
  });

  const keyboard = require('../utils/keyboard.js');
  const motion = require('../utils/motion.js');

  function load(relPath) {
    const abs = path.join(ROOT, relPath);
    delete require.cache[require.resolve(abs)];
    require(abs);
    if (compConfig) {
      const mergedData = {};
      const instance = {};
      (compConfig.behaviors || []).forEach(function (b) {
        Object.assign(mergedData, JSON.parse(JSON.stringify(b.data || {})));
        Object.assign(instance, b.methods || {});
      });
      Object.assign(mergedData, JSON.parse(JSON.stringify(compConfig.data || {})));
      Object.assign(instance, compConfig.methods || {});
      instance.data = mergedData;
      instance.setData = function (patch, cb) {
        Object.assign(instance.data, patch);
        if (typeof cb === 'function') cb();
      };
      instance.triggerEvent = function () {};
      return { instance: instance, compConfig: compConfig };
    }
    const instance = Object.assign({}, pageConfig);
    instance.data = JSON.parse(JSON.stringify(pageConfig.data));
    instance.setData = function (patch, cb) {
      Object.assign(instance.data, patch);
      if (typeof cb === 'function') cb();
    };
    return { instance: instance, pageConfig: pageConfig };
  }

  function emitGlobalHeight(height) {
    Array.from(listeners).forEach(function (fn) {
      fn({ height: height });
    });
  }

  return {
    keyboard: keyboard,
    motion: motion,
    listeners: listeners,
    getHideCount: function () { return hideKeyboardCalls; },
    emitGlobalHeight: emitGlobalHeight,
    load: load,
  };
}

function kbEvent(height, target) {
  return {
    detail: typeof height === 'number' ? { height: height } : {},
    currentTarget: {
      dataset: target ? { kbTarget: target } : {},
    },
  };
}

async function main() {
  console.log('\n【弹窗与弹层键盘避让】');

  await check('clampHeight 过滤异常高度并限制在可视区 72% 以内', async function () {
    const rt = createRuntime({ windowHeight: 800 });
    assert.strictEqual(rt.keyboard.clampHeight(0), 0);
    assert.strictEqual(rt.keyboard.clampHeight(-20), 0);
    assert.strictEqual(rt.keyboard.clampHeight('bad'), 0);
    assert.strictEqual(rt.keyboard.clampHeight(312.4), 312);
    assert.strictEqual(rt.keyboard.clampHeight(760), Math.round(800 * 0.72));
  });

  await check('attach/detach 多弹层引用计数、防抖失焦、跨输入框切换与清理', async function () {
    const rt = createRuntime({ windowHeight: 844 });
    const inst = {
      data: Object.assign({ a: false, b: false }, rt.keyboard.initialData()),
      setData: function (patch) { Object.assign(this.data, patch); },
    };

    rt.motion.openSheet(inst, 'a');
    assert.strictEqual(rt.listeners.size, 1);

    // 打开第二个弹层时保持同一全局监听
    rt.motion.openSheet(inst, 'b');
    assert.strictEqual(rt.listeners.size, 1);

    // 聚焦第一个字段并触发键盘高度
    rt.keyboard.handleFocus(inst, kbEvent(300, 'field-1'));
    await wait(70);
    assert.strictEqual(inst.data.keyboardHeight, 300);
    assert.strictEqual(inst.data.kbScrollTarget, 'field-1');

    // 短暂高度归零（如切换输入法或数字/文本键盘切换）应被 90ms 防抖吞掉
    rt.keyboard.handleHeightChange(inst, kbEvent(0));
    await wait(30);
    assert.strictEqual(inst.data.keyboardHeight, 300);
    rt.keyboard.handleFocus(inst, kbEvent(undefined, 'field-2'));
    await wait(75);
    assert.strictEqual(inst.data.keyboardHeight, 300);
    assert.strictEqual(inst.data.kbScrollTarget, 'field-2');

    // 重新聚焦同一字段（即使高度未变）应重置并再次触发 kbScrollTarget
    rt.keyboard.handleFocus(inst, kbEvent(undefined, 'field-2'));
    await wait(80);
    assert.strictEqual(inst.data.kbScrollTarget, 'field-2');

    // 失焦后 150ms 内高度保持，确保点击保存/取消按钮首击有效
    rt.keyboard.handleBlur(inst);
    await wait(60);
    assert.strictEqual(inst.data.keyboardHeight, 300);
    await wait(120);
    assert.strictEqual(inst.data.keyboardHeight, 0);
    assert.strictEqual(inst.data.kbScrollTarget, '');

    // 关闭一个弹层时仍有另一弹层打开，不移除全局监听
    rt.motion.closeSheet(inst, 'a');
    assert.strictEqual(rt.listeners.size, 1);

    // 关闭最后一个弹层时移除监听并收起键盘
    rt.keyboard.handleFocus(inst, kbEvent(300, 'field-2'));
    await wait(65);
    const hideBefore = rt.getHideCount();
    rt.motion.closeSheet(inst, 'b');
    assert.strictEqual(rt.listeners.size, 0);
    assert.strictEqual(inst.data.keyboardHeight, 0);
    assert.strictEqual(rt.getHideCount(), hideBefore + 1);
  });

  await check('tab-album 新建相册弹窗：聚焦避让、点击保存首击有效、关闭清理监听', async function () {
    const rt = createRuntime();
    const { instance: album, compConfig } = rt.load('components/tab-album/tab-album.js');
    assert.strictEqual(typeof compConfig.behaviors[0].pageLifetimes.hide, 'function');

    album.openCreate();
    assert.strictEqual(album.data.naming, true);
    assert.strictEqual(rt.listeners.size, 1);

    album.onKbFocus(kbEvent(326));
    assert.strictEqual(album.data.keyboardHeight, 326);

    // 模拟用户先点击输入法收起或直接点击保存导致先触发 blur
    album.onKbBlur();
    assert.strictEqual(album.data.keyboardHeight, 326, '失焦防抖窗口内不应立刻下移遮挡按钮');

    album.onNameInput({ detail: { value: '周末旅行' } });
    await album.saveName();
    assert.strictEqual(album.data.naming, false);
    assert.strictEqual(album.data.keyboardHeight, 0);
    assert.strictEqual(rt.listeners.size, 0);
    assert.ok(rt.getHideCount() >= 1);
  });

  await check('tab-home 状态弹层：输入避让、切换自动模式重置键盘、规则备注自动滚入', async function () {
    const rt = createRuntime();
    const { instance: home } = rt.load('components/tab-home/tab-home.js');

    home.openSheetFor();
    assert.strictEqual(rt.listeners.size, 1);
    rt.emitGlobalHeight(296);
    assert.strictEqual(home.data.keyboardHeight, 296);

    // 切换到自动模式时收起键盘并重置高度
    const hidesBefore = rt.getHideCount();
    home.toggleAutoMode();
    assert.strictEqual(home.data.statusMode, 'auto');
    assert.strictEqual(home.data.keyboardHeight, 0);
    assert.strictEqual(rt.getHideCount(), hidesBefore + 1);

    // 聚焦规则备注输入，触发滚动到 kb-home-rule-note
    home.onKbFocus(kbEvent(308, 'kb-home-rule-note'));
    await wait(70);
    assert.strictEqual(home.data.keyboardHeight, 308);
    assert.strictEqual(home.data.kbScrollTarget, 'kb-home-rule-note');

    home.closeStatusSheet();
    assert.strictEqual(home.data.keyboardHeight, 0);
    assert.strictEqual(rt.listeners.size, 0);
  });

  await check('tab-calendar 日子弹层：跨输入框滚动追踪与关闭重置', async function () {
    const rt = createRuntime();
    const { instance: cal } = rt.load('components/tab-calendar/tab-calendar.js');

    cal.openAdd();
    cal.onKbFocus(kbEvent(310, 'kb-cal-note'));
    await wait(70);
    assert.strictEqual(cal.data.keyboardHeight, 310);
    assert.strictEqual(cal.data.kbScrollTarget, 'kb-cal-note');

    cal.onKbFocus(kbEvent(undefined, 'kb-cal-title'));
    await wait(70);
    assert.strictEqual(cal.data.keyboardHeight, 310);
    assert.strictEqual(cal.data.kbScrollTarget, 'kb-cal-title');

    cal.closeForm();
    assert.strictEqual(cal.data.keyboardHeight, 0);
    assert.strictEqual(cal.data.kbScrollTarget, '');
    assert.strictEqual(rt.listeners.size, 0);
  });

  await check('tab-schedule 课程与导入编辑弹层：输入框避让与返回列表重置键盘', async function () {
    const rt = createRuntime();
    const { instance: sched } = rt.load('components/tab-schedule/tab-schedule.js');

    sched.openAdd();
    sched.onKbFocus(kbEvent(304, 'kb-course-room'));
    await wait(70);
    assert.strictEqual(sched.data.keyboardHeight, 304);
    assert.strictEqual(sched.data.kbScrollTarget, 'kb-course-room');
    sched.closeForm();
    assert.strictEqual(sched.data.keyboardHeight, 0);
    assert.strictEqual(rt.listeners.size, 0);

    rt.motion.openSheet(sched, 'importing', {
      importDrafts: [{ uid: '1', name: '高数', room: 'A101', day: 0, start: 1, end: 2, weeks: [1, 2] }],
      importEditIndex: 0,
      importFormName: '高数',
      importFormRoom: 'A101',
    });
    sched.onKbFocus(kbEvent(300, 'kb-import-name'));
    await wait(70);
    assert.strictEqual(sched.data.keyboardHeight, 300);
    sched.cancelImportEdit();
    assert.strictEqual(sched.data.importEditIndex, -1);
    assert.strictEqual(sched.data.keyboardHeight, 0);
    sched.closeImport();
    assert.strictEqual(rt.listeners.size, 0);
  });

  await check('pages/ledger 记一笔与分类弹层：字段滚动追踪及 onHide 重置', async function () {
    const rt = createRuntime();
    const { instance: ledger } = rt.load('pages/ledger/ledger.js');
    ledger.onLoad();
    await wait(30);

    ledger.openAddEntry();
    ledger.onKbFocus(kbEvent(280, 'kb-ledger-amount'));
    await wait(70);
    assert.strictEqual(ledger.data.keyboardHeight, 280);
    assert.strictEqual(ledger.data.kbScrollTarget, 'kb-ledger-amount');

    ledger.onKbFocus(kbEvent(316, 'kb-ledger-note'));
    await wait(70);
    assert.strictEqual(ledger.data.keyboardHeight, 316);
    assert.strictEqual(ledger.data.kbScrollTarget, 'kb-ledger-note');

    ledger.onHide();
    assert.strictEqual(ledger.data.keyboardHeight, 0);
    assert.strictEqual(ledger.data.kbScrollTarget, '');

    ledger.closeEntrySheet();
    assert.strictEqual(rt.listeners.size, 0);

    ledger.openAddCategory();
    ledger.onKbFocus(kbEvent(295, 'kb-ledger-cat-name'));
    await wait(70);
    assert.strictEqual(ledger.data.keyboardHeight, 295);
    assert.strictEqual(ledger.data.kbScrollTarget, 'kb-ledger-cat-name');
    ledger.closeCategorySheet();
    assert.strictEqual(rt.listeners.size, 0);
    ledger.onUnload();
  });

  await check('pages/promise 兑现纪念卡：提交盖章前收起键盘并卸载清理', async function () {
    const rt = createRuntime();
    const { instance: promisePage } = rt.load('pages/promise/promise.js');
    promisePage.onLoad();
    const created = await require('../utils/store.js').mutatePromise('create', '', {
      title: '一起看海',
      createdDate: '2026-11-24',
    });
    await promisePage.refresh();

    promisePage.openFulfill({ currentTarget: { dataset: { id: created.item._id } } });
    promisePage.onKbFocus(kbEvent(318, 'kb-fulfill-caption'));
    await wait(70);
    assert.strictEqual(promisePage.data.keyboardHeight, 318);
    assert.strictEqual(promisePage.data.kbScrollTarget, 'kb-fulfill-caption');

    const hidesBefore = rt.getHideCount();
    const saveTask = promisePage.saveFulfill();
    assert.strictEqual(promisePage.data.keyboardHeight, 0, '点击完成后应立即收起键盘避免盖章动效错位');
    assert.strictEqual(rt.getHideCount(), hidesBefore + 1);
    await saveTask;
    assert.strictEqual(rt.listeners.size, 0);
    promisePage.onUnload();
  });

  await check('pages/mine 资料弹层：昵称失焦同步草稿并保持防抖，关闭清理监听', async function () {
    const rt = createRuntime();
    const { instance: mine } = rt.load('pages/mine/mine.js');
    mine.onLoad();
    await wait(30);

    mine.openProfileSheet();
    mine.onKbFocus(kbEvent(312, 'kb-mine-name'));
    await wait(70);
    assert.strictEqual(mine.data.keyboardHeight, 312);

    mine.onMomoNameBlur({ detail: { value: '小橘' } });
    assert.strictEqual(mine.data.draftMomoName, '小橘');
    assert.strictEqual(mine.data.keyboardHeight, 312);

    mine.closeProfileSheet();
    assert.strictEqual(mine.data.keyboardHeight, 0);
    assert.strictEqual(rt.listeners.size, 0);
    mine.onUnload();
  });

  await check('WXML/WXSS 结构校验：相册弹窗、配对页滚动与信笺页回归兼容', async function () {
    const albumWxml = fs.readFileSync(path.join(ROOT, 'components/tab-album/tab-album.wxml'), 'utf8');
    assert(albumWxml.includes('dialog-wrap'), 'tab-album 应使用 .dialog-wrap 居中对齐');
    assert(albumWxml.includes('focus="{{namingVisible}}"'), 'tab-album 输入框应在可见态再聚焦');
    assert(albumWxml.includes('catchtap="noop"'), 'tab-album .dialog 应阻止点击穿透关闭');

    const pairWxml = fs.readFileSync(path.join(ROOT, 'pages/pair/pair.wxml'), 'utf8');
    const pairConceptWxml = fs.readFileSync(path.join(ROOT, 'pages/pair/concepts.wxml'), 'utf8');
    const pairCss = fs.readFileSync(path.join(ROOT, 'styles/concept-pair.wxss'), 'utf8');
    assert.strictEqual((pairWxml.match(/cursor-spacing="28"/g) || []).length, 2);
    assert.strictEqual((pairConceptWxml.match(/cursor-spacing="28"/g) || []).length, 2);
    assert(/\.main-shell\.concept-phone\.pair-concept\s*\{[^}]*overflow:\s*visible;/.test(pairCss));

    const letterWxml = fs.readFileSync(path.join(ROOT, 'pages/letter/letter.wxml'), 'utf8');
    assert(letterWxml.includes('adjust-position="{{true}}"'), 'pages/letter 应保持原有 adjust-position="{{true}}"');

    [
      'components/tab-calendar/tab-calendar.wxml',
      'components/tab-home/tab-home.wxml',
      'pages/ledger/ledger.wxml',
      'pages/mine/sheets.wxml',
      'pages/promise/promise.wxml',
    ].forEach(function (rel) {
      const wxml = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      const tags = wxml.match(/<textarea[\s\S]*?\/>/g) || [];
      assert(tags.length > 0, rel + ' 应包含 textarea');
      tags.forEach(function (tag) {
        if (tag.includes('adjust-position="{{false}}"')) {
          assert(tag.includes('show-confirm-bar="{{false}}"'), rel + ' 弹层 textarea 应关闭自带完成栏');
        }
      });
    });

    const appWxss = fs.readFileSync(path.join(ROOT, 'app.wxss'), 'utf8');
    assert(/\.sheet\s*\{[^}]*bottom:\s*0;/.test(appWxss), 'app.wxss .sheet 应贴底 bottom: 0');
    assert(/\.sheet\.is-keyboard-open\s*\{[^}]*padding-bottom:\s*calc\(var\(--kb-h,\s*0px\)\s*\+\s*20rpx\);/.test(appWxss),
      'app.wxss .sheet.is-keyboard-open 应使用 padding-bottom 预留键盘高度');

    const homeWxss = fs.readFileSync(path.join(ROOT, 'components/tab-home/tab-home.wxss'), 'utf8');
    assert(!/^\s*\.sheet__head\s+\.sheet__close\b/m.test(homeWxss),
      'tab-home.wxss 不应有未限定作用域的 .sheet__head .sheet__close');
    assert(homeWxss.includes('.sheet--status-flow .sheet__actions + .sheet__close'),
      'tab-home.wxss 应限定 .sheet--status-flow .sheet__actions + .sheet__close');

    const calWxss = fs.readFileSync(path.join(ROOT, 'components/tab-calendar/tab-calendar.wxss'), 'utf8');
    assert(/\.cal-textarea\s*\{[^}]*height:\s*148rpx;/.test(calWxss),
      'tab-calendar.wxss .cal-textarea 应显式设置 height 避免默认过撑');

    const ledgerWxss = fs.readFileSync(path.join(ROOT, 'pages/ledger/ledger.wxss'), 'utf8');
    assert(/\.ledger-textarea\s*\{[^}]*height:\s*148rpx;/.test(ledgerWxss),
      'ledger.wxss .ledger-textarea 应显式设置 height 避免默认过撑');

    const schedWxss = fs.readFileSync(path.join(ROOT, 'components/tab-schedule/tab-schedule.wxss'), 'utf8');
    assert(/\.sheet\.is-keyboard-open\s+\.imp-view-pane\s*\{[^}]*flex:\s*1;[^}]*min-height:\s*0;/.test(schedWxss),
      'tab-schedule.wxss 应在键盘打开时收缩 .imp-view-pane 避免导入编辑按钮被挤出');
  });

  console.log('\n通过 ' + passed + ' 项键盘避让测试');
}

main().catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});
