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
const voice = require('../../utils/timeline-voice.js');
const fonts = require('../../utils/fonts.js');
const posterCanvas = require('../../utils/poster-canvas.js');
const motion = require('../../utils/motion.js');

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

function presetColor(templateId) {
  return templateId === journalDiy.TEMPLATE_ID ? '' : stationery.getTemplate(templateId).deskBg;
}

function buildWritingTheme(state) {
  const tid = stationery.resolveTemplateId(state.templateId);
  const tpl = stationery.getTemplate(tid);
  const fid = fonts.resolveFontId(state.fontId, tid);
  const paper = tid === journalDiy.TEMPLATE_ID && state.journal && state.journal.paper
    ? state.journal.paper
    : null;
  return {
    writingPaperBg: paper ? paper.color : tpl.paperBg,
    writingPaperSrc: paper ? paper.src : '',
    writingInkColor: tpl.inkColor,
    writingAccentColor: tpl.accentColor,
    writingMutedColor: tpl.mutedColor,
    writingRuled: tpl.ruled || 'none',
    writingFontCss: fonts.getFontFamilyCss(fid),
  };
}

function buildDualNotes(state, tid) {
  if (!state || !state.isFootprint) return null;
  const resolvedTid = stationery.resolveTemplateId(tid || state.templateId);
  const myFontId = fonts.resolveFontId(state.fontId, resolvedTid);
  const taFontId = fonts.resolveFontId(state.taFontId, resolvedTid);
  return [
    { name: state.myName || '我', text: state.formText || '', fontId: myFontId, whoClass: 'momo' },
    { name: state.taName || 'Ta', text: state.taText || '', fontId: taFontId, whoClass: 'ta' },
  ];
}

function buildFootprintShared(data) {
  const mood = stationery.MOODS.filter(function (m) {
    return m.key === data.formMood;
  })[0];
  const recordPhotos = (data.formPhotos || []).map(function (photo) {
    return { url: photo.url, x: photo.x, y: photo.y };
  });
  const formVoice = data.formVoice && data.formVoice.url ? data.formVoice : null;
  const journal = journalDiy.normalize(data.journal);
  const sticker = journal.layers[0];
  return {
    place: String(data.formPlace || '').trim(),
    date: String(data.formDate || ''),
    photos: recordPhotos,
    voiceUrl: formVoice ? formVoice.url : '',
    voiceDuration: formVoice ? voice.sanitizeDuration(formVoice.duration) : 0,
    voiceName: formVoice ? voice.sanitizeName(formVoice.name) : '',
    mood: mood ? mood.text : '',
    pinnedAt: data.formPinned ? (data.formPinnedAt || Date.now()) : 0,
    templateId: stationery.resolveTemplateId(data.templateId),
    align: stationery.resolveAlign(data.align),
    stickerId: sticker ? sticker.stickerId : '',
    stickerSide: sticker && sticker.x < 50 ? 'left' : 'right',
    journal: journal,
  };
}

function footprintSharedKey(details, formPinned) {
  return JSON.stringify({
    place: details.place,
    date: details.date,
    photos: details.photos,
    voiceUrl: details.voiceUrl || '',
    voiceDuration: details.voiceDuration || 0,
    voiceName: details.voiceName || '',
    mood: details.mood,
    pinned: Boolean(formPinned),
    templateId: details.templateId,
    align: details.align,
    stickerId: details.stickerId,
    stickerSide: details.stickerSide,
    journal: details.journal,
  });
}

function footprintNoteKey(text, fontId) {
  return JSON.stringify({
    text: String(text || '').trim(),
    fontId: String(fontId || ''),
  });
}

