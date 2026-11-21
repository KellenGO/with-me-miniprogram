const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const tabBehavior = require('../../utils/tab-behavior.js');
const stationery = require('../../utils/stationery.js');
const stickers = require('../../utils/timeline-stickers.js');
const photos = require('../../utils/timeline-photos.js');
const timeline = require('../../utils/timeline.js');
const fonts = require('../../utils/fonts.js');

const MOODS = stationery.MOODS;

const CONCEPT_TITLES = {
  village: '小径上的时光',
  press: '时光专栏',
  comic: '时光分镜',
  fridge: '回忆磁贴',
};

Component({
  behaviors: [tabBehavior],

  data: {
    loading: true,
    list: [],
    groups: [],
    displayGroups: [],
    wallSpans: {},
    monthIndex: 0,
    monthTitle: '',
    startDate: '',
    fontVersion: 0,

    momoName: '我',
    taName: 'Ta',
    momoAvatar: '',
    taAvatar: '',
    today: '',

    conceptTitle: CONCEPT_TITLES.village,
  },

  lifetimes: {
    attached: function () {
      this.setData({ today: time.formatDate(new Date()) });
      this.refresh();
    },
  },

  observers: {
    skinKey: function (skinKey) {
      this.setData({ conceptTitle: CONCEPT_TITLES[skinKey] || CONCEPT_TITLES.village });
    },
    'displayGroups, monthIndex, fontVersion, conceptLayout, active': function () {
      wx.nextTick(() => this.layoutWall());
    },
  },

  pageLifetimes: {
    resize: function () {
      this.layoutWall();
    },
  },

  methods: {
    layoutWall() {
      const { conceptLayout, loading, displayGroups, monthIndex, fontVersion } = this.data;
      if (conceptLayout || loading) return;
      this.createSelectorQuery().selectAll('.wall-item').fields({ size: true, dataset: true }, (cards) => {
        const current = this.data;
        if (current.conceptLayout || current.displayGroups !== displayGroups ||
          current.monthIndex !== monthIndex || current.fontVersion !== fontVersion) return;
        if (!cards || cards.some((card) => !card.width || !card.height)) return;

        const wallSpans = {};
        cards.forEach((card) => {
          const { group, id } = card.dataset;
          if (!wallSpans[group]) wallSpans[group] = {};
          // 每行 4px，按卡片实际高度占行，让后续卡片填进较短的一列。
          wallSpans[group][id] = Math.ceil(card.height / 4);
        });
        if (JSON.stringify(wallSpans) !== JSON.stringify(current.wallSpans)) {
          this.setData({ wallSpans: wallSpans });
        }
      }).exec();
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
        const visible = raw.filter((item) => timeline.isVisible(item, nowMs));
        const list = visible.map((item) => this.decorate(item, profile));
        const pinned = list.filter(function (item) { return Boolean(item.pinnedAt); })
          .sort(function (a, b) { return b.pinnedAt - a.pinnedAt; });

        const groups = [];
        const index = {};
        list
          .filter(function (item) { return !item.pinnedAt; })
          .sort(timeline.newestFirst)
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
        const displayGroups = (pinned.length ? [{ key: 'pinned', isPinned: true, items: pinned }] : []).concat(groups);
        const wallSpans = {};
        displayGroups.forEach((group) => {
          const spans = this.data.wallSpans[group.key];
          if (spans && group.items.every((item) => spans[item._id])) wallSpans[group.key] = spans;
        });

        this.setData({
          loading: false,
          list: list,
          groups: groups,
          displayGroups: displayGroups,
          wallSpans: wallSpans,
          monthIndex: monthIndex,
          monthTitle: groups.length > 0 ? groups[monthIndex].title : '',
        });

        const self = this;
        const usedFonts = list.map(function (item) { return item.fontId; });
        fonts.preloadFonts(usedFonts).then(function (statuses) {
          const loaded = (statuses || []).some(function (s) { return s && s.status === 'loaded'; });
          if (!loaded) return;
          const patch = { fontVersion: self.data.fontVersion + 1 };
          self.data.displayGroups.forEach(function (group, groupIndex) {
            group.items.forEach(function (item, itemIndex) {
              const fontCss = fonts.getFontFamilyCss(item.fontId);
              if (fontCss !== item.fontCss) {
                patch['displayGroups[' + groupIndex + '].items[' + itemIndex + '].fontCss'] = fontCss;
              }
            });
          });
          self.setData(patch);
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
      const sticker = stickers.forRecord(item, true);

      return Object.assign({}, item, vm, {
        title: item.title || '',
        previewText: String(item.text || '').replace(/\s*\n+\s*/g, ' ').trim(),
        coverPhoto: photos.fromRecord(item)[0] || null,
        stickerSrc: sticker ? sticker.src : '',
        stickerSide: stickers.resolveSide(item.stickerSide),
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
