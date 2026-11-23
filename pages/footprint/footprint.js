const store = require('../../utils/store');
const images = require('../../utils/images');
const time = require('../../utils/time');
const theme = require('../../utils/theme');
const photos = require('../../utils/timeline-photos');

const initialPalette = theme.applyFromProfile(null);

Page({
  data: {
    mode: 'loading', saving: false, error: '', item: null, cover: null,
    place: '', date: '', words: '', myName: '我', taName: 'Ta',
    myInitial: '我', taInitial: 'T', momoAvatar: '', taAvatar: '',
    dateDot: '', dateFull: '',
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
      let cover = item && photos.fromRecord(item)[0];
      const mediaIds = [
        cover && cover.url,
        profile.momoAvatar,
        profile.taAvatar,
      ].filter(Boolean);
      const urls = mediaIds.length ? await store.getMediaUrls(mediaIds) : new Map();
      const resolve = src => (src && urls.get(src)) || src || '';
      if (cover) {
        cover = Object.assign({}, cover, { preview: resolve(cover.url) });
      }
      this.savedCover = cover || null;
      const itemDate = item ? item.date : time.formatDate(new Date());
      this.setData({
        themeStyle: palette.themeStyle, myTint: palette.myTint, skinKey: palette.skinKey,
        conceptLayout: theme.hasConceptLayout(palette.skinKey),
        myName, taName,
        myInitial: myName.slice(0, 1), taInitial: taName.slice(0, 1),
        momoAvatar: resolve(profile.momoAvatar), taAvatar: resolve(profile.taAvatar),
        mode: item ? 'read' : 'create', item, cover: this.savedCover,
        place: item ? item.place : '', date: itemDate, words: '',
        dateDot: item ? String(item.date || '').replace(/-/g, '.') : '',
        dateFull: item ? (time.fullDateText(item.date) || item.date) : '',
      });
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
    this.setData({
      mode: e.currentTarget.dataset.mode, place: item.place, date: item.date,
      words: item.footprintNotes.momo, cover: this.savedCover, error: '',
    });
  },
  cancel() {
    if (this.data.saving) return;
    if (!this.id) return this.goBack();
    this.setData({ mode: 'read', cover: this.savedCover, error: '' });
  },
  input(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },
  async chooseCover() {
    try {
      const result = await wx.chooseMedia({ count: 1, mediaType: ['image'], sizeType: ['compressed'] });
      const file = result.tempFiles[0];
      if (file) this.setData({ cover: { preview: file.tempFilePath, url: '', x: 50, y: 50 } });
    } catch (error) {
      if (!/cancel/i.test(error.errMsg || '')) this.setData({ error: '无法选取照片，请重试' });
    }
  },
  clearCover() { this.setData({ cover: null }); },
  setFocus(e) {
    if (this.data.cover && e.detail.src === this.data.cover.preview) {
      this.setData({ 'cover.x': e.detail.x, 'cover.y': e.detail.y });
    }
  },
  previewCover() {
    if (this.savedCover) wx.previewImage({ urls: [this.savedCover.preview] });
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
      const data = { text: words.trim() };
      if (mode !== 'note') {
        let cover = this.data.cover;
        if (cover && !cover.url) {
          const ext = /\.[a-z0-9]+$/i.exec(cover.preview);
          const path = 'timeline/footprint-' + store.newId() + (ext ? ext[0].toLowerCase() : '.jpg');
          let url;
          try { url = await images.save(cover.preview, path); }
          catch (error) { throw new Error(images.errorTitle(error)); }
          cover = Object.assign({}, cover, { url });
          this.setData({ cover });
        }
        Object.assign(data, { place: place.trim(), date, requestId: this.requestId,
          revision: item ? item.footprintRevision : 0,
          cover: cover ? { url: cover.url, x: cover.x, y: cover.y } : null });
      }
      const result = await store.mutateFootprint(mode, this.id, data);
      if (mode === 'create') this.id = result.item._id;
      if (result.retiredCover) images.remove(result.retiredCover).catch(console.warn);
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
      title: '删除这站足迹？', content: '地点、封面和两个人写的回忆都会删除。', confirmText: '删除',
      success: async res => {
        if (!res.confirm || this.data.saving) return;
        this.setData({ saving: true });
        try {
          const result = await store.mutateFootprint('delete', this.id, { revision: this.data.item.footprintRevision });
          if (result.retiredCover) images.remove(result.retiredCover).catch(console.warn);
          this.goBack();
        } catch (error) {
          this.setData({ error: error.message || '删除失败', saving: false });
        }
      },
    });
  },
});