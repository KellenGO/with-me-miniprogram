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
const time = require('../../utils/time.js');
const status = require('../../utils/status.js');
const theme = require('../../utils/theme.js');

Page({
  data: {
    loading: true,
    /** 按天分组：[{ key, title, items: [] }] */
    groups: [],
    themeStyle: theme.buildThemeStyle('oat'),
    skinKey: theme.DEFAULT_SKIN,
    myTint: 'oat',
    taTint: 'rose',
  },

  onLoad: function () {
    const t = theme.applyFromProfile(null);
    this.setData({
      themeStyle: t.themeStyle,
      skinKey: t.skinKey,
      myTint: t.myTint,
      taTint: t.taTint,
    });
    theme.syncNavBar(t.myTheme);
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
      const profile = await store.loadProfile();
      const raw = profile.statusHistory || [];

      // 新的在前
      const list = raw
        .slice()
        .sort(function (a, b) {
          return (Number(b.at) || 0) - (Number(a.at) || 0);
        })
        .map(function (item) {
          const d = new Date(Number(item.at) || 0);
          const who = item.who === 'ta' ? 'ta' : 'momo';
          return {
            at: Number(item.at) || 0,
            who: who,
            whoName: who === 'ta' ? profile.taName || 'Ta' : profile.momoName || '我',
            whoAvatar: who === 'ta' ? profile.taAvatar || '' : profile.momoAvatar || '',
            initial: (who === 'ta' ? profile.taName || 'Ta' : profile.momoName || '我').slice(0, 1),
            icon: item.icon || 'sun',
            text: item.text || '',
            note: item.note || '',
            timeText: time.minutesToHHMM(d.getHours() * 60 + d.getMinutes()),
            dayKey: time.formatDate(d),
          };
        });

      // 按天分组
      const groups = [];
      const index = {};
      list.forEach(function (item) {
        if (index[item.dayKey] === undefined) {
          index[item.dayKey] = groups.length;
          groups.push({
            key: item.dayKey,
            title: time.relativeDayText(item.dayKey, new Date()) +
              ' · ' + time.weekdayText(time.parseDate(item.dayKey)),
            items: [],
          });
        }
        groups[index[item.dayKey]].items.push(item);
      });

      const t = theme.applyFromProfile(profile);
      theme.syncNavBar(t.myTheme);
      this.setData({
        loading: false,
        groups: groups,
        themeStyle: t.themeStyle,
        skinKey: t.skinKey,
        myTint: t.myTint,
        taTint: t.taTint,
      });
    } catch (error) {
      console.error('[status-history] 加载失败', error);
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },
});
