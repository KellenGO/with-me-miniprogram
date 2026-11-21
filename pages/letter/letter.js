/**
 * 独立沉浸式信笺页：支持写信（compose）、编辑（edit）、读信（view）与导出高清海报。
 * 皮肤提供页面外框，记录保存各自的信纸模板。
 */
const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const images = require('../../utils/images.js');
const theme = require('../../utils/theme.js');
const stationery = require('../../utils/stationery.js');
const stickers = require('../../utils/timeline-stickers.js');
const journalDiy = require('../../utils/journal-diy.js');
const photos = require('../../utils/timeline-photos.js');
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
    journalPapers: journalDiy.PAPERS,
    journalSpacePapers: journalDiy.SPACE_PAPERS,
    journalSpaceMax: journalDiy.MAX_SPACE_SIZE,
    journalSideMax: journalDiy.MAX_SIDE_SIZE,
    journalSliderColor: theme.getTheme('oat').primary,
    journalRegions: journalDiy.REGIONS,
    journalRegion: 'head',
    journal: journalDiy.toView(),
    journalSpacePreview: null,
    journalSelection: '',
    journalStep: 'layout',
    journalTool: 'sticker',
    journalTrayOpen: true,
    journalCanUndo: false,
    journalCanRedo: false,
    journalScrollTop: 0,
    journalScrollTarget: '',
    stickerGroups: stickers.GROUPS,
    stickerGroupIndex: 0,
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
    formPhotos: [],
    photoIndex: 0,
    photoLimit: photos.MAX_PHOTOS,
    photoDrag: null,
    formSticker: null,
    formStickerSide: 'right',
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
    activePanel: '', // '' | 'template' | 'font' | 'sticker' | 'photos' | 'options'
    exporting: false,
    canvasHeight: 720,
    themeStyle: theme.buildThemeStyle('oat'),
    skinKey: theme.DEFAULT_SKIN,
    myTint: 'oat',
    conceptLayout: false,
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
      const isNew = q.mode === 'compose' || !q.id;
      const [profile, item] = await Promise.all([
        store.loadProfile(),
        isNew ? null : store.loadTimelineRecord(q.id),
      ]);
      const t = theme.applyFromProfile(profile);
      const today = this.data.today || time.formatDate(new Date());
      const startDate = (profile && profile.startDate) || '';
      const conceptLayout = theme.hasConceptLayout(t.skinKey);
      this.setData({ themeStyle: t.themeStyle, skinKey: t.skinKey, myTint: t.myTint, conceptLayout: conceptLayout,
        journalSliderColor: theme.getTheme(t.myTheme).primary });

      if (isNew) {
        const tid = stationery.resolveTemplateId(q.templateId || (conceptLayout ? 'envelope' : undefined));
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
          formPhotos: [],
          photoIndex: 0,
          formSticker: null,
          formStickerSide: 'right',
          journal: journalDiy.toView(),
          journalSelection: '',
          journalStep: 'layout',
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
        });
        this.loadSelectedFont(fid);
        return;
      }

      if (!item) {
        this.setData({
          loading: false,
          notFound: true,
        });
        return;
      }

      this.fillFromRecord(item, profile, q.mode === 'edit');
    } catch (error) {
      console.error('[letter] 加载失败', error);
      this.setData({ loading: false });
      this.toast('加载失败');
    }
  },

  fillFromRecord(item, profile, wantEdit) {
    this._journalUndo = [];
    this._journalRedo = [];
    this._journalBeforeWriting = null;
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
    const recordPhotos = photos.fromRecord(item);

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
      photos: recordPhotos,
      photoUrl: recordPhotos.length ? recordPhotos[0].url : '',
    });

    this.applyDeskTheme(tid, openEdit, true);
    this.setData({
      loading: false,
      notFound: false,
      mode: openEdit ? 'edit' : 'view',
      previewing: false,
      activePanel: '',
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
      formPhotos: recordPhotos.map((photo) => ({ ...photo, preview: photo.url })),
      photoIndex: 0,
      formSticker: tid === journalDiy.TEMPLATE_ID ? null : stickers.forRecord(item, this.data.conceptLayout),
      formStickerSide: stickers.resolveSide(item.stickerSide),
      journal: journalDiy.toView(tid === journalDiy.TEMPLATE_ID ? item.journal : null),
      journalSpacePreview: null,
      journalSelection: '',
      journalStep: 'layout',
      journalCanUndo: false,
      journalCanRedo: false,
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
    });
    this.loadSelectedFont(fid);
  },

  applyDeskTheme(templateId, isEdit, hasId) {
    const tpl = stationery.getTemplate(templateId);
    this.setData({
      deskBg: tpl.deskBg,
      isDarkDesk: tpl.navText === '#ffffff',
    });
    if (this.data.conceptLayout) {
      theme.syncNavBar(this.data.myTint);
    } else if (typeof wx.setNavigationBarColor === 'function') {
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
    this.dismissJournalKeyboard();
    this.setData({
      previewing: !this.data.previewing,
      journalSpacePreview: null,
      activePanel: '',
      keyboardHeight: 0,
    });
  },

  changeJournalStep: function (e) {
    this.setJournalStep(e.currentTarget.dataset.step);
  },

  openJournalWriting: function () {
    this.setJournalStep('text');
  },

  setJournalStep: function (step) {
    if (this.data.templateId !== journalDiy.TEMPLATE_ID || this.data.previewing ||
        step === this.data.journalStep || (step !== 'text' && step !== 'layout')) return;
    if (step === 'text') this._journalBeforeWriting = this.journalDraft();
    this.dismissJournalKeyboard();
    this.cancelPhotoDrag();
    const patch = { journalStep: step, journalScrollTarget: '', journalSpacePreview: null, activePanel: '', keyboardHeight: 0 };
    if (step === 'layout') {
      patch.journalScrollTop = this._journalViewportTop || 0;
      this.applyJournalDraft(patch, this._journalBeforeWriting);
      this._journalBeforeWriting = null;
    } else {
      this.setData(patch);
    }
  },

  onJournalScroll: function (e) {
    if (this.data.templateId === journalDiy.TEMPLATE_ID && !this.data.previewing) this._journalViewportTop = e.detail.scrollTop;
  },

  journalDraft: function () {
    const { journal, formTitle, formText } = this.data;
    return { journal: journalDiy.normalize(journal), formTitle, formText };
  },

  applyJournalDraft: function (patch, before) {
    const current = before || this.journalDraft();
    const next = { ...this.journalDraft(), ...patch, journal: journalDiy.normalize(patch.journal || this.data.journal) };
    if (JSON.stringify(current.journal) !== JSON.stringify(next.journal) ||
        current.formTitle !== next.formTitle || current.formText !== next.formText) {
      const undo = this._journalUndo || (this._journalUndo = []);
      undo.push(current);
      if (undo.length > 40) undo.shift();
      this._journalRedo = [];
      patch.journalCanUndo = true;
      patch.journalCanRedo = false;
    }
    this.setData({ ...patch, journalSpacePreview: null });
  },

  stepJournalHistory: function (e) {
    if (this.data.journalStep !== 'layout' || this.data.previewing) return;
    const isUndo = e.currentTarget.dataset.direction === 'undo';
    const undo = this._journalUndo || (this._journalUndo = []);
    const redo = this._journalRedo || (this._journalRedo = []);
    const target = (isUndo ? undo : redo).pop();
    if (!target) return;
    (isUndo ? redo : undo).push(this.journalDraft());
    const { journalSelection } = this.data;
    this.setData({ ...target, journal: journalDiy.toView(target.journal),
      journalSpacePreview: null,
      journalSelection: target.journal.layers.some((layer) => layer.key === journalSelection) ? journalSelection : '',
      journalCanUndo: undo.length > 0, journalCanRedo: redo.length > 0 });
  },

  dismissJournalKeyboard: function () {
    if (this.data.templateId === journalDiy.TEMPLATE_ID && this.data.journalStep === 'text' &&
        !this.data.previewing && typeof wx.hideKeyboard === 'function') {
      wx.hideKeyboard({ fail: function () {} });
    }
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
    if (next) this.dismissJournalKeyboard();
    if (this.data.activePanel === 'photos' || next === 'photos') this.cancelPhotoDrag();
    const patch = { activePanel: next, keyboardHeight: 0, journalSpacePreview: null };
    if (next === 'sticker' && this.data.templateId === journalDiy.TEMPLATE_ID) patch.journalScrollTarget = '';
    if (next === 'sticker' && this.data.formSticker && this.data.templateId !== journalDiy.TEMPLATE_ID) {
      patch.stickerGroupIndex = this.data.formSticker.groupIndex;
    }
    this.setData(patch);
  },

  closePanel: function () {
    this.cancelPhotoDrag();
    if (this.data.activePanel) this.setData({ activePanel: '' });
  },

  pickSticker: function (e) {
    const sticker = stickers.getSticker(e.currentTarget.dataset.id);
    if (this.data.templateId === journalDiy.TEMPLATE_ID) {
      if (sticker) this.addJournalSticker(sticker.id);
      return;
    }
    this.setData({ formSticker: sticker });
  },

  pickStickerGroup: function (e) {
    const index = Number(e.currentTarget.dataset.index);
    if (stickers.GROUPS[index]) this.setData({ stickerGroupIndex: index });
  },

  pickStickerSide: function (e) {
    this.setData({ formStickerSide: stickers.resolveSide(e.currentTarget.dataset.side) });
  },

  pickJournalPaper: function (e) {
    const { id, space } = e.currentTarget.dataset;
    if (space) {
      const current = this.data.journal[this.data.journalRegion];
      const side = ['left', 'right'].includes(this.data.journalRegion);
      this.updateJournalSpace({ paperId: id, size: current.size || (side ? journalDiy.DEFAULT_SIDE_SIZE : journalDiy.DEFAULT_SPACE_SIZE) });
      return;
    }
    this.applyJournalDraft({
      journal: journalDiy.toView({ ...this.data.journal, paperId: id }),
      activePanel: '',
    });
  },

  pickJournalRegion: function (e) {
    const region = e.detail && e.detail.region || e.currentTarget.dataset.region;
    if (journalDiy.REGIONS.some((item) => item.id === region)) {
      this.setData({ journalRegion: region, journalTool: 'space', journalTrayOpen: true, journalSpacePreview: null });
    }
  },

  pickJournalTool: function (e) {
    this.setData({ journalTool: e.currentTarget.dataset.tool, journalTrayOpen: true, journalScrollTarget: '', journalSpacePreview: null });
  },

  toggleJournalTray: function () {
    this.setData({ journalTrayOpen: !this.data.journalTrayOpen, journalSpacePreview: null });
  },

  previewJournalSpaceSize: function (e) {
    if (e.currentTarget.dataset.region !== this.data.journalRegion) return;
    const journal = journalDiy.withSpace(this.data.journal, this.data.journalRegion, { size: e.detail.value });
    this.setData({ journalSpacePreview: journal });
  },

  commitJournalSpaceSize: function (e) {
    if (e.currentTarget.dataset.region !== this.data.journalRegion) return;
    this.updateJournalSpace({ size: e.detail.value });
  },

  clearJournalSpacePreview: function () {
    if (this.data.journalSpacePreview) this.setData({ journalSpacePreview: null });
  },

  updateJournalSpace: function (patch) {
    this.applyJournalDraft({ journal: journalDiy.withSpace(this.data.journal, this.data.journalRegion, patch) });
  },

  addJournalSticker: function (stickerId) {
    const positions = [[50, 38], [26, 23], [74, 50], [73, 22], [27, 53], [50, 18], [50, 57]];
    const place = (viewport, board) => {
      if (this.data.previewing || this.data.templateId !== journalDiy.TEMPLATE_ID || this.data.journalStep !== 'layout') return;
      const { journal } = this.data;
      if (journal.layers.length >= journalDiy.MAX_LAYERS) return this.toast('最多添加 ' + journalDiy.MAX_LAYERS + ' 张贴纸');
      const [x, defaultY] = positions[journal.layers.length % positions.length];
      let y = defaultY;
      let scrollToPaper = false;
      if (viewport && board && board.width) {
        const first = Math.max(viewport.top, board.top);
        const last = Math.min(viewport.bottom, board.bottom);
        scrollToPaper = first >= last;
        const center = board.top + board.width * y / 100;
        const radius = board.width * journalDiy.DEFAULT_SIZE / 200;
        if (!scrollToPaper && (center - radius < first || center + radius > last)) y = ((first + last) / 2 - board.top) * 100 / board.width;
        if (!scrollToPaper) {
          const point = journalDiy.position({ stickerId, size: journalDiy.DEFAULT_SIZE, rotation: 0 }, x, y, (board.bottom - board.top) / board.width * 100);
          y = point.y;
        }
      }
      const key = store.newId();
      this.applyJournalDraft({
        journal: journalDiy.toView({ ...journal, layers: journal.layers.concat({ key, stickerId, x, y }) }),
        journalSelection: key,
        journalScrollTarget: scrollToPaper ? 'journal-sheet' : '',
        activePanel: '',
      });
    };
    const card = typeof this.selectComponent === 'function' ? this.selectComponent('#journal-card') : null;
    if (!card) return place();
    this.createSelectorQuery().select('#journal-scroll').boundingClientRect((viewport) => {
      card.measureJournalBoard((board) => place(viewport, board));
    }).exec();
  },

  selectJournalSticker: function (e) {
    const key = e.detail.key;
    if (this.data.journalSelection !== key) this.setData({ journalSelection: key });
  },

  moveJournalSticker: function (e) {
    const { key, x, y } = e.detail;
    const journal = this.data.journal;
    const layers = journal.layers.map((item) => item.key === key ? { ...item, x, y } : item);
    this.applyJournalDraft({ journal: journalDiy.toView({ ...journal, layers }) });
  },

  changeJournalSticker: function (e) {
    const action = e.currentTarget.dataset.action;
    const { journal, journalSelection } = this.data;
    const layer = journal.layers.find((item) => item.key === journalSelection);
    if (!layer) return;
    const next = { ...layer };
    if (action === 'grow') next.size += 4;
    if (action === 'shrink') next.size -= 4;
    if (action === 'rotate') next.rotation += 15;
    if (action === 'size') next.size = Number(e.detail.value);
    if (action === 'under-text') next.underText = !layer.underText;
    const layers = action === 'remove'
      ? journal.layers.filter((item) => item.key !== layer.key)
      : journal.layers.map((item) => item.key === layer.key ? next : item);
    this.applyJournalDraft({
      journal: journalDiy.toView({ ...journal, layers }),
      journalSelection: action === 'remove' ? '' : journalSelection,
    });
  },

  pickTemplate: function (e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const tid = stationery.resolveTemplateId(id);
    const tpl = stationery.getTemplate(tid);
    const patch = { templateId: tid };
    if (tid === journalDiy.TEMPLATE_ID || this.data.templateId === journalDiy.TEMPLATE_ID) {
      patch.activePanel = '';
      patch.journalSpacePreview = null;
      patch.keyboardHeight = 0;
      this.dismissJournalKeyboard();
      if (tid === journalDiy.TEMPLATE_ID) patch.journalStep = 'layout';
    }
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
    const count = photos.MAX_PHOTOS - this.data.formPhotos.length;
    if (this.data.photoUploading || this.data.photoDrag || count <= 0) return;
    this.setData({ photoUploading: true });
    let uploading = false;
    try {
      const res = await wx.chooseMedia({
        count: count,
        mediaType: ['image'],
        sizeType: ['compressed'],
      });
      const files = (res.tempFiles || []).slice(0, count);
      if (!files.length) return;

      uploading = true;
      wx.showLoading({ title: '上传中', mask: true });
      const added = [];
      let failure;
      for (const file of files) {
        try {
          const m = /\.([a-zA-Z0-9]+)$/.exec(String(file.tempFilePath || ''));
          const ext = m ? '.' + m[1].toLowerCase() : '.jpg';
          const cloudPath = 'timeline/' + Date.now() + '-' + store.newId() + ext;
          const url = await images.save(file.tempFilePath, cloudPath);
          added.push({ url: url, preview: url.indexOf('cloud://') === 0 ? file.tempFilePath : url, x: 50, y: 50 });
        } catch (error) {
          failure = error;
        }
      }
      wx.hideLoading();
      uploading = false;
      if (added.length) this.setData({ formPhotos: this.data.formPhotos.concat(added) });
      if (failure) this.toast(added.length ? (files.length - added.length) + ' 张图片上传失败' : images.errorTitle(failure));
    } catch (error) {
      if (error && error.errMsg && error.errMsg.indexOf('cancel') >= 0) return;
      console.error('[letter] 上传失败', error);
      this.toast(images.errorTitle(error));
    } finally {
      if (uploading) wx.hideLoading();
      this.setData({ photoUploading: false });
    }
  },

  selectPhoto: function (e) {
    const url = e.currentTarget.dataset.url;
    const index = this.data.formPhotos.findIndex((photo) => photo.url === url);
    if (index >= 0) this.setData({ photoIndex: index });
  },

  startPhotoDrag: function (e) {
    this.cancelPhotoDrag();
    const touch = e.touches[0];
    const from = Number(e.currentTarget.dataset.index);
    if (this.data.photoUploading || this.data.formPhotos.length < 2 || !this.data.formPhotos[from] || e.touches.length !== 1) return;
    const drag = { from: from, to: from, startX: touch.clientX, startY: touch.clientY, active: false };
    this._photoDrag = drag;
    this.createSelectorQuery().selectAll('.record-photo--sortable').boundingClientRect((rects) => {
      if (this._photoDrag === drag && rects && rects.length === this.data.formPhotos.length) drag.rects = rects;
    }).exec();
  },

  dragPhoto: function (e) {
    const drag = this._photoDrag;
    if (!drag || !drag.rects || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - drag.startX;
    const dy = e.touches[0].clientY - drag.startY;
    if (!drag.active && Math.hypot(dx, dy) < 8) return;
    drag.active = true;

    const origin = drag.rects[drag.from];
    const x = origin.left + origin.width / 2 + dx;
    const y = origin.top + origin.height / 2 + dy;
    let nearest = Infinity;
    drag.rects.forEach((rect, index) => {
      const distance = Math.hypot(x - rect.left - rect.width / 2, y - rect.top - rect.height / 2);
      if (distance < nearest) {
        nearest = distance;
        drag.to = index;
      }
    });
    this.setData({ photoDrag: { from: drag.from, to: drag.to, style: 'transform:translate(' + dx + 'px,' + dy + 'px);' } });
  },

  finishPhotoDrag: function () {
    const drag = this._photoDrag;
    this._photoDrag = null;
    if (!drag || !drag.active) return;
    const formPhotos = this.data.formPhotos.slice();
    const [photo] = formPhotos.splice(drag.from, 1);
    formPhotos.splice(drag.to, 0, photo);
    this.setData({ formPhotos: formPhotos, photoIndex: drag.to, photoDrag: null });
  },

  cancelPhotoDrag: function () {
    this._photoDrag = null;
    if (this.data.photoDrag) this.setData({ photoDrag: null });
  },

  removeSelectedPhoto: function () {
    this.removePhotoAt(this.data.photoIndex);
  },

  removePhotoAt: function (index) {
    if (this.data.photoUploading || this.data.photoDrag || !this.data.formPhotos[index]) return;
    const formPhotos = this.data.formPhotos.slice();
    formPhotos.splice(index, 1);
    const nextIndex = this.data.photoIndex > index ? this.data.photoIndex - 1 : this.data.photoIndex;
    this.setData({ formPhotos: formPhotos, photoIndex: Math.max(0, Math.min(nextIndex, formPhotos.length - 1)) });
  },

  adjustCover: function (e) {
    const [first, ...rest] = this.data.formPhotos;
    const { src, x, y } = e.detail;
    if (!first || first.preview !== src) return;
    this.setData({ formPhotos: [{ ...first, x: photos.focus(x), y: photos.focus(y) }, ...rest] });
  },

  previewPhoto: function (e) {
    const urls = this.data.mode === 'view'
      ? (this.data.viewItem ? this.data.viewItem.photos.map((photo) => photo.url) : [])
      : this.data.formPhotos.map((photo) => photo.preview);
    const data = e && e.currentTarget && e.currentTarget.dataset;
    const url = (e && e.detail && e.detail.url) || (data && data.url);
    if (urls.length) wx.previewImage({ urls: urls, current: urls.indexOf(url) >= 0 ? url : urls[0] });
  },

  // ---------------- 保存与删除 ----------------

  async submit() {
    if (this.data.photoUploading) return this.toast('图片处理中');
    const text = String(this.data.formText || '').trim();
    const title = String(this.data.formTitle || '').trim();
    const journal = this.data.templateId === journalDiy.TEMPLATE_ID ? journalDiy.normalize(this.data.journal) : null;
    if (!text && !(journal && (title || journal.layers.length || this.data.formPhotos.length))) {
      return this.toast(journal ? '请添加手账内容' : '请输入记录内容');
    }
    if (!time.parseDate(this.data.formDate)) return this.toast('请选择有效日期');

    const mood = stationery.MOODS.filter((m) => m.key === this.data.formMood)[0];
    const recordPhotos = this.data.formPhotos.map(({ url, x, y }) => ({ url, x, y }));
    const sticker = journal ? journal.layers[0] : this.data.formSticker;
    const payload = {
      who: 'momo',
      pinnedAt: this.data.formPinned ? this.data.formPinnedAt || Date.now() : 0,
      title: title,
      text: text,
      mood: mood ? mood.text : '',
      date: this.data.formDate,
      photoUrl: recordPhotos.length ? recordPhotos[0].url : '',
      photos: recordPhotos,
      stickerId: sticker ? (journal ? sticker.stickerId : sticker.id) : '',
      stickerSide: sticker && !journal ? this.data.formStickerSide : 'right',
      visibility: this.data.formVisibility,
      visibleAt: this.data.formVisibility === 'both' ? Number(this.data.formVisibleAt) || 0 : 0,
      templateId: this.data.templateId,
      fontId: this.data.fontId,
      align: this.data.align,
    };
    if (journal || (this.data.viewItem && this.data.viewItem.journal)) payload.journal = journal;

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
    if (this.data.photoUploading) return this.toast('图片处理中');
    const isView = this.data.mode === 'view' && this.data.viewItem;
    const item = isView ? this.data.viewItem : {
      title: this.data.formTitle,
      text: this.data.formText,
      date: this.data.formDate,
      mood: this.data.formMoodText,
    };
    const opts = {
      templateId: this.data.templateId,
      fontId: this.data.fontId,
      align: this.data.align,
      title: item.title || '',
      text: item.text || '',
      photoUrls: isView ? photos.fromRecord(item).map((photo) => photo.url) : this.data.formPhotos.map((photo) => photo.preview || photo.url),
      date: item.date || this.data.today,
      startDate: this.data.startDate,
      whoName: this.data.whoName,
      moodText: this.data.formMoodText || item.moodText || item.mood || '',
      journal: this.data.journal,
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
      const errors = {
        POSTER_PHOTO_LOAD_FAILED: '有照片加载失败，请重试',
        POSTER_STICKER_LOAD_FAILED: '有贴纸加载失败，请重试',
      };
      this.toast(errors[error && error.code] || '图片生成失败');
    } finally {
      this.setData({ exporting: false });
    }
  },

  goBack: function () {
    if (typeof wx.navigateBack === 'function') wx.navigateBack();
  },

  /** 概念版页头的返回：没有上一页时回到首页标签 */
  onConceptBack: function () {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    if (pages && pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.reLaunch({ url: '/pages/main/main' });
  },

  noop: function () {},

  toast(text) {
    wx.showToast({ title: text, icon: 'none' });
  },
});
