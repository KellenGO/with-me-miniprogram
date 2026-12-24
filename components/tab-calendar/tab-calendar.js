const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const images = require('../../utils/images.js');
const tabBehavior = require('../../utils/tab-behavior.js');
const motion = require('../../utils/motion.js');

const TAB_ALL = 'all';
const TAB_ORDER = { all: 0, backward: 1, forward: 2 };
const SORT_SETTLE_MS = 210;
const SORT_OPTIONS = [
  { mode: 'default', text: '默认顺序' },
  { mode: 'ascending', text: '天数从小到大' },
  { mode: 'descending', text: '天数从大到小' },
  { mode: 'manual', text: '手动排序' },
];

function sortStorageKey() {
  return 'withme_milestone_sort_' + (store.getCoupleId() || 'local');
}

function readSortPreference(key) {
  try {
    const saved = wx.getStorageSync(key);
    if (saved && SORT_OPTIONS.some(option => option.mode === saved.mode)) {
      return { mode: saved.mode, order: Array.isArray(saved.order) ? saved.order : [] };
    }
  } catch (error) {
    console.warn('[calendar] 读取排序失败', error);
  }
  return { mode: 'default', order: [] };
}

function isPinned(item) {
  return Number(item.pinnedAt) > 0;
}

function compareDefault(a, b) {
  const pinDiff = (Number(b.pinnedAt) || 0) - (Number(a.pinnedAt) || 0);
  if (pinDiff) return pinDiff;
  if (a.info.isToday !== b.info.isToday) return a.info.isToday ? -1 : 1;
  if (a.info.dir !== b.info.dir) return a.info.dir === 'forward' ? -1 : 1;
  return a.info.days - b.info.days;
}

