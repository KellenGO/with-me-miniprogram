/**
 * 状态历史：翻看两个人过去设过的状态。
 *
 * 为什么要有这一页：
 * 状态 24 小时后就自动消失了，但「那天我在干嘛」是回头看时才想知道的事。
 * 像微信的签名一样，换掉的留在历史里。
 *
 * 数据在 couple 文档的 statusHistory 里，不单独建集合 ——
 * 它和 profile 是一体的，分开存反而要处理一致性。
 * 每条 { who, kind, text, icon, at }，最多 60 条（utils/status.js 里控制）。
 */

const store = require('../../utils/store.js');
const images = require('../../utils/images.js');
const time = require('../../utils/time.js');
const theme = require('../../utils/theme.js');
const motion = require('../../utils/motion.js');

Page({
  data: {
    loading: true,
    /** 按天分组：[{ key, title, items: [] }] */
    groups: [],
    detailSheet: false,
    detailSheetMounted: false,
    detailSheetVisible: false,
    detailItem: null,
    themeStyle: theme.buildThemeStyle('oat'),
    skinKey: theme.DEFAULT_SKIN,
    myTint: 'oat',
    taTint: 'rose',
    /** 四套概念皮肤的新版式开关，旧版式（皮肤 stickers）仍是默认实现 */
    conceptLayout: false,
  },

  onLoad: function () {
    const t = theme.applyFromProfile(null);
    this.setData({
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
    if (!this.data.loading) this.refresh();
  },

  onUnload: function () {
    this._unloaded = true;
    this._refreshSeq = (this._refreshSeq || 0) + 1;
    motion.clearTimers(this);
  },

  noop: function () {},

  onPullDownRefresh: function () {
    this.refresh().then(function () {
      wx.stopPullDownRefresh();
    });
  },

  /** 概念版页头返回：有上一页就退，直接从分享进来时回到小屋 */
  onConceptBack: function () {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    if (pages && pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.reLaunch({ url: '/pages/main/main' });
  },

  openDetail: function (e) {
    const key = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key;
    const item = key && this._itemsByKey ? this._itemsByKey[key] : null;
    if (!item) return;
    motion.openSheet(this, 'detailSheet', { detailItem: item });
  },

  closeDetail: function () {
    motion.closeSheet(this, 'detailSheet');
  },

  previewDetailBg: function () {
    const src = this.data.detailItem && this.data.detailItem.bgImage;
    if (!src) return;
    const urls = [];
    (this.data.groups || []).forEach(function (g) {
      (g.items || []).forEach(function (it) {
        if (it && it.bgImage && urls.indexOf(it.bgImage) < 0) {
          urls.push(it.bgImage);
        }
      });
    });
    wx.previewImage({
      current: src,
      urls: urls.length ? urls : [src],
    });
  },

  async refresh() {
    const seq = (this._refreshSeq || 0) + 1;
    this._refreshSeq = seq;
    try {
      const profile = await store.loadProfile();
      if (this._unloaded || seq !== this._refreshSeq) return;
      const raw = profile.statusHistory || [];
      const mediaIds = [profile.momoAvatar, profile.taAvatar].concat(
        raw.map(function (item) { return item && item.bgImage; })
      );
      const mediaUrls = await store.getMediaUrls(mediaIds);
      if (this._unloaded || seq !== this._refreshSeq) return;
      const resolve = function (src) {
        return images.display(src, mediaUrls);
      };

      // 新的在前
      const now = new Date();
      const nowYear = now.getFullYear();
      const itemsByKey = Object.create(null);
      const list = raw
        .slice()
        .sort(function (a, b) {
          return (Number(b.at) || 0) - (Number(a.at) || 0);
        })
        .map(function (item, idx) {
          const atNum = Number(item.at) || 0;
          const d = new Date(atNum);
          const who = item.who === 'ta' ? 'ta' : 'momo';
          const dayKey = time.formatDate(d);
          const timeText = time.minutesToHHMM(d.getHours() * 60 + d.getMinutes());
          const datePrefix = d.getFullYear() === nowYear ? time.monthDayText(dayKey) : time.fullDateText(d);
          const row = {
            rowKey: who + '_' + atNum + '_' + idx,
            at: atNum,
            who: who,
            whoName: who === 'ta' ? profile.taName || 'Ta' : profile.momoName || '我',
            whoAvatar: resolve(who === 'ta' ? profile.taAvatar || '' : profile.momoAvatar || ''),
            initial: (who === 'ta' ? profile.taName || 'Ta' : profile.momoName || '我').slice(0, 1),
            icon: item.icon || 'sun',
            text: item.text || '',
            note: item.note || '',
            bgImage: resolve(item.bgImage || ''),
            timeText: timeText,
            dateTimeText: (datePrefix ? datePrefix + ' ' : '') + timeText,
            dayKey: dayKey,
          };
          itemsByKey[row.rowKey] = row;
          return row;
        });

      // 按天分组
      this._itemsByKey = itemsByKey;
      const groups = [];
      const index = {};
      list.forEach(function (item) {
        if (index[item.dayKey] === undefined) {
          index[item.dayKey] = groups.length;
          const week = time.weekdayText(time.parseDate(item.dayKey));
          groups.push({
            key: item.dayKey,
            title: time.relativeDayText(item.dayKey, now) + ' · ' + week,
            // 概念版的日期标题照参考稿：「11月20日 · 周五」（不用「今天 / 昨天」）
            dateText: time.monthDayText(item.dayKey) + ' · ' + week,
            items: [],
          });
        }
        groups[index[item.dayKey]].items.push(item);
      });

      const t = theme.applyFromProfile(profile);
      theme.syncNavBar(t.myTheme);
      const patch = {
        loading: false,
        groups: groups,
        themeStyle: t.themeStyle,
        skinKey: t.skinKey,
        myTint: t.myTint,
        taTint: t.taTint,
        conceptLayout: theme.hasConceptLayout(t.skinKey),
      };
      if (this.data.detailSheet && this.data.detailItem) {
        const refreshed = itemsByKey[this.data.detailItem.rowKey];
        if (refreshed) patch.detailItem = refreshed;
      }
      this.setData(patch);
    } catch (error) {
      if (this._unloaded || seq !== this._refreshSeq) return;
      if (error && error.code === 'NOT_PAIRED') {
        wx.reLaunch({ url: '/pages/pair/pair' });
        return;
      }
      console.error('[status-history] 加载失败', error);
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },
});
