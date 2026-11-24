/**
 * 约定页与首页约定入口的页面级模拟测试。
 *
 * 运行：node tools/test-promise.js
 */

const assert = require('assert');
const path = require('path');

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

async function checkAsync(name, fn) {
  try {
    await fn();
    console.log('  ✔ ' + name);
    passed += 1;
  } catch (error) {
    console.log('  ✘ ' + name + '\n      ' + error.message);
    failed += 1;
  }
}

function createRuntime() {
  const storage = {};
  const savedFiles = [];
  const removedFiles = [];
  const toasts = [];
  const navigated = [];
  const previewed = [];
  let vibrateCount = 0;
  let modalAnswer = true;
  let pickedFiles = [];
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
    previewImage: function (o) { previewed.push(o); },
    vibrateShort: function () { vibrateCount += 1; },
    nextTick: function (fn) { setTimeout(fn, 0); },
    showModal: function (o) {
      if (o && o.success) o.success({ confirm: modalAnswer });
    },
    chooseMedia: async function () {
      return { tempFiles: pickedFiles.slice() };
    },
    getFileSystemManager: function () {
      return {
        saveFile: function (o) {
          const fp = o.tempFilePath || o.filePath;
          const out = 'saved://' + fp;
          savedFiles.push(out);
          if (o.success) o.success({ savedFilePath: out });
        },
        removeSavedFile: function (o) {
          removedFiles.push(o.filePath);
          if (o.success) o.success();
        },
      };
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
    savedFiles,
    removedFiles,
    toasts,
    navigated,
    previewed,
    getVibrateCount: function () { return vibrateCount; },
    setModalAnswer: function (ans) { modalAnswer = ans; },
    setPickedFiles: function (files) { pickedFiles = files; },
    instantiatePage,
    ev,
  };
}

