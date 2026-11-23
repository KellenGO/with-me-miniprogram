const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const tabBehavior = require('../../utils/tab-behavior.js');
const stationery = require('../../utils/stationery.js');
const stickers = require('../../utils/timeline-stickers.js');
const photos = require('../../utils/timeline-photos.js');
const timeline = require('../../utils/timeline.js');
const fonts = require('../../utils/fonts.js');
const theme = require('../../utils/theme.js');
const journalDiy = require('../../utils/journal-diy.js');
const posterCanvas = require('../../utils/poster-canvas.js');
const motion = require('../../utils/motion.js');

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
    footprintView: false,
    footprints: [],
    groups: [],
    displayGroups: [],
    wallSpans: {},
    monthIndex: 0,
    monthTitle: '',
    startDate: '',
    fontVersion: 0,

    momoName: '我',
    taName: 'Ta',
    momoInitial: '我',
    taInitial: 'T',
    momoAvatar: '',
    taAvatar: '',
    today: '',

    conceptTitle: CONCEPT_TITLES.village,

    monthAnimClass: '',
    readerOpen: false,
    readerMounted: false,
    readerExpanded: false,
    readerClosing: false,
    readerHeroId: '',
    readerShellStyle: '',
    readerItem: null,
    readerTemplateId: stationery.DEFAULT_TEMPLATE_ID,
    readerFontId: stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID).defaultFont,
    readerAlign: 'left',
    readerJournal: null,
    readerDeskBg: stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID).deskBg,
    readerIsDarkDesk: false,
    readerIsMine: true,
    readerExporting: false,
    readerCanvasHeight: 720,
  },

  lifetimes: {
    attached: function () {
      this.setData({ today: time.formatDate(new Date()) });
      this.refresh();
    },
    detached: function () {
      if (this._readerOpenCancel) {
        this._readerOpenCancel();
        this._readerOpenCancel = null;
      }
      motion.clearTimers(this);
    },
  },

  observers: {
    skinKey: function (skinKey) {
      this.setData({ conceptTitle: CONCEPT_TITLES[skinKey] || CONCEPT_TITLES.village });
    },
    'displayGroups, monthIndex, fontVersion, conceptLayout, active': function () {
      if (typeof wx !== 'undefined' && typeof wx.nextTick === 'function') {
        wx.nextTick(() => this.layoutWall());
      }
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

        const nowMs = Date.now();
        const visible = raw.filter((item) => timeline.isVisible(item, nowMs));
        const mediaIds = [profile.momoAvatar, profile.taAvatar];
        visible.forEach(function (item) {
          photos.fromRecord(item).forEach(function (photo) {
            mediaIds.push(photo.url);
          });
        });
        const mediaUrls = await store.getMediaUrls(mediaIds);
        const resolve = function (src) {
          return (src && mediaUrls.get(src)) || src || '';
        };

        const momoName = profile.momoName || '我';
        const taName = profile.taName || 'Ta';
        this.setData({
          momoName: momoName,
          taName: taName,
          momoInitial: momoName.slice(0, 1),
          taInitial: taName.slice(0, 1),
          momoAvatar: resolve(profile.momoAvatar),
          taAvatar: resolve(profile.taAvatar),
          startDate: profile.startDate || '',
        });

        const list = visible.map((item) => this.decorate(item, profile, mediaUrls));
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
          footprints: list.filter(item => item.kind === 'footprint').sort(timeline.newestFirst)
            .map(({ _id, place, date, dateDot, coverPhoto, photoCount, moodEmoji, pinnedAt, hasMomoNote, hasTaNote }) => ({
              _id, place, date, dateDot, coverPhoto, photoCount, moodEmoji, pinnedAt, hasMomoNote, hasTaNote,
            })),
          groups: groups,
          displayGroups: displayGroups,
          wallSpans: wallSpans,
          monthIndex: monthIndex,
          monthTitle: groups.length > 0 ? groups[monthIndex].title : '',
        });

        if (this.data.readerOpen && this.data.readerItem) {
          const updated = list.find((entry) => entry._id === this.data.readerItem._id);
          if (updated) {
            const state = this.buildReaderState(updated);
            const baseBg = this.data.conceptLayout ? '' : 'background:' + state.readerDeskBg + ';';
            this.setData({
              readerItem: state.readerItem,
              readerTemplateId: state.readerTemplateId,
              readerFontId: state.readerFontId,
              readerAlign: state.readerAlign,
              readerJournal: state.readerJournal,
              readerDeskBg: state.readerDeskBg,
              readerIsDarkDesk: state.readerIsDarkDesk,
              readerIsMine: state.readerIsMine,
              readerShellStyle: this.data.readerExpanded
                ? baseBg + 'transform:translate3d(0,0,0) scale(1);clip-path:inset(0px 0px 0px 0px round 0px);opacity:1;'
                : this.data.readerShellStyle,
            });
            this.syncReaderNav(state.readerTpl, true);
          } else {
            this.closeReader();
          }
        }

        const self = this;
        const usedFonts = [];
        list.forEach(function (item) {
          if (item.fontId) usedFonts.push(item.fontId);
          if (item.footprintFonts) {
            if (item.footprintFonts.momo) usedFonts.push(item.footprintFonts.momo);
            if (item.footprintFonts.ta) usedFonts.push(item.footprintFonts.ta);
          }
        });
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
              if (item.isFootprint) {
                const fpFontId = (item.footprintFonts && (item.footprintFonts.momo || item.footprintFonts.ta)) || '';
                const nextFpFontCss = fpFontId ? fonts.getFontFamilyCss(fpFontId) : '';
                if (nextFpFontCss !== item.footprintFontCss) {
                  patch['displayGroups[' + groupIndex + '].items[' + itemIndex + '].footprintFontCss'] = nextFpFontCss;
                }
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

    decorate(item, profile, mediaUrls) {
      const resolve = function (src) {
        return (src && mediaUrls && mediaUrls.get(src)) || src || '';
      };
      const p = profile || {};
      const who = item.who === 'ta' ? 'ta' : 'momo';
      const name = who === 'ta' ? p.taName || this.data.taName : p.momoName || this.data.momoName;
      const avatar = resolve(who === 'ta' ? p.taAvatar || this.data.taAvatar : p.momoAvatar || this.data.momoAvatar);
      const mood = MOODS.filter(function (m) {
        return m.text === item.mood || m.key === item.mood;
      })[0];

      const visibility = item.visibility === 'self' ? 'self' : 'both';
      const visibleAt = Number(item.visibleAt) || 0;
      const pending = visibleAt > 0 && Date.now() < visibleAt;
      const visibleDate = visibleAt > 0 ? time.formatDate(new Date(visibleAt)) : '';
      const vm = stationery.buildLetterViewModel(item, p, fonts.getFontFamilyCss);
      const isFootprint = item.kind === 'footprint';
      const sticker = isFootprint ? null : stickers.forRecord(item, true);
      const recordPhotos = photos.fromRecord(item).map(function (photo) {
        return Object.assign({}, photo, { url: resolve(photo.url) });
      });
      const footprintPreview = isFootprint && item.footprintNotes
        ? (item.footprintNotes.momo || item.footprintNotes.ta || '')
        : '';
      const rawText = isFootprint ? footprintPreview : (item.text || '');
      const fpFontId = isFootprint && item.footprintFonts
        ? (item.footprintFonts.momo || item.footprintFonts.ta || '')
        : '';

      return Object.assign({}, item, vm, {
        isFootprint: isFootprint,
        dateDot: String(item.date || '').replace(/-/g, '.'),
        photoCount: recordPhotos.length,
        footprintFontCss: fpFontId ? fonts.getFontFamilyCss(fpFontId) : '',
        hasMomoNote: Boolean(item.footprintNotes && item.footprintNotes.momo),
        hasTaNote: Boolean(item.footprintNotes && item.footprintNotes.ta),
        title: item.title || '',
        previewText: String(rawText).replace(/\s*\n+\s*/g, ' ').trim(),
        photoUrl: recordPhotos.length ? recordPhotos[0].url : '',
        photos: recordPhotos,
        coverPhoto: recordPhotos[0] || null,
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
      const prev = this.data.monthIndex;
      const alt = this._monthAnimAlt ? 'b' : 'a';
      this._monthAnimAlt = !this._monthAnimAlt;
      const animClass = i > prev
        ? 'wall-stage--prev-' + alt
        : i < prev
          ? 'wall-stage--next-' + alt
          : '';
      this.setData({
        monthIndex: i,
        monthTitle: g.title,
        monthAnimClass: animClass,
      });
      if (animClass) {
        motion.scheduleTimer(this, 'monthAnim', () => {
          this.setData({ monthAnimClass: '' });
        }, 260);
      }
    },

    switchView(e) {
      const footprintView = e.currentTarget.dataset.view === 'footprints';
      this.setData({ footprintView }, () => {
        this.scrollToTop();
        if (!footprintView) this.layoutWall();
      });
    },

    openCompose: function () {
      wx.navigateTo({ url: this.data.footprintView ? '/pages/footprint/footprint' : '/pages/letter/letter?mode=compose' });
    },

    /** 概念版页头的返回：回到首页标签 */
    onConceptBack: function () {
      if (typeof this.triggerEvent === 'function') {
        this.triggerEvent('switchtab', { index: 0 });
      }
    },

    readViewportSize() {
      try {
        if (typeof wx !== 'undefined' && typeof wx.getWindowInfo === 'function') {
          const info = wx.getWindowInfo();
          if (info && info.windowWidth && info.windowHeight) {
            return { width: info.windowWidth, height: info.windowHeight };
          }
        }
        if (typeof wx !== 'undefined' && typeof wx.getSystemInfoSync === 'function') {
          const sys = wx.getSystemInfoSync();
          if (sys && sys.windowWidth && sys.windowHeight) {
            return { width: sys.windowWidth, height: sys.windowHeight };
          }
        }
      } catch (e) {
        /* 使用默认尺寸 */
      }
      return { width: 375, height: 667 };
    },

    measureCardRect(id, callback) {
      if (!id || typeof this.createSelectorQuery !== 'function') {
        callback(null);
        return;
      }
      try {
        this.createSelectorQuery()
          .select('#tl-card-' + id)
          .boundingClientRect(function (rect) {
            callback(rect || null);
          })
          .exec();
      } catch (e) {
        callback(null);
      }
    },

    buildReaderState(item) {
      const tid = stationery.resolveTemplateId(item.templateId);
      const tpl = stationery.getTemplate(tid);
      const fid = fonts.resolveFontId(item.fontId, tid);
      const align = stationery.resolveAlign(item.align);
      const recordPhotos = photos.fromRecord(item);
      const journal = tid === journalDiy.TEMPLATE_ID
        ? journalDiy.toView(item.journal)
        : item.journal ? journalDiy.toView(item.journal, tpl.deskBg) : null;
      const who = item.who === 'ta' ? 'ta' : 'momo';
      const isMine = who !== 'ta';
      const visibleAt = Number(item.visibleAt) || 0;
      const pending = visibleAt > 0 && Date.now() < visibleAt;
      const isDarkDesk = tpl.navText === '#ffffff';
      const deskBg = tpl.deskBg;
      const whoName = item.whoName || (who === 'ta' ? this.data.taName : this.data.momoName);
      const readerItem = Object.assign({}, item, {
        whoClass: who,
        whoName: whoName,
        whoAvatar: item.whoAvatar !== undefined ? item.whoAvatar : (who === 'ta' ? this.data.taAvatar : this.data.momoAvatar),
        initial: item.initial || String(whoName || '我').slice(0, 1),
        dateFull: time.fullDateText(item.date) || item.date,
        photos: recordPhotos,
        isPending: pending,
        pendingText: pending ? time.formatDate(new Date(visibleAt)) + ' 才可见' : '',
      });
      return {
        readerItem: readerItem,
        readerTemplateId: tid,
        readerFontId: fid,
        readerAlign: align,
        readerJournal: journal,
        readerDeskBg: deskBg,
        readerIsDarkDesk: isDarkDesk,
        readerIsMine: isMine,
        readerTpl: tpl,
      };
    },

    syncReaderNav(tpl, open) {
      if (open && tpl) {
        if (this.data.conceptLayout) {
          const prof = (getApp() && getApp().globalData && getApp().globalData.profile) || null;
          const t = theme.applyFromProfile(prof);
          theme.syncNavBar(t.myTheme);
        } else if (typeof wx !== 'undefined' && typeof wx.setNavigationBarColor === 'function') {
          try {
            wx.setNavigationBarColor({
              frontColor: tpl.navText,
              backgroundColor: tpl.navBg,
              animation: { duration: 400, timingFunc: 'easeOut' },
            });
          } catch (e) { /* 忽略导航栏颜色异常 */ }
        }
        if (typeof wx !== 'undefined' && typeof wx.setNavigationBarTitle === 'function') {
          try {
            wx.setNavigationBarTitle({ title: this.data.conceptLayout ? '' : '时光信笺' });
          } catch (e) { /* 忽略标题同步异常 */ }
        }
        return;
      }
      const prof = (getApp() && getApp().globalData && getApp().globalData.profile) || null;
      const t = theme.applyFromProfile(prof);
      theme.syncNavBar(t.myTheme);
      if (typeof wx !== 'undefined' && typeof wx.setNavigationBarTitle === 'function') {
        try {
          wx.setNavigationBarTitle({ title: this.data.conceptLayout ? '' : '时光' });
        } catch (e) { /* 忽略标题同步异常 */ }
      }
    },

    heroStyle(rect, vp, baseBg) {
      const hero = motion.computeHeroTransform(rect, vp.width, vp.height, this.data.conceptLayout ? 12 : 9);
      return baseBg + (hero.valid
        ? 'transform:' + hero.transform + ';border-radius:' + hero.radius + 'px;opacity:0;'
        : 'transform:translate3d(0,32px,0) scale(0.9);border-radius:16px;opacity:0;');
    },

    openEntry: function (e) {
      const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
      if (!id) return;
      const item = (this.data.list || []).find(function (x) {
        return x._id === id;
      });
      if (!item) {
        wx.navigateTo({ url: '/pages/letter/letter?id=' + encodeURIComponent(id) });
        return;
      }
      if (item.kind === 'footprint') {
        wx.navigateTo({ url: '/pages/footprint/footprint?id=' + encodeURIComponent(id) });
        return;
      }

      this._readerSeq = (this._readerSeq || 0) + 1;
      const seq = this._readerSeq;
      if (this._readerOpenCancel) {
        this._readerOpenCancel();
        this._readerOpenCancel = null;
      }
      motion.cancelTimer(this, 'readerFont');
      motion.cancelTimer(this, 'readerUnmount');

      const state = this.buildReaderState(item);
      const baseBg = this.data.conceptLayout ? '' : 'background:' + state.readerDeskBg + ';';
      const vp = this.readViewportSize();

      this.measureCardRect(id, (rect) => {
        if (seq !== this._readerSeq) return;
        this.syncTabBar(true);
        this.setData({
          readerOpen: true,
          readerMounted: true,
          readerExpanded: false,
          readerClosing: false,
          readerHeroId: id,
          readerShellStyle: this.heroStyle(rect, vp, baseBg),
          readerItem: state.readerItem,
          readerTemplateId: state.readerTemplateId,
          readerFontId: state.readerFontId,
          readerAlign: state.readerAlign,
          readerJournal: state.readerJournal,
          readerDeskBg: state.readerDeskBg,
          readerIsDarkDesk: state.readerIsDarkDesk,
          readerIsMine: state.readerIsMine,
          readerExporting: false,
        }, () => {
          if (seq !== this._readerSeq || !this.data.readerOpen) return;
          this._readerOpenCancel = motion.nextFrame(() => {
            this._readerOpenCancel = null;
            if (seq !== this._readerSeq || !this.data.readerOpen) return;
            this.syncReaderNav(state.readerTpl, true);
            this.setData({
              readerExpanded: true,
              readerShellStyle: baseBg + 'transform:translate3d(0,0,0) scale(1);border-radius:0px;opacity:1;',
            });
            if (typeof fonts.ensureFontLoaded === 'function') {
              motion.scheduleTimer(this, 'readerFont', () => {
                if (seq !== this._readerSeq || !this.data.readerOpen) return;
                fonts.ensureFontLoaded(state.readerFontId).then((res) => {
                  if (seq === this._readerSeq && this.data.readerOpen && res && res.status === 'loaded') {
                    this.setData({ fontVersion: this.data.fontVersion + 1 });
                  }
                }).catch(function () {});
              }, 540);
            }
          }, 36);
        });
      });
    },

    closeReader: function () {
      if (!this.data.readerMounted && !this.data.readerOpen) return;
      this._readerSeq = (this._readerSeq || 0) + 1;
      const seq = this._readerSeq;
      if (this._readerOpenCancel) {
        this._readerOpenCancel();
        this._readerOpenCancel = null;
      }
      motion.cancelTimer(this, 'readerFont');
      motion.cancelTimer(this, 'readerUnmount');

      const id = this.data.readerHeroId || (this.data.readerItem && this.data.readerItem._id) || '';
      const baseBg = this.data.conceptLayout ? '' : 'background:' + (this.data.readerDeskBg || '#E8DEC8') + ';';
      const vp = this.readViewportSize();

      this.syncTabBar(false);
      this.syncReaderNav(null, false);
      this.setData({ readerOpen: false, readerClosing: true });

      this.measureCardRect(id, (rect) => {
        if (seq !== this._readerSeq) return;
        const inView = rect && rect.bottom > 0 && rect.top < vp.height;
        this.setData({
          readerExpanded: false,
          readerShellStyle: this.heroStyle(inView ? rect : null, vp, baseBg),
        });
      });

      motion.scheduleTimer(this, 'readerUnmount', () => {
        if (seq !== this._readerSeq || this.data.readerOpen) return;
        this.setData({
          readerMounted: false,
          readerClosing: false,
          readerHeroId: '',
          readerShellStyle: '',
          readerItem: null,
        });
      }, 440);
    },

    editReader: function () {
      const item = this.data.readerItem;
      if (!item || !item._id) return;
      if (!this.data.readerIsMine) return this.toast('只能编辑自己的记录');
      wx.navigateTo({
        url: '/pages/letter/letter?id=' + encodeURIComponent(item._id) + '&mode=edit',
      });
    },

    previewReaderPhoto: function (e) {
      const item = this.data.readerItem;
      if (!item || !item.photos || !item.photos.length) return;
      const urls = item.photos.map(function (photo) { return photo.url; });
      const url = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.url;
      wx.previewImage({
        urls: urls,
        current: urls.indexOf(url) >= 0 ? url : urls[0],
      });
    },

    async exportReaderPoster() {
      const item = this.data.readerItem;
      if (!item || this.data.readerExporting) return;
      const opts = {
        templateId: this.data.readerTemplateId,
        fontId: this.data.readerFontId,
        align: this.data.readerAlign,
        title: item.title || '',
        text: item.text || '',
        photoUrls: (item.photos || []).map(function (photo) { return photo.url; }),
        date: item.date || this.data.today,
        startDate: this.data.startDate,
        whoName: item.whoName || this.data.whoName,
        moodText: item.moodText || item.mood || '',
        journal: this.data.readerJournal,
      };
      this.setData({
        readerExporting: true,
        readerCanvasHeight: posterCanvas.measurePosterHeight(opts),
      });
      wx.showLoading({ title: '生成图片', mask: true });
      try {
        await fonts.ensureFontLoaded(opts.fontId);
        const path = await posterCanvas.exportPosterTempFile(this, '#tlLetterCanvas', opts);
        wx.hideLoading();
        const res = await posterCanvas.saveTempFileToAlbum(path);
        if (res && res.saved) this.toast('已保存到相册');
      } catch (error) {
        wx.hideLoading();
        console.error('[timeline] 导出失败', error);
        const errors = {
          POSTER_PHOTO_LOAD_FAILED: '有照片加载失败，请重试',
          POSTER_STICKER_LOAD_FAILED: '有贴纸加载失败，请重试',
        };
        this.toast(errors[error && error.code] || '图片生成失败');
      } finally {
        this.setData({ readerExporting: false });
      }
    },

    removeReaderItem: function () {
      const item = this.data.readerItem;
      if (!item || !item._id) return;
      if (!this.data.readerIsMine) return this.toast('只能删除自己的记录');
      const snippet = String(item.text || '');
      const self = this;
      wx.showModal({
        title: '删除记录？',
        content: snippet.slice(0, 20) + (snippet.length > 20 ? '…' : ''),
        confirmText: '删除',
        confirmColor: '#c25e7e',
        success: async function (res) {
          if (!res.confirm) return;
          try {
            await store.removeItem('timeline', item._id);
            self.closeReader();
            self.refresh();
          } catch (error) {
            console.error('[timeline] 删除失败', error);
            self.toast('删除失败');
          }
        },
      });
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
      if (item.kind === 'footprint') return this.openEntry(e);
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