function sortDays(items, mode, order) {
  const positions = mode === 'manual' ? new Map(order.map((id, index) => [id, index + 1])) : null;
  return items.slice().sort(function (a, b) {
    if (isPinned(a) !== isPinned(b)) return isPinned(a) ? -1 : 1;
    if (positions) {
      const last = order.length + 1;
      const diff = (positions.get(a._id) || last) - (positions.get(b._id) || last);
      if (diff) return diff;
    } else if (mode === 'ascending' || mode === 'descending') {
      const diff = a.info.days - b.info.days;
      if (diff) return mode === 'ascending' ? diff : -diff;
    }
    return compareDefault(a, b);
  });
}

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
    sortOptions: SORT_OPTIONS,
    sortMode: 'default',
    sortMenu: false,
    sortMenuMounted: false,
    sortMenuVisible: false,
    dragDayId: '',
    dragOffset: 0,
    dragNeighborOffsets: [],
    dragSettling: false,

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
      this._dayDrag = null;
      this.cleanupSessionBgUploads('');
      motion.clearTimers(this);
    },
  },

  pageLifetimes: {
    hide: function () {
      this.cancelSortDrag();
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
        // 列表、背景图和排序偏好必须属于同一空间。切换后丢弃旧结果并重新加载。
        const key = sortStorageKey();
        const raw = await store.fetchAll('milestone');
        if (this._detached || seq !== this._refreshSeq) return;
        if (key !== sortStorageKey()) return this.refresh();
        const mediaUrls = await store.getMediaUrls(raw.map(function (m) {
          return m && m.bgImage;
        }));
        if (this._detached || seq !== this._refreshSeq) return;
        if (key !== sortStorageKey()) return this.refresh();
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

        this.cancelSortDrag();
        if (this._sortKey !== key) this.closeSortMenu();
        this._sortKey = key;
        const { mode, order } = readSortPreference(this._sortKey);
        this._manualOrder = order;
        this.applyTab(this.data.tab, sortDays(all, mode, order), { loading: false, sortMode: mode });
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
      this.cancelSortDrag();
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

    openSortMenu() {
      if (!this.data.all.length || this.data.sortMenu || this._dayDrag) return;
      this.syncTabBar(true);
      motion.openSheet(this, 'sortMenu');
    },

    closeSortMenu() {
      if (!this.data.sortMenu) return;
      this.syncTabBar(false);
      motion.closeSheet(this, 'sortMenu');
    },

    chooseSortMode(e) {
      const mode = e.currentTarget.dataset.mode;
      if (!this.data.sortMenu || !SORT_OPTIONS.some(option => option.mode === mode)) return;
      const order = mode === 'manual' && !this._manualOrder.length
        ? this.data.all.map(item => item._id)
        : this._manualOrder;
      if (!this.writeSortPreference(mode, order)) return;
      this.applyTab(this.data.tab, sortDays(this.data.all, mode, order), { sortMode: mode });
      this.closeSortMenu();
      if (mode === 'manual') wx.showToast({ title: '长按卡片拖动排序', icon: 'none' });
    },

    onSortTouchStart() {
      if (this._dayDrag && this._dayDrag.settling) return;
      if (this._dayDrag) this.cancelSortDrag();
      else this._skipSortTap = false;
    },

    startSortDrag(e) {
      const list = this.data.list;
      const from = Number(e.currentTarget.dataset.index);
      const item = list[from];
      const touches = e.touches && e.touches.length ? e.touches : e.changedTouches;
      if (this.data.sortMode !== 'manual' || this.data.sortMenu || this.data.editing || this._dayDrag ||
          !item || !touches || touches.length !== 1) return;
      const pinned = isPinned(item);
      if (!list.some((candidate, index) => index !== from && isPinned(candidate) === pinned)) return;

      const touch = touches[0];
      if (!Number.isFinite(touch.clientY)) return;
      const drag = { list, from, to: from, pinned, touchId: touch.identifier, startY: touch.clientY, y: touch.clientY };
      this._dayDrag = drag;
      this._skipSortTap = true;
      this.syncTabBar(true);
      this.setData({ dragDayId: item._id, dragOffset: 0 });
      this.createSelectorQuery().selectAll('.day-sort-card').boundingClientRect(rects => {
        if (this._dayDrag !== drag) return;
        if (!rects || rects.length !== list.length) {
          this.cancelSortDrag();
          return;
        }
        drag.rects = rects;
        drag.centers = rects.map(rect => rect.top + rect.height / 2);
        const origin = rects[from];
        const next = rects[from + 1];
        const previous = rects[from - 1];
        drag.slotHeight = next ? next.top - origin.top : origin.height + Math.max(0, origin.top - previous.top - previous.height);
        this.updateSortDrag(drag);
      }).exec();
    },

    moveSortDrag(e) {
      const drag = this._dayDrag;
      if (!drag || drag.settling) return;
      const touches = e.touches;
      if (!touches || touches.length !== 1 || touches[0].identifier !== drag.touchId) {
        this.cancelSortDrag();
        return;
      }
      if (!Number.isFinite(touches[0].clientY)) return;
      drag.y = touches[0].clientY;
      this.updateSortDrag(drag);
    },

    updateSortDrag(drag) {
      if (!drag.centers) return;
      const offset = Math.round(drag.y - drag.startY);
      const center = drag.centers[drag.from] + offset;
      let distance = Math.abs(offset);
      let target = drag.from;
      drag.centers.forEach((candidate, index) => {
        const diff = Math.abs(candidate - center);
        if (diff < distance && isPinned(drag.list[index]) === drag.pinned) {
          distance = diff;
          target = index;
        }
      });
      const patch = {};
      if (target !== drag.to) {
        const from = drag.from;
        const stride = drag.slotHeight;
        patch.dragNeighborOffsets = drag.list.map((_, index) => {
          if (index >= target && index < from) return stride;
          if (index > from && index <= target) return -stride;
          return 0;
        });
        drag.to = target;
      }
      if (offset !== this.data.dragOffset) patch.dragOffset = offset;
      if (Object.keys(patch).length) this.setData(patch);
    },

    finishSortDrag(e) {
      const drag = this._dayDrag;
      if (!drag || drag.settling) return;
      const touch = (e.changedTouches || []).find(candidate => candidate.identifier === drag.touchId);
      if (touch && Number.isFinite(touch.clientY)) {
        drag.y = touch.clientY;
        this.updateSortDrag(drag);
      }
      const { from, to, rects } = drag;
      if (from !== to) {
        const ids = drag.list.map(item => item._id);
        const shown = new Set(ids);
        const [id] = ids.splice(from, 1);
        ids.splice(to, 0, id);
        let index = 0;
        // 筛选中只交换可见卡片的位置，其余卡片留在原处。
        const order = this.data.all.map(item => shown.has(item._id) ? ids[index++] : item._id);
        drag.saved = this.writeSortPreference('manual', order);
      } else if (!this.data.dragOffset && !this.data.dragNeighborOffsets.length) {
        this.cancelSortDrag();
        return;
      }

      // 卡片先滑到目标空位，再把视觉位置换成实际列表顺序。
      drag.settling = true;
      const patch = { dragSettling: true, dragOffset: 0 };
      if (drag.saved) {
        patch.dragOffset = rects[to].top - rects[from].top;
        if (to > from) patch.dragOffset += rects[to].height - rects[from].height;
      } else {
        patch.dragNeighborOffsets = [];
      }
      this.setData(patch);
      motion.scheduleTimer(this, 'sort-settle', () => this.cancelSortDrag(), SORT_SETTLE_MS);
    },

    cancelSortDrag() {
      const drag = this._dayDrag;
      if (!drag) return;
      this._dayDrag = null;
      motion.cancelTimer(this, 'sort-settle');
      const patch = { dragDayId: '', dragOffset: 0, dragNeighborOffsets: [], dragSettling: false };
      if (drag.saved) this.applyTab(this.data.tab, sortDays(this.data.all, 'manual', this._manualOrder), patch);
      else this.setData(patch);
      this.syncTabBar(false);
    },

    writeSortPreference(mode, order) {
      if (this._sortKey !== sortStorageKey()) {
        wx.showToast({ title: '空间已切换，请刷新后重试', icon: 'none' });
        return false;
      }
      try {
        wx.setStorageSync(this._sortKey, { mode: mode, order: order });
      } catch (error) {
        wx.showToast({ title: '排序保存失败', icon: 'none' });
        return false;
      }
      this._manualOrder = order;
      return true;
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
      if (this._skipSortTap || this._dayDrag) return;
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

    removeEditedDay: function () {
      const id = this.data.formId;
      if (this._saving || this._removing || !this.data.editing || !id) return;
      const item = this.data.all.find(day => day._id === id) || { _id: id, title: this.data.formTitle || '日子' };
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
