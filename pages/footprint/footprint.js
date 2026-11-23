const store = require('../../utils/store');
const images = require('../../utils/images');
const time = require('../../utils/time');
const theme = require('../../utils/theme');
const photos = require('../../utils/timeline-photos');
const stationery = require('../../utils/stationery');
const fonts = require('../../utils/fonts');

const initialPalette = theme.applyFromProfile(null);

function moodByKeyOrText(val) {
  if (!val) return null;
  return stationery.MOODS.find(m => m.key === val || m.text === val) || null;
}

function fontNameOf(fontId) {
  return fonts.getFont(fontId || fonts.DEFAULT_FONT_ID).name;
}

function fontCssOf(fontId) {
  return fonts.getFontFamilyCss(fontId || fonts.DEFAULT_FONT_ID);
}

Page({
  data: {
    mode: 'loading', saving: false, error: '', item: null, cover: null,
    readPhotos: [], extraPhotos: [], formPhotos: [],
    photoIndex: 0, photoLimit: photos.MAX_PHOTOS, photoDrag: null,
    place: '', date: '', words: '', myName: '我', taName: 'Ta',
    myInitial: '我', taInitial: 'T', momoAvatar: '', taAvatar: '',
    dateDot: '', dateFull: '',
    moods: stationery.MOODS, formMood: '', formMoodText: '', moodEmoji: '', moodText: '',
    formPinned: false, formPinnedAt: 0,
    fontList: fonts.FONT_LIST,
    myFontId: fonts.DEFAULT_FONT_ID,
    taFontId: fonts.DEFAULT_FONT_ID,
    myFontName: fontNameOf(fonts.DEFAULT_FONT_ID),
    myFontCss: fontCssOf(fonts.DEFAULT_FONT_ID),
    taFontCss: fontCssOf(fonts.DEFAULT_FONT_ID),
    fontPickerOpen: false,
    fontStatusMap: {},
    fontVersion: 0,
    themeStyle: initialPalette.themeStyle,
    skinKey: initialPalette.skinKey,
    myTint: initialPalette.myTint,
    conceptLayout: theme.hasConceptLayout(initialPalette.skinKey),
  },

  onLoad(query) {
    this.id = query.id || '';
    this.requestId = store.newId();
    this.load();
  },

  async load() {
    this.setData({ mode: 'loading', error: '' });
    try {
      const [profile, item] = await Promise.all([
        store.loadProfile(), this.id ? store.loadTimelineRecord(this.id) : null,
      ]);
      const palette = theme.applyFromProfile(profile);
      theme.syncNavBar(palette.myTheme);
      const myName = profile.momoName || '我';
      const taName = profile.taName || 'Ta';
      if (this.id && (!item || item.kind !== 'footprint')) throw new Error('足迹不存在或已删除');

      const rawPhotos = item ? photos.fromRecord(item) : [];
      const mediaIds = rawPhotos.map(p => p.url)
        .concat([profile.momoAvatar, profile.taAvatar])
        .filter(Boolean);
      const urls = mediaIds.length ? await store.getMediaUrls(mediaIds) : new Map();
      const resolve = src => (src && urls.get(src)) || src || '';

      const resolvedPhotos = rawPhotos.map((p, idx) => ({
        id: 'p-' + idx + '-' + p.url,
        url: p.url,
        preview: resolve(p.url),
        x: p.x,
        y: p.y,
      }));
      this.savedPhotos = resolvedPhotos;
      this.savedCover = resolvedPhotos[0] || null;

      const itemDate = item ? item.date : time.formatDate(new Date());
      const mood = item && item.mood ? moodByKeyOrText(item.mood) : null;
      const formMood = mood ? mood.key : '';
      const moodText = mood ? mood.text : (item && item.mood) || '';
      const moodEmoji = mood ? mood.emoji : '';
      const pinnedAt = Number(item && item.pinnedAt) || 0;
      const itemFonts = (item && item.footprintFonts) || {};
      const myFontId = fonts.resolveFontId(itemFonts.momo, '');
      const taFontId = fonts.resolveFontId(itemFonts.ta, '');

      this.setData({
        themeStyle: palette.themeStyle, myTint: palette.myTint, skinKey: palette.skinKey,
        conceptLayout: theme.hasConceptLayout(palette.skinKey),
        myName, taName,
        myInitial: myName.slice(0, 1), taInitial: taName.slice(0, 1),
        momoAvatar: resolve(profile.momoAvatar), taAvatar: resolve(profile.taAvatar),
        mode: item ? 'read' : 'create', item,
        readPhotos: resolvedPhotos,
        extraPhotos: resolvedPhotos.slice(1),
        formPhotos: resolvedPhotos.map(p => Object.assign({}, p)),
        cover: this.savedCover,
        photoIndex: 0,
        photoDrag: null,
        place: item ? item.place : '',
        date: itemDate,
        words: '',
        dateDot: item ? String(item.date || '').replace(/-/g, '.') : '',
        dateFull: item ? (time.fullDateText(item.date) || item.date) : '',
        formMood, formMoodText: moodText, moodEmoji, moodText,
        formPinned: pinnedAt > 0, formPinnedAt: pinnedAt,
        myFontId, taFontId,
        myFontName: fontNameOf(myFontId),
        myFontCss: fontCssOf(myFontId),
        taFontCss: fontCssOf(taFontId),
        fontPickerOpen: false,
        fontStatusMap: this.buildFontStatusMap(),
      });

      this.preloadNoteFonts([myFontId, taFontId]);
    } catch (error) {
      this.setData({ mode: 'failed', error: error.message || '加载失败' });
    }
  },

  async onPullDownRefresh() {
    try {
      if (['read', 'failed'].includes(this.data.mode) && !this.data.saving) await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },

  goBack() {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    if (pages && pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.reLaunch({ url: '/pages/main/main' });
  },

  edit(e) {
    const item = this.data.item;
    const nextMode = e.currentTarget.dataset.mode;
    const mood = item && item.mood ? moodByKeyOrText(item.mood) : null;
    const pinnedAt = Number(item && item.pinnedAt) || 0;
    const itemFonts = (item && item.footprintFonts) || {};
    const myFontId = fonts.resolveFontId(itemFonts.momo, '');
    const restored = (this.savedPhotos || []).map(p => Object.assign({}, p));
    this.setData({
      mode: nextMode,
      place: item.place,
      date: item.date,
      words: (item.footprintNotes && item.footprintNotes.momo) || '',
      formPhotos: restored,
      cover: restored[0] || null,
      photoIndex: 0,
      photoDrag: null,
      formMood: mood ? mood.key : '',
      formMoodText: mood ? mood.text : (item.mood || ''),
      formPinned: pinnedAt > 0,
      formPinnedAt: pinnedAt,
      myFontId,
      myFontName: fontNameOf(myFontId),
      myFontCss: fontCssOf(myFontId),
      fontPickerOpen: false,
      fontStatusMap: this.buildFontStatusMap(),
      error: '',
    });
  },

  cancel() {
    if (this.data.saving) return;
    this.cancelPhotoDrag();
    if (!this.id) return this.goBack();
    const restored = (this.savedPhotos || []).map(p => Object.assign({}, p));
    const item = this.data.item;
    const itemFonts = (item && item.footprintFonts) || {};
    const myFontId = fonts.resolveFontId(itemFonts.momo, '');
    this.setData({
      mode: 'read',
      formPhotos: restored,
      cover: this.savedCover,
      photoIndex: 0,
      myFontId,
      myFontName: fontNameOf(myFontId),
      myFontCss: fontCssOf(myFontId),
      fontPickerOpen: false,
      error: '',
    });
  },

  input(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  async choosePhotos() {
    if (this.data.saving || this.data.photoDrag) return;
    const remaining = photos.MAX_PHOTOS - this.data.formPhotos.length;
    if (remaining <= 0) return;
    try {
      const result = await wx.chooseMedia({ count: remaining, mediaType: ['image'], sizeType: ['compressed'] });
      const files = (result && result.tempFiles ? result.tempFiles : []).slice(0, remaining);
      if (!files.length) return;
      const added = files.map((file, idx) => ({
        id: 'new-' + store.newId() + '-' + idx,
        preview: file.tempFilePath,
        url: '',
        x: 50,
        y: 50,
      }));
      const next = this.data.formPhotos.concat(added);
      this.setData({
        formPhotos: next,
        cover: next[0] || null,
        photoIndex: this.data.formPhotos.length ? this.data.photoIndex : 0,
      });
    } catch (error) {
      if (!/cancel/i.test(error.errMsg || '')) this.setData({ error: '无法选取照片，请重试' });
    }
  },
  chooseCover() {
    return this.choosePhotos();
  },

  selectPhoto(e) {
    const index = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index);
    if (Number.isInteger(index) && this.data.formPhotos[index]) {
      this.setData({ photoIndex: index });
    }
  },

  setAsCover(e) {
    if (this.data.saving || this.data.photoDrag) return;
    const dsIndex = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index;
    const index = dsIndex !== undefined ? Number(dsIndex) : this.data.photoIndex;
    if (!Number.isInteger(index) || index <= 0 || !this.data.formPhotos[index]) return;
    const next = this.data.formPhotos.slice();
    const [chosen] = next.splice(index, 1);
    next.unshift(chosen);
    this.setData({ formPhotos: next, cover: next[0], photoIndex: 0 });
  },

  startPhotoDrag(e) {
    this.cancelPhotoDrag();
    const touch = e.touches && e.touches[0];
    const from = Number(e.currentTarget.dataset.index);
    if (!touch || this.data.saving || this.data.formPhotos.length < 2 || !this.data.formPhotos[from] || e.touches.length !== 1) return;
    const drag = { from, to: from, startX: touch.clientX, startY: touch.clientY, active: false };
    this._photoDrag = drag;
    if (typeof this.createSelectorQuery !== 'function') return;
    this.createSelectorQuery().selectAll('.fp-photo-thumb--sortable').boundingClientRect((rects) => {
      if (this._photoDrag === drag && rects && rects.length === this.data.formPhotos.length) drag.rects = rects;
    }).exec();
  },

  dragPhoto(e) {
    const drag = this._photoDrag;
    if (!drag || !drag.rects || !e.touches || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - drag.startX;
    const dy = e.touches[0].clientY - drag.startY;
    if (!drag.active && Math.hypot(dx, dy) < 8) return;
    drag.active = true;
    const origin = drag.rects[drag.from];
    const x = origin.left + origin.width / 2 + dx;
    const y = origin.top + origin.height / 2 + dy;
    let nearest = Infinity;
    drag.rects.forEach((rect, index) => {
      const dist = Math.hypot(x - rect.left - rect.width / 2, y - rect.top - rect.height / 2);
      if (dist < nearest) {
        nearest = dist;
        drag.to = index;
      }
    });
    this.setData({ photoDrag: { from: drag.from, to: drag.to, style: 'transform:translate(' + dx + 'px,' + dy + 'px);' } });
  },

  finishPhotoDrag() {
    const drag = this._photoDrag;
    this._photoDrag = null;
    if (!drag || !drag.active) return;
    const next = this.data.formPhotos.slice();
    const [moved] = next.splice(drag.from, 1);
    next.splice(drag.to, 0, moved);
    this.setData({ formPhotos: next, cover: next[0] || null, photoIndex: drag.to, photoDrag: null });
  },

  cancelPhotoDrag() {
    this._photoDrag = null;
    if (this.data.photoDrag) this.setData({ photoDrag: null });
  },

  removePhoto(e) {
    if (this.data.saving || this.data.photoDrag) return;
    const index = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index);
    if (!Number.isInteger(index) || !this.data.formPhotos[index]) return;
    const next = this.data.formPhotos.slice();
    next.splice(index, 1);
    const prevIdx = this.data.photoIndex;
    const nextIdx = prevIdx > index ? prevIdx - 1 : prevIdx;
    this.setData({
      formPhotos: next,
      cover: next[0] || null,
      photoIndex: next.length ? Math.max(0, Math.min(nextIdx, next.length - 1)) : 0,
    });
  },
  clearCover() {
    return this.removePhoto({ currentTarget: { dataset: { index: 0 } } });
  },

  adjustCover(e) {
    const [first, ...rest] = this.data.formPhotos;
    if (!first || e.detail.src !== first.preview) return;
    const updated = Object.assign({}, first, { x: photos.focus(e.detail.x), y: photos.focus(e.detail.y) });
    this.setData({ formPhotos: [updated, ...rest], cover: updated });
  },
  setFocus(e) {
    return this.adjustCover(e);
  },

  previewPhoto(e) {
    const list = this.data.mode === 'read' ? this.data.readPhotos : this.data.formPhotos;
    const urls = (list || []).map(p => p.preview).filter(Boolean);
    if (!urls.length) return;
    const url = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.url;
    wx.previewImage({ urls, current: urls.indexOf(url) >= 0 ? url : urls[0] });
  },
  previewCover() {
    return this.previewPhoto();
  },

  pickMood(e) {
    const key = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mood;
    const next = this.data.formMood === key ? '' : key;
    const m = moodByKeyOrText(next);
    this.setData({ formMood: next, formMoodText: m ? m.text : '' });
  },

  onPinChange(e) {
    const val = (e && e.detail && e.detail.value) || [];
    this.setData({ formPinned: val.indexOf('pinned') !== -1 });
  },

  togglePin() {
    this.setData({ formPinned: !this.data.formPinned });
  },

  toggleFontPicker() {
    this.setData({ fontPickerOpen: !this.data.fontPickerOpen });
  },

  pickFont(e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const fid = fonts.resolveFontId(id, '');
    this.setData({
      myFontId: fid,
      myFontName: fontNameOf(fid),
      myFontCss: fontCssOf(fid),
      fontStatusMap: this.buildFontStatusMap(),
    });
    this.preloadNoteFonts([fid]);
  },

  buildFontStatusMap() {
    const map = {};
    fonts.FONT_LIST.forEach(f => { map[f.id] = fonts.getFontStatus(f.id); });
    return map;
  },

  preloadNoteFonts(ids) {
    const list = (ids || []).filter(id => id && id !== fonts.DEFAULT_FONT_ID);
    if (!list.length) return;
    fonts.preloadFonts(list).then(() => {
      this.setData({
        myFontCss: fontCssOf(this.data.myFontId),
        taFontCss: fontCssOf(this.data.taFontId),
        fontStatusMap: this.buildFontStatusMap(),
        fontVersion: this.data.fontVersion + 1,
      });
    }).catch(() => {});
  },

  async save() {
    if (this.data.saving) return;
    const { mode, place, date, words, item } = this.data;
    if (mode !== 'note' && !place.trim()) {
      this.setData({ error: '请填写地点' });
      return;
    }
    this.setData({ saving: true, error: '' });
    wx.showLoading({ title: '保存中', mask: true });
    try {
      const data = {
        text: words.trim(),
        fontId: this.data.myFontId || fonts.DEFAULT_FONT_ID,
      };
      if (mode !== 'note') {
        const uploaded = [];
        for (const photo of this.data.formPhotos) {
          if (photo.url) {
            uploaded.push(photo);
            continue;
          }
          const ext = /\.[a-z0-9]+$/i.exec(photo.preview);
          const path = 'timeline/footprint-' + store.newId() + (ext ? ext[0].toLowerCase() : '.jpg');
          let url;
          try { url = await images.save(photo.preview, path); }
          catch (error) { throw new Error(images.errorTitle(error)); }
          uploaded.push(Object.assign({}, photo, { url }));
        }
        if (uploaded.length !== this.data.formPhotos.length || uploaded.some((p, i) => p.url !== this.data.formPhotos[i].url)) {
          this.setData({ formPhotos: uploaded, cover: uploaded[0] || null });
        }
        const recordPhotos = uploaded.map(({ url, x, y }) => ({ url, x, y }));
        const mood = moodByKeyOrText(this.data.formMood);
        const pinnedAt = this.data.formPinned ? (this.data.formPinnedAt || Date.now()) : 0;
        Object.assign(data, {
          place: place.trim(),
          date,
          requestId: this.requestId,
          revision: item ? item.footprintRevision : 0,
          photos: recordPhotos,
          cover: recordPhotos[0] || null,
          mood: mood ? mood.text : '',
          pinnedAt,
        });
      }
      const result = await store.mutateFootprint(mode, this.id, data);
      if (mode === 'create') this.id = result.item._id;
      const retired = Array.isArray(result.retiredPhotos)
        ? result.retiredPhotos
        : (result.retiredCover ? [result.retiredCover] : []);
      if (retired.length) {
        Promise.all(retired.map(url => images.remove(url).catch(console.warn)));
      }
      await this.load();
    } catch (error) {
      this.setData({ error: error.code === 'UNKNOWN_ACTION' ? '请部署新版 coupleSync 云函数' : error.message || '保存失败' });
      if (error.code === 'FOOTPRINT_CONFLICT') {
        wx.showModal({ title: '地点资料已更新', content: '重新载入后可继续编辑。', confirmText: '重新载入',
          success: res => { if (res.confirm) this.load(); } });
      }
    } finally {
      wx.hideLoading();
      this.setData({ saving: false });
    }
  },

  remove() {
    if (this.data.saving || !this.data.item.canDeleteFootprint) return;
    wx.showModal({
      title: '删除这站足迹？', content: '地点、照片和两个人写的回忆都会删除。', confirmText: '删除',
      success: async res => {
        if (!res.confirm || this.data.saving) return;
        this.setData({ saving: true });
        try {
          const result = await store.mutateFootprint('delete', this.id, { revision: this.data.item.footprintRevision });
          const retired = Array.isArray(result.retiredPhotos)
            ? result.retiredPhotos
            : (result.retiredCover ? [result.retiredCover] : []);
          if (retired.length) {
            Promise.all(retired.map(url => images.remove(url).catch(console.warn)));
          }
          this.goBack();
        } catch (error) {
          this.setData({ error: error.message || '删除失败', saving: false });
        }
      },
    });
  },
});