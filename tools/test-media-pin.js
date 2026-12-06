/** 图片持久化及置顶的页面回归。运行：node tools/test-media-pin.js */
const assert = require('assert');
let passed = 0;

function runtime(cloud) {
  const fs = require('fs');
  const path = require('path');
  const storage = {};
  const files = new Set();
  const toasts = [];
  let pageConfig;
  let compConfig;
  const app = { globalData: {} };
  global.getApp = function () { return app; };
  global.Behavior = function (config) { return config; };
  global.Page = function (config) { pageConfig = config; compConfig = null; };
  global.Component = function (config) { compConfig = config; pageConfig = null; };
  global.wx = {
    cloud: cloud || null,
    getStorageSync: function (key) { return storage[key] || ''; },
    setStorageSync: function (key, value) { storage[key] = JSON.parse(JSON.stringify(value)); },
    showLoading: function () {},
    hideLoading: function () {},
    showToast: function (options) { toasts.push(options.title); },
    showModal: function (options) { options.success({ confirm: true }); },
    chooseMedia: async function () { return { tempFiles: [{ tempFilePath: 'tmp/photo.jpg' }] }; },
    getFileSystemManager: function () {
      return {
        saveFile: function (options) {
          const savedFilePath = 'saved/' + options.tempFilePath;
          files.add(savedFilePath);
          options.success({ savedFilePath: savedFilePath });
        },
        removeSavedFile: function (options) {
          files.delete(options.filePath);
          options.success({});
        },
      };
    },
  };
  ['../utils/store.js', '../utils/images.js', '../utils/tab-behavior.js'].forEach(function (name) {
    delete require.cache[require.resolve(name)];
  });
  const store = require('../utils/store.js');
  const images = require('../utils/images.js');
  function page(name) {
    const compFile = path.join(__dirname, '../components/tab-' + name + '/tab-' + name + '.js');
    const pageFile = path.join(__dirname, '../pages/' + name + '/' + name + '.js');
    const modulePath = fs.existsSync(compFile) ? compFile : pageFile;
    delete require.cache[require.resolve(modulePath)];
    require(modulePath);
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
      instance._observers = compConfig.observers || {};
      return instance;
    }
    const instance = Object.assign({}, pageConfig);
    instance.data = JSON.parse(JSON.stringify(pageConfig.data));
    instance.setData = function (patch, cb) {
      Object.assign(instance.data, patch);
      if (typeof cb === 'function') cb();
    };
    return instance;
  }
  return { store: store, images: images, files: files, toasts: toasts, page: page };
}

function cloudWith(get) {
  return {
    database: function () {
      return { collection: function () {
        return { doc: function () { return { get: get }; } };
      } };
    },
  };
}

async function check(name, fn) {
  await fn();
  passed += 1;
  console.log('  ✔ ' + name);
}

async function saveCalendarPin(page, id, pinned) {
  const index = page.data.list.findIndex(function (item) { return item._id === id; });
  page.openEdit({ currentTarget: { dataset: { index: index } } });
  if (page.data.formPinned !== pinned) page.toggleFormPin();
  await page.save();
  await page.refresh();
}

async function tick() {
  await new Promise(function (resolve) { setTimeout(resolve, 0); });
}

async function openLetter(r, query) {
  const p = r.page('letter');
  p.onLoad(query || {});
  await tick();
  return p;
}

async function saveTimelinePin(r, timeline, id, pinned) {
  const letter = await openLetter(r, { id: id, mode: 'edit' });
  letter.onPinChange({ detail: { value: pinned ? ['pinned'] : [] } });
  await letter.submit();
  await timeline.refresh();
}

function dragPhoto(page, from, to, cancel) {
  const rects = page.data.formPhotos.map((_, index) => ({ left: index % 5 * 60, top: Math.floor(index / 5) * 60, width: 54, height: 54 }));
  const touch = (index) => ({ clientX: rects[index].left + 27, clientY: rects[index].top + 27 });
  page.createSelectorQuery = function () { return {
    selectAll: function () { return this; },
    boundingClientRect: function (cb) { cb(rects); return this; },
    exec: function () {},
  }; };
  page.startPhotoDrag({ currentTarget: { dataset: { index: from } }, touches: [touch(from)] });
  page.dragPhoto({ touches: [touch(to)] });
  assert.strictEqual(page.data.photoDrag.to, to);
  if (cancel) page.cancelPhotoDrag();
  else page.finishPhotoDrag();
  assert.strictEqual(page.data.photoDrag, null);
}

