/**
 * 约定页：立下想一起做的事，双方拉钩确认，完成后贴 1 张照片并各自留一句话。
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const theme = require('../../utils/theme.js');
const images = require('../../utils/images.js');
const motion = require('../../utils/motion.js');
const promiseUtil = require('../../utils/promise.js');
const keyboard = require('../../utils/keyboard.js');

const PASS_THROUGH_ERROR_CODES = {
  INVALID_ARGS: true,
  FORBIDDEN: true,
  WRITE_CONFLICT: true,
  NOT_PAIRED: true,
  CLOUD_TRANSPORT: true,
  SERVER_ERROR: true,
  STORAGE_KEY_UNAVAILABLE: true,
  STORAGE_DECRYPT_FAILED: true,
  STORAGE_SCHEMA_UNSUPPORTED: true,
  LEGACY_ENCRYPTED_SPACE: true,
};

function errorTextOf(error, fallback) {
  const code = error && error.code;
  const msg = String((error && (error.errMsg || error.message)) || '');
  if (code === 'UNKNOWN_ACTION') return '请先重新部署云函数 coupleSync';
  if (code === 'INVALID_COLLECTION' || /collection.*not exist|-502005/i.test(msg)) {
    return '请先在云端创建 promise 集合';
  }
  if (code && PASS_THROUGH_ERROR_CODES[code] && error && error.message) {
    return error.message;
  }
  return fallback || '操作失败';
}

Page({
  data: {
    loading: true,
    errorText: '',

    tab: 'pending',
    tabAnimClass: '',
    tabs: [
      { key: 'pending', text: '待兑现' },
      { key: 'done', text: '已兑现' },
    ],
    pendingList: [],
    doneList: [],
    list: [],
    counts: { pending: 0, done: 0, total: 0, needMyAgree: 0 },

    momoName: '我',
    taName: 'Ta',
    momoAvatar: '',
    taAvatar: '',
    momoInitial: '我',
    taInitial: 'T',

    today: '',
    themeStyle: theme.buildThemeStyle('oat'),
    skinKey: theme.DEFAULT_SKIN,
    myTint: 'oat',
    taTint: 'rose',
    conceptLayout: false,

    editing: false,
    editingMounted: false,
    editingVisible: false,
    formId: '',
    formTitle: '',
    formNote: '',
    formPinned: false,
    formPinnedAt: 0,
    formDone: false,
    formDoneDate: '',
    formDonePhoto: '',
    formDonePhotoPreview: '',
    formMyNote: '',
    formTaNote: '',

    fulfilling: false,
    fulfillingMounted: false,
    fulfillingVisible: false,
    fulfillId: '',
    fulfillTitle: '',
    fulfillDoneDate: '',
    fulfillDoneDateDot: '',
    fulfillPhoto: '',
    fulfillPhotoPreview: '',
    fulfillMyNote: '',
    fulfillStamped: false,
    checkingId: '',
    justFulfilledId: '',
    agreeingId: '',
    agreeMorphId: '',
    justAgreedId: '',
    agreeSlidingId: '',
    flipPhase: '',

    noting: false,
    notingMounted: false,
    notingVisible: false,
    noteId: '',
    noteTitle: '',
    noteDraft: '',

    photoUploading: false,
    saving: false,
    ...keyboard.initialData(),
  },

  onLoad: function () {
    this._unloaded = false;
    this._agreeingId = '';
    this._agreeSeq = 0;
    this._agreeBeatCancel = null;
    this._agreeFlipCancel = null;
    this._fulfillBeatResolve = null;
    this._sessionUploadedPhotos = [];
    const app = getApp();
    const cachedProfile = app && app.globalData && app.globalData.profile;
    const t = theme.applyFromProfile(cachedProfile || null);
    this.setData({
      today: time.formatDate(new Date()),
      themeStyle: t.themeStyle,
      skinKey: t.skinKey,
      myTint: t.myTint,
      taTint: t.taTint,
      conceptLayout: theme.hasConceptLayout(t.skinKey),
    });
    theme.syncNavBar(t.myTheme);
    this.refresh();
  },

  onShow: function () {
    if (this._shownOnce) this.refresh();
    this._shownOnce = true;
  },

  onHide: function () {
    keyboard.reset(this);
  },

  onUnload: function () {
    this._unloaded = true;
    this._cancelAgreeMotion();
    if (typeof this._fulfillBeatResolve === 'function') {
      const done = this._fulfillBeatResolve;
      this._fulfillBeatResolve = null;
      done();
    }
    motion.clearTimers(this);
    this.cleanupUnusedSessionPhotos('');
  },

  onPullDownRefresh: function () {
    this.refresh().then(function () {
      wx.stopPullDownRefresh();
    });
  },

  onConceptBack: function () {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    if (pages && pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.reLaunch({ url: '/pages/main/main' });
  },

  noop: function () {},

  ...keyboard.methods,

  extOf: function (path) {
    const m = /\.([a-zA-Z0-9]+)$/.exec(String(path || ''));
    return m ? '.' + m[1].toLowerCase() : '.jpg';
  },

  trackSessionPhoto: function (fileID) {
    if (!fileID) return;
    if (!Array.isArray(this._sessionUploadedPhotos)) {
      this._sessionUploadedPhotos = [];
    }
    if (this._sessionUploadedPhotos.indexOf(fileID) < 0) {
      this._sessionUploadedPhotos.push(fileID);
    }
  },

  cleanupUnusedSessionPhotos: function (keptPhoto) {
    const list = Array.isArray(this._sessionUploadedPhotos) ? this._sessionUploadedPhotos : [];
    this._sessionUploadedPhotos = [];
    list.forEach(function (fileID) {
      if (fileID && fileID !== keptPhoto) {
        images.remove(fileID).catch(function () {});
      }
    });
  },

  findById: function (id) {
    if (!id) return null;
    const pending = this.data.pendingList || [];
    for (let i = 0; i < pending.length; i += 1) {
      if (pending[i] && pending[i]._id === id) return pending[i];
    }
    const done = this.data.doneList || [];
    for (let j = 0; j < done.length; j += 1) {
      if (done[j] && done[j]._id === id) return done[j];
    }
    return null;
  },

  async fetchViewData() {
    const results = await Promise.all([
      store.fetchAll('promise'),
      store.loadProfile(),
    ]);
    const raw = results[0];
    const profile = results[1];
    if (getApp() && getApp().globalData) {
      getApp().globalData.profile = profile;
    }

    const photoIds = (raw || []).map(function (item) {
      return item && item.done ? item.donePhoto : '';
    });
    const mediaUrls = await store.getMediaUrls(
      [profile.momoAvatar, profile.taAvatar].concat(photoIds)
    );
    const resolve = function (src) {
      return images.display(src, mediaUrls);
    };

    const split = promiseUtil.splitLists(raw);
    const attachSrc = function (item, extra) {
      return Object.assign({}, item, {
        donePhotoSrc: item.donePhoto ? resolve(item.donePhoto) : '',
      }, extra || null);
    };
    const pendingList = split.pending.map(function (item) {
      return attachSrc(item, { flipY: 0 });
    });
    const doneList = split.done.map(function (item) {
      return attachSrc(item);
    });
    const t = theme.applyFromProfile(profile);

    const momoName = profile.momoName || '我';
    const taName = profile.taName || 'Ta';
    return {
      today: time.formatDate(new Date()),
      pendingList: pendingList,
      doneList: doneList,
      counts: split.counts,
      momoName: momoName,
      taName: taName,
      momoAvatar: resolve(profile.momoAvatar),
      taAvatar: resolve(profile.taAvatar),
      momoInitial: momoName.slice(0, 1) || '我',
      taInitial: taName.slice(0, 1) || 'T',
      myTheme: t.myTheme,
      themeStyle: t.themeStyle,
      skinKey: t.skinKey,
      myTint: t.myTint,
      taTint: t.taTint,
      conceptLayout: theme.hasConceptLayout(t.skinKey),
    };
  },

  _buildViewPatch: function (snap, extra) {
    const activeTab = this.data.tab === 'done' ? 'done' : 'pending';
    const pendingList = extra && extra.pendingList ? extra.pendingList : snap.pendingList;
    const doneList = extra && extra.doneList ? extra.doneList : snap.doneList;
    return Object.assign({
      loading: false,
      errorText: '',
      today: snap.today,
      pendingList: pendingList,
      doneList: doneList,
      list: activeTab === 'done' ? doneList : pendingList,
      counts: snap.counts,
      momoName: snap.momoName,
      taName: snap.taName,
      momoAvatar: snap.momoAvatar,
      taAvatar: snap.taAvatar,
      momoInitial: snap.momoInitial,
      taInitial: snap.taInitial,
      themeStyle: snap.themeStyle,
      skinKey: snap.skinKey,
      myTint: snap.myTint,
      taTint: snap.taTint,
      conceptLayout: snap.conceptLayout,
    }, extra || null);
  },

  async refresh() {
    const seq = (this._refreshSeq || 0) + 1;
    this._refreshSeq = seq;
    this._agreeSeq = (this._agreeSeq || 0) + 1;
    this._cancelAgreeMotion();
    try {
      const snap = await this.fetchViewData();
      if (this._unloaded || seq !== this._refreshSeq) return;
      theme.syncNavBar(snap.myTheme);
      this.setData(this._buildViewPatch(snap, {
        tabAnimClass: '',
        agreeingId: '',
        agreeMorphId: '',
        justAgreedId: '',
        flipPhase: '',
        agreeSlidingId: '',
      }));
    } catch (error) {
      if (this._unloaded || seq !== this._refreshSeq) return;
      console.error('[promise] 加载失败', error);
      this.setData({
        loading: false,
        errorText: errorTextOf(error, '加载失败，下拉重试'),
      });
    }
  },

  switchTab: function (e) {
    const next = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab;
    if (next !== 'pending' && next !== 'done') return;
    if (next === this.data.tab) return;
    this._agreeSeq = (this._agreeSeq || 0) + 1;
    this._agreeingId = '';
    this._cancelAgreeMotion();
    motion.cancelTimer(this, 'justFulfilled');
    const pendingList = (this.data.pendingList || []).map(function (item) {
      return item && item.flipY ? Object.assign({}, item, { flipY: 0 }) : item;
    });
    const tabAnimClass = motion.triggerSwitchAnim(this, 'tabAnimClass', next === 'done' ? 'next' : 'prev');
    this.setData({
      tab: next,
      tabAnimClass: tabAnimClass,
      pendingList: pendingList,
      list: next === 'done' ? this.data.doneList : pendingList,
      justFulfilledId: '',
      agreeingId: '',
      agreeMorphId: '',
      justAgreedId: '',
      agreeSlidingId: '',
      flipPhase: '',
    });
  },

  openAdd: function () {
    this._sessionUploadedPhotos = [];
    motion.openSheet(this, 'editing', {
      formId: '',
      formTitle: '',
      formNote: '',
      formPinned: false,
      formPinnedAt: 0,
      formDone: false,
      formDoneDate: '',
      formDonePhoto: '',
      formDonePhotoPreview: '',
      formMyNote: '',
      formTaNote: '',
      photoUploading: false,
      saving: false,
    });
  },

  openEdit: function (e) {
    if (this._agreeingId) return;
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const item = this.findById(id);
    if (!item) return;
    this._sessionUploadedPhotos = [];
    const notes = item.doneNotes || {};
    motion.openSheet(this, 'editing', {
      formId: item._id,
      formTitle: item.title || '',
      formNote: item.note || '',
      formPinned: Boolean(item.pinnedAt),
      formPinnedAt: Number(item.pinnedAt) || 0,
      formDone: Boolean(item.done),
      formDoneDate: item.doneDate || this.data.today || time.formatDate(new Date()),
      formDonePhoto: item.donePhoto || '',
      formDonePhotoPreview: item.donePhotoSrc || '',
      formMyNote: notes.momo || '',
      formTaNote: notes.ta || '',
      photoUploading: false,
      saving: false,
    });
  },

  closeEdit: function () {
    this.cleanupUnusedSessionPhotos('');
    motion.closeSheet(this, 'editing');
  },

  onTitleInput: function (e) {
    this.setData({ formTitle: e.detail.value });
  },

  onNoteInput: function (e) {
    this.setData({ formNote: e.detail.value });
  },

  toggleFormPin: function () {
    this.setData({ formPinned: !this.data.formPinned });
  },

  onDoneDateChange: function (e) {
    const val = e.detail.value;
    if (this.data.fulfilling) {
      this.setData({
        fulfillDoneDate: val,
        fulfillDoneDateDot: promiseUtil.formatDotDate(val),
      });
    } else {
      this.setData({ formDoneDate: val });
    }
  },

  onMyNoteInput: function (e) {
    const val = e.detail.value;
    if (this.data.fulfilling) {
      this.setData({ fulfillMyNote: val });
    } else {
      this.setData({ formMyNote: val });
    }
  },

  onQuickNoteInput: function (e) {
    this.setData({ noteDraft: e.detail.value });
  },

  chooseDonePhoto: async function (e) {
    if (this.data.photoUploading) return;
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) ||
      (this.data.fulfilling ? 'fulfill' : 'edit');
    this.setData({ photoUploading: true });
    let loadingShown = false;
    try {
      const res = await wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sizeType: ['compressed'],
      });
      if (this._unloaded) return;
      const file = res && res.tempFiles && res.tempFiles[0];
      if (!file) return;

      wx.showLoading({ title: '上传中', mask: true });
      loadingShown = true;
      const ext = this.extOf(file.tempFilePath);
      const cloudPath = 'promise/' + Date.now() + '-' + store.newId() + ext;
      const fileID = await images.save(file.tempFilePath, cloudPath);
      if (loadingShown) {
        wx.hideLoading();
        loadingShown = false;
      }
      this.trackSessionPhoto(fileID);
      if (this._unloaded) {
        this.cleanupUnusedSessionPhotos('');
        return;
      }
      const preview = fileID.indexOf('cloud://') === 0 ? file.tempFilePath : fileID;
      if (mode === 'fulfill') {
        this.setData({
          fulfillPhoto: fileID,
          fulfillPhotoPreview: preview,
        });
      } else {
        this.setData({
          formDonePhoto: fileID,
          formDonePhotoPreview: preview,
        });
      }
    } catch (error) {
      if (loadingShown) wx.hideLoading();
      if (this._unloaded) return;
      if (error && error.errMsg && error.errMsg.indexOf('cancel') >= 0) return;
      console.error('[promise] 照片上传失败', error);
      wx.showToast({ title: images.errorTitle(error), icon: 'none' });
    } finally {
      if (!this._unloaded) this.setData({ photoUploading: false });
    }
  },

  clearDonePhoto: function (e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) ||
      (this.data.fulfilling ? 'fulfill' : 'edit');
    if (mode === 'fulfill') {
      this.setData({
        fulfillPhoto: '',
        fulfillPhotoPreview: '',
      });
    } else {
      this.setData({
        formDonePhoto: '',
        formDonePhotoPreview: '',
      });
    }
  },

  async saveEdit() {
    if (this.data.saving) return;
    if (this.data.photoUploading) {
      return wx.showToast({ title: '图片处理中', icon: 'none' });
    }
    const title = String(this.data.formTitle || '').trim();
    if (!title) {
      return wx.showToast({ title: '请输入名称', icon: 'none' });
    }

    const isEdit = Boolean(this.data.formId);
    const payload = {
      title: title,
      note: String(this.data.formNote || '').trim(),
      pinnedAt: this.data.formPinned ? (this.data.formPinnedAt || Date.now()) : 0,
    };
    if (!isEdit) {
      payload.createdDate = this.data.today || time.formatDate(new Date());
    } else if (this.data.formDone) {
      payload.doneDate = this.data.formDoneDate || this.data.today || time.formatDate(new Date());
      payload.donePhoto = this.data.formDonePhoto || '';
      payload.myNote = String(this.data.formMyNote || '').trim();
    }

    keyboard.reset(this, true);
    this.setData({ saving: true });
    wx.showLoading({ title: '保存中', mask: true });
    try {
      const res = await store.mutatePromise(isEdit ? 'edit' : 'create', this.data.formId || '', payload);
      const kept = isEdit && this.data.formDone ? (this.data.formDonePhoto || '') : '';
      this.cleanupUnusedSessionPhotos(kept);
      if (res && res.retiredPhoto && res.retiredPhoto !== kept) {
        images.remove(res.retiredPhoto).catch(function () {});
      }
      wx.hideLoading();
      const nextTab = isEdit ? this.data.tab : 'pending';
      this.setData({
        saving: false,
        tab: nextTab,
        list: nextTab === 'done' ? this.data.doneList : this.data.pendingList,
      });
      motion.closeSheet(this, 'editing');
      await this.refresh();
    } catch (error) {
      wx.hideLoading();
      this.setData({ saving: false });
      console.error('[promise] 保存失败', error);
      wx.showToast({ title: errorTextOf(error, '保存失败'), icon: 'none' });
    }
  },

  _cancelAgreeMotion: function () {
    if (typeof this._agreeBeatCancel === 'function') {
      const done = this._agreeBeatCancel;
      this._agreeBeatCancel = null;
      done();
    }
    if (typeof this._agreeFlipCancel === 'function') {
      const cancelFrame = this._agreeFlipCancel;
      this._agreeFlipCancel = null;
      cancelFrame();
    }
    motion.cancelTimer(this, 'agreeTapBeat');
    motion.cancelTimer(this, 'agreeMorphBeat');
    motion.cancelTimer(this, 'agreeSlideBeat');
    motion.cancelTimer(this, 'justAgreed');
  },

  _waitAgreeBeat: function (timerName, ms) {
    const self = this;
    return new Promise(function (resolve) {
      let settled = false;
      const done = function () {
        if (settled) return;
        settled = true;
        if (self._agreeBeatCancel === done) self._agreeBeatCancel = null;
        resolve();
      };
      self._agreeBeatCancel = done;
      motion.scheduleTimer(self, timerName, done, ms);
    });
  },

  _waitAgreeFrame: function (delay) {
    const self = this;
    return new Promise(function (resolve) {
      let settled = false;
      let rawCancel = null;
      const done = function () {
        if (settled) return;
        settled = true;
        if (self._agreeFlipCancel === cancelWrapper) self._agreeFlipCancel = null;
        resolve();
      };
      const cancelWrapper = function () {
        if (typeof rawCancel === 'function') {
          const cancel = rawCancel;
          rawCancel = null;
          cancel();
        }
        done();
      };
      self._agreeFlipCancel = cancelWrapper;
      rawCancel = motion.nextFrame(done, delay);
    });
  },

  _setDataAsync: function (patch) {
    const self = this;
    return new Promise(function (resolve) {
      self.setData(patch, resolve);
    });
  },

  _measurePendingCards: function () {
    const query = typeof this.createSelectorQuery === 'function'
      ? this.createSelectorQuery()
      : (typeof wx !== 'undefined' && typeof wx.createSelectorQuery === 'function'
          ? wx.createSelectorQuery().in(this)
          : null);
    if (!query || typeof query.selectAll !== 'function') {
      return Promise.resolve(null);
    }
    return new Promise(function (resolve) {
      let settled = false;
      const finish = function (rects) {
        if (settled) return;
        settled = true;
        resolve(Array.isArray(rects) ? rects : null);
      };
      try {
        query
          .selectAll('.js-prom-card')
          .boundingClientRect(function (rects) {
            finish(rects);
          })
          .exec(function (res) {
            if (!settled && Array.isArray(res)) {
              finish(res[0]);
            } else if (!settled) {
              finish(null);
            }
          });
      } catch (e) {
        finish(null);
      }
    });
  },

  onPendingAction: function (e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const item = this.findById(id);
    if (!item) return;
    if (item.state === promiseUtil.STATES.NEED_MY_AGREE) {
      return this.agreePromise(e);
    }
    return this.openFulfill(e);
  },

  async agreePromise(e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    if (!id || this._agreeingId) return;
    this._agreeingId = id;
    const seq = (this._agreeSeq || 0) + 1;
    this._agreeSeq = seq;
    const refreshSeqBefore = this._refreshSeq || 0;
    let serverAgreed = false;
    motion.cancelTimer(this, 'justAgreed');

    try {
      // Phase 1：先给拉钩按钮一个清脆的按下反馈，并行发起云端写入
      this.setData({
        agreeingId: id,
        agreeMorphId: '',
        justAgreedId: '',
        agreeSlidingId: '',
        flipPhase: '',
      });
      await Promise.all([
        store.mutatePromise('agree', id).then(function () { serverAgreed = true; }),
        this._waitAgreeBeat('agreeTapBeat', 180),
      ]);
      if (this._unloaded || this._agreeSeq !== seq) return;

      // Phase 2：原地把按钮变形为完成态并盖上火漆印章，同时后台拉取最新列表
      const fetchTask = this.fetchViewData();
      const prevPending = this.data.pendingList || [];
      let wasNeedMyAgree = false;
      const inPlacePending = prevPending.map(function (item) {
        if (!item || item._id !== id) {
          return item && item.flipY ? Object.assign({}, item, { flipY: 0 }) : item;
        }
        wasNeedMyAgree = item.state === promiseUtil.STATES.NEED_MY_AGREE;
        return Object.assign({}, item, {
          myAgreed: true,
          state: item.taAgreed ? promiseUtil.STATES.AGREED : promiseUtil.STATES.NEED_TA_AGREE,
          flipY: 0,
        });
      });
      const prevCounts = this.data.counts || {};
      const nextNeed = wasNeedMyAgree
        ? Math.max(0, (Number(prevCounts.needMyAgree) || 0) - 1)
        : (Number(prevCounts.needMyAgree) || 0);
      const nextCounts = Object.assign({}, prevCounts, { needMyAgree: nextNeed });

      this.setData({
        pendingList: inPlacePending,
        list: this.data.tab === 'pending' ? inPlacePending : this.data.list,
        counts: nextCounts,
        agreeingId: '',
        agreeMorphId: id,
        justAgreedId: id,
      });

      const settled = await Promise.all([
        fetchTask,
        this._waitAgreeBeat('agreeMorphBeat', 360),
      ]);
      const snap = settled[0];
      if (this._unloaded || this._agreeSeq !== seq) return;

      // Phase 3：若排序下移，用 FLIP 平滑滑入新位置
      const oldIds = (this.data.pendingList || []).map(function (x) { return x._id; });
      const newIds = (snap.pendingList || []).map(function (x) { return x._id; });
      const orderChanged = oldIds.length >= 2 &&
        oldIds.length === newIds.length &&
        oldIds.some(function (x, i) { return x !== newIds[i]; });

      if (orderChanged && this.data.tab === 'pending') {
        const rects = await this._measurePendingCards();
        if (this._unloaded || this._agreeSeq !== seq || this.data.tab !== 'pending') return;
        const offsets = promiseUtil.computeFlipOffsets(oldIds, newIds, rects);
        if (offsets) {
          const invertedPending = snap.pendingList.map(function (it) {
            return Object.assign({}, it, { flipY: offsets[it._id] || 0 });
          });
          await this._setDataAsync(this._buildViewPatch(snap, {
            pendingList: invertedPending,
            list: invertedPending,
            flipPhase: 'invert',
            agreeSlidingId: id,
          }));
          await this._waitAgreeFrame(32);
          if (this._unloaded || this._agreeSeq !== seq || this.data.tab !== 'pending') return;

          const settledPending = snap.pendingList.map(function (it) {
            return Object.assign({}, it, { flipY: 0 });
          });
          this.setData({
            pendingList: settledPending,
            list: settledPending,
            flipPhase: 'play',
          });
          await this._waitAgreeBeat('agreeSlideBeat', 440);
          if (this._unloaded || this._agreeSeq !== seq) return;
          this.setData({
            flipPhase: '',
            agreeSlidingId: '',
          });
        } else {
          this.setData(this._buildViewPatch(snap, {
            flipPhase: '',
            agreeSlidingId: '',
          }));
        }
      } else {
        this.setData(this._buildViewPatch(snap, {
          flipPhase: '',
          agreeSlidingId: '',
        }));
      }

      // Phase 4：高亮落稳后收尾
      const self = this;
      motion.scheduleTimer(this, 'justAgreed', function () {
        if (!self._unloaded && self.data.justAgreedId === id) {
          self.setData({
            justAgreedId: '',
            agreeMorphId: '',
          });
        }
      }, 800);
    } catch (error) {
      this._cancelAgreeMotion();
      if (!this._unloaded) {
        this.setData({
          agreeingId: '',
          agreeMorphId: '',
          justAgreedId: '',
          agreeSlidingId: '',
          flipPhase: '',
        });
      }
      console.error('[promise] 拉钩失败', error);
      wx.showToast({ title: errorTextOf(error, '操作失败'), icon: 'none' });
    } finally {
      if (this._agreeingId === id) this._agreeingId = '';
      if (serverAgreed && !this._unloaded && this._agreeSeq !== seq && (this._refreshSeq || 0) === refreshSeqBefore) {
        this.refresh();
      }
    }
  },

  openFulfill: function (e) {
    if (this.data.fulfilling || this._agreeingId) return;
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const item = this.findById(id);
    if (!item) return;
    const self = this;
    const today = this.data.today || time.formatDate(new Date());
    motion.cancelTimer(this, 'justAgreed');
    this._sessionUploadedPhotos = [];
    motion.openSheet(this, 'fulfilling', {
      agreeMorphId: '',
      justAgreedId: '',
      checkingId: item._id,
      fulfillId: item._id,
      fulfillTitle: item.title || '',
      fulfillDoneDate: today,
      fulfillDoneDateDot: promiseUtil.formatDotDate(today),
      fulfillPhoto: '',
      fulfillPhotoPreview: '',
      fulfillMyNote: '',
      fulfillStamped: false,
      photoUploading: false,
      saving: false,
    });
    motion.scheduleTimer(this, 'checkingBtn', function () {
      if (!self._unloaded && self.data.checkingId === item._id) {
        self.setData({ checkingId: '' });
      }
    }, 420);
  },

  closeFulfill: function () {
    if (this.data.saving || this.data.fulfillStamped) return;
    this.cleanupUnusedSessionPhotos('');
    motion.closeSheet(this, 'fulfilling', {}, 280, { fulfillStamped: false });
  },

  async saveFulfill() {
    const doneId = this.data.fulfillId;
    if (this.data.saving || this.data.fulfillStamped || !doneId) return;
    if (this.data.photoUploading) {
      return wx.showToast({ title: '图片处理中', icon: 'none' });
    }
    const kept = this.data.fulfillPhoto || '';
    const payload = {
      doneDate: this.data.fulfillDoneDate || this.data.today || time.formatDate(new Date()),
      donePhoto: kept,
      myNote: String(this.data.fulfillMyNote || '').trim(),
    };

    keyboard.reset(this, true);
    this.setData({ saving: true });
    wx.showLoading({ title: '保存中', mask: true });
    try {
      const res = await store.mutatePromise('fulfill', doneId, payload);
      this.cleanupUnusedSessionPhotos(kept);
      if (res && res.retiredPhoto && res.retiredPhoto !== kept) {
        images.remove(res.retiredPhoto).catch(function () {});
      }
      wx.hideLoading();
      if (this._unloaded) return;

      this.setData({ fulfillStamped: true });
      const self = this;
      const refreshTask = this.refresh();
      const beatTask = new Promise(function (resolve) {
        let settled = false;
        const done = function () {
          if (settled) return;
          settled = true;
          if (self._fulfillBeatResolve === done) self._fulfillBeatResolve = null;
          resolve();
        };
        self._fulfillBeatResolve = done;
        motion.scheduleTimer(self, 'fulfillBeat', done, 580);
      });
      await Promise.all([refreshTask, beatTask]);
      if (this._unloaded) return;

      motion.closeSheet(this, 'fulfilling', {
        saving: false,
        tab: 'done',
        list: this.data.doneList,
        justFulfilledId: doneId,
      }, 280, { fulfillStamped: false });
      motion.scheduleTimer(this, 'justFulfilled', function () {
        if (!self._unloaded && self.data.justFulfilledId === doneId) {
          self.setData({ justFulfilledId: '' });
        }
      }, 1200);
    } catch (error) {
      wx.hideLoading();
      this.setData({ saving: false, fulfillStamped: false });
      console.error('[promise] 兑现失败', error);
      wx.showToast({ title: errorTextOf(error, '保存失败'), icon: 'none' });
    }
  },

  openNoteSheet: function (e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const item = this.findById(id);
    if (!item || !item.done) return;
    const notes = item.doneNotes || {};
    motion.openSheet(this, 'noting', {
      noteId: item._id,
      noteTitle: item.title || '',
      noteDraft: notes.momo || '',
      saving: false,
    });
  },

  closeNoteSheet: function () {
    motion.closeSheet(this, 'noting');
  },

  async saveMyNote() {
    if (this.data.saving || !this.data.noteId) return;
    keyboard.reset(this, true);
    this.setData({ saving: true });
    wx.showLoading({ title: '保存中', mask: true });
    try {
      await store.mutatePromise('note', this.data.noteId, {
        myNote: String(this.data.noteDraft || '').trim(),
      });
      wx.hideLoading();
      this.setData({ saving: false });
      motion.closeSheet(this, 'noting');
      await this.refresh();
    } catch (error) {
      wx.hideLoading();
      this.setData({ saving: false });
      console.error('[promise] 保存留念失败', error);
      wx.showToast({ title: errorTextOf(error, '保存失败'), icon: 'none' });
    }
  },

  reopenPromise: function () {
    const id = this.data.formId;
    if (!id || !this.data.formDone || this.data.saving || this._agreeingId) return;
    const self = this;
    wx.showModal({
      title: '恢复待兑现？',
      content: '恢复后会清除完成日期、照片与双方一句话',
      confirmText: '恢复',
      confirmColor: '#8c6249',
      success: async function (res) {
        if (!res.confirm || self._unloaded || self.data.saving) return;
        self.setData({ saving: true });
        wx.showLoading({ title: '处理中', mask: true });
        try {
          const out = await store.mutatePromise('reopen', id);
          self.cleanupUnusedSessionPhotos('');
          if (out && out.retiredPhoto) {
            images.remove(out.retiredPhoto).catch(function () {});
          }
          wx.hideLoading();
          if (self._unloaded) return;
          self.setData({ tab: 'pending', list: self.data.pendingList });
          if (self.data.editing) motion.closeSheet(self, 'editing');
          await self.refresh();
        } catch (error) {
          wx.hideLoading();
          if (self._unloaded) return;
          console.error('[promise] 恢复失败', error);
          wx.showToast({ title: errorTextOf(error, '操作失败'), icon: 'none' });
        } finally {
          if (!self._unloaded) self.setData({ saving: false });
        }
      },
    });
  },

  removeById: function (e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const id = ds.id || this.data.formId;
    if (!id || this.data.saving || this._agreeingId) return;
    const item = this.findById(id) || { _id: id, title: this.data.formTitle || '约定' };
    const self = this;
    wx.showModal({
      title: '删除「' + (item.title || '约定') + '」？',
      confirmText: '删除',
      confirmColor: '#c25e7e',
      success: async function (res) {
        if (!res.confirm || self._unloaded || self.data.saving) return;
        self.setData({ saving: true });
        wx.showLoading({ title: '删除中', mask: true });
        try {
          const out = await store.mutatePromise('delete', id);
          self.cleanupUnusedSessionPhotos('');
          if (out && out.retiredPhoto) {
            images.remove(out.retiredPhoto).catch(function () {});
          }
          wx.hideLoading();
          if (self._unloaded) return;
          if (self.data.editing) motion.closeSheet(self, 'editing');
          await self.refresh();
        } catch (error) {
          wx.hideLoading();
          if (self._unloaded) return;
          console.error('[promise] 删除失败', error);
          wx.showToast({ title: errorTextOf(error, '删除失败'), icon: 'none' });
        } finally {
          if (!self._unloaded) self.setData({ saving: false });
        }
      },
    });
  },

  previewPhoto: function (e) {
    const src = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.src;
    if (!src) return;
    wx.previewImage({
      current: src,
      urls: [src],
    });
  },
});
