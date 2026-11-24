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

  async refresh() {
    try {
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
      const attachSrc = function (item) {
        return Object.assign({}, item, {
          donePhotoSrc: item.donePhoto ? resolve(item.donePhoto) : '',
        });
      };
      const pendingList = split.pending.map(attachSrc);
      const doneList = split.done.map(attachSrc);
      const t = theme.applyFromProfile(profile);
      theme.syncNavBar(t.myTheme);

      const momoName = profile.momoName || '我';
      const taName = profile.taName || 'Ta';
      const activeTab = this.data.tab === 'done' ? 'done' : 'pending';

      this.setData({
        loading: false,
        errorText: '',
        today: time.formatDate(new Date()),
        pendingList: pendingList,
        doneList: doneList,
        list: activeTab === 'done' ? doneList : pendingList,
        counts: split.counts,
        momoName: momoName,
        taName: taName,
        momoAvatar: resolve(profile.momoAvatar),
        taAvatar: resolve(profile.taAvatar),
        momoInitial: momoName.slice(0, 1) || '我',
        taInitial: taName.slice(0, 1) || 'T',
        themeStyle: t.themeStyle,
        skinKey: t.skinKey,
        myTint: t.myTint,
        taTint: t.taTint,
        conceptLayout: theme.hasConceptLayout(t.skinKey),
      });
    } catch (error) {
      console.error('[promise] 加载失败', error);
      const msg = String((error && (error.errMsg || error.message)) || '');
      const code = error && error.code;
      const errorText =
        code === 'INVALID_COLLECTION' || code === 'UNKNOWN_ACTION' || /collection.*not exist|-502005/i.test(msg)
          ? '请先在云端创建 promise 集合并部署云函数'
          : '加载失败，下拉重试';
      this.setData({
        loading: false,
        errorText: errorText,
      });
    }
  },

  switchTab: function (e) {
    const next = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab;
    if (next !== 'pending' && next !== 'done') return;
    if (next === this.data.tab) return;
    motion.cancelTimer(this, 'justFulfilled');
    this.setData({
      tab: next,
      list: next === 'done' ? this.data.doneList : this.data.pendingList,
      justFulfilledId: '',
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
    try {
      const res = await wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sizeType: ['compressed'],
      });
      const file = res && res.tempFiles && res.tempFiles[0];
      if (!file) return;

      wx.showLoading({ title: '上传中', mask: true });
      const ext = this.extOf(file.tempFilePath);
      const cloudPath = 'promise/' + Date.now() + '-' + store.newId() + ext;
      const fileID = await images.save(file.tempFilePath, cloudPath);
      wx.hideLoading();
      this.trackSessionPhoto(fileID);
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
      wx.hideLoading();
      if (error && error.errMsg && error.errMsg.indexOf('cancel') >= 0) return;
      console.error('[promise] 照片上传失败', error);
      wx.showToast({ title: images.errorTitle(error), icon: 'none' });
    } finally {
      this.setData({ photoUploading: false });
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
      this.setData({
        saving: false,
        tab: isEdit ? this.data.tab : 'pending',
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

  async agreePromise(e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    if (!id || this._agreeingId === id) return;
    this._agreeingId = id;
    try {
      await store.mutatePromise('agree', id);
      await this.refresh();
    } catch (error) {
      console.error('[promise] 拉钩失败', error);
      wx.showToast({ title: errorTextOf(error, '操作失败'), icon: 'none' });
    } finally {
      if (this._agreeingId === id) this._agreeingId = '';
    }
  },

  openFulfill: function (e) {
    if (this.data.fulfilling) return;
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const item = this.findById(id);
    if (!item) return;
    const self = this;
    const today = this.data.today || time.formatDate(new Date());
    this._sessionUploadedPhotos = [];
    motion.openSheet(this, 'fulfilling', {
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
    if (!id || !this.data.formDone || this.data.saving) return;
    const self = this;
    wx.showModal({
      title: '恢复待兑现？',
      content: '恢复后会清除完成日期、照片与双方一句话',
      confirmText: '恢复',
      confirmColor: '#8c6249',
      success: async function (res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '处理中', mask: true });
        try {
          const out = await store.mutatePromise('reopen', id);
          self.cleanupUnusedSessionPhotos('');
          if (out && out.retiredPhoto) {
            images.remove(out.retiredPhoto).catch(function () {});
          }
          wx.hideLoading();
          self.setData({ tab: 'pending' });
          motion.closeSheet(self, 'editing');
          await self.refresh();
        } catch (error) {
          wx.hideLoading();
          console.error('[promise] 恢复失败', error);
          wx.showToast({ title: errorTextOf(error, '操作失败'), icon: 'none' });
        }
      },
    });
  },

  removeById: function (e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const id = ds.id || this.data.formId;
    if (!id) return;
    const item = this.findById(id) || { _id: id, title: this.data.formTitle || '约定' };
    const self = this;
    wx.showModal({
      title: '删除「' + (item.title || '约定') + '」？',
      confirmText: '删除',
      confirmColor: '#c25e7e',
      success: async function (res) {
        if (!res.confirm) return;
        try {
          const out = await store.mutatePromise('delete', id);
          self.cleanupUnusedSessionPhotos('');
          if (out && out.retiredPhoto) {
            images.remove(out.retiredPhoto).catch(function () {});
          }
          motion.closeSheet(self, 'editing');
          await self.refresh();
        } catch (error) {
          console.error('[promise] 删除失败', error);
          wx.showToast({ title: errorTextOf(error, '删除失败'), icon: 'none' });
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
