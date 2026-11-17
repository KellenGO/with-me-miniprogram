/**
 * 日子页：纪念日 + 倒数日。
 *
 * 参考 DaysMatter 的做法，抓住三点：
 *
 * 1. **方向**。一个日子对今天只有三种处境：还有 N 天 / 就是今天 / 已经 N 天。
 *    数字一律取绝对值，「还有」「已经」用一个小字标注方向，
 *    这样大数字的含义永远清楚。（1 天前显示「已经 1 天」，而不是「-1 天」）
 *
 * 2. **重复的日子有两个数字**。每年重复的纪念日天然有两个方向：
 *    「已经 367 天」和「下次还有 4 天」。主数字由 item.dir 决定 ——
 *    生日看还剩多久，在一起纪念日看过了多久。另一个放在副标题里。
 *
 * 3. **类型独立选择**。新建和编辑时都可以直接选择「纪念日」或「倒数日」，
 *    不依赖「每年重复」开关。
 *
 * 数据存在 milestone 集合：
 *   title / date(YYYY-MM-DD) / repeat(boolean) / dir('forward'|'backward') / note
 *
 * 老数据没有 dir 字段时按 backward 处理（都是纪念日）。
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const images = require('../../utils/images.js');

/** 排序：先看还没到的（按距离近的在前），再看已经过去的（按距今天近的在前）。 */
const TAB_ALL = 'all';

