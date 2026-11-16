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
 * 3. **不重复的日子方向是自动的**。填的日期在今天就自动是「已经」，
 *    在未来就是「还有」，不需要用户选。
 *
 * 数据存在 milestone 集合：
 *   title / date(YYYY-MM-DD) / repeat(boolean) / dir('forward'|'backward') / note
 *
 * dir 只对 repeat = true 有意义，老数据没有这个字段时按 backward 处理
 * （都是纪念日）。
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const haptic = require('../../utils/haptic.js');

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
    formDir: 'forward',
    formNote: '',
    today: '',

    /** 表单里勾了「每年重复」时才显示方向选择 */
    canPickDir: false,
  },

  onLoad: function () {
    this.setData({ today: time.formatDate(new Date()) });
    this.refresh();
  },

  onShow: function () {
    if (!this.data.loading) this.refresh();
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

      // 排序规则：今天最前；然后「还有」按天数升序；最后「已经」按天数升序（最近发生的在前）
      all.sort(function (a, b) {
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
    haptic.light();
    this.applyTab(tab);
  },

  // ---------------- 表单 ----------------

  openAdd: function () {
    this.setData({
      editing: true,
      formId: '',
      formTitle: '',
      formDate: this.data.today,
      formRepeat: false,
      formDir: 'forward',
      formNote: '',
      canPickDir: false,
    });
  },

  openEdit: function (e) {
    const index = e.currentTarget.dataset.index;
    const item = this.data.list[index];
    if (!item) return;
    const repeat = Boolean(item.repeat);
    this.setData({
      editing: true,
      formId: item._id,
      formTitle: item.title || '',
      formDate: item.date || this.data.today,
      formRepeat: repeat,
      formDir: item.dir || 'backward',
      formNote: item.note || '',
      canPickDir: repeat,
    });
  },

  closeForm: function () {
    this.setData({ editing: false });
  },

  onTitleInput: function (e) {
    this.setData({ formTitle: e.detail.value });
  },

  onNoteInput: function (e) {
    this.setData({ formNote: e.detail.value });
  },

  onDateChange: function (e) {
    const v = e.detail.value;
    // 用户改了日期，方向跟着合理默认走：未来 = 还有，过去 = 已经
    const d = time.parseDate(v);
    const past = d !== undefined && time.daysBetween(d, new Date()) > 0;
    this.setData({
      formDate: v,
      formDir: past ? 'backward' : 'forward',
    });
  },

  onRepeatChange: function (e) {
    const on = e.detail.value;
    this.setData({ formRepeat: on, canPickDir: on });
  },

  /** 「纪念日」数着已经过了多久，「倒数日」数着还有多久。 */
  pickDir: function (e) {
    this.setData({ formDir: e.currentTarget.dataset.dir });
  },

  async save() {
    const title = String(this.data.formTitle || '').trim();
    if (title === '') {
      return wx.showToast({ title: '给它起个名字', icon: 'none' });
    }
    if (!time.parseDate(this.data.formDate)) {
      return wx.showToast({ title: '选个日子', icon: 'none' });
    }

    const payload = {
      title: title,
      date: this.data.formDate,
      repeat: Boolean(this.data.formRepeat),
      dir: this.data.formDir,
      note: String(this.data.formNote || '').trim(),
    };

    wx.showLoading({ title: '保存中', mask: true });
    try {
      if (this.data.formId) {
        await store.updateItem('milestone', this.data.formId, payload);
      } else {
        await store.addItem('milestone', payload);
      }
      wx.hideLoading();
      this.setData({ editing: false });
      this.refresh();
    } catch (error) {
      wx.hideLoading();
      console.error('[calendar] 保存失败', error);
      wx.showToast({ title: '没存上', icon: 'none' });
    }
  },

  removeById: function (e) {
    const index = e.currentTarget.dataset.index;
    const item = this.data.list[index];
    if (!item) return;
    const self = this;
    wx.showModal({
      title: '删掉「' + item.title + '」？',
      confirmText: '删除',
      confirmColor: '#c25e7e',
      success: async function (res) {
        if (!res.confirm) return;
        try {
          await store.removeItem('milestone', item._id);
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