async function main() {
  console.log('\n【约定页：新增、拉钩、兑现、照片回收与失败回退】');
  const rt = createRuntime();
  delete require.cache[require.resolve('../utils/store.js')];
  const store = require('../utils/store.js');
  store.initCloud();

  // 预置一条对方发起的待我拉钩约定
  rt.storage.couple_local_state = {
    promise: [
      {
        _id: 'ta_1',
        who: 'ta',
        title: '去海边看日出',
        note: '带热奶茶',
        pinnedAt: 0,
        createdDate: '2026-11-22',
        myAgreed: false,
        taAgreed: true,
        done: false,
        doneDate: '',
        donePhoto: '',
        doneNotes: { momo: '', ta: '' },
        _createdAt: 1000,
      },
    ],
  };

  const page = rt.instantiatePage('pages/promise/promise.js');
  page.onLoad();
  await new Promise(function (r) { setTimeout(r, 40); });

  check('页面加载后待我拉钩排在列表且计数正确', function () {
    assert.strictEqual(page.data.loading, false);
    assert.strictEqual(page.data.counts.pending, 1);
    assert.strictEqual(page.data.counts.needMyAgree, 1);
    assert.strictEqual(page.data.list[0].state, 'need_my_agree');
  });

  // 拉钩
  await page.agreePromise(rt.ev({ id: 'ta_1' }));
  check('点击拉钩后双方均已拉钩且待我拉钩数清零', function () {
    assert.strictEqual(page.data.list[0].myAgreed, true);
    assert.strictEqual(page.data.list[0].taAgreed, true);
    assert.strictEqual(page.data.list[0].state, 'agreed');
    assert.strictEqual(page.data.counts.needMyAgree, 0);
  });

  // 新增约定 + 置顶
  page.openAdd();
  page.onTitleInput(rt.ev({}, '冬天一起去滑雪'));
  page.onNoteInput(rt.ev({}, '想去崇礼'));
  page.toggleFormPin();
  await page.saveEdit();
  check('新增约定并置顶后排在普通待兑现之前（全流程零振动）', function () {
    assert.strictEqual(page.data.editing, false);
    assert.strictEqual(page.data.counts.pending, 2);
    assert.strictEqual(page.data.pendingList[0].title, '冬天一起去滑雪');
    assert.ok(page.data.pendingList[0].pinnedAt > 0);
    assert.strictEqual(rt.getVibrateCount(), 0);
  });

  // 兑现时先上传图 A，再换图 B，最后取消关闭弹层：两张未保存临时图都应清理
  const skiId = page.data.pendingList[0]._id;
  page.openFulfill(rt.ev({ id: skiId }));
  const openedCheckingId = page.data.checkingId;
  rt.setPickedFiles([{ tempFilePath: 'tmp/unkept-a.jpg' }]);
  await page.chooseDonePhoto(rt.ev({ mode: 'fulfill' }));
  rt.setPickedFiles([{ tempFilePath: 'tmp/unkept-b.jpg' }]);
  await page.chooseDonePhoto(rt.ev({ mode: 'fulfill' }));
  page.closeFulfill();
  await new Promise(function (r) { setTimeout(r, 30); });
  check('点击完成触发纯视觉打勾反馈（无屏幕抖动），取消时清理未保存照片', function () {
    assert.strictEqual(openedCheckingId, skiId);
    assert.strictEqual(rt.getVibrateCount(), 0);
    assert.strictEqual(rt.removedFiles.includes('saved://tmp/unkept-a.jpg'), true);
    assert.strictEqual(rt.removedFiles.includes('saved://tmp/unkept-b.jpg'), true);
  });

  // 重新打开兑现弹层，上传正式照片并写一句话保存
  page.openFulfill(rt.ev({ id: skiId }));
  rt.setPickedFiles([{ tempFilePath: 'tmp/ski-final.jpg' }]);
  await page.chooseDonePhoto(rt.ev({ mode: 'fulfill' }));
  page.onDoneDateChange(rt.ev({}, '2026-11-24'));
  const dotDateAfterChange = page.data.fulfillDoneDateDot;
  page.onMyNoteInput(rt.ev({}, '超开心的一天'));
  const saveTask = page.saveFulfill();
  await new Promise(function (r) { setTimeout(r, 40); });
  const stampedMidCelebrate = page.data.fulfillStamped;
  page.closeFulfill(); // 盖章定格期间误触遮罩不应关闭弹层或误删已保存照片
  const stillOpenMidCelebrate = page.data.fulfilling;
  await saveTask;
  check('兑现确认先盖章庆祝再切至已兑现页，并高亮新兑现卡片（零振动）', function () {
    assert.strictEqual(dotDateAfterChange, '2026.11.24');
    assert.strictEqual(stampedMidCelebrate, true);
    assert.strictEqual(stillOpenMidCelebrate, true);
    assert.strictEqual(page.data.fulfilling, false);
    assert.strictEqual(page.data.tab, 'done');
    assert.strictEqual(page.data.justFulfilledId, skiId);
    assert.strictEqual(page.data.counts.done, 1);
    assert.strictEqual(page.data.list[0].donePhoto, 'saved://tmp/ski-final.jpg');
    assert.strictEqual(page.data.list[0].doneNotes.momo, '超开心的一天');
    assert.strictEqual(rt.removedFiles.includes('saved://tmp/ski-final.jpg'), false);
    assert.strictEqual(rt.getVibrateCount(), 0);
  });

  // 预览照片
  page.previewPhoto(rt.ev({ src: 'saved://tmp/ski-final.jpg' }));
  check('点击已兑现照片触发预览', function () {
    assert.strictEqual(rt.previewed.length, 1);
    assert.strictEqual(rt.previewed[0].current, 'saved://tmp/ski-final.jpg');
  });

  // 补写/修改我的一句话
  page.openNoteSheet(rt.ev({ id: skiId }));
  page.onQuickNoteInput(rt.ev({}, '下次再去高级道'));
  await page.saveMyNote();
  check('补写一句话弹层可更新我的一句话', function () {
    assert.strictEqual(page.data.noting, false);
    assert.strictEqual(page.data.doneList[0].doneNotes.momo, '下次再去高级道');
  });

  // 保存失败时保留草稿与弹层打开
  page.openEdit(rt.ev({ id: skiId }));
  page.onTitleInput(rt.ev({}, '保存会失败的新标题'));
  const origMutate = store.mutatePromise;
  store.mutatePromise = async function () {
    throw new Error('permission denied');
  };
  await page.saveEdit();
  store.mutatePromise = origMutate;
  check('保存失败时保留编辑草稿且不关闭弹层', function () {
    assert.strictEqual(page.data.editing, true);
    assert.strictEqual(page.data.formTitle, '保存会失败的新标题');
    assert.strictEqual(rt.toasts[rt.toasts.length - 1], '保存失败');
  });
  page.closeEdit();

  // 恢复待兑现应清理旧照片并切回待兑现页
  page.openEdit(rt.ev({ id: skiId }));
  rt.setModalAnswer(true);
  page.reopenPromise();
  await new Promise(function (r) { setTimeout(r, 40); });
  check('恢复待兑现后回到待兑现列表并清理旧照片', function () {
    assert.strictEqual(page.data.tab, 'pending');
    assert.strictEqual(page.data.counts.done, 0);
    assert.strictEqual(page.data.counts.pending, 2);
    assert.strictEqual(rt.removedFiles.includes('saved://tmp/ski-final.jpg'), true);
  });

  // 删除一条待兑现
  page.removeById(rt.ev({ id: skiId }));
  await new Promise(function (r) { setTimeout(r, 40); });
  check('删除约定后列表数量减少', function () {
    assert.strictEqual(page.data.counts.pending, 1);
  });

  // 兑现剩下的一条并带照片，然后验证切换与直接删除零振动并清理合影
  const ta1Id = page.data.pendingList[0]._id;
  page.openFulfill(rt.ev({ id: ta1Id }));
  rt.setPickedFiles([{ tempFilePath: 'tmp/done-del.jpg' }]);
  await page.chooseDonePhoto(rt.ev({ mode: 'fulfill' }));
  await page.saveFulfill();
  page.switchTab(rt.ev({ tab: 'pending' }));
  const clearedJustIdOnSwitch = page.data.justFulfilledId === '';
  page.switchTab(rt.ev({ tab: 'done' }));
  page.removeById(rt.ev({ id: ta1Id }));
  await new Promise(function (r) { setTimeout(r, 40); });
  check('从已兑现卡片直接删除时清理合影且全流程零振动抖动', function () {
    assert.strictEqual(clearedJustIdOnSwitch, true);
    assert.strictEqual(page.data.counts.done, 0);
    assert.strictEqual(page.data.counts.total, 0);
    assert.strictEqual(rt.removedFiles.includes('saved://tmp/done-del.jpg'), true);
    assert.strictEqual(rt.getVibrateCount(), 0);
  });
  page.onUnload();

  console.log('\n【约定页：拉钩原地变形、FLIP 下移滑动与失败回退】');
  rt.storage.couple_local_state.promise = [
    {
      _id: 'ta_1',
      who: 'ta',
      title: '一起看海',
      note: '',
      pinnedAt: 0,
      createdDate: '2026-11-24',
      myAgreed: false,
      taAgreed: true,
      done: false,
      doneDate: '',
      donePhoto: '',
      doneNotes: { momo: '', ta: '' },
      _createdAt: 2000,
    },
    {
      _id: 'ta_2',
      who: 'ta',
      title: '一起买花',
      note: '',
      pinnedAt: 0,
      createdDate: '2026-11-23',
      myAgreed: false,
      taAgreed: true,
      done: false,
      doneDate: '',
      donePhoto: '',
      doneNotes: { momo: '', ta: '' },
      _createdAt: 1000,
    },
  ];
  const page2 = rt.instantiatePage('pages/promise/promise.js');
  page2.onLoad();
  await new Promise(function (r) { setTimeout(r, 40); });

  const flipSnapshots = [];
  const origSetData2 = page2.setData;
  page2.setData = function (patch, cb) {
    origSetData2.call(page2, patch, function () {
      if (patch && (patch.flipPhase !== undefined || patch.agreeMorphId !== undefined || patch.agreeingId !== undefined)) {
        flipSnapshots.push({
          agreeingId: page2.data.agreeingId,
          agreeMorphId: page2.data.agreeMorphId,
          justAgreedId: page2.data.justAgreedId,
          agreeSlidingId: page2.data.agreeSlidingId,
          flipPhase: page2.data.flipPhase,
          order: (page2.data.list || []).map(function (x) { return x._id; }),
          flipYs: (page2.data.list || []).reduce(function (acc, x) { acc[x._id] = x.flipY || 0; return acc; }, {}),
        });
      }
      if (typeof cb === 'function') cb();
    });
  };
  page2.createSelectorQuery = function () {
    return {
      selectAll: function () { return this; },
      boundingClientRect: function (cb) {
        this._cb = cb;
        return this;
      },
      exec: function (execCb) {
        const rects = [
          { dataset: { id: 'ta_1' }, top: 0, height: 80 },
          { dataset: { id: 'ta_2' }, top: 100, height: 80 },
        ];
        if (this._cb) this._cb(rects);
        if (execCb) execCb([rects]);
      },
    };
  };

  const agreeTask = page2.onPendingAction(rt.ev({ id: 'ta_1' }));
  await new Promise(function (r) { setTimeout(r, 15); });
  const midTapAgreeing = page2.data.agreeingId;
  await new Promise(function (r) { setTimeout(r, 220); });
  const midMorphId = page2.data.agreeMorphId;
  const midJustAgreedId = page2.data.justAgreedId;
  const midOrder = (page2.data.list || []).map(function (x) { return x._id; });
  const midFirstAgreed = page2.data.list[0] && page2.data.list[0].myAgreed;
  const midFirstState = page2.data.list[0] && page2.data.list[0].state;
  await agreeTask;

  const invertSnap = flipSnapshots.find(function (s) { return s.flipPhase === 'invert'; });
  const playSnap = flipSnapshots.find(function (s) { return s.flipPhase === 'play'; });
  check('拉钩按顺序经历按下反馈、原地变形为完成态，再经 FLIP 滑到未拉钩下方（零振动）', function () {
    assert.strictEqual(midTapAgreeing, 'ta_1');
    assert.strictEqual(midMorphId, 'ta_1');
    assert.strictEqual(midJustAgreedId, 'ta_1');
    assert.deepStrictEqual(midOrder, ['ta_1', 'ta_2']);
    assert.strictEqual(midFirstAgreed, true);
    assert.strictEqual(midFirstState, 'agreed');
    assert.ok(invertSnap);
    assert.deepStrictEqual(invertSnap.order, ['ta_2', 'ta_1']);
    assert.strictEqual(invertSnap.agreeSlidingId, 'ta_1');
    assert.strictEqual(invertSnap.flipYs.ta_1, -100);
    assert.strictEqual(invertSnap.flipYs.ta_2, 100);
    assert.ok(playSnap);
    assert.deepStrictEqual(playSnap.order, ['ta_2', 'ta_1']);
    assert.strictEqual(playSnap.agreeSlidingId, 'ta_1');
    assert.strictEqual(playSnap.flipYs.ta_1, 0);
    assert.strictEqual(playSnap.flipYs.ta_2, 0);
    assert.deepStrictEqual(page2.data.list.map(function (x) { return x._id; }), ['ta_2', 'ta_1']);
    assert.strictEqual(page2.data.flipPhase, '');
    assert.strictEqual(page2.data.agreeSlidingId, '');
    assert.strictEqual(rt.getVibrateCount(), 0);
  });

  page2.onPendingAction(rt.ev({ id: 'ta_1' }));
  check('变形为完成态后点击同一按钮打开兑现卡片', function () {
    assert.strictEqual(page2.data.fulfilling, true);
    assert.strictEqual(page2.data.checkingId, 'ta_1');
    assert.strictEqual(page2.data.agreeMorphId, '');
  });
  page2.closeFulfill();

  const origMutate2 = store.mutatePromise;
  store.mutatePromise = async function () {
    throw new Error('network error');
  };
  await page2.agreePromise(rt.ev({ id: 'ta_2' }));
  store.mutatePromise = origMutate2;
  check('拉钩失败时清理动画状态并保留待拉钩原状', function () {
    assert.strictEqual(page2.data.agreeingId, '');
    assert.strictEqual(page2.data.agreeMorphId, '');
    assert.strictEqual(page2.data.justAgreedId, '');
    assert.strictEqual(page2.data.agreeSlidingId, '');
    assert.strictEqual(page2.data.flipPhase, '');
    assert.strictEqual(page2.findById('ta_2').state, 'need_my_agree');
    assert.strictEqual(rt.toasts[rt.toasts.length - 1], '操作失败');
  });
  page2.onUnload();

  console.log('\n【首页：约定入口摘要与容错降级】');
  rt.storage.couple_local_state.promise = [
    {
      _id: 'h1',
      who: 'ta',
      title: '一起看初雪',
      note: '',
      pinnedAt: 0,
      createdDate: '2026-11-24',
      myAgreed: false,
      taAgreed: true,
      done: false,
      doneDate: '',
      donePhoto: '',
      doneNotes: { momo: '', ta: '' },
      _createdAt: 200,
    },
    {
      _id: 'h2',
      who: 'momo',
      title: '去海边',
      note: '',
      pinnedAt: 0,
      createdDate: '2026-11-10',
      myAgreed: true,
      taAgreed: true,
      done: true,
      doneDate: '2026-11-12',
      donePhoto: '',
      doneNotes: { momo: '很蓝', ta: '' },
      _createdAt: 100,
    },
  ];
  const home = rt.instantiatePage('components/tab-home/tab-home.js');
  await home.refresh();
  home.goPromise();
  check('首页正确汇总约定进度与待我拉钩提醒并跳转约定页', function () {
    assert.strictEqual(home.data.loading, false);
    assert.strictEqual(home.data.promiseSummary.highlightTitle, '一起看初雪');
    assert.strictEqual(home.data.promiseSummary.needMyAgreeCount, 1);
    assert.strictEqual(home.data.promiseSummary.progressText, '1/2');
    assert.strictEqual(rt.navigated.includes('/pages/promise/promise'), true);
  });

  // 模拟云端尚未建 promise 集合时，首页不得整体崩溃
  const origFetchAll = store.fetchAll;
  store.fetchAll = async function (name) {
    if (name === 'promise') {
      const err = new Error('collection not exist');
      err.code = 'INVALID_COLLECTION';
      throw err;
    }
    return origFetchAll(name);
  };
  await home.refresh();
  store.fetchAll = origFetchAll;
  check('promise 集合未创建时首页仍正常加载且安全降级为空摘要', function () {
    assert.strictEqual(home.data.loading, false);
    assert.strictEqual(home.data.errorText, '');
    assert.strictEqual(home.data.promiseSummary.totalCount, 0);
    assert.strictEqual(home.data.promiseSummary.highlightTitle, '');
  });

  console.log('\n' + '='.repeat(50));
  console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项');
  if (failed > 0) process.exitCode = 1;
}

main().catch(function (err) {
  console.error(err);
  process.exitCode = 1;
});
