const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const tabBehavior = require('../../utils/tab-behavior.js');
const stationery = require('../../utils/stationery.js');
const fonts = require('../../utils/fonts.js');

const MOODS = stationery.MOODS;

/** 概念版皮肤：标题与每条记录的小动物插画 */
const CONCEPT_META = {
  village: { title: '小径上的时光', arts: ['camera-dog', 'flower-kitten', 'steamy-coffee', 'ribbon-dog'] },
  press: { title: '时光专栏', arts: ['camera-dog', 'flower-kitten', 'steamy-coffee', 'ribbon-dog'] },
  comic: { title: '时光分镜', arts: ['camera-dog', 'flower-kitten', 'steamy-coffee', 'ribbon-dog'] },
  fridge: { title: '回忆磁贴', arts: ['camera-dog', 'flower-kitten', 'steamy-coffee', 'ribbon-dog'] },
};

Component({
  behaviors: [tabBehavior],

  data: {
    loading: true,
    list: [],
    groups: [],
    displayGroups: [],
    monthIndex: 0,
    monthTitle: '',
    startDate: '',
    fontVersion: 0,

    momoName: '我',
    taName: 'Ta',
    momoAvatar: '',
    taAvatar: '',
    today: '',

    conceptTitle: CONCEPT_META.village.title,
  },

  lifetimes: {
    attached: function () {
      this.setData({ today: time.formatDate(new Date()) });
      this.refresh();
    },
  },

  observers: {
    skinKey: function (skinKey) {
      // 概念版标题随皮肤切换；插画按皮肤 meta 里的顺序轮换
      const meta = CONCEPT_META[skinKey];
      this.setData({ conceptTitle: meta ? meta.title : CONCEPT_META.village.title });
      const list = this.data.list;
      if (list && list.length) this.setData({ list: this.applyArt(list, skinKey) });
      const groups = this.data.groups;
      if (groups && groups.length) {
        this.setData({
          groups: groups.map((g) => Object.assign({}, g, { items: this.applyArt(g.items, skinKey) })),
        });
        const displayGroups = this.data.displayGroups.map((g) =>
          Object.assign({}, g, { items: this.applyArt(g.items, skinKey) })
        );
        this.setData({ displayGroups: displayGroups });
      }
    },
  },

  methods: {
    /** 给每条记录配上当前皮肤的小动物插画（按顺序轮换） */
    applyArt(items, skinKey) {
      const meta = CONCEPT_META[skinKey] || CONCEPT_META.village;
      const arts = meta.arts;
      return (items || []).map(function (item, index) {
        return Object.assign({}, item, {
          artSrc: '/images/journal/' + arts[index % arts.length] + '.png',
        });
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
          startDate: profile.startDate || '',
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

        const current = this.data.groups[this.data.monthIndex];
        const currentIndex = current ? groups.findIndex(function (g) { return g.key === current.key; }) : 0;
        const monthIndex = Math.max(0, currentIndex);

        this.setData({
          loading: false,
          list: this.applyArt(list, this.data.skinKey),
          groups: groups.map((g) => Object.assign({}, g, { items: this.applyArt(g.items, this.data.skinKey) })),
          displayGroups: (pinned.length ? [{ key: 'pinned', isPinned: true, items: pinned }] : []).concat(groups)
            .map((g) => Object.assign({}, g, { items: this.applyArt(g.items, this.data.skinKey) })),
          monthIndex: monthIndex,
          monthTitle: groups.length > 0 ? groups[monthIndex].title : '',
        });

        const self = this;
        const usedFonts = list.map(function (item) { return item.fontId; });
        fonts.preloadFonts(usedFonts).then(function (statuses) {
          const loaded = (statuses || []).some(function (s) { return s && s.status === 'loaded'; });
          if (loaded) self.setData({ fontVersion: self.data.fontVersion + 1 });
        }).catch(function () {});
      } catch (error) {
        console.error('[timeline] 加载失败', error);
        this.setData({ loading: false });
        wx.showToast({ title: '加载失败，下拉重试', icon: 'none' });
      }
    },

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
      const visibleDate = visibleAt > 0 ? time.formatDate(new Date(visibleAt)) : '';
      const vm = stationery.buildLetterViewModel(item, p, fonts.getFontFamilyCss);

      return Object.assign({}, item, vm, {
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
        pendingText: pending ? visibleDate + ' 才可见' : '',
        visibleAtText: visibleDate,
        visibleAtShort: visibleAt > 0 ? time.monthDayText(visibleDate) : '',
      });
    },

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

    openCompose: function () {
      wx.navigateTo({ url: '/pages/letter/letter?mode=compose' });
    },

    /** 概念版页头的返回：回到首页标签 */
    onConceptBack: function () {
      if (typeof this.triggerEvent === 'function') {
        this.triggerEvent('switchtab', { index: 0 });
      }
    },

    openEntry: function (e) {
      const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
      if (!id) return;
      wx.navigateTo({ url: '/pages/letter/letter?id=' + encodeURIComponent(id) });
    },

    openEdit: function (e) {
      this.openEntry(e);
    },

    removeById: function (e) {
      const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
      const id = ds.id;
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
  },
});