async function main() {
  await check('足迹并入统一信笺：共享模板贴纸多图心情置顶、仅改正文不升版本、全部/路线同源展示及旧入口兼容跳转', async function () {
    const r = runtime();
    const redirects = [];
    global.wx.redirectTo = function (opts) { redirects.push(opts.url); };
    global.wx.navigateBack = function () {};
    const shim = r.page('footprint');
    shim.onLoad({});
    shim.onLoad({ id: 'fp9', mode: 'edit' });
    assert.deepStrictEqual(redirects, [
      '/pages/letter/letter?mode=compose&kind=footprint',
      '/pages/letter/letter?id=fp9&mode=edit',
    ]);

    const compose = await openLetter(r, { mode: 'compose', kind: 'footprint' });
    assert.equal(compose.data.isFootprint, true);
    compose.onPlaceInput({ detail: { value: '湖边' } });
    compose.onTextInput({ detail: { value: '出发' } });
    compose.onDateChange({ detail: { value: '2026-03-05' } });
    compose.pickTemplate({ currentTarget: { dataset: { id: 'custom' } } });
    compose.pickJournalPaper({ currentTarget: { dataset: { id: 'sage', space: false } } });
    compose.pickSticker({ currentTarget: { dataset: { id: 'flower-kitten' } } });
    await compose.choosePhoto();
    await compose.choosePhoto();
    assert.equal(compose.data.formPhotos.length, 2);
    compose.adjustCover({ detail: { src: 'saved/tmp/photo.jpg', x: 22, y: 78 } });
    assert.equal(compose.data.formPhotos[0].x, 22);
    compose.pickMood({ currentTarget: { dataset: { mood: 'happy' } } });
    compose.onPinChange({ detail: { value: ['pinned'] } });
    compose.pickFont({ currentTarget: { dataset: { id: 'cute' } } });
    await compose.submit();

    const tab = r.page('timeline');
    await tab.refresh();
    assert.equal(tab.data.footprints.length, 1);
    const fpId = tab.data.footprints[0]._id;

    const reader = await openLetter(r, { id: fpId });
    assert.equal(reader.data.mode, 'view');
    assert.equal(reader.data.viewItem.place, '湖边');
    assert.equal(reader.data.viewItem.photos.length, 2);
    assert.equal(reader.data.viewItem.photos[0].x, 22);
    assert.equal(reader.data.viewItem.mood, '开心');
    assert.ok(reader.data.viewItem.pinnedAt > 0);
    assert.equal(reader.data.viewItem.templateId, 'custom');
    assert.equal(reader.data.viewItem.journal.paperId, 'sage');
    assert.equal(reader.data.viewItem.journal.layers.length, 1);
    assert.equal(reader.data.viewItem.footprintFonts.momo, 'cute');
    assert.equal(reader.data.viewItem.dualNotes[0].text, '出发');
    assert.equal(reader.data.footprintRevision, 0);

    // 仅修改个人正文和字体：走 note 分支，不增加 footprintRevision
    reader.enterEdit();
    reader.onTextInput({ detail: { value: '看夕阳' } });
    reader.pickFont({ currentTarget: { dataset: { id: 'handwrite' } } });
    await reader.submit();
    assert.equal(reader.data.mode, 'view');
    assert.deepEqual(reader.data.viewItem.footprintNotes, { momo: '看夕阳', ta: '' });
    assert.equal(reader.data.viewItem.footprintFonts.momo, 'handwrite');
    assert.equal(reader.data.footprintRevision, 0);

    // 删除第二张图并顺带改文案：走 details 分支，递增 footprintRevision
    reader.enterEdit();
    reader.removePhotoAt(1);
    reader.onTextInput({ detail: { value: '晚霞' } });
    await reader.submit();
    assert.equal(reader.data.mode, 'view');
    assert.equal(reader.data.viewItem.photos.length, 1);
    assert.equal(reader.data.viewItem.footprintNotes.momo, '晚霞');
    assert.equal(reader.data.footprintRevision, 1);

    await r.store.addItem('timeline', { date: '2026-03-10', text: '日常' });
    await tab.refresh();
    assert.equal(tab.data.footprints.length, 1);
    assert.equal(tab.data.footprints[0].photoCount, 1);
    assert.equal(tab.data.footprints[0]._id, fpId);
    assert.equal(tab.data.displayGroups[0].key, 'pinned');
    assert.equal(tab.data.displayGroups[0].items[0]._id, fpId);
    assert.equal(tab.data.displayGroups[0].items[0].dualNotes[0].text, '晚霞');
    assert.equal(tab.data.groups[0].items.length, 1);

    // 删除足迹一并清理本地存储和视图记录
    reader.removeItem();
    await tick();
    assert.equal(await r.store.loadTimelineRecord(fpId), null);
  });
  await check('本地图片保存为持久路径，删除时不调用云端', async function () {
    const r = runtime();
    const path = await r.images.save('tmp/a.jpg', 'cloud/a.jpg');
    assert.strictEqual(path, 'saved/tmp/a.jpg');
    assert.ok(r.files.has(path));
    await r.images.remove(path);
    assert.ok(!r.files.has(path));
  });

  await check('云端上传保存返回的 fileID', async function () {
    const cloud = cloudWith(async function () { return { data: {} }; });
    cloud.callFunction = async function (options) {
      if (options && options.data && options.data.action === 'getSession') {
        return { result: { ok: true, paired: true, coupleId: 'space-1' } };
      }
      return { result: { ok: true } };
    };
    cloud.uploadFile = async function (options) {
      assert.strictEqual(options.filePath, 'tmp/a.jpg');
      assert.strictEqual(options.cloudPath, 'couples/space-1/timeline/a.jpg');
      return { fileID: 'cloud://a.jpg' };
    };
    const r = runtime(cloud);
    assert.strictEqual(await r.images.save('tmp/a.jpg', 'timeline/a.jpg'), 'cloud://a.jpg');
    assert.strictEqual(r.files.size, 0);
  });

  await check('云端无权限时报告失败，不假装保存到本地', async function () {
    const error = { errMsg: 'STORAGE_EXCEED_AUTHORITY permission denied' };
    const cloud = cloudWith(async function () { return { data: {} }; });
    cloud.callFunction = async function (options) {
      if (options && options.data && options.data.action === 'getSession') {
        return { result: { ok: true, paired: true, coupleId: 'space-1' } };
      }
      return { result: { ok: true } };
    };
    cloud.uploadFile = async function () { throw error; };
    const r = runtime(cloud);
    await assert.rejects(r.images.save('tmp/a.jpg', 'timeline/a.jpg'), function (e) { return e === error; });
    assert.strictEqual(r.images.errorTitle(error), '图片存储无权限');
    assert.strictEqual(r.files.size, 0);
  });

  await check('环境、集合和其他错误不能被误判成文档缺失', async function () {
    for (const msg of ['environment does not exist', 'collection not exist', 'request failed -1']) {
      const r = runtime(cloudWith(async function () { throw { errMsg: msg }; }));
      assert.strictEqual(await r.store.ensureMode(), false, msg);
    }
    const r = runtime(cloudWith(async function () { throw { errMsg: 'document does not exist' }; }));
    assert.strictEqual(await r.store.ensureMode(), true);
  });

  await check('本地空间不足时不保存会失效的临时路径', async function () {
    const r = runtime();
    wx.getFileSystemManager = function () {
      return { saveFile: function (options) { options.fail({ errMsg: 'storage quota exceeded' }); } };
    };
    await assert.rejects(r.images.save('tmp/a.jpg', 'a.jpg'));
    assert.strictEqual(r.images.errorTitle({ errMsg: 'storage quota exceeded' }), '图片存储空间不足');
  });

  await check('时光本地配图：选择、预览、保存、重新进入后仍可读取', async function () {
    const r = runtime();
    const letter = await openLetter(r, { mode: 'compose' });
    letter.setData({ today: '2026-11-17', formDate: '2026-11-17' });
    await letter.choosePhoto();
    assert.deepStrictEqual(letter.data.formPhotos, [{ url: 'saved/tmp/photo.jpg', preview: 'saved/tmp/photo.jpg', x: 50, y: 50 }]);
    assert.strictEqual(letter.data.photoUploading, false);
    letter.setData({ formText: '配图测试' });
    await letter.submit();
    const again = r.page('timeline');
    await again.refresh();
    assert.strictEqual(again.data.list[0].photoUrl, 'saved/tmp/photo.jpg');
    assert.ok(r.files.has(again.data.list[0].photoUrl));
  });

  await check('时光多张配图可排序，第一张和取景同步到列表，阅读可查看原图', async function () {
    const r = runtime();
    const letter = await openLetter(r, { mode: 'compose' });
    wx.chooseMedia = async function () { return { tempFiles: [{ tempFilePath: 'tmp/a.jpg' }, { tempFilePath: 'tmp/b.jpg' }] }; };
    await letter.choosePhoto();
    dragPhoto(letter, 1, 0, true);
    assert.strictEqual(letter.data.formPhotos[0].url, 'saved/tmp/a.jpg');
    dragPhoto(letter, 1, 0);
    letter.adjustCover({ detail: { src: 'saved/tmp/b.jpg', x: 60, y: 12 } });
    letter.setData({ formText: '多张配图' });
    await letter.submit();

    const timeline = r.page('timeline');
    await timeline.refresh();
    const item = timeline.data.list[0];
    assert.strictEqual(item.photoUrl, 'saved/tmp/b.jpg');
    assert.deepStrictEqual(item.coverPhoto, { url: 'saved/tmp/b.jpg', x: 60, y: 12 });

    const reader = await openLetter(r, { id: item._id });
    let preview;
    wx.previewImage = function (options) { preview = options; };
    reader.previewPhoto({ detail: { url: 'saved/tmp/a.jpg' } });
    assert.deepStrictEqual(preview, { urls: ['saved/tmp/b.jpg', 'saved/tmp/a.jpg'], current: 'saved/tmp/a.jpg' });
    reader.enterEdit();
    dragPhoto(reader, 0, 1);
    dragPhoto(reader, 1, 0);
    assert.strictEqual(reader.data.formPhotos[0].y, 12);
    reader.removeSelectedPhoto();
    await reader.submit();
    await timeline.refresh();
    assert.deepStrictEqual(timeline.data.list[0].coverPhoto, { url: 'saved/tmp/a.jpg', x: 50, y: 50 });
  });

  await check('跨行拖动缩略图时，放手后才改变顺序', async function () {
    const r = runtime();
    const letter = await openLetter(r, { mode: 'compose' });
    const urls = Array.from({ length: 9 }, (_, index) => 'saved/' + index + '.jpg');
    letter.setData({ formPhotos: urls.map((url) => ({ url, preview: url, x: 50, y: 50 })) });
    dragPhoto(letter, 8, 1, true);
    assert.deepStrictEqual(letter.data.formPhotos.map((photo) => photo.url), urls);
    dragPhoto(letter, 8, 1);
    assert.deepStrictEqual(letter.data.formPhotos.map((photo) => photo.url), [urls[0], urls[8], ...urls.slice(1, 8)]);
    assert.strictEqual(letter.data.photoIndex, 1);
  });

  await check('拖动列表取景可以露出照片上方，同一张照片更新取景时不会重置', async function () {
    const src = 'saved/portrait.jpg';
    let config;
    const register = global.Component;
    global.Component = function (definition) { config = definition; };
    try {
      require('../components/cover-photo/cover-photo.js');
    } finally {
      global.Component = register;
    }
    let change;
    const frame = Object.assign({
      data: { src, x: 50, y: 50, cropStyle: '' },
      setData: function (patch) { Object.assign(this.data, patch); },
      createSelectorQuery: function () { return {
        select: function () { return this; },
        boundingClientRect: function (cb) { cb({ width: 160, height: 90 }); return this; },
        exec: function () {},
      }; },
      triggerEvent: function (type, payload) { change = { type, payload }; },
    }, config.methods);
    config.observers.src.call(frame, src);
    frame.onImageLoad({ detail: { width: 800, height: 1200 }, currentTarget: { dataset: { src } } });
    frame.startDrag({ touches: [{ clientX: 50, clientY: 40 }] });
    frame.drag({ touches: [{ clientX: 50, clientY: 100 }] });
    frame.endDrag();
    assert.strictEqual(change.type, 'focuschange');
    assert.strictEqual(change.payload.src, src);
    assert.strictEqual(change.payload.x, 50);
    assert.ok(change.payload.y > 0 && change.payload.y < 50);
    const crop = frame.data.cropStyle;
    config.observers.src.call(frame, src);
    assert.strictEqual(frame.data.cropStyle, crop);
    config.observers.src.call(frame, 'saved/next.jpg');
    assert.strictEqual(frame.data.cropStyle, '');
  });

  await check('相册本地批量图片：刷新后显示，删除后移除文件及记录', async function () {
    const r = runtime();
    const album = r.page('album-detail');
    album.setData({ albumId: 'album-1' });
    await album.upload([{ tempFilePath: 'tmp/a.jpg' }, { tempFilePath: 'tmp/b.jpg' }]);
    await album.refresh();
    assert.strictEqual(album.data.list.length, 2);
    assert.ok(album.data.urls.every(function (path) { return r.files.has(path); }));
    const id = album.data.list[0]._id;
    album.removeById(id);
    await new Promise(function (resolve) { setImmediate(resolve); });
    await album.refresh();
    assert.strictEqual(album.data.list.length, 1);
    assert.strictEqual(r.files.size, 1);
  });

  await check('取消选图时保留原配图，并释放处理中状态', async function () {
    const r = runtime();
    const letter = await openLetter(r, { mode: 'compose' });
    letter.setData({ formPhotos: [{ url: 'saved/old.jpg', preview: 'saved/old.jpg', x: 50, y: 50 }] });
    wx.chooseMedia = async function () { throw { errMsg: 'chooseMedia:fail cancel' }; };
    await letter.choosePhoto();
    assert.strictEqual(letter.data.formPhotos[0].url, 'saved/old.jpg');
    assert.strictEqual(letter.data.photoUploading, false);
    assert.strictEqual(r.toasts.length, 0);
  });

  await check('照片记录删除失败时保留原图，失去所属相册的照片仍可在未分类打开', async function () {
    const r = runtime();
    const detail = r.page('album-detail');
    detail.setData({ albumId: 'removed-album' });
    await detail.upload([{ tempFilePath: 'tmp/a.jpg' }]);
    await detail.refresh();
    r.store.removeItem = async function () { throw new Error('delete failed'); };
    detail.removeById(detail.data.list[0]._id);
    await tick();
    assert.ok(r.files.has('saved/tmp/a.jpg'));
    assert.ok(r.toasts.includes('删除失败'));

    const album = r.page('album');
    await album.refresh();
    assert.strictEqual(album.data.unfiledCount, 1);
    detail.setData({ albumId: '__unfiled__' });
    await detail.refresh();
    assert.deepStrictEqual(detail.data.urls, ['saved/tmp/a.jpg']);
  });

  await check('相册删除前读取照片失败时，保留相册和照片', async function () {
    let deleted = false;
    const album = { _id: 'album-1', name: '相册' };
    const cloud = { callFunction: async function (options) {
      const req = options.data;
      if (req.action === 'getSession') return { result: { ok: true, paired: true, coupleId: 'space-1' } };
      if (req.action === 'fetchAll' && req.collection === 'album') return { result: { ok: true, list: [album] } };
      if (req.action === 'fetchAll') throw new Error('network unavailable');
      if (req.action === 'removeItem') deleted = true;
      return { result: { ok: true } };
    } };
    const r = runtime(cloud);
    const tab = r.page('album');
    tab.setData({ albums: [album] });
    tab.removeAlbum({ currentTarget: { dataset: { id: album._id } } });
    await tick();
    assert.strictEqual(deleted, false);
    assert.strictEqual(tab.data.albums.length, 1);
    assert.ok(r.toasts.includes('删除失败'));
  });

  await check('云端图片记录写入失败必须向页面报错', async function () {
    const cloud = {
      callFunction: async function (options) {
        const req = options && options.data;
        if (req && req.action === 'getSession') {
          return { result: { ok: true, paired: true, coupleId: 'space-1' } };
        }
        return { result: { ok: false, code: 'FORBIDDEN', message: 'permission denied' } };
      },
    };
    const r = runtime(cloud);
    await assert.rejects(r.store.addItem('photo', { fileID: 'cloud://a.jpg' }), /permission denied/);
  });

  await check('日子置顶跨刷新持久化，取消后恢复日期排序，筛选仍有效', async function () {
    const r = runtime();
    const older = await r.store.addItem('milestone', { title: '过去', date: '2020-01-01' });
    const future = await r.store.addItem('milestone', { title: '未来', date: '2030-01-01' });
    const calendar = r.page('calendar');
    await calendar.refresh();
    assert.strictEqual(calendar.data.list[0]._id, future._id);
    await saveCalendarPin(calendar, older._id, true);
    assert.strictEqual(calendar.data.list[0]._id, older._id);
    const again = r.page('calendar');
    await again.refresh();
    assert.strictEqual(again.data.list[0]._id, older._id);
    again.applyTab('forward');
    assert.deepStrictEqual(again.data.list.map(function (m) { return m._id; }), [future._id]);
    again.applyTab('all');
    await saveCalendarPin(again, older._id, false);
    assert.strictEqual(again.data.list[0]._id, future._id);
    assert.strictEqual((await r.store.fetchAll('milestone')).find(function (m) { return m._id === older._id; }).pinnedAt, 0);
  });

  await check('日子按天数升降排序，列表长按拖动保留置顶、筛选与保存规则', async function () {
    const r = runtime();
    const time = require('../utils/time.js');
    const today = new Date();
    function addDay(title, offset, pinnedAt) {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
      return r.store.addItem('milestone', { title, date: time.formatDate(date), pinnedAt });
    }
    const pinnedOld = await addDay('置顶纪念', -6, 100);
    const pinnedNew = await addDay('置顶倒数', 2, 200);
    const past = await addDay('纪念日', -4, 0);
    const future = await addDay('倒数日', 10, 0);
    const eventToday = await addDay('今天', 0, 0);
    const calendar = r.page('calendar');
    const ids = items => items.map(item => item._id);
    const choose = mode => {
      calendar.openSortMenu();
      calendar.chooseSortMode({ currentTarget: { dataset: { mode } } });
    };
    calendar.createSelectorQuery = () => ({
      selectAll() { return this; },
      boundingClientRect(callback) {
        callback(calendar.data.list.map((_, index) => ({ top: index * 100, height: 84 })));
        return this;
      },
      exec() {},
    });
    const touch = index => ({ identifier: 0, clientY: index * 100 + 42 });
    const begin = item => {
      const index = calendar.data.list.findIndex(day => day._id === item._id);
      calendar.onSortTouchStart();
      calendar.startSortDrag({ currentTarget: { dataset: { index } }, touches: [touch(index)] });
    };
    const move = index => calendar.moveSortDrag({ touches: [touch(index)] });
    const drop = index => calendar.finishSortDrag({ changedTouches: [touch(index)] });
    const settle = () => new Promise(resolve => setTimeout(resolve, 230));
    let deletePrompt = 0;
    wx.showModal = () => { deletePrompt += 1; };
    await calendar.refresh();
    choose('ascending');
    assert.deepStrictEqual(ids(calendar.data.list), [pinnedNew._id, pinnedOld._id, eventToday._id, past._id, future._id]);
    begin(past);
    assert.strictEqual(calendar.data.dragDayId, '');
    assert.strictEqual(deletePrompt, 0);
    choose('descending');
    const descending = [pinnedOld._id, pinnedNew._id, future._id, past._id, eventToday._id];
    assert.deepStrictEqual(ids(calendar.data.list), descending);

    choose('manual');
    assert.strictEqual(calendar.data.sortMenu, false);
    begin(future);
    move(1);
    assert.deepStrictEqual(calendar.data.dragNeighborOffsets, []);
    drop(1);
    await settle();
    begin(eventToday);
    move(2);
    assert.deepStrictEqual(calendar.data.dragNeighborOffsets, [0, 0, 100, 100, 0], '上移时跨过的卡片一起下滑');
    move(4);
    assert.deepStrictEqual(calendar.data.dragNeighborOffsets, [0, 0, 0, 0, 0], '拖回原位时让位卡片回到原处');
    calendar.cancelSortDrag();
    begin(future);
    move(4);
    assert.deepStrictEqual(calendar.data.dragNeighborOffsets, [0, 0, 0, -100, -100], '下移时跨过的卡片一起上滑');
    calendar.cancelSortDrag();
    begin(past);
    move(2);
    assert.strictEqual(calendar.data.dragDayId, past._id);
    assert.deepStrictEqual(calendar.data.dragNeighborOffsets, [0, 0, 100, 0, 0]);
    assert.strictEqual(calendar.data.dragOffset, -100);
    calendar.cancelSortDrag();
    assert.deepStrictEqual(ids(calendar.data.all), descending);

    begin(past);
    move(2);
    const writeStorage = wx.setStorageSync;
    wx.setStorageSync = () => { throw new Error('本地空间不足'); };
    try {
      drop(2);
      assert.strictEqual(calendar.data.dragSettling, true);
      assert.deepStrictEqual(calendar.data.dragNeighborOffsets, []);
      assert.strictEqual(r.toasts[r.toasts.length - 1], '排序保存失败');
      assert.deepStrictEqual(ids(calendar.data.all), descending);
    } finally {
      wx.setStorageSync = writeStorage;
    }
    await settle();
    assert.strictEqual(calendar.data.dragDayId, '');
    begin(past);
    move(2.25);
    assert.strictEqual(calendar.data.dragOffset, -75);
    drop(2.25);
    assert.strictEqual(calendar.data.dragSettling, true);
    assert.strictEqual(calendar.data.dragOffset, -100, '松手后滑进空位');
    assert.deepStrictEqual(ids(calendar.data.all), descending, '动画期间保留原来的视图位置');
    await settle();
    begin(pinnedNew);
    drop(0);
    await settle();
    calendar.openEdit({ currentTarget: { dataset: { index: 0 } } });
    assert.strictEqual(calendar.data.editing, false, '拖放松手不打开编辑页');
    calendar.applyTab('backward');
    begin(eventToday);
    drop(1);
    await settle();
    const manual = [pinnedNew._id, pinnedOld._id, eventToday._id, future._id, past._id];
    assert.deepStrictEqual(ids(calendar.data.all), manual, '筛选中拖动不移动隐藏卡片');
    choose('default');
    choose('manual');
    assert.deepStrictEqual(ids(calendar.data.all), manual);
    const newDay = await addDay('新日子', 1, 0);
    const reopened = r.page('calendar');
    await reopened.refresh();
    assert.strictEqual(reopened.data.sortMode, 'manual');
    assert.deepStrictEqual(ids(reopened.data.list), manual.concat(newDay._id));
    reopened.openEdit({ currentTarget: { dataset: { index: 0 } } });
    reopened.removeEditedDay();
    assert.strictEqual(deletePrompt, 1, '删除确认仍可从编辑页打开');

    r.store.getCoupleId = () => 'another-space';
    await reopened.refresh();
    assert.strictEqual(reopened.data.sortMode, 'default');
  });

  await check('时光置顶跨月份显示，不重复进入月列表，取消后恢复归属月份', async function () {
    const r = runtime();
    const old = await r.store.addItem('timeline', {
      date: '2025-01-02', text: '旧记录', who: 'momo', visibility: 'self', photoUrl: 'saved/photo.jpg',
    });
    const recent = await r.store.addItem('timeline', { date: '2026-11-17', text: '新记录', who: 'momo' });
    const timeline = r.page('timeline');
    await timeline.refresh();
    timeline.jumpMonth(1);
    await saveTimelinePin(r, timeline, recent._id, true);
    assert.strictEqual(timeline.data.groups[timeline.data.monthIndex].key, '2025-1');
    await saveTimelinePin(r, timeline, old._id, true);
    const again = r.page('timeline');
    await again.refresh();
    assert.strictEqual(again.data.groups.length, 0);
    assert.strictEqual(again.data.displayGroups.length, 1);
    assert.strictEqual(again.data.displayGroups[0].isPinned, true);
    assert.strictEqual(again.data.displayGroups[0].items.length, 2);
    const pinned = again.data.list.find(function (entry) { return entry._id === old._id; });
    assert.strictEqual(pinned.visibility, 'self');
    assert.strictEqual(pinned.photoUrl, 'saved/photo.jpg');
    await saveTimelinePin(r, again, old._id, false);
    assert.strictEqual(again.data.groups[0].key, '2025-1');
    assert.strictEqual(again.data.groups[0].items[0]._id, old._id);
    assert.strictEqual(again.data.displayGroups[0].items.length, 1);
    const saved = (await r.store.fetchAll('timeline')).find(function (entry) { return entry._id === old._id; });
    assert.strictEqual(saved.pinnedAt, 0);
  });

  await check('日子按日期自动归类，每年重复可保存、回填和取消', async function () {
    const r = runtime();
    const calendar = r.page('calendar');
    await calendar.refresh();
    calendar.openAdd();
    calendar.onTitleInput({ detail: { value: '今日纪念' } });
    assert.strictEqual(calendar.data.previewInfo.dir, 'backward');
    assert.strictEqual(calendar.data.formRepeat, false);
    await calendar.save();
    await calendar.refresh();
    assert.strictEqual(calendar.data.list[0].info.dir, 'backward');
    assert.strictEqual(calendar.data.list[0].info.mainText, '今天');

    calendar.openEdit({ currentTarget: { dataset: { index: 0 } } });
    calendar.onDateChange({ detail: { value: '1999-03-14' } });
    assert.strictEqual(calendar.data.previewInfo.dir, 'backward');
    calendar.onRepeatChange({ detail: { value: ['repeat'] } });
    assert.strictEqual(calendar.data.previewInfo.dir, 'forward');
    await calendar.save();
    await calendar.refresh();
    assert.deepStrictEqual(calendar.data.counts, { all: 1, backward: 0, forward: 1 });
    calendar.openEdit({ currentTarget: { dataset: { index: 0 } } });
    assert.strictEqual(calendar.data.formRepeat, true);
    calendar.onRepeatChange({ detail: { value: [] } });
    assert.strictEqual(calendar.data.previewInfo.dir, 'backward');
    await calendar.save();
    await calendar.refresh();
    const [saved] = await r.store.fetchAll('milestone');
    assert.strictEqual(saved.repeat, false);
    assert.strictEqual(saved.date, '1999-03-14');
    assert.strictEqual(saved.dir, undefined);
    assert.deepStrictEqual(calendar.data.counts, { all: 1, backward: 1, forward: 0 });
  });

  await check('云端置顶保存失败时保留编辑草稿，列表原状态不变', async function () {
    const cloud = {
      callFunction: async function (options) {
        const req = options && options.data;
        if (req && req.action === 'getSession') {
          return { result: { ok: true, paired: true, coupleId: 'space-1' } };
        }
        return { result: { ok: false, code: 'FORBIDDEN', message: 'permission denied' } };
      },
    };
    const r = runtime(cloud);
    const calendar = r.page('calendar');
    calendar.setData({
      all: [{ _id: 'day-1', pinnedAt: 0 }], editing: true, today: '2026-11-17',
      formId: 'day-1', formTitle: '日子', formDate: '2026-11-17', formPinned: true,
    });
    await calendar.save();
    assert.strictEqual(calendar.data.all[0].pinnedAt, 0);
    assert.strictEqual(calendar.data.editing, true);
    assert.strictEqual(calendar.data.formPinned, true);
    assert.deepStrictEqual(r.toasts, ['保存失败']);
  });

  await check('置顶只随表单保存生效，取消编辑不落库，编辑已有置顶不改变时间', async function () {
    const r = runtime();
    const item = await r.store.addItem('milestone', { title: '纪念日', date: '2026-11-17', pinnedAt: 12345 });
    const calendar = r.page('calendar');
    await calendar.refresh();
    calendar.openEdit({ currentTarget: { dataset: { index: 0 } } });
    assert.strictEqual(calendar.data.formPinned, true);
    calendar.toggleFormPin();
    calendar.closeForm();
    assert.strictEqual((await r.store.fetchAll('milestone'))[0].pinnedAt, 12345);
    calendar.openEdit({ currentTarget: { dataset: { index: 0 } } });
    calendar.setData({ formTitle: '新标题' });
    await calendar.save();
    const saved = (await r.store.fetchAll('milestone'))[0];
    assert.strictEqual(saved._id, item._id);
    assert.strictEqual(saved.pinnedAt, 12345);
    calendar.openAdd();
    assert.strictEqual(calendar.data.formPinned, false);
    assert.strictEqual(calendar.data.formPinnedAt, 0);

    const entry = await r.store.addItem('timeline', { text: '记录', date: '2026-11-17', who: 'momo', pinnedAt: 54321 });
    const l1 = await openLetter(r, { id: entry._id, mode: 'edit' });
    l1.onPinChange({ detail: { value: [] } });
    // 未点保存直接离开，不改存储
    assert.strictEqual((await r.store.fetchAll('timeline'))[0].pinnedAt, 54321);
    const l2 = await openLetter(r, { id: entry._id, mode: 'edit' });
    await l2.submit();
    assert.strictEqual((await r.store.fetchAll('timeline'))[0].pinnedAt, 54321);
    const l3 = await openLetter(r, { mode: 'compose' });
    assert.strictEqual(l3.data.formPinned, false);
    assert.strictEqual(l3.data.formPinnedAt, 0);
  });

  await check('私密开关切换清除定时，不再触发振动；公开日期行持续占位', async function () {
    const fs = require('fs');
    const path = require('path');
    const r = runtime();
    let vibrations = 0;
    wx.vibrateShort = function () { vibrations += 1; };
    const letter = await openLetter(r, { mode: 'compose' });
    letter.setData({ formVisibleAt: 1, formVisibleAtText: '11月17日' });
    letter.toggleVisibility();
    assert.strictEqual(letter.data.formVisibility, 'self');
    assert.strictEqual(letter.data.formVisibleAt, 0);
    letter.toggleVisibility();
    assert.strictEqual(letter.data.formVisibility, 'both');
    assert.strictEqual(vibrations, 0);
    const markup = fs.readFileSync(path.join(__dirname, '../pages/letter/letter.wxml'), 'utf8');
    assert.ok(/<view class="timer \{\{/.test(markup));
    assert.ok(!/<view[^>]*wx:if="\{\{formVisibility === 'both'\}\}"[^>]*class="timer"/.test(markup));
  });

  await check('时光心情可不选且支持再次点击取消，无心情记录编辑回填为空', async function () {
    const r = runtime();
    const letter = await openLetter(r, { mode: 'compose' });
    letter.setData({ today: '2026-11-17', formDate: '2026-11-17' });
    assert.strictEqual(letter.data.formMood, '');
    letter.pickMood({ currentTarget: { dataset: { mood: 'happy' } } });
    assert.strictEqual(letter.data.formMood, 'happy');
    letter.pickMood({ currentTarget: { dataset: { mood: 'happy' } } });
    assert.strictEqual(letter.data.formMood, '');
    letter.setData({ formText: '无心情测试' });
    await letter.submit();
    const timeline = r.page('timeline');
    await timeline.refresh();
    assert.strictEqual(timeline.data.list[0].mood, '');
    const reEdit = await openLetter(r, { id: timeline.data.list[0]._id, mode: 'edit' });
    assert.strictEqual(reEdit.data.formMood, '');
  });

  await check('信笺阅读和写作预览都按顺序导出照片宫格，照片失败时不保存残缺海报', async function () {
    const r = runtime();
    const urls = ['saved/a.jpg', 'saved/b.jpg', 'saved/c.jpg'];
    const rec = await r.store.addItem('timeline', {
      who: 'momo', date: '2026-10-29', title: '秋信', text: '把信折好放进信封里。', templateId: 'calendar', fontId: 'cute', align: 'center',
      photoUrl: urls[0], photos: urls.map((url) => ({ url, x: 50, y: 50 })),
    });
    const letter = await openLetter(r, { id: rec._id });
    let exportedToAlbum = '';
    let exportedCount = 0;
    let failedSource = '';
    const images = [];
    const offsets = [];
    const ctxStub = {
      font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, textAlign: 'left', textBaseline: 'alphabetic',
      shadowColor: '', shadowBlur: 0, shadowOffsetY: 0,
      setTransform: function () {}, translate: function (x, y) { offsets.push([x, y]); },
      fillRect: function () {}, strokeRect: function () {},
      beginPath: function () {}, closePath: function () {}, moveTo: function () {}, lineTo: function () {},
      arcTo: function () {}, fill: function () {}, stroke: function () {},
      save: function () {}, restore: function () {}, clip: function () {},
      fillText: function () {}, drawImage: function (img, ...args) { images.push([img.src, ...args]); },
      measureText: function (s) { return { width: String(s || '').length * 10 }; },
    };
    const canvasStub = {
      width: 0, height: 0,
      getContext: function () { return ctxStub; },
      createImage: function () {
        let src;
        return {
          width: 300,
          height: 450,
          get src() { return src; },
          set src(value) { src = value; if (src === failedSource) this.onerror(); else this.onload(); },
        };
      },
    };
    const createCanvasQuery = function () {
      return {
        select: function () {
          return {
            fields: function () {
              return { exec: function (cb) { cb([{ node: canvasStub }]); } };
            },
          };
        },
      };
    };
    letter.createSelectorQuery = createCanvasQuery;
    wx.canvasToTempFilePath = function (opts) { exportedCount += 1; opts.success({ tempFilePath: 'tmp/poster.png' }); };
    wx.saveImageToPhotosAlbum = function (opts) { exportedToAlbum = opts.filePath; opts.success({}); };
    await letter.exportPoster();
    assert.strictEqual(exportedToAlbum, 'tmp/poster.png');
    assert.deepStrictEqual(images.map((draw) => draw[0]), urls);
    assert.strictEqual(offsets.length, 1);
    assert.ok(images.every((draw) => draw[2] === 75 && draw[6] + draw[8] < offsets[0][1]), '照片应居中裁为方格，并在信纸上方');
    assert.strictEqual(letter.data.exporting, false);
    assert.ok(r.toasts.indexOf('已保存到相册') >= 0);

    images.length = 0;
    letter.enterEdit();
    dragPhoto(letter, 2, 0);
    letter.createSelectorQuery = createCanvasQuery;
    await letter.exportPoster();
    assert.deepStrictEqual(images.map((draw) => draw[0]), [urls[2], urls[0], urls[1]]);

    failedSource = urls[1];
    await letter.exportPoster();
    assert.strictEqual(exportedCount, 2);
    assert.ok(r.toasts.includes('有照片加载失败，请重试'));
    assert.strictEqual(letter.data.exporting, false);
  });

  await check('首页与日子编辑预览的在一起天数一致，相册单次选图上限为 20 张', async function () {
    const r = runtime();
    const calendar = r.page('calendar');
    calendar.setData({ today: '2026-12-06' });
    calendar.openAdd();
    calendar.onTitleInput({ detail: { value: '在一起' } });
    calendar.onDateChange({ detail: { value: '2025-11-02' } });
    assert.strictEqual(calendar.data.previewInfo.heading, '在一起 已经');
    const date = '2025-11-02';
    const home = r.page('home');
    home.render({ startDate: date }, [{ title: '在一起', date: date }], [], [], new Map(), [], [], undefined, new Date(2026, 11, 6));
    assert.strictEqual(home.data.daysTogether, 399);
    assert.strictEqual(home.data.nextMilestone.mainText, '399');
    assert.strictEqual(calendar.data.previewInfo.mainText, '399');

    wx.getAppBaseInfo = function () { return { SDKVersion: '3.5.5' }; };
    const album = r.page('album-detail');
    assert.strictEqual(album.maxPickCount(), 20);
  });

  await check('留言页写便签弹层监听键盘高度并手动避让，关闭回落', async function () {
    const r = runtime();
    const message = r.page('message');
    message.onLoad();
    message.openCompose();
    assert.strictEqual(message.data.composing, true);
    message.onKbFocus({ detail: { height: 0 }, currentTarget: { dataset: { kbTarget: 'kb-msg-text' } } });
    message.onKbHeightChange({ detail: { height: 312 } });
    assert.strictEqual(message.data.keyboardHeight, 312);
    message.closeCompose();
    assert.strictEqual(message.data.composing, false);
    assert.strictEqual(message.data.keyboardHeight, 0);
    message.onUnload();
  });

  await check('留言页按最新在前展示日期时间，未读置顶并在拆开火漆后推进已读水位线', async function () {
    const r = runtime();
    const now = new Date();
    const yesterdayLate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 59, 0).getTime();
    const todayEarly = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 1, 0).getTime();
    const todaySameBucket = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 3, 0).getTime();
    const olderTa = await r.store.addItem('message', { from: 'ta', text: '昨晚最后一句', at: yesterdayLate });
    await r.store.addItem('message', { from: 'momo', text: '零点过两分', at: todayEarly });
    const newerTa = await r.store.addItem('message', { from: 'ta', text: '同日两分钟后', at: todaySameBucket });

    const message = r.page('message');
    message.onLoad();
    await message.refresh();
    assert.strictEqual(message.data.unreadCount, 2);
    assert.strictEqual(message.data.unreadList.length, 2);
    assert.strictEqual(message.data.readList.length, 1);
    assert.strictEqual(message.data.unreadList[0].timeText, '今天 00:03');
    assert.strictEqual(message.data.unreadList[1].timeText, '昨天 23:59');
    assert.strictEqual(message.data.readList[0].timeText, '今天 00:01');

    message.unsealMsg({ currentTarget: { dataset: { id: newerTa._id } } });
    assert.strictEqual(message.data.unreadCount, 1);
    assert.strictEqual(message.data.readList.length, 2);
    assert.strictEqual(r.store.getMessageSeenAt(), 0);

    message.unsealMsg({ currentTarget: { dataset: { id: olderTa._id } } });
    assert.strictEqual(message.data.unreadCount, 0);
    assert.strictEqual(message.data.readList.length, 3);
    assert.strictEqual(message.data.readList[0].timeText, '今天 00:03');
    assert.strictEqual(message.data.readList[1].timeText, '今天 00:01');
    assert.strictEqual(message.data.readList[2].timeText, '昨天 23:59');
    assert.strictEqual(r.store.getMessageSeenAt(), todaySameBucket);
    message.onUnload();
  });

  await check('乱序拆封后首页与重进留言页的未读一致，同时间的便签仍逐条拆封', async function () {
    const r = runtime();
    const t0 = Date.now() - 1000;
    const first = await r.store.addItem('message', { from: 'ta', text: '第一张', at: t0 });
    const second = await r.store.addItem('message', { from: 'ta', text: '第二张', at: t0 });
    const newest = await r.store.addItem('message', { from: 'ta', text: '最新一张', at: t0 + 1 });
    const message = r.page('message');
    message.onLoad();
    await message.refresh();
    await message.unsealMsg({ currentTarget: { dataset: { id: newest._id } } });
    message.onUnload();

    const home = r.page('home');
    assert.strictEqual(home.summarizeMessages(await r.store.fetchAll('message'), {}).unreadCount, 2);
    const reopened = r.page('message');
    reopened.onLoad();
    await reopened.refresh();
    assert.deepStrictEqual(new Set(reopened.data.unreadList.map((item) => item._id)), new Set([first._id, second._id]));
    await reopened.unsealMsg({ currentTarget: { dataset: { id: reopened.data.unreadList[0]._id } } });
    await reopened.refresh();
    assert.strictEqual(reopened.data.unreadCount, 1);
    assert.strictEqual(r.store.getMessageSeenAt(), 0);
    await reopened.unsealMsg({ currentTarget: { dataset: { id: reopened.data.unreadList[0]._id } } });
    assert.strictEqual(reopened.data.unreadCount, 0);
    assert.strictEqual(r.store.getMessageSeenAt(), t0 + 1);
    reopened.onUnload();
  });

  await check('留言页拆火漆触发原地揭封与 FLIP 平滑落位动效（零振动）', async function () {
    const r = runtime();
    let vibrateCalls = 0;
    wx.vibrateShort = function () { vibrateCalls += 1; };
    wx.vibrateLong = function () { vibrateCalls += 1; };

    const t0 = Date.now() - 300000;
    const olderTa = await r.store.addItem('message', { from: 'ta', text: '早一点的留言', at: t0 });
    const newerMe = await r.store.addItem('message', { from: 'momo', text: '我刚贴的', at: t0 + 60000 });
    const newestTa = await r.store.addItem('message', { from: 'ta', text: '最新一条未读', at: t0 + 120000 });

    const rectData = [
      { dataset: { id: newestTa._id }, top: 80, height: 80, width: 343 },
      { dataset: { id: olderTa._id }, top: 174, height: 80, width: 343 },
      { dataset: { id: newerMe._id }, top: 282, height: 80, width: 302 },
    ];
    wx.createSelectorQuery = function () {
      let cb = null;
      const q = {
        in: function () { return q; },
        selectAll: function () { return q; },
        fields: function (_opts, fn) { cb = fn; return q; },
        exec: function (execFn) {
          if (typeof cb === 'function') cb(rectData);
          if (typeof execFn === 'function') execFn([rectData]);
        },
      };
      return q;
    };

    const message = r.page('message');
    const snapshots = [];
    const origSetData = message.setData;
    message.setData = function (patch, cb) {
      origSetData.call(message, patch, cb);
      snapshots.push({
        unsealingId: message.data.unsealingId,
        flipPhase: message.data.flipPhase,
        slidingId: message.data.slidingId,
        unreadCount: message.data.unreadCount,
        list: (message.data.list || []).map(function (it) {
          return { _id: it._id, flipY: it.flipY, flipSx: it.flipSx };
        }),
      });
    };

    message.onLoad();
    await message.refresh();
    snapshots.length = 0;

    await message.unsealMsg({ currentTarget: { dataset: { id: olderTa._id } } });

    const peelSnap = snapshots.find(function (s) { return s.unsealingId === olderTa._id; });
    assert.ok(peelSnap, '应先触发火漆揭开态');

    const invertSnap = snapshots.find(function (s) { return s.flipPhase === 'invert'; });
    assert.ok(invertSnap, '应进入 FLIP invert 逆变换帧');
    assert.strictEqual(invertSnap.slidingId, olderTa._id);
    const invOlder = invertSnap.list.find(function (it) { return it._id === olderTa._id; });
    const invNewerMe = invertSnap.list.find(function (it) { return it._id === newerMe._id; });
    assert.ok(invOlder && invOlder.flipY < 0 && invOlder.flipSx > 1, '拆封卡片应从上方宽位平滑滑下');
    assert.ok(invNewerMe && invNewerMe.flipY > 0, '下方卡片应同步向上补位');

    const playSnap = snapshots.find(function (s) { return s.flipPhase === 'play'; });
    assert.ok(playSnap, '应进入 FLIP play 过渡帧');
    const playOlder = playSnap.list.find(function (it) { return it._id === olderTa._id; });
    assert.strictEqual(playOlder.flipY, 0);
    assert.strictEqual(playOlder.flipSx, 1);

    assert.strictEqual(message.data.flipPhase, '');
    assert.strictEqual(message.data.slidingId, '');
    assert.strictEqual(message.data.unsealingId, '');
    assert.strictEqual(message.data.unreadCount, 1);
    assert.strictEqual(vibrateCalls, 0);
    message.onUnload();
  });

  await check('时光页默认跳转到本月，手动翻月在同页刷新保留，重进标签或跨月重置回本月', async function () {
    const r = runtime();
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;
    const prevDateObj = new Date(curYear, now.getMonth() - 1, 15);
    const nextDateObj = new Date(curYear, now.getMonth() + 1, 15);
    const pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
    const fmt = function (d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
    const curKey = curYear + '-' + curMonth;
    const prevKey = prevDateObj.getFullYear() + '-' + (prevDateObj.getMonth() + 1);

    await r.store.addItem('timeline', { date: fmt(prevDateObj), text: '上月记录', who: 'momo' });
    await r.store.addItem('timeline', { date: fmt(now), text: '本月记录', who: 'momo' });
    await r.store.addItem('timeline', { date: fmt(nextDateObj), text: '下月计划', who: 'momo' });

    const timeline = r.page('timeline');
    await timeline.refresh();
    assert.strictEqual(timeline.data.groups[timeline.data.monthIndex].key, curKey);

    // 手动切到上个月后，同页普通刷新应保留当前浏览月份
    const prevIdx = timeline.data.groups.findIndex(function (g) { return g.key === prevKey; });
    assert.ok(prevIdx >= 0);
    timeline.jumpMonth(prevIdx);
    assert.strictEqual(timeline.data.groups[timeline.data.monthIndex].key, prevKey);
    await timeline.refresh();
    assert.strictEqual(timeline.data.groups[timeline.data.monthIndex].key, prevKey);

    // 切走再切回（active: false -> true），先切回本月再刷新，也保持在本月
    timeline._observers.active.call(timeline, false);
    timeline._observers.active.call(timeline, true);
    assert.strictEqual(timeline.data.groups[timeline.data.monthIndex].key, curKey);
    await timeline.refresh();
    assert.strictEqual(timeline.data.groups[timeline.data.monthIndex].key, curKey);

    // 通过 enterTab 参数刷新同样重置回本月
    timeline.jumpMonth(prevIdx);
    assert.strictEqual(timeline.data.groups[timeline.data.monthIndex].key, prevKey);
    await timeline.refresh({ enterTab: true });
    assert.strictEqual(timeline.data.groups[timeline.data.monthIndex].key, curKey);

    // 跨自然月（_lastNowMonthKey 为非本月）刷新时自动切回本月
    timeline.jumpMonth(prevIdx);
    timeline._lastNowMonthKey = prevKey;
    await timeline.refresh();
    assert.strictEqual(timeline.data.groups[timeline.data.monthIndex].key, curKey);
  });

  await check('时光留声工具与全局播放控制：格式/大小校验、单例切换互斥与停播清理', async function () {
    runtime();
    const audioContexts = [];
    let audioOptCalled = false;
    global.wx.setInnerAudioOption = function (opts) {
      if (opts && opts.obeyMuteSwitch === false) audioOptCalled = true;
    };
    global.wx.createInnerAudioContext = function () {
      const listeners = {};
      const ctx = {
        src: '',
        duration: 42,
        currentTime: 0,
        playCalls: 0,
        pauseCalls: 0,
        stopCalls: 0,
        seekCalls: [],
        onPlay: fn => { listeners.play = fn; },
        onPause: fn => { listeners.pause = fn; },
        onStop: fn => { listeners.stop = fn; },
        onEnded: fn => { listeners.ended = fn; },
        onWaiting: fn => { listeners.waiting = fn; },
        onCanplay: fn => { listeners.canplay = fn; },
        onTimeUpdate: fn => { listeners.timeUpdate = fn; },
        onError: fn => { listeners.error = fn; },
        play: function () { ctx.playCalls += 1; if (listeners.play) listeners.play(); },
        pause: function () { ctx.pauseCalls += 1; if (listeners.pause) listeners.pause(); },
        stop: function () { ctx.stopCalls += 1; if (listeners.stop) listeners.stop(); },
        seek: function (sec) { ctx.currentTime = sec; ctx.seekCalls.push(sec); },
        destroy: function () {},
      };
      audioContexts.push(ctx);
      return ctx;
    };

    delete require.cache[require.resolve('../utils/timeline-voice.js')];
    const voice = require('../utils/timeline-voice.js');
    voice.resetPlaybackForTest();

    assert.strictEqual(voice.formatDuration(0), '00:00');
    assert.strictEqual(voice.formatDuration(65), '01:05');
    assert.strictEqual(voice.sanitizeName('  我的歌.M4A  '), '我的歌');
    assert.strictEqual(voice.validateLocalAudio({ path: 'tmp/a.mp3', name: 'a.mp3', size: 1024 }).ok, true);
    assert.strictEqual(voice.validateLocalAudio({ path: 'tmp/a.aac', name: 'a.aac', size: 1024 }).ok, true);
    assert.strictEqual(voice.validateLocalAudio({ path: 'tmp/a.txt', name: 'a.txt', size: 1024 }).ok, false);
    assert.strictEqual(voice.validateLocalAudio({ path: 'tmp/big.mp3', name: 'big.mp3', size: 16 * 1024 * 1024 }).ok, false);
    assert.deepStrictEqual(
      voice.fromRecord({ voiceUrl: 'cloud://x/voice.mp3', voiceDuration: 18, voiceName: '晴天.mp3' }),
      { url: 'cloud://x/voice.mp3', duration: 18, name: '晴天' }
    );

    const states = [];
    const unsub = voice.subscribe(s => states.push(s));
    voice.togglePlayback('https://a.test/1.mp3', 30);
    assert.strictEqual(audioOptCalled, true);
    assert.strictEqual(voice.getState().playing, true);
    assert.strictEqual(voice.getState().src, 'https://a.test/1.mp3');

    voice.seekPlayback('https://a.test/1.mp3', 15);
    assert.strictEqual(voice.getState().currentTime, 15);

    // 切换第二段留声时先停前一段
    voice.togglePlayback('https://a.test/2.mp3', 50);
    assert.strictEqual(audioContexts[0].stopCalls >= 1, true);
    assert.strictEqual(voice.getState().src, 'https://a.test/2.mp3');
    assert.strictEqual(voice.getState().playing, true);

    voice.stopPlayback();
    assert.strictEqual(voice.getState().playing, false);
    assert.strictEqual(voice.getState().src, '');
    unsub();
    voice.resetPlaybackForTest();
  });

  await check('离开信笺后清理迟到的音频上传，并跳过晚返回的选音频结果', async function () {
    const r = runtime();
    const letter = await openLetter(r, { mode: 'compose' });
    const manager = wx.getFileSystemManager();
    let finishUpload;
    wx.getFileSystemManager = () => ({
      ...manager,
      saveFile(options) { finishUpload = () => manager.saveFile(options); },
    });
    const uploading = letter.uploadVoiceFile('tmp/leaving.mp3', 12, '临时录音', 'mp3');
    await tick();
    letter.onUnload();
    finishUpload();
    await uploading;
    assert.strictEqual(r.files.has('saved/tmp/leaving.mp3'), false);
    assert.strictEqual(letter.data.formVoice, null);

    const otherLetter = await openLetter(r, { mode: 'compose' });
    let finishPicking;
    wx.getFileSystemManager = () => manager;
    wx.chooseMessageFile = () => new Promise((resolve) => { finishPicking = resolve; });
    const picking = otherLetter.chooseLocalVoice();
    otherLetter.onUnload();
    finishPicking({ tempFiles: [{ path: 'tmp/picked.mp3', name: 'picked.mp3', size: 1024 }] });
    await picking;
    assert.strictEqual(r.files.has('saved/tmp/picked.mp3'), false);
    assert.strictEqual(otherLetter.data.formVoice, null);
  });

  await check('保存信笺或足迹期间离开页面，留声文件按保存结果保留或清理', async function () {
    for (const [kind, failed] of [['timeline', false], ['footprint', false], ['timeline', true]]) {
      const r = runtime();
      const editor = await openLetter(r, { mode: 'compose', kind });
      if (kind === 'footprint') editor.setData({ formPlace: '公园' });
      await editor.uploadVoiceFile('tmp/saving.mp3', 12, '散步录音', 'mp3');
      const voiceUrl = editor.data.formVoice.url;
      const method = kind === 'footprint' ? 'mutateFootprint' : 'addItem';
      const runWrite = r.store[method];
      let finishSave;
      r.store[method] = function (...args) {
        return new Promise((resolve, reject) => {
          finishSave = failed ? () => reject(new Error('模拟本地写入失败')) : resolve;
        }).then(() => runWrite(...args));
      };
      const saving = editor.submit();
      await tick();
      editor.onUnload();
      assert.strictEqual(r.files.has(voiceUrl), true, kind + ' 保存完成前应保留音频');
      finishSave();
      await saving;
      const saved = await r.store.fetchAll('timeline');
      assert.strictEqual(saved.length, failed ? 0 : 1);
      if (!failed) assert.strictEqual(saved[0].voiceUrl, voiceUrl);
      assert.strictEqual(r.files.has(voiceUrl), !failed);
    }
  });

  await check('信笺页录音录制/暂停/继续/终止、本地上传、纯留声保存与时光展示停播闭环（零振动）', async function () {
    const r = runtime();
    let vibrateCalls = 0;
    global.wx.vibrateShort = function () { vibrateCalls += 1; };
    global.wx.vibrateLong = function () { vibrateCalls += 1; };
    global.wx.navigateBack = function () {};
    global.wx.getSetting = function (opts) { opts.success({ authSetting: { 'scope.record': true } }); };

    let recorderHandlers = {};
    let recorderState = { startOpts: null, paused: 0, resumed: 0, stopped: 0 };
    global.wx.getRecorderManager = function () {
      return {
        onStart: fn => { recorderHandlers.start = fn; },
        onPause: fn => { recorderHandlers.pause = fn; },
        onResume: fn => { recorderHandlers.resume = fn; },
        onStop: fn => { recorderHandlers.stop = fn; },
        onInterruptionBegin: fn => { recorderHandlers.interrupt = fn; },
        onError: fn => { recorderHandlers.error = fn; },
        start: function (opts) {
          recorderState.startOpts = opts;
          if (recorderHandlers.start) recorderHandlers.start();
        },
        pause: function () {
          recorderState.paused += 1;
          if (recorderHandlers.pause) recorderHandlers.pause();
        },
        resume: function () {
          recorderState.resumed += 1;
          if (recorderHandlers.resume) recorderHandlers.resume();
        },
        stop: function () {
          recorderState.stopped += 1;
          if (recorderHandlers.stop) {
            recorderHandlers.stop({ tempFilePath: 'tmp/rec-song.mp3', duration: 12400 });
          }
        },
      };
    };

    global.wx.createInnerAudioContext = function () {
      return {
        src: '',
        duration: 38,
        currentTime: 0,
        onPlay: function () {},
        onPause: function () {},
        onStop: function () {},
        onEnded: function () {},
        onWaiting: function () {},
        onCanplay: function (fn) { setTimeout(fn, 0); },
        onTimeUpdate: function () {},
        onError: function () {},
        play: function () {},
        pause: function () {},
        stop: function () {},
        seek: function () {},
        destroy: function () {},
      };
    };

    const letter = await openLetter(r, { mode: 'compose' });
    await letter.startVoiceRecord();
    assert.strictEqual(letter.data.voiceRecordState, 'recording');
    assert.strictEqual(recorderState.startOpts.format, 'mp3');

    letter.togglePauseVoiceRecord();
    assert.strictEqual(letter.data.voiceRecordState, 'paused');
    assert.strictEqual(recorderState.paused, 1);

    letter.togglePauseVoiceRecord();
    assert.strictEqual(letter.data.voiceRecordState, 'recording');
    assert.strictEqual(recorderState.resumed, 1);

    letter.stopVoiceRecord();
    await tick();
    assert.strictEqual(letter.data.voiceRecordState, 'idle');
    assert.strictEqual(recorderState.stopped, 1);
    assert.ok(letter.data.formVoice && letter.data.formVoice.url === 'saved/tmp/rec-song.mp3');
    assert.strictEqual(letter.data.formVoice.duration, 12);

    // 不合规格的本地音频拦截（保留原有录音）
    global.wx.chooseMessageFile = async function () {
      return { tempFiles: [{ path: 'tmp/bad.exe', name: 'bad.exe', size: 500 }] };
    };
    await letter.chooseLocalVoice();
    assert.strictEqual(letter.data.formVoice.url, 'saved/tmp/rec-song.mp3');

    // 选择合法本地录音并替换
    global.wx.chooseMessageFile = async function () {
      return { tempFiles: [{ path: 'tmp/local-wish.m4a', name: '生日快乐.m4a', size: 2048 }] };
    };
    await letter.chooseLocalVoice();
    assert.strictEqual(letter.data.formVoice.url, 'saved/tmp/local-wish.m4a');
    assert.strictEqual(letter.data.formVoice.name, '生日快乐');
    assert.strictEqual(letter.data.formVoice.duration, 38);

    // 纯留声（无正文无标题无配图）保存成功
    await letter.submit();
    await tick();

    const tl = r.page('timeline');
    await tl.refresh();
    assert.strictEqual(tl.data.list.length, 1);
    const savedItem = tl.data.list[0];
    assert.strictEqual(savedItem.hasVoice, true);
    assert.strictEqual(savedItem.voice.url, 'saved/tmp/local-wish.m4a');
    assert.strictEqual(savedItem.voice.name, '生日快乐');

    // 打开阅读层后关闭，触发 stopPlayback
    tl.measureCardRect = function (id, cb) { cb(null); };
    tl.openEntry({ currentTarget: { dataset: { id: savedItem._id } } });
    await tick();
    assert.strictEqual(tl.data.readerItem.voice.url, 'saved/tmp/local-wish.m4a');
    const voiceMod = require('../utils/timeline-voice.js');
    voiceMod.togglePlayback(savedItem.voice.url, savedItem.voice.duration);
    tl.closeReader();
    assert.strictEqual(voiceMod.getState().playing, false);

    assert.strictEqual(vibrateCalls, 0);
    letter.onUnload();
    voiceMod.resetPlaybackForTest();
  });

  console.log('\n通过 ' + passed + ' 项');
}

main().catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});