Page({
  data: {
    loading: true,
    notFound: false,
    mode: 'view', // view | edit
    previewing: false,
    editId: '',
    isMine: true,
    isFootprint: false,
    canDelete: true,
    footprintRevision: 0,
    formPlace: '',
    myName: '我',
    taName: 'Ta',
    myInitial: '我',
    taInitial: 'T',
    momoAvatar: '',
    taAvatar: '',
    taText: '',
    taFontId: '',
    taFontCss: fonts.getFontFamilyCss(stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID).defaultFont),
    dualNotes: null,

    templates: [
      stationery.getTemplate(journalDiy.TEMPLATE_ID),
      ...stationery.TEMPLATES,
    ],
    journalPapers: journalDiy.PAPERS,
    journalSpacePapers: journalDiy.SPACE_PAPERS,
    journalSpaceMax: journalDiy.MAX_SPACE_SIZE,
    journalSideMax: journalDiy.MAX_SIDE_SIZE,
    journalSliderColor: theme.getTheme('oat').primary,
    journalRegions: journalDiy.REGIONS,
    journalRegion: 'head',
    paperTab: 'template', // template | space
    tplScrollTarget: '',
    journal: journalDiy.toView(),
    journalSpacePreview: null,
    journalSelection: '',
    journalStep: 'layout',
    writingFocus: false,
    writingPaperBg: stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID).paperBg,
    writingPaperSrc: '',
    writingInkColor: stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID).inkColor,
    writingAccentColor: stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID).accentColor,
    writingMutedColor: stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID).mutedColor,
    writingRuled: stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID).ruled,
    writingFontCss: fonts.getFontFamilyCss(stationery.getTemplate(stationery.DEFAULT_TEMPLATE_ID).defaultFont),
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
    fontCssMap: {},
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
    photoUploading: false,
    formVoice: null,
    voiceUploading: false,
    voiceRecordState: 'idle',
    voiceElapsedText: '00:00',
    voiceMaxText: voice.formatDuration(voice.MAX_DURATION_SEC),
    voiceRecordPercent: 0,
    saving: false,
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

    activePanel: '', // '' | 'template' | 'font' | 'sticker' | 'photos' | 'options'
    activePanelMounted: false,
    activePanelVisible: false,
    panelType: '',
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
    this._unloaded = false;
    this._uploadedVoices = [];
    this._savedVoiceUrl = '';
    this.setData({ today: today });
    this._openedAsEdit = q.mode === 'compose' || q.mode === 'edit';
    this.initPage(q);
  },

  onHide: function () {
    voice.stopPlayback();
  },

  onUnload: function () {
    this._unloaded = true;
    motion.clearTimers(this);
    this.clearVoiceTimer();
    this.hideVoiceLoading();
    voice.stopPlayback();
    if (this.data.voiceRecordState !== 'idle' && this._recorder) {
      this._recordDiscarded = true;
      try { this._recorder.stop(); } catch (_) {}
    }
    if (!this.data.saving) {
      this.cleanupUnusedVoices(this._savedVoiceUrl);
    }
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
        const isFootprint = q.kind === 'footprint';
        const avatarUrls = await store.getMediaUrls(
          isFootprint
            ? [profile && profile.momoAvatar, profile && profile.taAvatar].filter(Boolean)
            : [profile && profile.momoAvatar].filter(Boolean)
        );
        const rawAvatar = (profile && profile.momoAvatar) || '';
        const rawTaAvatar = (profile && profile.taAvatar) || '';
        const whoAvatar = images.display(rawAvatar, avatarUrls);
        const taAvatar = images.display(rawTaAvatar, avatarUrls);
        const myName = (profile && profile.momoName) || '我';
        const taName = (profile && profile.taName) || 'Ta';
        const tid = stationery.resolveTemplateId(q.templateId || (conceptLayout ? 'envelope' : undefined));
        const fid = fonts.resolveFontId(q.fontId, tid);
        const initialJournal = journalDiy.toView(null, presetColor(tid));
        this._journalUndo = [];
        this._journalRedo = [];
        this._journalBeforeWriting = {
          journal: journalDiy.normalize(initialJournal),
          templateId: tid,
          formTitle: '',
          formPlace: '',
          formText: '',
        };
        this._footprintRequestId = isFootprint ? store.newId() : '';
        this._initialFootprintSnapshot = null;
        this._savedVoiceUrl = '';
        this._uploadedVoices = [];
        this.applyDeskTheme(tid, true, false, isFootprint);
        this.setData({
          loading: false,
          mode: 'edit',
          previewing: false,
          editId: '',
          isMine: true,
          isFootprint: isFootprint,
          canDelete: !isFootprint,
          footprintRevision: 0,
          formPlace: '',
          myName: myName,
          taName: taName,
          myInitial: myName.slice(0, 1),
          taInitial: taName.slice(0, 1),
          momoAvatar: whoAvatar,
          taAvatar: taAvatar,
          taText: '',
          taFontId: fid,
          taFontCss: fonts.getFontFamilyCss(fid),
          dualNotes: isFootprint ? [] : null,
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
          formVoice: null,
          voiceUploading: false,
          voiceRecordState: 'idle',
          voiceElapsedText: '00:00',
          voiceRecordPercent: 0,
          journal: initialJournal,
          journalSelection: '',
          journalStep: 'text',
          writingFocus: false,
          paperTab: 'template',
          journalCanUndo: false,
          journalCanRedo: false,
          ...buildWritingTheme({ templateId: tid, fontId: fid, journal: initialJournal }),
          formVisibility: 'both',
          formPinned: false,
          formPinnedAt: 0,
          formVisibleAt: 0,
          formVisibleAtText: '',
          hasOptionsDot: false,
          whoName: isFootprint ? (myName + ' & ' + taName) : myName,
          whoAvatar: whoAvatar,
          whoClass: 'momo',
          whoInitial: myName.slice(0, 1),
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

      const itemWho = item.who === 'ta' ? 'ta' : 'momo';
      const rawAvatar = profile ? (itemWho === 'ta' ? profile.taAvatar : profile.momoAvatar) || '' : '';
      const mediaIds = (item.kind === 'footprint'
        ? [profile && profile.momoAvatar, profile && profile.taAvatar]
        : [rawAvatar]
      ).concat(photos.fromRecord(item).map(function (p) { return p.url; }))
        .concat(item.voiceUrl ? [item.voiceUrl] : [])
        .filter(Boolean);
      const mediaUrls = await store.getMediaUrls(mediaIds);
      this.fillFromRecord(item, profile, q.mode === 'edit', mediaUrls);
    } catch (error) {
      if (error && error.code === 'NOT_PAIRED') {
        wx.reLaunch({ url: '/pages/pair/pair' });
        return;
      }
      console.error('[letter] 加载失败', error);
      this.setData({ loading: false });
      this.toast('加载失败');
    }
  },

  fillFromRecord(item, profile, wantEdit, mediaUrls) {
    const resolve = function (src) {
      return images.display(src, mediaUrls);
    };
    this._journalUndo = [];
    this._journalRedo = [];
    this._journalBeforeWriting = null;
    const p = profile || {};
    const isFootprint = item.kind === 'footprint';
    const who = item.who === 'ta' ? 'ta' : 'momo';
    const isMine = who !== 'ta';
    const myName = p.momoName || '我';
    const taName = p.taName || 'Ta';
    const momoAvatar = resolve(p.momoAvatar || '');
    const taAvatar = resolve(p.taAvatar || '');
    const whoName = isFootprint ? (myName + ' & ' + taName) : (who === 'ta' ? taName : myName);
    const whoAvatar = resolve(who === 'ta' ? p.taAvatar || '' : p.momoAvatar || '');
    const tid = stationery.resolveTemplateId(item.templateId);
    const fpNotes = item.footprintNotes || { momo: item.text || '', ta: '' };
    const fpFonts = item.footprintFonts || { momo: item.fontId || '', ta: '' };
    const myText = isFootprint ? (fpNotes.momo || '') : (item.text || '');
    const taText = isFootprint ? (fpNotes.ta || '') : '';
    const fid = isFootprint ? fonts.resolveFontId(fpFonts.momo, tid) : fonts.resolveFontId(item.fontId, tid);
    const taFid = isFootprint ? fonts.resolveFontId(fpFonts.ta, tid) : '';
    const align = stationery.resolveAlign(item.align);
    const matchedMood = stationery.MOODS.filter(function (m) {
      return m.text === item.mood || m.key === item.mood;
    })[0];
    const moodKey = matchedMood ? matchedMood.key : '';
    const moodText = matchedMood ? matchedMood.text : item.mood || '';
    const visibility = isFootprint ? 'both' : (item.visibility === 'self' ? 'self' : 'both');
    const pinnedAt = Number(item.pinnedAt) || 0;
    const pinned = Boolean(pinnedAt);
    const visibleAt = isFootprint ? 0 : (Number(item.visibleAt) || 0);
    const visibleAtText = visibleAt > 0 ? time.monthDayText(time.formatDate(new Date(visibleAt))) : '';
    const pending = visibleAt > 0 && Date.now() < visibleAt;
    const canDelete = isFootprint ? item.canDeleteFootprint !== false : isMine;
    const openEdit = Boolean(wantEdit && (isFootprint || isMine));
    const recordPhotos = photos.fromRecord(item);
    const viewPhotos = recordPhotos.map(function (photo) {
      const preview = resolve(photo.url);
      return Object.assign({}, photo, { url: preview, preview });
    });
    const rawVoice = voice.fromRecord(item);
    const recordVoice = rawVoice
      ? { url: rawVoice.url, preview: resolve(rawVoice.url), duration: rawVoice.duration, name: rawVoice.name }
      : null;
    this._savedVoiceUrl = recordVoice ? recordVoice.url : '';
    this._uploadedVoices = [];
    const place = isFootprint ? (item.place || item.title || '') : '';
    const dualNotes = isFootprint
      ? buildDualNotes({ isFootprint: true, myName, taName, formText: myText, taText, fontId: fid, taFontId: taFid }, tid)
      : null;

    const viewItem = Object.assign({}, item, {
      isFootprint: isFootprint,
      place: place,
      whoClass: who,
      whoName: whoName,
      whoAvatar: whoAvatar,
      initial: whoName.slice(0, 1),
      momoAvatar: momoAvatar,
      taAvatar: taAvatar,
      momoInitial: myName.slice(0, 1),
      taInitial: taName.slice(0, 1),
      hasMomoNote: Boolean(myText),
      hasTaNote: Boolean(taText),
      dualNotes: dualNotes,
      dateFormatted: time.fullDateText(item.date) || item.date,
      moodEmoji: matchedMood ? matchedMood.emoji : '',
      moodText: moodText,
      isSelfOnly: visibility === 'self',
      isPending: pending,
      pendingText: pending ? time.formatDate(new Date(visibleAt)) + ' 才可见' : '',
      photos: viewPhotos,
      photoUrl: viewPhotos.length ? viewPhotos[0].url : '',
      voice: recordVoice,
    });

    const filledJournal = this.getRecordJournal(item, tid, openEdit);
    this._footprintRequestId = item.requestId || store.newId();
    this._initialFootprintSnapshot = isFootprint
      ? {
          sharedKey: footprintSharedKey(buildFootprintShared({
            formPlace: place,
            formDate: item.date || this.data.today,
            formPhotos: recordPhotos,
            formVoice: recordVoice,
            formMood: moodKey,
            formPinned: pinned,
            formPinnedAt: pinnedAt,
            templateId: tid,
            align: align,
            journal: filledJournal,
          }), pinned),
          noteKey: footprintNoteKey(myText, fid),
        }
      : null;

    this.applyDeskTheme(tid, openEdit, true, isFootprint);
    this.setData({
      loading: false,
      notFound: false,
      mode: openEdit ? 'edit' : 'view',
      previewing: false,
      activePanel: '',
      activePanelMounted: false,
      activePanelVisible: false,
      panelType: '',
      editId: item._id,
      isMine: isMine,
      isFootprint: isFootprint,
      canDelete: canDelete,
      footprintRevision: Number(item.footprintRevision) || 0,
      formPlace: place,
      myName: myName,
      taName: taName,
      myInitial: myName.slice(0, 1),
      taInitial: taName.slice(0, 1),
      momoAvatar: momoAvatar,
      taAvatar: taAvatar,
      taText: taText,
      taFontId: taFid,
      taFontCss: fonts.getFontFamilyCss(taFid),
      dualNotes: dualNotes,
      templateId: tid,
      fontId: fid,
      fontManual: Boolean(isFootprint ? fpFonts.momo : item.fontId),
      align: align,
      formTitle: isFootprint ? '' : (item.title || ''),
      formText: myText,
      formMood: moodKey,
      formMoodText: moodText,
      formDate: item.date || this.data.today,
      formDateText: formatDateChip(item.date || this.data.today),
      formPhotos: recordPhotos.map((photo) => ({ ...photo, preview: resolve(photo.url) })),
      photoIndex: 0,
      formVoice: recordVoice,
      voiceUploading: false,
      voiceRecordState: 'idle',
      voiceElapsedText: '00:00',
      voiceRecordPercent: 0,
      journal: filledJournal,
      journalSpacePreview: null,
      journalSelection: '',
      journalStep: 'layout',
      writingFocus: false,
      paperTab: 'template',
      ...buildWritingTheme({ templateId: tid, fontId: fid, journal: filledJournal }),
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
    if (isFootprint) this.loadFootprintFonts([fid, taFid]);
    else this.loadSelectedFont(fid);
  },

  getRecordJournal(item, tid, editing) {
    let journal = item.journal;
    if (!journal && editing && stickers.getSticker(item.stickerId)) {
      const x = stickers.resolveSide(item.stickerSide) === 'left' ? 23 : 77;
      journal = journalDiy.normalize();
      journal.layers.push({ key: 'cover-' + item._id, stickerId: item.stickerId, x, y: 38 });
    }
    return journalDiy.toView(journal, presetColor(tid));
  },

  applyDeskTheme(templateId, isEdit, hasId, isFootprint) {
    const fp = isFootprint !== undefined ? Boolean(isFootprint) : Boolean(this.data.isFootprint);
    const tpl = stationery.getTemplate(isEdit ? journalDiy.TEMPLATE_ID : templateId);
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
        animation: { duration: 280, timingFunc: 'easeOut' },
      });
    }
    if (typeof wx.setNavigationBarTitle === 'function') {
      const title = fp
        ? (isEdit ? (hasId ? '编辑足迹' : '记一站') : '足迹')
        : (isEdit ? (hasId ? '编辑记录' : '写信') : '时光信笺');
      wx.setNavigationBarTitle({ title: title });
    }
  },

  async loadFootprintFonts(ids) {
    const list = (ids || []).filter(Boolean);
    if (!list.length) return;
    await fonts.preloadFonts(list);
    this.syncFontStatusMap();
    const tid = this.data.templateId;
    const myFid = fonts.resolveFontId(this.data.fontId, tid);
    const taFid = fonts.resolveFontId(this.data.taFontId, tid);
    this.setData({
      fontLoading: false,
      fontVersion: this.data.fontVersion + 1,
      writingFontCss: fonts.getFontFamilyCss(myFid),
      taFontCss: fonts.getFontFamilyCss(taFid),
    });
  },

  async loadSelectedFont(fontId) {
    const status = fonts.getFontStatus(fontId);
    if (status === 'loaded' || status === 'fallback') {
      this.syncFontStatusMap();
      if (this.data.fontLoading) this.setData({ fontLoading: false });
      return;
    }
    this.setData({ fontLoading: true });
    await fonts.ensureFontLoaded(fontId);
    this.syncFontStatusMap();
    const patch = {
      fontVersion: this.data.fontVersion + 1,
      writingFontCss: fonts.getFontFamilyCss(this.data.fontId),
    };
    if (this.data.fontId === fontId) {
      patch.fontLoading = false;
    }
    this.setData(patch);
  },

  syncFontStatusMap() {
    const map = {};
    const cssMap = {};
    fonts.FONT_LIST.forEach(function (f) {
      map[f.id] = fonts.getFontStatus(f.id);
      cssMap[f.id] = fonts.getFontFamilyCss(f.id);
    });
    this.setData({ fontStatusMap: map, fontCssMap: cssMap });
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
    if (!this.data.isFootprint && !this.data.isMine) return this.toast('只能编辑自己的记录');
    const journal = this.getRecordJournal(this.data.viewItem, this.data.templateId, true);
    this.applyDeskTheme(this.data.templateId, true, Boolean(this.data.editId), this.data.isFootprint);
    this.setData({
      mode: 'edit',
      previewing: false,
      activePanel: '',
      activePanelMounted: false,
      activePanelVisible: false,
      panelType: '',
      journalStep: 'layout',
      writingFocus: false,
      paperTab: 'template',
      journal: journal,
      ...buildWritingTheme({ templateId: this.data.templateId, fontId: this.data.fontId, journal }),
    });
  },

  togglePreview: function () {
    if (this.data.voiceRecordState !== 'idle') {
      this.confirmActiveRecording(() => this.togglePreview());
      return;
    }
    this.dismissJournalKeyboard();
    const nextPreview = !this.data.previewing;
    if (this.data.activePanel) {
      motion.closeSheet(this, 'activePanel', {
        previewing: nextPreview,
        writingFocus: false,
        journalSpacePreview: null,
      }, 280, { panelType: '' });
      return;
    }
    this.setData({
      previewing: nextPreview,
      writingFocus: false,
      journalSpacePreview: null,
    });
  },

  changeJournalStep: function (e) {
    this.setJournalStep(e.currentTarget.dataset.step);
  },

  openJournalWriting: function () {
    this.setJournalStep('text', true);
  },

  onWritingBlur: function () {
    if (this.data.writingFocus) this.setData({ writingFocus: false });
  },

  setJournalStep: function (step, autoFocus, keepPanel) {
    if (this.data.mode !== 'edit' || this.data.previewing ||
        step === this.data.journalStep || (step !== 'text' && step !== 'layout')) return;
    if (step === 'text') this._journalBeforeWriting = this.journalDraft();
    this.dismissJournalKeyboard();
    this.cancelPhotoDrag();
    const patch = {
      journalStep: step,
      writingFocus: step === 'text' ? Boolean(autoFocus) : false,
      journalScrollTarget: '',
      journalSpacePreview: null,
    };
    if (step === 'layout') {
      patch.journalScrollTop = this._journalViewportTop || 0;
      this.applyJournalDraft(patch, this._journalBeforeWriting);
      this._journalBeforeWriting = null;
    } else {
      this.setData(patch);
    }
    if (!keepPanel && this.data.activePanel) {
      motion.closeSheet(this, 'activePanel', null, 280, { panelType: '' });
    }
  },

  onJournalScroll: function (e) {
    if (!this.data.previewing) this._journalViewportTop = e.detail.scrollTop;
  },

  journalDraft: function () {
    const { journal, templateId, formTitle, formPlace, formText } = this.data;
    return { journal: journalDiy.normalize(journal), templateId, formTitle, formPlace, formText };
  },

  applyJournalDraft: function (patch, before) {
    const current = before || this.journalDraft();
    const next = { ...this.journalDraft(), ...patch, journal: journalDiy.normalize(patch.journal || this.data.journal) };
    if (JSON.stringify(current.journal) !== JSON.stringify(next.journal) ||
        current.templateId !== next.templateId || current.formTitle !== next.formTitle ||
        current.formPlace !== next.formPlace || current.formText !== next.formText) {
      const undo = this._journalUndo || (this._journalUndo = []);
      undo.push(current);
      if (undo.length > 40) undo.shift();
      this._journalRedo = [];
      patch.journalCanUndo = true;
      patch.journalCanRedo = false;
    }
    const templateId = next.templateId;
    const viewJournal = journalDiy.toView(next.journal, presetColor(templateId));
    const nextFontId = templateId !== current.templateId && !this.data.fontManual
      ? fonts.resolveFontId('', templateId)
      : this.data.fontId;
    const dualPatch = this.data.isFootprint
      ? { dualNotes: buildDualNotes({ ...this.data, ...patch, fontId: nextFontId }, templateId) }
      : null;
    this.setData({
      ...patch,
      ...dualPatch,
      journal: viewJournal,
      journalSpacePreview: null,
      ...buildWritingTheme({ templateId, fontId: nextFontId, journal: viewJournal }),
    });
    if (templateId !== current.templateId) this.applyTemplateFont(templateId);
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
    const templateChanged = target.templateId !== this.data.templateId;
    const viewJournal = journalDiy.toView(target.journal, presetColor(target.templateId));
    const nextFontId = templateChanged && !this.data.fontManual
      ? fonts.resolveFontId('', target.templateId)
      : this.data.fontId;
    const dualPatch = this.data.isFootprint
      ? { dualNotes: buildDualNotes({ ...this.data, ...target, fontId: nextFontId }, target.templateId) }
      : null;
    this.setData({
      ...target,
      ...dualPatch,
      journal: viewJournal,
      journalSpacePreview: null,
      journalSelection: target.journal.layers.some((layer) => layer.key === journalSelection) ? journalSelection : '',
      journalCanUndo: undo.length > 0,
      journalCanRedo: redo.length > 0,
      ...buildWritingTheme({ templateId: target.templateId, fontId: nextFontId, journal: viewJournal }),
    });
    if (templateChanged) this.applyTemplateFont(target.templateId);
  },

  dismissJournalKeyboard: function () {
    if (this.data.journalStep === 'text' &&
        !this.data.previewing && typeof wx.hideKeyboard === 'function') {
      wx.hideKeyboard({ fail: function () {} });
    }
  },

  // ---------------- 输入与键盘避让 ----------------

  onTitleInput: function (e) {
    const val = e && e.detail ? e.detail.value : '';
    this.setData({ formTitle: val });
  },

  onPlaceInput: function (e) {
    const val = e && e.detail ? e.detail.value : '';
    this.setData({ formPlace: val });
  },

  onTextInput: function (e) {
    const val = e && e.detail ? e.detail.value : '';
    if (this.data.isFootprint) {
      this.setData({
        formText: val,
        dualNotes: buildDualNotes({ ...this.data, formText: val }, this.data.templateId),
      });
      return;
    }
    this.setData({ formText: val });
  },

  // ---------------- 工具栏与抽屉面板 ----------------

  togglePanel: function (e) {
    const panel = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.panel;
    if (!panel) return;
    const current = this.data.activePanel === 'template' ? 'paper' : this.data.activePanel;
    const target = panel === 'template' ? 'paper' : panel;
    const next = current === target ? '' : target;
    if (this.data.voiceRecordState !== 'idle' && next !== 'voice') {
      this.confirmActiveRecording(() => {
        if (!next) {
          motion.closeSheet(this, 'activePanel', { journalSpacePreview: null, writingFocus: false }, 280, { panelType: '' });
          return;
        }
        this.togglePanel({ currentTarget: { dataset: { panel: panel } } });
      });
      return;
    }
    if (next) this.dismissJournalKeyboard();
    if (this.data.activePanel === 'photos' || next === 'photos') this.cancelPhotoDrag();
    if (!next) {
      motion.closeSheet(this, 'activePanel', { journalSpacePreview: null, writingFocus: false }, 280, { panelType: '' });
      return;
    }
    if ((next === 'paper' || next === 'sticker') && this.data.journalStep === 'text') {
      this.setJournalStep('layout', false, true);
    }
    const patch = {
      activePanel: next,
      panelType: next,
      writingFocus: false,
      journalSpacePreview: null,
      ...(next === 'paper' ? { tplScrollTarget: 'tpl-' + this.data.templateId } : {}),
      ...(panel === 'template' ? { paperTab: 'template', tplScrollTarget: 'tpl-' + this.data.templateId } : {}),
    };
    if (this.data.activePanel && this.data.activePanelVisible) {
      this.setData(patch);
      return;
    }
    motion.openSheet(this, 'activePanel', patch);
  },

  closePanel: function () {
    if (this.data.voiceRecordState !== 'idle') {
      this.confirmActiveRecording(() => this.closePanel());
      return;
    }
    this.cancelPhotoDrag();
    if (this.data.activePanel) {
      motion.closeSheet(this, 'activePanel', { journalSpacePreview: null, tplScrollTarget: '' }, 280, { panelType: '' });
    }
  },

  pickPaperTab: function (e) {
    const tab = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab;
    if (tab !== 'template' && tab !== 'space') return;
    const patch = {
      paperTab: tab,
      journalSpacePreview: null,
      tplScrollTarget: tab === 'template' ? 'tpl-' + this.data.templateId : '',
    };
    if (this.data.activePanel === 'template' || this.data.panelType === 'template') {
      patch.activePanel = 'paper';
      patch.panelType = 'paper';
    }
    this.setData(patch);
  },

  pickSticker: function (e) {
    const sticker = stickers.getSticker(e.currentTarget.dataset.id);
    if (sticker) this.addJournalSticker(sticker.id);
  },

  pickStickerGroup: function (e) {
    const index = Number(e.currentTarget.dataset.index);
    if (stickers.GROUPS[index]) this.setData({ stickerGroupIndex: index });
  },

  pickJournalPaper: function (e) {
    const { id, space } = e.currentTarget.dataset;
    if (space) {
      const current = this.data.journal[this.data.journalRegion];
      const side = ['left', 'right'].includes(this.data.journalRegion);
      this.updateJournalSpace({ paperId: id, size: current.size || (side ? journalDiy.DEFAULT_SIDE_SIZE : journalDiy.DEFAULT_SPACE_SIZE) });
      return;
    }
    const before = this.data.journalStep === 'text' ? this._journalBeforeWriting : null;
    this.applyJournalDraft({
      templateId: journalDiy.TEMPLATE_ID,
      journal: journalDiy.toView({ ...this.data.journal, paperId: id }),
      journalStep: 'layout',
      writingFocus: false,
      journalScrollTop: this._journalViewportTop || 0,
    }, before);
    this._journalBeforeWriting = null;
  },

  pickJournalRegion: function (e) {
    const fromCanvas = Boolean(e && e.detail && e.detail.region);
    const region = fromCanvas ? e.detail.region : (e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.region);
    if (!journalDiy.REGIONS.some((item) => item.id === region)) return;
    if (fromCanvas) {
      this.dismissJournalKeyboard();
      const patch = {
        activePanel: 'paper',
        panelType: 'paper',
        paperTab: 'space',
        journalRegion: region,
        writingFocus: false,
        journalSpacePreview: null,
      };
      if (this.data.activePanel && this.data.activePanelVisible) {
        this.setData(patch);
      } else {
        motion.openSheet(this, 'activePanel', patch);
      }
      return;
    }
    this.setData({ journalRegion: region, journalSpacePreview: null });
  },

  previewJournalSpaceSize: function (e) {
    if (e.currentTarget.dataset.region !== this.data.journalRegion) return;
    const journal = journalDiy.withSpace(this.data.journal, this.data.journalRegion, { size: e.detail.value }, presetColor(this.data.templateId));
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
      if (this.data.mode !== 'edit' || this.data.previewing) return;
      const before = this.data.journalStep === 'text' ? this._journalBeforeWriting : null;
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
        journalStep: 'layout',
        writingFocus: false,
        journal: journalDiy.toView({ ...journal, layers: journal.layers.concat({ key, stickerId, x, y }) }),
        journalSelection: key,
        journalScrollTarget: scrollToPaper ? 'journal-sheet' : '',
      }, before);
      this._journalBeforeWriting = null;
      this.closePanel();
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
    const before = this.data.journalStep === 'text' ? this._journalBeforeWriting : null;
    this.applyJournalDraft({
      templateId: stationery.resolveTemplateId(id),
      journalStep: 'layout',
      writingFocus: false,
      tplScrollTarget: '',
      journalScrollTop: this._journalViewportTop || 0,
    }, before);
    this._journalBeforeWriting = null;
  },

  applyTemplateFont: function (templateId) {
    if (!this.data.fontManual) {
      const fontId = fonts.resolveFontId('', templateId);
      const patch = { fontId, writingFontCss: fonts.getFontFamilyCss(fontId) };
      if (this.data.isFootprint) {
        patch.dualNotes = buildDualNotes({ ...this.data, fontId }, templateId);
        patch.taFontCss = fonts.getFontFamilyCss(fonts.resolveFontId(this.data.taFontId, templateId));
      }
      this.setData(patch);
      this.loadSelectedFont(fontId);
    } else if (this.data.isFootprint) {
      this.setData({
        dualNotes: buildDualNotes(this.data, templateId),
        taFontCss: fonts.getFontFamilyCss(fonts.resolveFontId(this.data.taFontId, templateId)),
      });
    }
  },

  pickFont: function (e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const fid = fonts.resolveFontId(id, this.data.templateId);
    const patch = { fontId: fid, fontManual: true, writingFontCss: fonts.getFontFamilyCss(fid) };
    if (this.data.isFootprint) {
      patch.dualNotes = buildDualNotes({ ...this.data, fontId: fid }, this.data.templateId);
    }
    this.setData(patch);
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
          const prefix = this.data.isFootprint ? 'footprint-' : '';
          const cloudPath = 'timeline/' + prefix + Date.now() + '-' + store.newId() + ext;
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
    const urls = (this.data.mode === 'view'
      ? (this.data.viewItem ? this.data.viewItem.photos.map((photo) => photo.url) : [])
      : this.data.formPhotos.map((photo) => photo.preview)).filter(Boolean);
    const data = e && e.currentTarget && e.currentTarget.dataset;
    const url = (e && e.detail && e.detail.url) || (data && data.url);
    if (urls.length) wx.previewImage({ urls: urls, current: urls.indexOf(url) >= 0 ? url : urls[0] });
  },

  // ---------------- 留声：在线录音与本地上传 ----------------

  confirmActiveRecording: function (onDone) {
    if (this.data.voiceRecordState === 'idle') {
      if (typeof onDone === 'function') onDone();
      return;
    }
    const self = this;
    wx.showModal({
      title: '正在录音',
      content: '结束并保留这段录音？',
      confirmText: '完成录音',
      cancelText: '放弃',
      success: function (res) {
        if (res.confirm) self.stopVoiceRecord();
        else self.cancelVoiceRecord();
        if (typeof onDone === 'function') onDone();
      },
    });
  },

  ensureRecordPermission: function () {
    if (typeof wx === 'undefined') return Promise.resolve(true);
    const askAuth = () => {
      if (typeof wx.authorize !== 'function') return Promise.resolve(true);
      return new Promise((resolve) => {
        wx.authorize({
          scope: 'scope.record',
          success: function () { resolve(true); },
          fail: () => {
            if (typeof wx.showModal !== 'function' || typeof wx.openSetting !== 'function') {
              this.toast('需要麦克风权限才能录音');
              resolve(false);
              return;
            }
            wx.showModal({
              title: '需要麦克风权限',
              content: '请在设置中允许使用麦克风',
              confirmText: '去设置',
              success: (m) => {
                if (!m.confirm) return resolve(false);
                wx.openSetting({
                  success: (st) => resolve(Boolean(st && st.authSetting && st.authSetting['scope.record'])),
                  fail: () => resolve(false),
                });
              },
              fail: () => resolve(false),
            });
          },
        });
      });
    };

    if (typeof wx.getSetting !== 'function') return askAuth();
    return new Promise((resolve) => {
      wx.getSetting({
        success: (res) => {
          const auth = res && res.authSetting && res.authSetting['scope.record'];
          if (auth === true) return resolve(true);
          if (auth === false && typeof wx.openSetting === 'function' && typeof wx.showModal === 'function') {
            wx.showModal({
              title: '需要麦克风权限',
              content: '请在设置中允许使用麦克风',
              confirmText: '去设置',
              success: (m) => {
                if (!m.confirm) return resolve(false);
                wx.openSetting({
                  success: (st) => resolve(Boolean(st && st.authSetting && st.authSetting['scope.record'])),
                  fail: () => resolve(false),
                });
              },
              fail: () => resolve(false),
            });
            return;
          }
          askAuth().then(resolve);
        },
        fail: () => askAuth().then(resolve),
      });
    });
  },

  ensureRecorder: function () {
    if (this._recorder) return this._recorder;
    if (typeof wx === 'undefined' || typeof wx.getRecorderManager !== 'function') return null;
    const recorder = wx.getRecorderManager();
    this._recorder = recorder;
    if (this._recorderBound) return recorder;
    this._recorderBound = true;

    recorder.onStart(() => {
      if (this._unloaded) return;
      this._recordStartedAt = Date.now();
      this.startVoiceTimer();
      this.setData({ voiceRecordState: 'recording' });
    });

    recorder.onPause(() => {
      if (this._unloaded) return;
      if (this._recordStartedAt) {
        this._recordAccumMs = (this._recordAccumMs || 0) + Math.max(0, Date.now() - this._recordStartedAt);
        this._recordStartedAt = 0;
      }
      this.clearVoiceTimer();
      this.syncVoiceTimerUi();
      this.setData({ voiceRecordState: 'paused' });
    });

    recorder.onResume(() => {
      if (this._unloaded) return;
      this._recordStartedAt = Date.now();
      this.startVoiceTimer();
      this.setData({ voiceRecordState: 'recording' });
    });

    recorder.onStop((res) => {
      if (this._unloaded) return;
      this.clearVoiceTimer();
      const discarded = Boolean(this._recordDiscarded);
      this._recordDiscarded = false;
      this._recordStartedAt = 0;
      const elapsedMs = Math.max(Number(res && res.duration) || 0, this._recordAccumMs || 0);
      this._recordAccumMs = 0;
      this.setData({
        voiceRecordState: 'idle',
        voiceElapsedText: '00:00',
        voiceRecordPercent: 0,
      });
      if (discarded) return;
      if (!res || !res.tempFilePath || elapsedMs < 1000) {
        this.toast('录音时间太短');
        return;
      }
      const durationSec = Math.max(1, Math.min(voice.MAX_DURATION_SEC, Math.round(elapsedMs / 1000)));
      this.uploadVoiceFile(res.tempFilePath, durationSec, '', 'mp3');
    });

    if (typeof recorder.onInterruptionBegin === 'function') {
      recorder.onInterruptionBegin(() => {
        if (!this._unloaded && this.data.voiceRecordState === 'recording') {
          if (this._recordStartedAt) {
            this._recordAccumMs = (this._recordAccumMs || 0) + Math.max(0, Date.now() - this._recordStartedAt);
            this._recordStartedAt = 0;
          }
          this.clearVoiceTimer();
          this.syncVoiceTimerUi();
          this.setData({ voiceRecordState: 'paused' });
        }
      });
    }

    recorder.onError(() => {
      if (this._unloaded) return;
      const discarded = Boolean(this._recordDiscarded);
      this._recordDiscarded = false;
      this._recordStartedAt = 0;
      this._recordAccumMs = 0;
      this.clearVoiceTimer();
      this.setData({
        voiceRecordState: 'idle',
        voiceElapsedText: '00:00',
        voiceRecordPercent: 0,
      });
      if (!discarded) this.toast('录音失败，请重试');
    });

    return recorder;
  },

  startVoiceTimer: function () {
    this.clearVoiceTimer();
    this.syncVoiceTimerUi();
    this._recordTimer = setInterval(() => this.syncVoiceTimerUi(), 250);
  },

  clearVoiceTimer: function () {
    if (this._recordTimer) {
      clearInterval(this._recordTimer);
      this._recordTimer = null;
    }
  },

  syncVoiceTimerUi: function () {
    const runningMs = this._recordStartedAt ? Math.max(0, Date.now() - this._recordStartedAt) : 0;
    const totalMs = (this._recordAccumMs || 0) + runningMs;
    const sec = Math.min(voice.MAX_DURATION_SEC, Math.floor(totalMs / 1000));
    const percent = Math.min(100, Math.round((totalMs / (voice.MAX_DURATION_SEC * 1000)) * 100));
    if (this.data.voiceElapsedText !== voice.formatDuration(sec) || this.data.voiceRecordPercent !== percent) {
      this.setData({
        voiceElapsedText: voice.formatDuration(sec),
        voiceRecordPercent: percent,
      });
    }
  },

  startVoiceRecord: async function () {
    if (this.data.voiceUploading || this.data.voiceRecordState !== 'idle') return;
    voice.stopPlayback();
    const granted = await this.ensureRecordPermission();
    if (!granted) return;
    const recorder = this.ensureRecorder();
    if (!recorder) {
      this.toast('当前版本暂不支持录音');
      return;
    }
    this._recordAccumMs = 0;
    this._recordStartedAt = Date.now();
    this._recordDiscarded = false;
    this.setData({
      voiceRecordState: 'recording',
      voiceElapsedText: '00:00',
      voiceRecordPercent: 0,
    });
    this.startVoiceTimer();
    recorder.start({
      duration: voice.MAX_DURATION_SEC * 1000,
      sampleRate: 44100,
      numberOfChannels: 1,
      encodeBitRate: 96000,
      format: 'mp3',
    });
  },

  togglePauseVoiceRecord: function () {
    const recorder = this._recorder;
    if (!recorder) return;
    if (this.data.voiceRecordState === 'recording') {
      if (this._recordStartedAt) {
        this._recordAccumMs = (this._recordAccumMs || 0) + Math.max(0, Date.now() - this._recordStartedAt);
        this._recordStartedAt = 0;
      }
      this.clearVoiceTimer();
      this.syncVoiceTimerUi();
      this.setData({ voiceRecordState: 'paused' });
      recorder.pause();
    } else if (this.data.voiceRecordState === 'paused') {
      this._recordStartedAt = Date.now();
      this.startVoiceTimer();
      this.setData({ voiceRecordState: 'recording' });
      recorder.resume();
    }
  },

  stopVoiceRecord: function () {
    if (this.data.voiceRecordState === 'idle') return;
    const recorder = this._recorder;
    this._recordDiscarded = false;
    if (recorder && typeof recorder.stop === 'function') {
      recorder.stop();
    } else {
      this.clearVoiceTimer();
      this.setData({ voiceRecordState: 'idle', voiceElapsedText: '00:00', voiceRecordPercent: 0 });
    }
  },

  cancelVoiceRecord: function () {
    if (this.data.voiceRecordState === 'idle') return;
    const recorder = this._recorder;
    this._recordDiscarded = true;
    this._recordStartedAt = 0;
    this._recordAccumMs = 0;
    this.clearVoiceTimer();
    this.setData({
      voiceRecordState: 'idle',
      voiceElapsedText: '00:00',
      voiceRecordPercent: 0,
    });
    if (recorder && typeof recorder.stop === 'function') {
      recorder.stop();
    }
  },

  chooseLocalVoice: async function () {
    if (this._unloaded || this.data.voiceUploading || this.data.voiceRecordState !== 'idle') return;
    if (typeof wx === 'undefined' || typeof wx.chooseMessageFile !== 'function') {
      this.toast('当前版本暂不支持选择本地音频');
      return;
    }
    voice.stopPlayback();
    this.setData({ voiceUploading: true });
    try {
      const res = await wx.chooseMessageFile({
        count: 1,
        type: 'file',
        extension: voice.ALLOWED_EXTS,
      });
      const file = res && res.tempFiles && res.tempFiles[0];
      if (!file || this._unloaded) return;
      const check = voice.validateLocalAudio(file);
      if (!check.ok) {
        this.toast(check.error);
        return;
      }
      const duration = await voice.probeDuration(file.path);
      await this.uploadVoiceFile(file.path, duration, check.name, check.ext);
    } catch (error) {
      if (this._unloaded || (error && /cancel/i.test(error.errMsg || ''))) return;
      console.error('[letter] 选择本地音频失败', error);
      this.toast('音频选择失败');
    } finally {
      if (!this._unloaded && this.data.voiceUploading) this.setData({ voiceUploading: false });
    }
  },

  hideVoiceLoading: function () {
    if (!this._voiceLoading) return;
    this._voiceLoading = false;
    wx.hideLoading();
  },

  uploadVoiceFile: async function (tempPath, durationSec, name, ext) {
    if (!tempPath || this._unloaded) return;
    if (!this.data.voiceUploading) this.setData({ voiceUploading: true });
    try {
      wx.showLoading({ title: '上传中', mask: true });
      this._voiceLoading = true;
      const cloudPath = voice.buildCloudPath(this.data.isFootprint, ext);
      const url = await images.save(tempPath, cloudPath);
      if (this._unloaded) {
        await images.remove(url).catch(console.warn);
        return;
      }
      if (!Array.isArray(this._uploadedVoices)) this._uploadedVoices = [];
      this._uploadedVoices.push(url);
      this.setData({
        formVoice: {
          url: url,
          preview: url.indexOf('cloud://') === 0 ? tempPath : url,
          duration: voice.sanitizeDuration(durationSec),
          name: voice.sanitizeName(name),
        },
      });
    } catch (error) {
      if (this._unloaded) return;
      console.error('[letter] 音频上传失败', error);
      this.toast(voice.errorTitle(error));
    } finally {
      this.hideVoiceLoading();
      if (!this._unloaded) this.setData({ voiceUploading: false });
    }
  },

  removeVoice: function () {
    if (this.data.voiceUploading || this.data.voiceRecordState !== 'idle') return;
    voice.stopPlayback();
    this.setData({ formVoice: null });
  },

  cleanupUnusedVoices: function (finalVoiceUrl) {
    const keeper = finalVoiceUrl || '';
    const stale = new Set();
    if (this._savedVoiceUrl && this._savedVoiceUrl !== keeper) {
      stale.add(this._savedVoiceUrl);
    }
    if (Array.isArray(this._uploadedVoices)) {
      this._uploadedVoices.forEach(function (url) {
        if (url && url !== keeper) stale.add(url);
      });
    }
    this._savedVoiceUrl = keeper;
    this._uploadedVoices = [];
    if (stale.size) {
      Promise.all(Array.from(stale).map(function (url) {
        return images.remove(url).catch(console.warn);
      }));
    }
  },

  cleanupVoiceAfterFailedSave: function (error) {
    // 云端写入结果不确定时，保留文件以免删掉已入库记录引用的音频。
    if (error && (error.code === 'CLOUD_TRANSPORT' || error.code === 'SPACE_CHANGED')) return;
    this.cleanupUnusedVoices(this._savedVoiceUrl);
  },

  // ---------------- 保存与删除 ----------------

  async submit() {
    if (this.data.saving) return;
    if (this.data.voiceRecordState !== 'idle') return this.toast('请先完成录音');
    if (this.data.photoUploading) return this.toast('图片处理中');
    if (this.data.voiceUploading) return this.toast('音频处理中');
    if (this.data.isFootprint) return this.submitFootprint();
    const text = String(this.data.formText || '').trim();
    const title = String(this.data.formTitle || '').trim();
    const journal = journalDiy.normalize(this.data.journal);
    const formVoice = this.data.formVoice && this.data.formVoice.url ? this.data.formVoice : null;
    if (!text && !title && !journal.layers.length && !this.data.formPhotos.length && !formVoice) {
      return this.toast('请添加手账内容');
    }
    if (!time.parseDate(this.data.formDate)) return this.toast('请选择有效日期');

    const mood = stationery.MOODS.filter((m) => m.key === this.data.formMood)[0];
    const recordPhotos = this.data.formPhotos.map(({ url, x, y }) => ({ url, x, y }));
    const sticker = journal.layers[0];
    const payload = {
      who: 'momo',
      pinnedAt: this.data.formPinned ? this.data.formPinnedAt || Date.now() : 0,
      title: title,
      text: text,
      mood: mood ? mood.text : '',
      date: this.data.formDate,
      photoUrl: recordPhotos.length ? recordPhotos[0].url : '',
      photos: recordPhotos,
      voiceUrl: formVoice ? formVoice.url : '',
      voiceDuration: formVoice ? voice.sanitizeDuration(formVoice.duration) : 0,
      voiceName: formVoice ? voice.sanitizeName(formVoice.name) : '',
      stickerId: sticker ? sticker.stickerId : '',
      stickerSide: sticker && sticker.x < 50 ? 'left' : 'right',
      visibility: this.data.formVisibility,
      visibleAt: this.data.formVisibility === 'both' ? Number(this.data.formVisibleAt) || 0 : 0,
      templateId: this.data.templateId,
      fontId: this.data.fontId,
      align: this.data.align,
      journal: journal,
    };

    this.setData({ saving: true });
    wx.showLoading({ title: '保存中', mask: true });
    let loadingShown = true;
    try {
      let saved;
      if (this.data.editId) {
        saved = await store.updateItem('timeline', this.data.editId, payload);
      } else {
        saved = await store.addItem('timeline', payload);
      }
      this.cleanupUnusedVoices(payload.voiceUrl);
      wx.hideLoading();
      loadingShown = false;
      if (this._unloaded) return;
      this.toast('已保存');
      if (this._openedAsEdit) {
        if (typeof wx.navigateBack === 'function') wx.navigateBack();
      } else {
        try {
          const profile = await store.loadProfile();
          const record = saved || Object.assign({ _id: this.data.editId }, payload);
          const mediaIds = [profile && profile.momoAvatar]
            .concat(photos.fromRecord(record).map(function (p) { return p.url; }))
            .concat(record.voiceUrl ? [record.voiceUrl] : [])
            .filter(Boolean);
          const mediaUrls = await store.getMediaUrls(mediaIds);
          if (!this._unloaded) this.fillFromRecord(record, profile, false, mediaUrls);
        } catch (reloadErr) {
          console.warn('[letter] 保存后刷新展示失败', reloadErr);
        }
      }
    } catch (error) {
      if (loadingShown) wx.hideLoading();
      console.error('[letter] 保存失败', error);
      if (this._unloaded) {
        this.cleanupVoiceAfterFailedSave(error);
        return;
      }
      this.toast('保存失败');
    } finally {
      if (!this._unloaded) this.setData({ saving: false });
    }
  },

  async submitFootprint() {
    if (this.data.saving) return;
    if (this.data.voiceRecordState !== 'idle') return this.toast('请先完成录音');
    if (this.data.photoUploading) return this.toast('图片处理中');
    if (this.data.voiceUploading) return this.toast('音频处理中');
    const shared = buildFootprintShared(this.data);
    if (!shared.place) return this.toast('请输入地点');
    if (shared.place.length > 28) return this.toast('地点最多 28 个字');
    if (!time.parseDate(shared.date)) return this.toast('请选择有效日期');

    const myText = String(this.data.formText || '').trim().slice(0, 5000);
    const fid = fonts.resolveFontId(this.data.fontId, this.data.templateId);
    const requestId = this._footprintRequestId || (this._footprintRequestId = store.newId());

    this.setData({ saving: true });
    wx.showLoading({ title: '保存中', mask: true });
    let loadingShown = true;
    try {
      let savedId = this.data.editId;
      let createdItem = null;
      if (!savedId) {
        const created = await store.mutateFootprint('create', '', Object.assign({}, shared, {
          requestId: requestId,
          text: myText,
          fontId: fid,
        }));
        createdItem = created && created.item;
        savedId = (createdItem && createdItem._id) || '';
      } else {
        const prev = this._initialFootprintSnapshot || { sharedKey: '', noteKey: '' };
        const nextSharedKey = footprintSharedKey(shared, this.data.formPinned);
        const nextNoteKey = footprintNoteKey(myText, fid);
        const sharedChanged = nextSharedKey !== prev.sharedKey;
        const noteChanged = nextNoteKey !== prev.noteKey;
        if (sharedChanged) {
          const payload = Object.assign({}, shared, {
            revision: this.data.footprintRevision,
          });
          if (noteChanged) {
            payload.includeNote = true;
            payload.text = myText;
            payload.fontId = fid;
          }
          const result = await store.mutateFootprint('details', savedId, payload);
          const retired = Array.isArray(result && result.retiredPhotos) ? result.retiredPhotos : [];
          if (retired.length) {
            await Promise.all(retired.map(function (url) {
              return images.remove(url).catch(console.warn);
            }));
          }
        } else if (noteChanged) {
          await store.mutateFootprint('note', savedId, { text: myText, fontId: fid });
        }
      }

      this.cleanupUnusedVoices(shared.voiceUrl);
      wx.hideLoading();
      loadingShown = false;
      if (this._unloaded) return;
      this.toast('已保存');
      if (this._openedAsEdit) {
        if (typeof wx.navigateBack === 'function') wx.navigateBack();
        return;
      }

      try {
        const [profile, latest] = await Promise.all([
          store.loadProfile(),
          savedId ? store.loadTimelineRecord(savedId) : null,
        ]);
        const record = latest || createdItem;
        if (!record) return;
        const mediaIds = [profile && profile.momoAvatar, profile && profile.taAvatar]
          .concat(photos.fromRecord(record).map(function (p) { return p.url; }))
          .concat(record.voiceUrl ? [record.voiceUrl] : [])
          .filter(Boolean);
        const mediaUrls = mediaIds.length ? await store.getMediaUrls(mediaIds) : new Map();
        if (!this._unloaded) this.fillFromRecord(record, profile, false, mediaUrls);
      } catch (reloadErr) {
        console.warn('[letter] 足迹保存后刷新展示失败', reloadErr);
      }
    } catch (error) {
      if (loadingShown) wx.hideLoading();
      console.error('[letter] 足迹保存失败', error);
      if (this._unloaded) {
        this.cleanupVoiceAfterFailedSave(error);
        return;
      }
      if (error && error.code === 'FOOTPRINT_CONFLICT') {
        this.toast('足迹已被对方更新，请返回刷新');
        return;
      }
      this.toast((error && error.message) || '保存失败');
    } finally {
      if (!this._unloaded) this.setData({ saving: false });
    }
  },

  removeItem: function () {
    const id = this.data.editId;
    if (!id) return;
    if (this.data.isFootprint && !this.data.canDelete) return this.toast('只有创建者可以删除足迹');
    if (!this.data.isFootprint && !this.data.isMine) return this.toast('只能删除自己的记录');

    const self = this;
    const isFootprint = this.data.isFootprint;
    const snippet = String(isFootprint ? this.data.formPlace : this.data.formText || '');
    wx.showModal({
      title: isFootprint ? '删除足迹？' : '删除记录？',
      content: snippet.slice(0, 20) + (snippet.length > 20 ? '…' : ''),
      confirmText: '删除',
      confirmColor: '#c25e7e',
      success: async function (res) {
        if (!res.confirm) return;
        try {
          if (isFootprint) {
            const result = await store.mutateFootprint('delete', id, { revision: self.data.footprintRevision });
            const retired = Array.isArray(result && result.retiredPhotos) ? result.retiredPhotos : [];
            if (retired.length) {
              await Promise.all(retired.map(function (url) {
                return images.remove(url).catch(console.warn);
              }));
            }
          } else {
            await store.removeItem('timeline', id);
            if (self._savedVoiceUrl) {
              images.remove(self._savedVoiceUrl).catch(console.warn);
              self._savedVoiceUrl = '';
            }
          }
          voice.stopPlayback();
          if (typeof wx.navigateBack === 'function') wx.navigateBack();
        } catch (error) {
          console.error('[letter] 删除失败', error);
          if (error && error.code === 'FOOTPRINT_CONFLICT') {
            self.toast('足迹已被对方更新，请刷新后重试');
            return;
          }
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
      place: this.data.formPlace,
      text: this.data.formText,
      date: this.data.formDate,
      mood: this.data.formMoodText,
    };
    const isFootprint = this.data.isFootprint;
    const dualNotes = isFootprint
      ? (isView && this.data.viewItem.dualNotes
        ? this.data.viewItem.dualNotes
        : buildDualNotes(this.data, this.data.templateId))
      : null;
    const opts = {
      templateId: this.data.templateId,
      fontId: this.data.fontId,
      align: this.data.align,
      place: isFootprint ? (item.place || this.data.formPlace || '') : '',
      dualNotes: dualNotes,
      title: isFootprint ? '' : (item.title || ''),
      text: isFootprint ? '' : (item.text || ''),
      photoUrls: isView ? photos.fromRecord(item).map((photo) => photo.url) : this.data.formPhotos.map((photo) => photo.preview || photo.url),
      date: item.date || this.data.today,
      startDate: this.data.startDate,
      whoName: this.data.whoName,
      moodText: this.data.formMoodText || item.moodText || item.mood || '',
      journal: isView && !item.journal ? null : this.data.journal,
    };

    this.setData({ exporting: true, canvasHeight: posterCanvas.measurePosterHeight(opts) });
    wx.showLoading({ title: '生成图片', mask: true });
    let loadingShown = true;
    try {
      const fontIds = isFootprint
        ? [this.data.fontId, this.data.taFontId].filter(Boolean)
        : [opts.fontId].filter(Boolean);
      await Promise.all(Array.from(new Set(fontIds)).map(function (id) {
        return fonts.ensureFontLoaded(id);
      }));
      const path = await posterCanvas.exportPosterTempFile(this, '#letterCanvas', opts);
      wx.hideLoading();
      loadingShown = false;
      const res = await posterCanvas.saveTempFileToAlbum(path);
      if (res && res.saved) this.toast('已保存到相册');
    } catch (error) {
      if (loadingShown) wx.hideLoading();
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
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    if (pages && pages.length > 1) {
      if (typeof wx.navigateBack === 'function') wx.navigateBack();
      return;
    }
    if (typeof wx.reLaunch === 'function') wx.reLaunch({ url: '/pages/main/main' });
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
