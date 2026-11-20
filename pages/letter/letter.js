/**
 * 独立沉浸式信笺页：支持写信（compose）、编辑（edit）、读信（view）与导出高清海报。
 * 桌面与导航栏跟随所选信纸配色。
 */
const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const images = require('../../utils/images.js');
const theme = require('../../utils/theme.js');
const stationery = require('../../utils/stationery.js');
const fonts = require('../../utils/fonts.js');
const posterCanvas = require('../../utils/poster-canvas.js');

function formatDateChip(dateStr) {
  const d = time.parseDate(dateStr);
  if (!d) return dateStr || '';
  return time.monthDayText(dateStr) + ' ' + time.weekdayText(d);
}

function moodTextOf(keyOrText) {
  const m = stationery.MOODS.filter(function (x) {
    return x.key === keyOrText || x.text === keyOrText;
  })[0];
  return m ? m.text : String(keyOrText || '');
}

Page({
  data: {
    loading: true,
    notFound: false,
    mode: 'view', // view | edit
    previewing: false,
    editId: '',
    isMine: true,

    templates: stationery.TEMPLATES,
    fontList: fonts.FONT_LIST,
    moods: stationery.MOODS,

    templateId: stationery.DEFAULT_TEMPLATE_ID,
    fontId: stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID).defaultFont,
    fontManual: false,
    fontVersion: 0,
    fontLoading: false,
    fontStatusMap: {},
    align: 'left',
    deskBg: stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID).deskBg,
    isDarkDesk: false,

    formTitle: '',
    formText: '',
    formMood: '',
    formMoodText: '',
    formDate: '',
    formDateText: '',
    formPhoto: '',
    formPreview: '',
    photoUploading: false,
    formVisibility: 'both',
    formPinned: false,
    formPinnedAt: 0,
    formVisibleAt: 0,
    formVisibleAtText: '',
    hasOptionsDot: false,

    viewItem: null,
    whoName: '我',
    whoAvatar: '',
    whoClass: 'momo',
    whoInitial: '我',
    startDate: '',
    today: '',

    keyboardHeight: 0,
    activePanel: '', // '' | 'template' | 'font' | 'options'
    exporting: false,
    canvasHeight: 720,
    themeStyle: theme.buildThemeStyle('oat'),
    skinKey: theme.DEFAULT_SKIN,
  },

  onLoad: function (query) {
    const q = query || {};
    const today = time.formatDate(new Date());
    this.setData({ today: today });
    this._openedAsEdit = q.mode === 'compose' || q.mode === 'edit';
    this.initPage(q);
  },

  async initPage(q) {
    try {
      const profile = await store.loadProfile();
      const t = theme.applyFromProfile(profile);
      const today = this.data.today || time.formatDate(new Date());
      const startDate = (profile && profile.startDate) || '';

      if (q.mode === 'compose' || !q.id) {
        const tid = stationery.resolveTemplateId(q.templateId);
        const tpl = stationery.getTemplate(tid);
        const fid = fonts.resolveFontId(q.fontId, tid);
        this.applyDeskTheme(tid, true, false);
        this.setData({
          loading: false,
          mode: 'edit',
          previewing: false,
          editId: '',
          isMine: true,
          templateId: tid,
          fontId: fid,
          fontManual: false,
          align: 'left',
          formTitle: '',
          formText: '',
          formMood: '',
          formMoodText: '',
          formDate: today,
          formDateText: formatDateChip(today),
          formPhoto: '',
          formPreview: '',
          formVisibility: 'both',
          formPinned: false,
          formPinnedAt: 0,
          formVisibleAt: 0,
          formVisibleAtText: '',
          hasOptionsDot: false,
          whoName: (profile && profile.momoName) || '我',
          whoAvatar: (profile && profile.momoAvatar) || '',
          whoClass: 'momo',
          whoInitial: ((profile && profile.momoName) || '我').slice(0, 1),
          startDate: startDate,
          themeStyle: t.themeStyle,
          skinKey: t.skinKey,
        });
        this.loadSelectedFont(fid);
        return;
      }

      const raw = await store.fetchAll('timeline');
      const item = raw.filter(function (x) { return x._id === q.id; })[0];
      if (!item) {
        this.setData({ loading: false, notFound: true, themeStyle: t.themeStyle, skinKey: t.skinKey });
        return;
      }

      this.fillFromRecord(item, profile, q.mode === 'edit', t);
    } catch (error) {
      console.error('[letter] 加载失败', error);
      this.setData({ loading: false });
      this.toast('加载失败');
    }
  },

  fillFromRecord(item, profile, wantEdit, t) {
    const p = profile || {};
    const who = item.who === 'ta' ? 'ta' : 'momo';
    const isMine = who !== 'ta';
    const whoName = who === 'ta' ? p.taName || 'Ta' : p.momoName || '我';
    const whoAvatar = who === 'ta' ? p.taAvatar || '' : p.momoAvatar || '';
    const tid = stationery.resolveTemplateId(item.templateId);
    const fid = fonts.resolveFontId(item.fontId, tid);
    const align = stationery.resolveAlign(item.align);
    const matchedMood = stationery.MOODS.filter(function (m) {
      return m.text === item.mood || m.key === item.mood;
    })[0];
    const moodKey = matchedMood ? matchedMood.key : '';
    const moodText = matchedMood ? matchedMood.text : item.mood || '';
    const visibility = item.visibility === 'self' ? 'self' : 'both';
    const pinnedAt = Number(item.pinnedAt) || 0;
    const pinned = Boolean(pinnedAt);
    const visibleAt = Number(item.visibleAt) || 0;
    const visibleAtText = visibleAt > 0 ? time.monthDayText(time.formatDate(new Date(visibleAt))) : '';
    const pending = visibleAt > 0 && Date.now() < visibleAt;
    const openEdit = Boolean(wantEdit && isMine);

    const viewItem = Object.assign({}, item, {
      whoClass: who,
      whoName: whoName,
      whoAvatar: whoAvatar,
      initial: whoName.slice(0, 1),
      dateFormatted: time.fullDateText(item.date) || item.date,
      moodEmoji: matchedMood ? matchedMood.emoji : '',
      moodText: moodText,
      isSelfOnly: visibility === 'self',
      isPending: pending,
      pendingText: pending ? time.formatDate(new Date(visibleAt)) + ' 才可见' : '',
    });

    this.applyDeskTheme(tid, openEdit, true);
    this.setData({
      loading: false,
      notFound: false,
      mode: openEdit ? 'edit' : 'view',
      previewing: false,
      editId: item._id,
      isMine: isMine,
      templateId: tid,
      fontId: fid,
      fontManual: Boolean(item.fontId),
      align: align,
      formTitle: item.title || '',
      formText: item.text || '',
      formMood: moodKey,
      formMoodText: moodText,
      formDate: item.date || this.data.today,
      formDateText: formatDateChip(item.date || this.data.today),
      formPhoto: item.photoUrl || '',
      formPreview: item.photoUrl || '',
      formVisibility: visibility,
      formPinned: pinned,
      formPinnedAt: pinnedAt,
      formVisibleAt: visibleAt,
      formVisibleAtText: visibleAtText,
      hasOptionsDot: Boolean(moodKey || pinned || visibility === 'self' || visibleAt > 0),
      viewItem: viewItem,
      whoName: whoName,
      whoAvatar: whoAvatar,
      whoClass: who,
      whoInitial: whoName.slice(0, 1),
      startDate: p.startDate || '',
      themeStyle: t ? t.themeStyle : this.data.themeStyle,
      skinKey: t ? t.skinKey : this.data.skinKey,
    });
    this.loadSelectedFont(fid);
  },

  applyDeskTheme(templateId, isEdit, hasId) {
    const tpl = stationery.getTemplate(templateId);
    this.setData({
      deskBg: tpl.deskBg,
      isDarkDesk: tpl.navText === '#ffffff',
    });
    if (typeof wx.setNavigationBarColor === 'function') {
      wx.setNavigationBarColor({
        frontColor: tpl.navText,
        backgroundColor: tpl.navBg,
        animation: { duration: 180, timingFunc: 'easeOut' },
      });
    }
    if (typeof wx.setNavigationBarTitle === 'function') {
      const title = isEdit ? (hasId ? '编辑记录' : '写信') : '时光信笺';
      wx.setNavigationBarTitle({ title: title });
    }
  },

  async loadSelectedFont(fontId) {
    const status = fonts.getFontStatus(fontId);
    if (status === 'loaded' || status === 'fallback') {
      this.syncFontStatusMap();
      return;
    }
    this.setData({ fontLoading: true });
    await fonts.ensureFontLoaded(fontId);
    this.syncFontStatusMap();
    this.setData({
      fontLoading: false,
      fontVersion: this.data.fontVersion + 1,
    });
  },

  syncFontStatusMap() {
    const map = {};
    fonts.FONT_LIST.forEach(function (f) {
      map[f.id] = fonts.getFontStatus(f.id);
    });
    this.setData({ fontStatusMap: map });
  },

  refreshOptionsDot(patch) {
    const next = Object.assign({
      formMood: this.data.formMood,
      formPinned: this.data.formPinned,
      formVisibility: this.data.formVisibility,
      formVisibleAt: this.data.formVisibleAt,
    }, patch || {});
    const dot = Boolean(next.formMood || next.formPinned || next.formVisibility === 'self' || next.formVisibleAt > 0);
    this.setData(Object.assign({}, patch || {}, { hasOptionsDot: dot }));
  },

  // ---------------- 阅读 / 编辑切换 ----------------

  enterEdit: function () {
    if (!this.data.isMine) return this.toast('只能编辑自己的记录');
    this.applyDeskTheme(this.data.templateId, true, Boolean(this.data.editId));
    this.setData({ mode: 'edit', previewing: false, activePanel: '' });
  },

  togglePreview: function () {
    this.setData({
      previewing: !this.data.previewing,
      activePanel: '',
      keyboardHeight: 0,
    });
  },

  // ---------------- 输入与键盘避让 ----------------

  onTitleInput: function (e) {
    const val = e && e.detail ? e.detail.value : '';
    this.setData({ formTitle: val });
  },

  onTextInput: function (e) {
    const val = e && e.detail ? e.detail.value : '';
    this.setData({ formText: val });
  },

  onKeyboardHeight: function (e) {
    const h = Math.max(0, Number(e && e.detail && e.detail.height) || 0);
    const patch = { keyboardHeight: h };
    if (h > 0 && this.data.activePanel) patch.activePanel = '';
    this.setData(patch);
  },

  onEditorBlur: function () {
    if (this.data.keyboardHeight !== 0) {
      this.setData({ keyboardHeight: 0 });
    }
  },

  // ---------------- 工具栏与抽屉面板 ----------------

  togglePanel: function (e) {
    const panel = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.panel;
    if (!panel) return;
    const next = this.data.activePanel === panel ? '' : panel;
    this.setData({ activePanel: next, keyboardHeight: 0 });
  },

  closePanel: function () {
    if (this.data.activePanel) this.setData({ activePanel: '' });
  },

  pickTemplate: function (e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const tid = stationery.resolveTemplateId(id);
    const tpl = stationery.getTemplate(tid);
    const patch = { templateId: tid };
    let fid = this.data.fontId;
    if (!this.data.fontManual) {
      fid = fonts.resolveFontId(tpl.defaultFont, tid);
      patch.fontId = fid;
    }
    this.applyDeskTheme(tid, this.data.mode === 'edit', Boolean(this.data.editId));
    this.setData(patch);
    this.loadSelectedFont(fid);
  },

  pickFont: function (e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const fid = fonts.resolveFontId(id, this.data.templateId);
    this.setData({ fontId: fid, fontManual: true });
    this.loadSelectedFont(fid);
  },

  toggleAlign: function () {
    this.setData({ align: this.data.align === 'center' ? 'left' : 'center' });
  },

  onDateChange: function (e) {
    const v = e && e.detail && e.detail.value;
    if (!v) return;
    this.setData({
      formDate: v,
      formDateText: formatDateChip(v),
    });
  },

  pickMood: function (e) {
    const mood = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mood;
    const next = this.data.formMood === mood ? '' : mood;
    this.refreshOptionsDot({
      formMood: next,
      formMoodText: next ? moodTextOf(next) : '',
    });
  },

  onPinChange: function (e) {
    const val = (e && e.detail && e.detail.value) || [];
    this.refreshOptionsDot({ formPinned: val.indexOf('pinned') !== -1 });
  },

  toggleVisibility: function () {
    const selfOnly = this.data.formVisibility !== 'self';
    this.refreshOptionsDot({
      formVisibility: selfOnly ? 'self' : 'both',
      formVisibleAt: selfOnly ? 0 : this.data.formVisibleAt,
      formVisibleAtText: selfOnly ? '' : this.data.formVisibleAtText,
    });
  },

  onVisibleAtChange: function (e) {
    const v = e && e.detail && e.detail.value;
    const d = time.parseDate(v);
    if (!d) return;
    this.refreshOptionsDot({
      formVisibleAt: d.getTime(),
      formVisibleAtText: time.monthDayText(v),
    });
  },

  clearVisibleAt: function () {
    this.refreshOptionsDot({ formVisibleAt: 0, formVisibleAtText: '' });
  },

  // ---------------- 配图 ----------------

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
      const m = /\.([a-zA-Z0-9]+)$/.exec(String(file.tempFilePath || ''));
      const ext = m ? '.' + m[1].toLowerCase() : '.jpg';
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
      console.error('[letter] 上传失败', error);
      this.toast(images.errorTitle(error));
    } finally {
      this.setData({ photoUploading: false });
    }
  },

  clearPhoto: function () {
    this.setData({ formPhoto: '', formPreview: '' });
  },

  previewPhoto: function (e) {
    const url = (e && e.detail && e.detail.url) || this.data.formPreview || (this.data.viewItem && this.data.viewItem.photoUrl);
    if (url) wx.previewImage({ urls: [url] });
  },

  // ---------------- 保存与删除 ----------------

  async submit() {
    if (this.data.photoUploading) return this.toast('图片处理中');
    const text = String(this.data.formText || '').trim();
    if (text === '') return this.toast('请输入记录内容');
    if (!time.parseDate(this.data.formDate)) return this.toast('请选择有效日期');

    const mood = stationery.MOODS.filter((m) => m.key === this.data.formMood)[0];
    const payload = {
      who: 'momo',
      pinnedAt: this.data.formPinned ? this.data.formPinnedAt || Date.now() : 0,
      title: String(this.data.formTitle || '').trim(),
      text: text,
      mood: mood ? mood.text : '',
      date: this.data.formDate,
      photoUrl: this.data.formPhoto || '',
      visibility: this.data.formVisibility,
      visibleAt: this.data.formVisibility === 'both' ? Number(this.data.formVisibleAt) || 0 : 0,
      templateId: this.data.templateId,
      fontId: this.data.fontId,
      align: this.data.align,
    };

    wx.showLoading({ title: '保存中', mask: true });
    try {
      let saved;
      if (this.data.editId) {
        saved = await store.updateItem('timeline', this.data.editId, payload);
      } else {
        saved = await store.addItem('timeline', payload);
      }
      wx.hideLoading();
      this.toast('已保存');
      if (this._openedAsEdit) {
        if (typeof wx.navigateBack === 'function') wx.navigateBack();
      } else {
        const profile = await store.loadProfile();
        this.fillFromRecord(saved || Object.assign({ _id: this.data.editId }, payload), profile, false);
      }
    } catch (error) {
      wx.hideLoading();
      console.error('[letter] 保存失败', error);
      this.toast('保存失败');
    }
  },

  removeItem: function () {
    const id = this.data.editId;
    if (!id) return;
    if (!this.data.isMine) return this.toast('只能删除自己的记录');

    const self = this;
    const snippet = String(this.data.formText || '');
    wx.showModal({
      title: '删除记录？',
      content: snippet.slice(0, 20) + (snippet.length > 20 ? '…' : ''),
      confirmText: '删除',
      confirmColor: '#c25e7e',
      success: async function (res) {
        if (!res.confirm) return;
        try {
          await store.removeItem('timeline', id);
          if (typeof wx.navigateBack === 'function') wx.navigateBack();
        } catch (error) {
          console.error('[letter] 删除失败', error);
          self.toast('删除失败');
        }
      },
    });
  },

  // ---------------- 导出海报 ----------------

  async exportPoster() {
    if (this.data.exporting) return;
    const isView = this.data.mode === 'view' && this.data.viewItem;
    const item = isView ? this.data.viewItem : {
      title: this.data.formTitle,
      text: this.data.formText,
      photoUrl: this.data.formPreview || this.data.formPhoto,
      date: this.data.formDate,
      mood: this.data.formMoodText,
    };
    const opts = {
      templateId: this.data.templateId,
      fontId: this.data.fontId,
      align: this.data.align,
      title: item.title || '',
      text: item.text || '',
      photoUrl: item.photoUrl || '',
      date: item.date || this.data.today,
      startDate: this.data.startDate,
      whoName: this.data.whoName,
      moodText: this.data.formMoodText || item.moodText || item.mood || '',
    };

    this.setData({ exporting: true, canvasHeight: posterCanvas.measurePosterHeight(opts) });
    wx.showLoading({ title: '生成图片', mask: true });
    try {
      await fonts.ensureFontLoaded(opts.fontId);
      const path = await posterCanvas.exportPosterTempFile(this, '#letterCanvas', opts);
      wx.hideLoading();
      const res = await posterCanvas.saveTempFileToAlbum(path);
      if (res && res.saved) this.toast('已保存到相册');
    } catch (error) {
      wx.hideLoading();
      console.error('[letter] 导出失败', error);
      this.toast('图片生成失败');
    } finally {
      this.setData({ exporting: false });
    }
  },

  goBack: function () {
    if (typeof wx.navigateBack === 'function') wx.navigateBack();
  },

  noop: function () {},

  toast(text) {
    wx.showToast({ title: text, icon: 'none' });
  },
});
