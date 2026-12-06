const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const images = require('../../utils/images.js');
const tabBehavior = require('../../utils/tab-behavior.js');
const motion = require('../../utils/motion.js');

const TAB_ALL = 'all';
const TAB_ORDER = { all: 0, backward: 1, forward: 2 };

Component({
  behaviors: [tabBehavior],

  data: {
    loading: true,
    list: [],
    all: [],

    tab: TAB_ALL,
    tabs: [
      { key: 'all', text: '全部' },
      { key: 'backward', text: '纪念' },
      { key: 'forward', text: '倒数' },
    ],
    counts: { all: 0, backward: 0, forward: 0 },
    filtersOpen: false,
    listAnimClass: '',

    editing: false,
    editingMounted: false,
    editingVisible: false,
    formId: '',
    formTitle: '',
    formDate: '',
    formRepeat: false,
    formPinned: false,
    formPinnedAt: 0,
    formNote: '',
    formBgImage: '',
    formBgPreview: '',
    bgUploading: false,
    previewInfo: {
      dir: 'forward',
      heading: '日子',
      mainText: '今天',
      unit: '',
      dateText: '',
      weekdayText: '',
      dateLine: '',
    },
    today: '',
  },

  lifetimes: {
    attached: function () {
      this.setData({ today: time.formatDate(new Date()) });
      this.refresh();
    },
    detached: function () {
      this._detached = true;
      this._refreshSeq = (this._refreshSeq || 0) + 1;
      this.cleanupSessionBgUploads('');
      motion.clearTimers(this);
    },
  },

  methods: {
    trackSessionBgUpload: function (fileID) {
      if (!fileID) return;
      if (!this._sessionBgUploads) this._sessionBgUploads = [];
      if (this._sessionBgUploads.indexOf(fileID) < 0) {
        this._sessionBgUploads.push(fileID);
      }
    },

    cleanupSessionBgUploads: function (keepFileID) {
      const list = this._sessionBgUploads || [];
      this._sessionBgUploads = [];
      const orig = this._origBgImage || '';
      list.forEach(function (fileID) {
        if (fileID && fileID !== keepFileID && fileID !== orig) {
          images.remove(fileID).catch(function () {});
        }
      });
    },

    async refresh() {
      const seq = (this._refreshSeq || 0) + 1;
      this._refreshSeq = seq;
      const now = new Date();
      const today = time.formatDate(now);
      if (today !== this.data.today) {
        const patch = { today: today };
        if (this.data.editing) {
          const { formTitle, formDate, formRepeat } = this.data;
          patch.previewInfo = this.buildPreview(formTitle, formDate, formRepeat, now);
        }
        this.setData(patch);
      }
      try {
        const raw = await store.fetchAll('milestone');
        if (this._detached || seq !== this._refreshSeq) return;
        const mediaUrls = await store.getMediaUrls(raw.map(function (m) {
          return m && m.bgImage;
        }));
        if (this._detached || seq !== this._refreshSeq) return;
        const all = [];
        for (let i = 0; i < raw.length; i += 1) {
          const m = raw[i];
          const info = time.dayInfo(m, now);
          if (!info) continue;
          all.push(Object.assign({}, m, {
            bgImageSrc: images.display(m.bgImage, mediaUrls),
            info: info,
            dateText: info.dateText,
            weekdayText: info.weekdayText,
          }));
        }

        all.sort(function (a, b) {
          const pinDiff = (Number(b.pinnedAt) || 0) - (Number(a.pinnedAt) || 0);
          if (pinDiff) return pinDiff;
          const ai = a.info;
          const bi = b.info;
          if (ai.isToday !== bi.isToday) return ai.isToday ? -1 : 1;
          const af = ai.dir === 'forward';
          const bf = bi.dir === 'forward';
          if (af !== bf) return af ? -1 : 1;
          return ai.days - bi.days;
        });

        this.applyTab(this.data.tab, all, { loading: false });
      } catch (error) {
        if (this._detached || seq !== this._refreshSeq) return;
        console.error('[calendar] 加载失败', error);
        this.setData({ loading: false });
        wx.showToast({ title: '加载失败，下拉重试', icon: 'none' });
      }
    },

    applyTab(tab, source, extraPatch) {
      const all = source || this.data.all;
      const list =
        tab === TAB_ALL
          ? all
          : all.filter(function (m) {
              return m.info.dir === tab;
            });

      const patch = Object.assign({
        tab: tab,
        list: list,
      }, extraPatch || {});
      if (source) {
        let forward = 0;
        for (const item of all) {
          if (item.info.dir === 'forward') forward += 1;
        }
        patch.all = all;
        patch.counts = {
          all: all.length,
          backward: all.length - forward,
          forward: forward,
        };
      }
      this.setData(patch);
    },

    switchTab: function (e) {
      const tab = e.currentTarget.dataset.tab;
      if (tab === this.data.tab) return;
      const curOrd = TAB_ORDER[this.data.tab] !== undefined ? TAB_ORDER[this.data.tab] : 0;
      const nextOrd = TAB_ORDER[tab] !== undefined ? TAB_ORDER[tab] : 0;
      const dir = nextOrd >= curOrd ? 'next' : 'prev';
      this.applyTab(tab, null, {
        listAnimClass: motion.triggerSwitchAnim(this, 'listAnimClass', dir),
      });
    },

    toggleFilters: function () {
      this.setData({ filtersOpen: !this.data.filtersOpen });
    },

    toggleFormPin: function () {
      this.setData({ formPinned: !this.data.formPinned });
    },

    buildPreview(title, date, repeat, now) {
      const ref = now || time.parseDate(this.data.today);
      const info = time.dayInfo({ date: date, repeat: repeat }, ref);
      const cleanTitle = String(title || '').trim() || '日子';
      if (!info) {
        return {
          dir: 'forward',
          heading: cleanTitle,
          mainText: '--',
          unit: '天',
          dateText: date || '',
          weekdayText: '',
          dateLine: date || '',
        };
      }
      return {
        dir: info.dir,
        heading: info.isToday ? cleanTitle : cleanTitle + ' ' + info.dirText,
        mainText: info.mainText,
        unit: info.unit,
        dateText: info.dateText,
        weekdayText: info.weekdayText || '',
        dateLine: info.dateText + (info.weekdayText ? ' ' + info.weekdayText : ''),
      };
    },

    openAdd: function () {
      this._origBgImage = '';
      this._sessionBgUploads = [];
      this.syncTabBar(true);
      const date = this.data.today;
      motion.openSheet(this, 'editing', {
        formId: '',
        formTitle: '',
        formDate: date,
        formRepeat: false,
        formPinned: false,
        formPinnedAt: 0,
        formNote: '',
        formBgImage: '',
        formBgPreview: '',
        bgUploading: false,
        previewInfo: this.buildPreview('', date, false),
      });
    },

    openEdit: function (e) {
      const index = e.currentTarget.dataset.index;
      const item = this.data.list[index];
      if (!item) return;
      const repeat = Boolean(item.repeat);
      const date = item.date || this.data.today;
      this._origBgImage = item.bgImage || '';
      this._sessionBgUploads = [];
      this.syncTabBar(true);
      motion.openSheet(this, 'editing', {
        formId: item._id,
        formTitle: item.title || '',
        formDate: date,
        formRepeat: repeat,
        formPinned: Boolean(item.pinnedAt),
        formPinnedAt: Number(item.pinnedAt) || 0,
        formNote: item.note || '',
        formBgImage: item.bgImage || '',
        formBgPreview: item.bgImageSrc || '',
        bgUploading: false,
        previewInfo: this.buildPreview(item.title || '', date, repeat),
      });
    },

    closeForm: function () {
      this.cleanupSessionBgUploads('');
      this._origBgImage = '';
      this.syncTabBar(false);
      motion.closeSheet(this, 'editing');
    },

    onTitleInput: function (e) {
      const val = e.detail.value;
      this.setData({
        formTitle: val,
        previewInfo: this.buildPreview(val, this.data.formDate, this.data.formRepeat),
      });
    },

    onNoteInput: function (e) {
      this.setData({ formNote: e.detail.value });
    },

    onDateChange: function (e) {
      const v = e.detail.value;
      this.setData({
        formDate: v,
        previewInfo: this.buildPreview(this.data.formTitle, v, this.data.formRepeat),
      });
    },

    onRepeatChange: function (e) {
      const on = e.detail.value.indexOf('repeat') !== -1;
      this.setData({
        formRepeat: on,
        previewInfo: this.buildPreview(this.data.formTitle, this.data.formDate, on),
      });
    },

    chooseBgImage: async function () {
      if (this.data.bgUploading) return;
      this.setData({ bgUploading: true });
      let loadingShown = false;
      try {
        const res = await wx.chooseMedia({
          count: 1,
          mediaType: ['image'],
          sizeType: ['compressed'],
        });
        const file = res.tempFiles && res.tempFiles[0];
        if (!file) return;

        wx.showLoading({ title: '上传中', mask: true });
        loadingShown = true;
        const ext = this.extOf(file.tempFilePath);
        const cloudPath = 'milestone/' + Date.now() + '-' + store.newId() + ext;
        const fileID = await images.save(file.tempFilePath, cloudPath);
        if (this._detached) {
          images.remove(fileID).catch(function () {});
          return;
        }
        if (loadingShown) {
          wx.hideLoading();
          loadingShown = false;
        }
        const prevDraft = this.data.formBgImage;
        if (prevDraft && prevDraft !== fileID && prevDraft !== this._origBgImage) {
          images.remove(prevDraft).catch(function () {});
        }
        this.trackSessionBgUpload(fileID);
        this.setData({
          formBgImage: fileID,
          formBgPreview: fileID.indexOf('cloud://') === 0 ? file.tempFilePath : fileID,
        });
      } catch (error) {
        if (loadingShown) wx.hideLoading();
        if (error && error.errMsg && error.errMsg.indexOf('cancel') >= 0) return;
        console.error('[calendar] 背景图上传失败', error);
        wx.showToast({ title: images.errorTitle(error), icon: 'none' });
      } finally {
        if (!this._detached) {
          this.setData({ bgUploading: false });
        }
      }
    },

    extOf: function (path) {
      const m = /\.([a-zA-Z0-9]+)$/.exec(String(path || ''));
      return m ? '.' + m[1].toLowerCase() : '.jpg';
    },

    async save() {
      if (this._saving) return;
      if (this.data.bgUploading) {
        return wx.showToast({ title: '图片处理中', icon: 'none' });
      }
      const title = String(this.data.formTitle || '').trim();
      if (title === '') {
        return wx.showToast({ title: '请输入名称', icon: 'none' });
      }
      if (!time.parseDate(this.data.formDate)) {
        return wx.showToast({ title: '请选择日期', icon: 'none' });
      }

      const payload = {
        title: title,
        pinnedAt: this.data.formPinned ? this.data.formPinnedAt || Date.now() : 0,
        date: this.data.formDate,
        repeat: Boolean(this.data.formRepeat),
        note: String(this.data.formNote || '').trim(),
        bgImage: this.data.formBgImage || '',
      };

      this._saving = true;
      wx.showLoading({ title: '保存中', mask: true });
      try {
        if (this.data.formId) {
          await store.updateItem('milestone', this.data.formId, payload);
        } else {
          await store.addItem('milestone', payload);
        }
        const savedBg = payload.bgImage;
        const origBg = this._origBgImage || '';
        this.cleanupSessionBgUploads(savedBg);
        if (this.data.formId && origBg && origBg !== savedBg) {
          images.remove(origBg).catch(function () {});
        }
        this._origBgImage = '';
        wx.hideLoading();
        this.syncTabBar(false);
        motion.closeSheet(this, 'editing');
        this.refresh();
      } catch (error) {
        wx.hideLoading();
        console.error('[calendar] 保存失败', error);
        wx.showToast({ title: '保存失败', icon: 'none' });
      } finally {
        this._saving = false;
      }
    },

    removeById: function (e) {
      if (this._saving || this._removing) return;
      const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
      let item = null;
      if (ds.index !== undefined) {
        item = this.data.list[ds.index];
      } else if (this.data.formId) {
        const id = this.data.formId;
        item = (this.data.all || []).filter(function (x) {
          return x._id === id;
        })[0] || { _id: id, title: this.data.formTitle || '日子' };
      }
      if (!item) return;
      const self = this;
      wx.showModal({
        title: '删除「' + item.title + '」？',
        confirmText: '删除',
        confirmColor: '#c25e7e',
        success: async function (res) {
          if (!res.confirm || self._removing) return;
          self._removing = true;
          wx.showLoading({ title: '删除中', mask: true });
          try {
            await store.removeItem('milestone', item._id);
            wx.hideLoading();
            if (self.data.editing && self.data.formId === item._id) {
              self.cleanupSessionBgUploads('');
              self._origBgImage = '';
              self.syncTabBar(false);
              motion.closeSheet(self, 'editing');
            }
            if (item.bgImage) images.remove(item.bgImage).catch(function () {});
            self.refresh();
          } catch (error) {
            wx.hideLoading();
            console.error('[calendar] 删除失败', error);
            wx.showToast({ title: '删除失败', icon: 'none' });
          } finally {
            self._removing = false;
          }
        },
      });
    },
  },
});