Page({
  data: {
    loading: true,
    list: [],
    /** 原始数据，切 tab 时不用重新拉 */
    all: [],

    tab: TAB_ALL,
    // 「纪念」= 数着已经过了多久；「倒数」= 数着还有多久。
    // 不用「还有/已经」做标签 —— 那是数字的方向，不是日子的种类。
    tabs: [
      { key: 'all', text: '全部' },
      { key: 'backward', text: '纪念' },
      { key: 'forward', text: '倒数' },
    ],
    counts: { all: 0, backward: 0, forward: 0 },

    // 表单
    editing: false,
    formId: '',
    formTitle: '',
    formDate: '',
    formRepeat: false,
    formPinned: false,
    formPinnedAt: 0,
    formDir: 'forward',
    formNote: '',
    formBgImage: '',
    formBgPreview: '',
    bgUploading: false,
    previewInfo: {
      heading: '日子',
      mainText: '今天',
      unit: '',
      dateLine: '',
    },
    today: '',
  },

  onLoad: function () {
    this.setData({ today: time.formatDate(new Date()) });
    this.refresh();
  },

  onShow: function () {
    this.syncTabBar(this.data.editing);
    if (!this.data.loading) this.refresh();
  },

  syncTabBar(hidden) {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1, hidden: Boolean(hidden) });
    }
  },

  onPullDownRefresh: function () {
    this.refresh().then(function () {
      wx.stopPullDownRefresh();
    });
  },

  async refresh() {
    try {
      const raw = await store.fetchAll('milestone');
      const now = new Date();

      const all = raw
        .map(function (m) {
          const info = time.dayInfo(m, now);
          if (!info) {
            return Object.assign({}, m, {
              info: null,
              dateText: String(m.date || ''),
              sortKey: Number.MAX_SAFE_INTEGER,
            });
          }
          return Object.assign({}, m, {
            info: info,
            dateText: info.dateText,
            weekdayText: info.weekdayText,
            sortKey: info.isToday ? -1 : info.days,
          });
        })
        .filter(function (m) {
          return m.info !== null;
        });

      // 置顶优先，其余按今天、未来、过去的顺序排列。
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

      this.setData({ loading: false, all: all });
      this.applyTab(this.data.tab, all);
    } catch (error) {
      console.error('[calendar] 加载失败', error);
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败，下拉重试', icon: 'none' });
    }
  },

  /** 按当前 tab 过滤。 */
  applyTab(tab, source) {
    const all = source || this.data.all;
    const list =
      tab === TAB_ALL
        ? all
        : all.filter(function (m) {
            return m.info.dir === tab;
          });

    const forward = all.filter(function (m) {
      return m.info.dir === 'forward';
    }).length;

    this.setData({
      tab: tab,
      list: list,
      counts: {
        all: all.length,
        backward: all.length - forward,
        forward: forward,
      },
    });
  },

  switchTab: function (e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.tab) return;
    this.applyTab(tab);
  },

  toggleFormPin: function () {
    this.setData({ formPinned: !this.data.formPinned });
  },

  buildPreview(title, date, repeat, dir) {
    const ref = time.parseDate(this.data.today) || new Date();
    const info = time.dayInfo({ date: date, repeat: Boolean(repeat), dir: dir }, ref);
    const cleanTitle = String(title || '').trim() || '日子';
    if (!info) {
      return {
        heading: cleanTitle,
        mainText: '--',
        unit: '天',
        dateLine: date || '',
      };
    }
    return {
      heading: info.isToday ? cleanTitle : cleanTitle + ' ' + info.dirText,
      mainText: info.mainText,
      unit: info.unit,
      dateLine: info.dateText + (info.weekdayText ? ' ' + info.weekdayText : ''),
    };
  },

  // ---------------- 表单 ----------------

  openAdd: function () {
    this._dirTouched = false;
    this.syncTabBar(true);
    const date = this.data.today;
    this.setData({
      editing: true,
      formId: '',
      formTitle: '',
      formDate: date,
      formRepeat: false,
      formPinned: false,
      formPinnedAt: 0,
      formDir: 'forward',
      formNote: '',
      formBgImage: '',
      formBgPreview: '',
      bgUploading: false,
      previewInfo: this.buildPreview('', date, false, 'forward'),
    });
  },

  openEdit: function (e) {
    const index = e.currentTarget.dataset.index;
    const item = this.data.list[index];
    if (!item) return;
    const repeat = Boolean(item.repeat);
    const dir = repeat
      ? (item.dir || 'backward')
      : (item.info ? item.info.dir : (item.dir || 'backward'));
    const date = item.date || this.data.today;
    this._dirTouched = true;
    this.syncTabBar(true);
    this.setData({
      editing: true,
      formId: item._id,
      formTitle: item.title || '',
      formDate: date,
      formRepeat: repeat,
      formPinned: Boolean(item.pinnedAt),
      formPinnedAt: Number(item.pinnedAt) || 0,
      formDir: dir,
      formNote: item.note || '',
      formBgImage: item.bgImage || '',
      formBgPreview: item.bgImage || '',
      bgUploading: false,
      previewInfo: this.buildPreview(item.title || '', date, repeat, dir),
    });
  },

  closeForm: function () {
    this.syncTabBar(false);
    this.setData({ editing: false });
  },

  onTitleInput: function (e) {
    const val = e.detail.value;
    this.setData({
      formTitle: val,
      previewInfo: this.buildPreview(val, this.data.formDate, this.data.formRepeat, this.data.formDir),
    });
  },

  onNoteInput: function (e) {
    this.setData({ formNote: e.detail.value });
  },

  onDateChange: function (e) {
    const v = e.detail.value;
    const d = time.parseDate(v);
    const ref = time.parseDate(this.data.today) || new Date();
    let dir = this.data.formDir;
    // 没手动选过类型时，按日期默认走：过去 = 纪念日，今天/未来 = 倒数日
    if (!this._dirTouched && d !== undefined) {
      dir = time.daysBetween(d, ref) > 0 ? 'backward' : 'forward';
    }
    this.setData({
      formDate: v,
      formDir: dir,
      previewInfo: this.buildPreview(this.data.formTitle, v, this.data.formRepeat, dir),
    });
  },

  onRepeatChange: function (e) {
    const on = e.detail.value.indexOf('repeat') !== -1;
    this.setData({
      formRepeat: on,
      previewInfo: this.buildPreview(this.data.formTitle, this.data.formDate, on, this.data.formDir),
    });
  },

  /** 「纪念日」数着已经过了多久，「倒数日」数着还有多久。 */
  pickDir: function (e) {
    const dir = e.currentTarget.dataset.dir;
    this._dirTouched = true;
    this.setData({
      formDir: dir,
      previewInfo: this.buildPreview(this.data.formTitle, this.data.formDate, this.data.formRepeat, dir),
    });
  },

  chooseBgImage: async function () {
    if (this.data.bgUploading) return;
    this.setData({ bgUploading: true });
    try {
      const res = await wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sizeType: ['compressed'],
      });
      const file = res.tempFiles && res.tempFiles[0];
      if (!file) return;

      wx.showLoading({ title: '上传中', mask: true });
      const ext = this.extOf(file.tempFilePath);
      const cloudPath = 'milestone/' + Date.now() + '-' + store.newId() + ext;
      const fileID = await images.save(file.tempFilePath, cloudPath);
      wx.hideLoading();
      this.setData({
        formBgImage: fileID,
        formBgPreview: fileID.indexOf('cloud://') === 0 ? file.tempFilePath : fileID,
      });
    } catch (error) {
      wx.hideLoading();
      if (error && error.errMsg && error.errMsg.indexOf('cancel') >= 0) return;
      console.error('[calendar] 背景图上传失败', error);
      wx.showToast({ title: images.errorTitle(error), icon: 'none' });
    } finally {
      this.setData({ bgUploading: false });
    }
  },

  clearBgImage: function () {
    this.setData({ formBgImage: '', formBgPreview: '' });
  },

  extOf: function (path) {
    const m = /\.([a-zA-Z0-9]+)$/.exec(String(path || ''));
    return m ? '.' + m[1].toLowerCase() : '.jpg';
  },

  async save() {
    if (this.data.bgUploading) {
      return wx.showToast({ title: '图片处理中', icon: 'none' });
    }
    const title = String(this.data.formTitle || '').trim();
    if (title === '') {
      return wx.showToast({ title: '请输入名称', icon: 'none' });
    }
    const d = time.parseDate(this.data.formDate);
    if (!d) {
      return wx.showToast({ title: '请选择日期', icon: 'none' });
    }
    const ref = time.parseDate(this.data.today) || new Date();
    const diff = time.daysBetween(d, ref);
    if (!this.data.formRepeat) {
      if (this.data.formDir === 'forward' && diff > 0) {
        return wx.showToast({ title: '过去日期选倒数日请开启每年重复', icon: 'none' });
      }
      if (this.data.formDir === 'backward' && diff < 0) {
        return wx.showToast({ title: '纪念日请选择今天或之前的日期', icon: 'none' });
      }
    }

    const payload = {
      title: title,
      pinnedAt: this.data.formPinned ? this.data.formPinnedAt || Date.now() : 0,
      date: this.data.formDate,
      repeat: Boolean(this.data.formRepeat),
      dir: this.data.formDir,
      note: String(this.data.formNote || '').trim(),
      bgImage: this.data.formBgImage || '',
    };

    wx.showLoading({ title: '保存中', mask: true });
    try {
      if (this.data.formId) {
        await store.updateItem('milestone', this.data.formId, payload);
      } else {
        await store.addItem('milestone', payload);
      }
      wx.hideLoading();
      this.syncTabBar(false);
      this.setData({ editing: false });
      this.refresh();
    } catch (error) {
      wx.hideLoading();
      console.error('[calendar] 保存失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  removeById: function (e) {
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
        if (!res.confirm) return;
        try {
          await store.removeItem('milestone', item._id);
          if (item.bgImage) images.remove(item.bgImage).catch(function () {});
          self.syncTabBar(false);
          self.setData({ editing: false });
          self.refresh();
        } catch (error) {
          console.error('[calendar] 删除失败', error);
          wx.showToast({ title: '删除失败', icon: 'none' });
        }
      },
    });
  },
});
