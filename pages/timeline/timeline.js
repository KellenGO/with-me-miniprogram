/**
 * 时光页：两个人的日记本。
 *
 * 核心手感参考常见日记 App，只保留必要功能：按月分组、翻月份、
 * 一条 = 日期 + 心情 + 正文 + 最多一张图。
 *
 * 这一版加了三件事：
 *
 * 1. **可见性**。每条可以设成「两个人可见」或「只有自己可见」。
 *    默认两个人可见 —— 日记本本来就是给对方看的，
 *    要私密才需要多按一下。
 *
 * 2. **定时可见**。可以指定「到某个时刻再让对方看到」，
 *    比如写了话想等到纪念日当天给他看。时间到了自动出现，不用手动改。
 *    原理：对方的客户端读数据时按 visibleAt 过滤，不是靠推送。
 *
 * 3. **编辑**。自己写的可以再改（改文字、改心情、改可见性、换图）。
 *    之前只有删除，写错一个字就得整条重写，不合理。
 *
 * 数据：timeline 集合
 *   who / text / mood / date / photoUrl
 *   visibility  'both' | 'self'   默认 both
 *   visibleAt   数字（毫秒时间戳），0 表示立即可见
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const images = require('../../utils/images.js');

const MOODS = [
  { key: 'happy', emoji: '😊', text: '开心' },
  { key: 'love', emoji: '🥰', text: '想你' },
  { key: 'calm', emoji: '😌', text: '平静' },
  { key: 'tired', emoji: '😪', text: '累了' },
  { key: 'sad', emoji: '🥲', text: '难过' },
  { key: 'angry', emoji: '😤', text: '生气' },
];

Page({
  data: {
    loading: true,
    list: [],
    /** 按月分组：[{key, title, items:[]}] */
    groups: [],
    displayGroups: [],
    monthIndex: 0,
    monthTitle: '',

    moods: MOODS,
    composing: false,
    viewing: false,
    viewItem: null,
    /** 正在编辑的那条 id，空表示新写 */
    editId: '',

    formTitle: '',
    formText: '',
    formWho: 'momo',
    formMood: '',
    formDate: '',
    formDateText: '',
    formPhoto: '',
    formPreview: '',
    photoUploading: false,
    /** 'both' 两个人可见 / 'self' 只有自己可见 */
    formVisibility: 'both',
    formPinned: false,
    formPinnedAt: 0,
    /** 定时可见：0 表示立即 */
    formVisibleAt: 0,
    formVisibleAtText: '',

    momoName: '我',
    taName: 'Ta',
    momoAvatar: '',
    taAvatar: '',
    today: '',
  },

  onLoad: function () {
    this.setData({ today: time.formatDate(new Date()) });
    this.refresh();
  },

  onShow: function () {
    this.syncTabBar(this.data.composing || this.data.viewing);
    if (!this.data.loading) this.refresh();
  },

  syncTabBar(hidden) {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2, hidden: Boolean(hidden) });
    }
  },

  onPullDownRefresh: function () {
    this.refresh().then(function () {
      wx.stopPullDownRefresh();
    });
  },

  async refresh() {
    try {
      const results = await Promise.all([
        store.fetchAll('timeline'),
        store.loadProfile(),
      ]);
      const raw = results[0];
      const profile = results[1];

      this.setData({
        momoName: profile.momoName || '我',
        taName: profile.taName || 'Ta',
        momoAvatar: profile.momoAvatar || '',
        taAvatar: profile.taAvatar || '',
      });

      const nowMs = Date.now();
      const visible = raw.filter(function (item) {
        if (item.who !== 'ta') return true;
        if (item.visibility === 'self') return false;
        const visibleAt = Number(item.visibleAt) || 0;
        return visibleAt <= 0 || nowMs >= visibleAt;
      });
      const list = visible.map((item) => this.decorate(item, profile));
      const pinned = list.filter(function (item) { return Boolean(item.pinnedAt); })
        .sort(function (a, b) { return b.pinnedAt - a.pinnedAt; });

      const groups = [];
      const index = {};
      list
        .filter(function (item) { return !item.pinnedAt; })
        .slice()
        .sort(function (a, b) {
          const da = String(a.date || '');
          const db2 = String(b.date || '');
          if (da !== db2) return da < db2 ? 1 : -1;
          return (b._createdAt || 0) - (a._createdAt || 0);
        })
        .forEach(function (item) {
          const d = time.parseDate(item.date) || new Date();
          const key = d.getFullYear() + '-' + (d.getMonth() + 1);
          if (index[key] === undefined) {
            index[key] = groups.length;
            groups.push({
              key: key,
              title: d.getFullYear() + '年' + (d.getMonth() + 1) + '月',
              items: [],
            });
          }
          groups[index[key]].items.push(item);
        });

      // 组内相邻同一天时，只在第一条上显示日期
      groups.forEach(function (g) {
        g.items.forEach(function (item, i, arr) {
          item.showDate = i === 0 || arr[i - 1].date !== item.date;
        });
      });

      pinned.forEach(function (item) { item.showDate = true; });
      const current = this.data.groups[this.data.monthIndex];
      const currentIndex = current ? groups.findIndex(function (g) { return g.key === current.key; }) : 0;
      const monthIndex = Math.max(0, currentIndex);

      this.setData({
        loading: false,
        list: list,
        groups: groups,
        displayGroups: (pinned.length ? [{ key: 'pinned', isPinned: true, items: pinned }] : []).concat(groups),
        monthIndex: monthIndex,
        monthTitle: groups.length > 0 ? groups[monthIndex].title : '',
      });
    } catch (error) {
      console.error('[timeline] 加载失败', error);
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败，下拉重试', icon: 'none' });
    }
  },

  /** 给一条记录补上展示用的字段。 */
  decorate(item, profile) {
    const p = profile || {};
    const who = item.who === 'ta' ? 'ta' : 'momo';
    const name = who === 'ta' ? p.taName || this.data.taName : p.momoName || this.data.momoName;
    const avatar = who === 'ta' ? p.taAvatar || this.data.taAvatar : p.momoAvatar || this.data.momoAvatar;
    const mood = MOODS.filter(function (m) {
      return m.text === item.mood || m.key === item.mood;
    })[0];

    const visibility = item.visibility === 'self' ? 'self' : 'both';
    const visibleAt = Number(item.visibleAt) || 0;
    const pending = visibleAt > 0 && Date.now() < visibleAt;

    return Object.assign({}, item, {
      title: item.title || '',
      previewText: String(item.text || '').replace(/\s*\n+\s*/g, ' ').trim(),
      whoClass: who,
      whoName: name,
      whoAvatar: avatar || '',
      initial: name.slice(0, 1),
      dateHuman: time.relativeDayText(item.date, new Date()),
      dateFormatted: time.monthDayText(item.date) || item.date,
      moodEmoji: mood ? mood.emoji : '',
      moodText: mood ? mood.text : item.mood || '',
      visibility: visibility,
      isSelfOnly: visibility === 'self',
      isPending: pending,
      pendingText: pending ? time.formatDate(new Date(visibleAt)) + ' 才可见' : '',
      visibleAtText: visibleAt > 0 ? time.formatDate(new Date(visibleAt)) : '',
    });
  },

  // ---------------- 翻月份 ----------------

  prevMonth: function () {
    if (this.data.monthIndex >= this.data.groups.length - 1) return;
    this.jumpMonth(this.data.monthIndex + 1);
  },

  nextMonth: function () {
    if (this.data.monthIndex <= 0) return;
    this.jumpMonth(this.data.monthIndex - 1);
  },

  jumpMonth(i) {
    const g = this.data.groups[i];
    if (!g) return;
    this.setData({ monthIndex: i, monthTitle: g.title });
  },

  onPinChange: function (e) {
    this.setData({ formPinned: e.detail.value.indexOf('pinned') !== -1 });
  },

  // ---------------- 写一条 / 改一条 ----------------

  /** 新写一条，默认就是今天。 */
  openCompose: function () {
    this.syncTabBar(true);
    this.setData({
      composing: true,
      editId: '',
      formTitle: '',
      formText: '',
      formWho: 'momo',
      formMood: '',
      formDate: this.data.today,
      formDateText: time.monthDayText(this.data.today) + ' ' + time.weekdayText(new Date()),
      formPhoto: '',
      formPreview: '',
      formVisibility: 'both',
      formPinned: false,
      formPinnedAt: 0,
      formVisibleAt: 0,
      formVisibleAtText: '',
    });
  },

  /** 编辑自己已有的一条；点对方的记录则只读打开全文。 */
  openEdit: function (e) {
    const id = e.currentTarget.dataset.id;
    const item = this.data.list.filter(function (x) {
      return x._id === id;
    })[0];
    if (!item) return;

    if (item.whoClass === 'ta' || item.who === 'ta') {
      this.syncTabBar(true);
      this.setData({ viewing: true, viewItem: item });
      return;
    }

    const d = time.parseDate(item.date);
    const matchedMood = MOODS.filter(function (m) {
      return m.text === item.moodText || m.key === item.mood;
    })[0];
    this.syncTabBar(true);
    this.setData({
      composing: true,
      viewing: false,
      viewItem: null,
      editId: id,
      formTitle: item.title || '',
      formText: item.text || '',
      formWho: 'momo',
      formMood: matchedMood ? matchedMood.key : '',
      formDate: item.date,
      formDateText: d
        ? time.monthDayText(item.date) + ' ' + time.weekdayText(d)
        : item.date,
      formPhoto: item.photoUrl || '',
      formPreview: item.photoUrl || '',
      formVisibility: item.visibility,
      formPinned: Boolean(item.pinnedAt),
      formPinnedAt: Number(item.pinnedAt) || 0,
      formVisibleAt: Number(item.visibleAt) || 0,
      formVisibleAtText: item.visibleAtText,
    });
  },

  closeView: function () {
    this.syncTabBar(false);
    this.setData({ viewing: false, viewItem: null });
  },

  closeCompose: function () {
    this.syncTabBar(false);
    this.setData({ composing: false });
  },

  onTitleInput: function (e) {
    this.setData({ formTitle: e.detail.value });
  },

  onTextInput: function (e) {
    this.setData({ formText: e.detail.value });
  },

  onDateChange: function (e) {
    const v = e.detail.value;
    const d = time.parseDate(v);
    this.setData({
      formDate: v,
      formDateText: d ? time.monthDayText(v) + ' ' + time.weekdayText(d) : v,
    });
  },

  pickMood: function (e) {
    const mood = e.currentTarget.dataset.mood;
    this.setData({ formMood: this.data.formMood === mood ? '' : mood });
  },

  /** 「仅我可见」开关。点一下切换一次。 */
  toggleVisibility: function () {
    const selfOnly = this.data.formVisibility !== 'self';
    this.setData({
      formVisibility: selfOnly ? 'self' : 'both',
      // 打开「仅我可见」时把定时的日子清掉，避免留下没意义的设置
      formVisibleAt: selfOnly ? 0 : this.data.formVisibleAt,
      formVisibleAtText: selfOnly ? '' : this.data.formVisibleAtText,
    });
  },

  /** 设一个「什么时候才给对方看」。 */
  onVisibleAtChange: function (e) {
    const v = e.detail.value; // YYYY-MM-DD
    const d = time.parseDate(v);
    if (!d) return;
    // 那天零点可见，够用了；要精确到点的话以后再加时间选择
    this.setData({
      formVisibleAt: d.getTime(),
      formVisibleAtText: time.monthDayText(v),
    });
  },

  clearVisibleAt: function () {
    this.setData({ formVisibleAt: 0, formVisibleAtText: '' });
  },

  /** 选图后按当前模式保存；失败或取消时保留原配图。 */
  choosePhoto: async function () {
    if (this.data.photoUploading) return;
    this.setData({ photoUploading: true });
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
      const cloudPath = 'timeline/' + Date.now() + '-' + store.newId() + ext;
      const fileID = await images.save(file.tempFilePath, cloudPath);
      wx.hideLoading();
      this.setData({
        formPhoto: fileID,
        formPreview: fileID.indexOf('cloud://') === 0 ? file.tempFilePath : fileID,
      });
    } catch (error) {
      wx.hideLoading();
      if (error && error.errMsg && error.errMsg.indexOf('cancel') >= 0) return;
      console.error('[timeline] 上传失败', error);
      wx.showToast({ title: images.errorTitle(error), icon: 'none' });
    } finally {
      this.setData({ photoUploading: false });
    }
  },

  clearPhoto: function () {
    this.setData({ formPhoto: '', formPreview: '' });
  },

  previewForm: function () {
    if (this.data.formPreview) wx.previewImage({ urls: [this.data.formPreview] });
  },

  previewPhoto: function (e) {
    const url = e.currentTarget.dataset.url;
    if (url) wx.previewImage({ urls: [url] });
  },

  extOf: function (path) {
    const m = /\.([a-zA-Z0-9]+)$/.exec(String(path || ''));
    return m ? '.' + m[1].toLowerCase() : '.jpg';
  },

  async submit() {
    if (this.data.photoUploading) return this.toast('图片处理中');
    const text = String(this.data.formText || '').trim();
    if (text === '') return this.toast('请输入记录内容');
    if (!time.parseDate(this.data.formDate)) return this.toast('请选择有效日期');

    const mood = MOODS.filter((m) => m.key === this.data.formMood)[0];

    const payload = {
      who: 'momo',
      pinnedAt: this.data.formPinned ? this.data.formPinnedAt || Date.now() : 0,
      title: String(this.data.formTitle || '').trim(),
      text: text,
      mood: mood ? mood.text : '',
      date: this.data.formDate,
      photoUrl: this.data.formPhoto || '',
      visibility: this.data.formVisibility,
      // 只有「给对方看」才有定时意义；仅自己可见时清掉，避免留脏数据
      visibleAt:
        this.data.formVisibility === 'both' ? Number(this.data.formVisibleAt) || 0 : 0,
    };

    wx.showLoading({ title: '保存中', mask: true });
    try {
      if (this.data.editId) {
        await store.updateItem('timeline', this.data.editId, payload);
      } else {
        await store.addItem('timeline', payload);
      }
      wx.hideLoading();
      this.syncTabBar(false);
      this.setData({ composing: false, editId: '', formPhoto: '', formPreview: '' });
      this.refresh();
    } catch (error) {
      wx.hideLoading();
      console.error('[timeline] 保存失败', error);
      this.toast('保存失败');
    }
  },

  /** 长按或编辑弹层删除（仅限自己的记录）。 */
  removeById: function (e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const id = ds.id || this.data.editId;
    const item = this.data.list.filter(function (x) {
      return x._id === id;
    })[0];
    if (!item) return;
    if (item.whoClass === 'ta' || item.who === 'ta') {
      return this.toast('只能删除自己的记录');
    }

    const self = this;
    wx.showModal({
      title: '删除记录？',
      content: item.text.slice(0, 20) + (item.text.length > 20 ? '…' : ''),
      confirmText: '删除',
      confirmColor: '#c25e7e',
      success: async function (res) {
        if (!res.confirm) return;
        try {
          await store.removeItem('timeline', id);
          self.syncTabBar(false);
          self.setData({ composing: false, editId: '' });
          self.refresh();
        } catch (error) {
          console.error('[timeline] 删除失败', error);
          self.toast('删除失败');
        }
      },
    });
  },

  toast(text) {
    wx.showToast({ title: text, icon: 'none' });
  },
});
