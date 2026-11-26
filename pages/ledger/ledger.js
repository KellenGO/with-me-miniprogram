/**
 * 日常记账页：我 / Ta 视角切换（仅自己可编辑、对方只读）、分类夹管理、按月流水与轻汇总。
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const theme = require('../../utils/theme.js');
const images = require('../../utils/images.js');
const motion = require('../../utils/motion.js');
const courseColors = require('../../utils/course-colors.js');
const ledgerIcons = require('../../utils/ledger-icons.js');
const ledgerUtil = require('../../utils/ledger.js');
const keyboard = require('../../utils/keyboard.js');

const DEFAULT_COLOR_KEY = courseColors.COURSE_COLORS[0].key;

function buildPreviewMeta(icon, colorKey) {
  const safeIcon = ledgerIcons.isValidLedgerIcon(icon) ? icon : ledgerIcons.DEFAULT_LEDGER_ICON;
  const palette = courseColors.isValidColor(colorKey)
    ? courseColors.getColor(colorKey)
    : courseColors.COURSE_COLORS[0];
  return {
    icon: safeIcon,
    iconSrc: ledgerIcons.iconSrc(safeIcon),
    color: palette.key,
    previewStyle: 'background:' + palette.bg + ';border-color:' + palette.border + ';',
  };
}

function buildIconGroupsView() {
  return ledgerIcons.LEDGER_ICON_GROUPS.map(function (grp) {
    return {
      title: grp.title,
      items: (grp.items || []).map(function (it) {
        return {
          id: it.id,
          src: ledgerIcons.iconSrc(it.id),
        };
      }),
    };
  });
}

const PASS_THROUGH_ERROR_CODES = {
  INVALID_ARGS: true,
  FORBIDDEN: true,
  WRITE_CONFLICT: true,
  NOT_PAIRED: true,
  CLOUD_TRANSPORT: true,
  SERVER_ERROR: true,
  STORAGE_KEY_UNAVAILABLE: true,
  STORAGE_DECRYPT_FAILED: true,
  STORAGE_SCHEMA_UNSUPPORTED: true,
  LEGACY_ENCRYPTED_SPACE: true,
};

function errorTextOf(error, fallback) {
  const code = error && error.code;
  const msg = String((error && (error.errMsg || error.message)) || '');
  if (code === 'UNKNOWN_ACTION') return '请先重新部署云函数 coupleSync';
  if (code === 'INVALID_COLLECTION' || /collection.*not exist|-502005/i.test(msg)) {
    return '请先在云端创建 ledger 集合';
  }
  if (code && PASS_THROUGH_ERROR_CODES[code] && error && error.message) {
    return error.message;
  }
  return fallback || '操作失败';
}

const ICON_GROUPS_VIEW = buildIconGroupsView();

Page({
  data: {
    loading: true,
    errorText: '',

    viewWho: 'momo',
    viewMode: 'list',
    filterType: 'all',
    activeFolderId: '',
    ledgerAnimClass: '',

    monthKey: ledgerUtil.currentMonthKey(),
    currentMonthKey: ledgerUtil.currentMonthKey(),
    monthLabel: ledgerUtil.formatMonthLabel(ledgerUtil.currentMonthKey()),
    isCurrentMonth: true,

    summary: {
      monthKey: '',
      monthLabel: '',
      expenseCents: 0,
      incomeCents: 0,
      balanceCents: 0,
      expenseText: '¥0.00',
      incomeText: '¥0.00',
      balanceText: '¥0.00',
      entryCount: 0,
    },
    categories: [],
    folders: [],
    activeFolder: null,
    dayGroups: [],
    hasEntries: false,
    hasFolders: false,

    momoName: '我',
    taName: 'Ta',
    momoAvatar: '',
    taAvatar: '',
    momoInitial: '我',
    taInitial: 'T',

    today: '',
    themeStyle: theme.buildThemeStyle('oat'),
    skinKey: theme.DEFAULT_SKIN,
    myTint: 'oat',
    taTint: 'rose',
    conceptLayout: false,

    colorOptions: courseColors.COURSE_COLORS,
    iconGroups: ICON_GROUPS_VIEW,

    // 弹层一：记一笔 / 编辑账目
    entrySheet: false,
    entrySheetMounted: false,
    entrySheetVisible: false,
    editingEntryId: '',
    entryType: 'expense',
    entryAmount: '',
    entryCategoryId: '',
    entryTitle: '',
    entryDate: '',
    entryNote: '',
    entryPrivate: false,

    creatingInlineCat: false,
    inlineCatName: '',
    inlineCatIcon: ledgerIcons.DEFAULT_LEDGER_ICON,
    inlineCatIconSrc: ledgerIcons.iconSrc(ledgerIcons.DEFAULT_LEDGER_ICON),
    inlineCatColor: DEFAULT_COLOR_KEY,
    inlineCatPreviewStyle: buildPreviewMeta(ledgerIcons.DEFAULT_LEDGER_ICON, DEFAULT_COLOR_KEY).previewStyle,
    inlineCatIconGroupIdx: 0,

    // 弹层二：新建 / 编辑分类夹
    categorySheet: false,
    categorySheetMounted: false,
    categorySheetVisible: false,
    editingCatId: '',
    catName: '',
    catIcon: ledgerIcons.DEFAULT_LEDGER_ICON,
    catIconSrc: ledgerIcons.iconSrc(ledgerIcons.DEFAULT_LEDGER_ICON),
    catColor: DEFAULT_COLOR_KEY,
    catPreviewStyle: buildPreviewMeta(ledgerIcons.DEFAULT_LEDGER_ICON, DEFAULT_COLOR_KEY).previewStyle,
    catPrivate: false,
    catIconGroupIdx: 0,

    saving: false,
    ...keyboard.initialData(),
  },

  onLoad: function () {
    this._rawDocs = [];
    const app = getApp();
    const cachedProfile = app && app.globalData && app.globalData.profile;
    const t = theme.applyFromProfile(cachedProfile || null);
    const now = new Date();
    const curMonth = ledgerUtil.currentMonthKey(now);
    this.setData({
      today: time.formatDate(now),
      monthKey: curMonth,
      currentMonthKey: curMonth,
      monthLabel: ledgerUtil.formatMonthLabel(curMonth),
      isCurrentMonth: true,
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
    if (this._shownOnce) this.refresh();
    this._shownOnce = true;
  },

  onHide: function () {
    keyboard.reset(this);
  },

  onUnload: function () {
    this._unloaded = true;
    motion.clearTimers(this);
  },

  onPullDownRefresh: function () {
    this.refresh().then(function () {
      wx.stopPullDownRefresh();
    });
  },

  onConceptBack: function () {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    if (pages && pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.reLaunch({ url: '/pages/main/main' });
  },

  noop: function () {},

  ...keyboard.methods,

  async refresh() {
    const seq = (this._refreshSeq || 0) + 1;
    this._refreshSeq = seq;
    try {
      const results = await Promise.all([
        store.fetchAll('ledger'),
        store.loadProfile(),
      ]);
      if (this._unloaded || seq !== this._refreshSeq) return;
      const raw = Array.isArray(results[0]) ? results[0] : [];
      const profile = results[1];
      if (getApp() && getApp().globalData) {
        getApp().globalData.profile = profile;
      }

      const mediaUrls = await store.getMediaUrls([profile.momoAvatar, profile.taAvatar]);
      if (this._unloaded || seq !== this._refreshSeq) return;
      const resolve = function (src) {
        return images.display(src, mediaUrls);
      };
      const t = theme.applyFromProfile(profile);
      theme.syncNavBar(t.myTheme);

      const momoName = profile.momoName || '我';
      const taName = profile.taName || 'Ta';
      const now = new Date();
      const curMonth = ledgerUtil.currentMonthKey(now);
      this._rawDocs = raw;

      const view = ledgerUtil.buildMonthView(
        raw,
        this.data.viewWho,
        this.data.monthKey || curMonth,
        this.data.filterType,
        this.data.activeFolderId,
        now
      );

      const nextActiveFolderId = view.activeFolder ? view.activeFolder._id : '';
      this.setData({
        loading: false,
        errorText: '',
        today: time.formatDate(now),
        currentMonthKey: curMonth,
        monthLabel: ledgerUtil.formatMonthLabel(this.data.monthKey || curMonth),
        isCurrentMonth: (this.data.monthKey || curMonth) === curMonth,
        activeFolderId: nextActiveFolderId,
        summary: view.summary,
        categories: view.categories,
        folders: view.folders,
        activeFolder: view.activeFolder,
        dayGroups: view.dayGroups,
        hasEntries: view.dayGroups.length > 0,
        hasFolders: view.folders.length > 0,
        momoName: momoName,
        taName: taName,
        momoAvatar: resolve(profile.momoAvatar),
        taAvatar: resolve(profile.taAvatar),
        momoInitial: momoName.slice(0, 1) || '我',
        taInitial: taName.slice(0, 1) || 'T',
        themeStyle: t.themeStyle,
        skinKey: t.skinKey,
        myTint: t.myTint,
        taTint: t.taTint,
        conceptLayout: theme.hasConceptLayout(t.skinKey),
      });
    } catch (error) {
      if (this._unloaded || seq !== this._refreshSeq) return;
      console.error('[ledger] 加载失败', error);
      const msg = String((error && (error.errMsg || error.message)) || '');
      const code = error && error.code;
      const showDetail = code === 'STORAGE_KEY_UNAVAILABLE' ||
        code === 'STORAGE_DECRYPT_FAILED' ||
        code === 'STORAGE_SCHEMA_UNSUPPORTED' ||
        code === 'LEGACY_ENCRYPTED_SPACE' ||
        code === 'NOT_PAIRED' ||
        code === 'CLOUD_TRANSPORT';
      const errorText =
        code === 'INVALID_COLLECTION' || code === 'UNKNOWN_ACTION' || /collection.*not exist|-502005/i.test(msg)
          ? '请先在云端创建 ledger 集合并部署云函数'
          : (showDetail && error && error.message ? error.message : '加载失败，下拉重试');
      this.setData({
        loading: false,
        errorText: errorText,
      });
    }
  },

  applyView: function (overrides, animDir) {
    const patch = overrides && typeof overrides === 'object' ? overrides : {};
    const viewWho = patch.viewWho !== undefined ? patch.viewWho : this.data.viewWho;
    const monthKey = patch.monthKey !== undefined ? patch.monthKey : this.data.monthKey;
    const filterType = patch.filterType !== undefined ? patch.filterType : this.data.filterType;
    const activeFolderId = patch.activeFolderId !== undefined ? patch.activeFolderId : this.data.activeFolderId;
    const now = new Date();
    const curMonth = ledgerUtil.currentMonthKey(now);
    const view = ledgerUtil.buildMonthView(this._rawDocs || [], viewWho, monthKey, filterType, activeFolderId, now);
    const nextData = Object.assign({}, patch, {
      monthKey: view.summary.monthKey,
      currentMonthKey: curMonth,
      monthLabel: view.summary.monthLabel,
      isCurrentMonth: view.summary.monthKey === curMonth,
      activeFolderId: view.activeFolder ? view.activeFolder._id : '',
      summary: view.summary,
      categories: view.categories,
      folders: view.folders,
      activeFolder: view.activeFolder,
      dayGroups: view.dayGroups,
      hasEntries: view.dayGroups.length > 0,
      hasFolders: view.folders.length > 0,
    });
    if (animDir) {
      nextData.ledgerAnimClass = motion.triggerSwitchAnim(this, 'ledgerAnimClass', animDir);
    }

    this.setData(nextData);
  },

  switchWho: function (e) {
    const who = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.who;
    if (who !== 'momo' && who !== 'ta') return;
    if (who === this.data.viewWho) return;
    this.applyView({ viewWho: who, activeFolderId: '' }, who === 'ta' ? 'next' : 'prev');
  },

  switchViewMode: function (e) {
    const mode = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode;
    if (mode !== 'list' && mode !== 'folders') return;
    if (mode === this.data.viewMode && !this.data.activeFolderId) return;
    const patch = { viewMode: mode, activeFolderId: '' };
    if (mode === 'folders') patch.filterType = 'all';
    this.applyView(patch, mode === 'folders' ? 'next' : 'prev');
  },

  switchFilterType: function (e) {
    const ft = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.type;
    if (ft !== 'all' && ft !== 'expense' && ft !== 'income') return;
    if (ft === 'all' && this.data.filterType === 'all') return;
    const nextType = (ft === 'expense' || ft === 'income') && this.data.filterType === ft ? 'all' : ft;
    const patch = { filterType: nextType };
    if (nextType !== 'all' && this.data.viewMode === 'folders' && !this.data.activeFolderId) {
      patch.viewMode = 'list';
    }
    this.applyView(patch, 'fade');
  },

  prevMonth: function () {
    this.applyView({ monthKey: ledgerUtil.shiftMonth(this.data.monthKey, -1) }, 'prev');
  },

  nextMonth: function () {
    this.applyView({ monthKey: ledgerUtil.shiftMonth(this.data.monthKey, 1) }, 'next');
  },

  onMonthPick: function (e) {
    const val = String((e && e.detail && e.detail.value) || '').trim().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(val)) return;
    if (val === this.data.monthKey) return;
    this.applyView({ monthKey: val }, val > this.data.monthKey ? 'next' : 'prev');
  },

  backToCurrentMonth: function () {
    const cur = ledgerUtil.currentMonthKey();
    if (cur === this.data.monthKey) return;
    this.applyView({ monthKey: cur }, cur > this.data.monthKey ? 'next' : 'prev');
  },

  openFolder: function (e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    if (!id) return;
    this.applyView({ viewMode: 'folders', activeFolderId: id }, 'next');
  },

  closeFolder: function () {
    this.applyView({ activeFolderId: '', filterType: 'all' }, 'prev');
  },

  findEntryById: function (id) {
    const groups = this.data.dayGroups || [];
    for (let i = 0; i < groups.length; i += 1) {
      const items = groups[i].items || [];
      for (let j = 0; j < items.length; j += 1) {
        if (items[j] && items[j]._id === id) return items[j];
      }
    }
    return null;
  },

  findCategoryById: function (id) {
    const list = this.data.categories || [];
    for (let i = 0; i < list.length; i += 1) {
      if (list[i] && list[i]._id === id) return list[i];
    }
    return null;
  },

  defaultDateForSheet: function () {
    const today = this.data.today || time.formatDate(new Date());
    const mk = this.data.monthKey;
    if (mk && today.slice(0, 7) !== mk) {
      return mk + '-01';
    }
    return today;
  },

  openAddEntry: function () {
    if (this.data.viewWho !== 'momo') return;
    const cats = this.data.categories || [];
    const active = this.data.activeFolder;
    const preCatId = active && !active.virtual ? active._id : (cats[0] ? cats[0]._id : '');
    const meta = buildPreviewMeta(ledgerIcons.DEFAULT_LEDGER_ICON, DEFAULT_COLOR_KEY);
    motion.openSheet(this, 'entrySheet', {
      editingEntryId: '',
      entryType: this.data.filterType === 'income' ? 'income' : 'expense',
      entryAmount: '',
      entryCategoryId: preCatId,
      entryTitle: '',
      entryDate: this.defaultDateForSheet(),
      entryNote: '',
      entryPrivate: false,
      creatingInlineCat: cats.length === 0,
      inlineCatName: '',
      inlineCatIcon: meta.icon,
      inlineCatIconSrc: meta.iconSrc,
      inlineCatColor: meta.color,
      inlineCatPreviewStyle: meta.previewStyle,
      inlineCatIconGroupIdx: 0,
      saving: false,
    });
  },

  openEditEntry: function (e) {
    if (this.data.viewWho !== 'momo') return;
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const item = this.findEntryById(id);
    if (!item) return;
    this._editingInitialCategoryId = item.categoryId || '';
    const meta = buildPreviewMeta(ledgerIcons.DEFAULT_LEDGER_ICON, DEFAULT_COLOR_KEY);
    motion.openSheet(this, 'entrySheet', {
      editingEntryId: item._id,
      entryType: item.type === 'income' ? 'income' : 'expense',
      entryAmount: ledgerUtil.formatCents(item.amountCents),
      entryCategoryId: item.categoryId || '',
      entryTitle: item.title || '',
      entryDate: item.date || this.defaultDateForSheet(),
      entryNote: item.note || '',
      entryPrivate: Boolean(item.private),
      creatingInlineCat: false,
      inlineCatName: '',
      inlineCatIcon: meta.icon,
      inlineCatIconSrc: meta.iconSrc,
      inlineCatColor: meta.color,
      inlineCatPreviewStyle: meta.previewStyle,
      inlineCatIconGroupIdx: 0,
      saving: false,
    });
  },

  closeEntrySheet: function () {
    motion.closeSheet(this, 'entrySheet');
  },

  setEntryType: function (e) {
    const t = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.type;
    if (t !== 'expense' && t !== 'income') return;
    this.setData({ entryType: t });
  },

  onEntryAmountInput: function (e) {
    this.setData({ entryAmount: e.detail.value });
  },

  onEntryTitleInput: function (e) {
    this.setData({ entryTitle: e.detail.value });
  },

  onEntryDateChange: function (e) {
    this.setData({ entryDate: e.detail.value });
  },

  onEntryNoteInput: function (e) {
    this.setData({ entryNote: e.detail.value });
  },

  toggleEntryPrivate: function () {
    this.setData({ entryPrivate: !this.data.entryPrivate });
  },

  pickEntryCategory: function (e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    if (!id) return;
    const nextId = (this.data.entryCategoryId === id && !this.data.creatingInlineCat) ? '' : id;
    this.setData({
      entryCategoryId: nextId,
      creatingInlineCat: false,
    });
  },

  toggleInlineCategory: function () {
    this.setData({ creatingInlineCat: !this.data.creatingInlineCat });
  },

  onInlineCatNameInput: function (e) {
    this.setData({ inlineCatName: e.detail.value });
  },

  pickInlineCatColor: function (e) {
    const key = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key;
    if (!courseColors.isValidColor(key)) return;
    const meta = buildPreviewMeta(this.data.inlineCatIcon, key);
    this.setData({
      inlineCatColor: meta.color,
      inlineCatPreviewStyle: meta.previewStyle,
    });
  },

  pickInlineCatIconGroup: function (e) {
    const idx = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= ICON_GROUPS_VIEW.length) return;
    this.setData({ inlineCatIconGroupIdx: idx });
  },

  pickInlineCatIcon: function (e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    if (!ledgerIcons.isValidLedgerIcon(id)) return;
    const meta = buildPreviewMeta(id, this.data.inlineCatColor);
    this.setData({
      inlineCatIcon: meta.icon,
      inlineCatIconSrc: meta.iconSrc,
      inlineCatPreviewStyle: meta.previewStyle,
    });
  },

  async saveEntry() {
    if (this.data.viewWho !== 'momo' || this.data.saving) return;
    const amountCents = ledgerUtil.parseAmountToCents(this.data.entryAmount);
    if (!amountCents) {
      return wx.showToast({ title: '请输入有效金额', icon: 'none' });
    }

    const payload = {
      type: this.data.entryType === 'income' ? 'income' : 'expense',
      amountCents: amountCents,
      title: String(this.data.entryTitle || '').trim(),
      date: this.data.entryDate || this.data.today || time.formatDate(new Date()),
      note: String(this.data.entryNote || '').trim(),
      private: Boolean(this.data.entryPrivate),
    };

    const isEdit = Boolean(this.data.editingEntryId);
    if (this.data.creatingInlineCat) {
      const catName = String(this.data.inlineCatName || '').trim();
      if (!catName) {
        return wx.showToast({ title: '请输入分类名称', icon: 'none' });
      }
      payload.newCategory = {
        name: catName,
        icon: this.data.inlineCatIcon,
        color: this.data.inlineCatColor,
        private: false,
      };
    } else if (!(isEdit && !this._editingInitialCategoryId && !this.data.entryCategoryId)) {
      payload.categoryId = this.data.entryCategoryId || '';
    }

    this.setData({ saving: true });
    wx.showLoading({ title: '保存中', mask: true });
    try {
      const res = await store.mutateLedger(isEdit ? 'updateEntry' : 'createEntry', this.data.editingEntryId || '', payload);
      wx.hideLoading();
      const savedMonth = ledgerUtil.monthKeyOf(payload.date);
      const nextFolder = this.data.activeFolderId && res && res.createdCategory
        ? res.createdCategory._id
        : this.data.activeFolderId;
      this.setData({
        saving: false,
        monthKey: savedMonth || this.data.monthKey,
        activeFolderId: nextFolder || '',
      });
      motion.closeSheet(this, 'entrySheet');
      await this.refresh();
    } catch (error) {
      wx.hideLoading();
      this.setData({ saving: false });
      console.error('[ledger] 保存账目失败', error);
      wx.showToast({ title: errorTextOf(error, '保存失败'), icon: 'none' });
    }
  },

  removeEntryById: function (e) {
    if (this.data.viewWho !== 'momo' || this.data.saving) return;
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const id = ds.id || this.data.editingEntryId;
    if (!id) return;
    const item = this.findEntryById(id);
    const label = (item && item.displayTitle) || this.data.entryTitle || '该账目';
    const self = this;
    wx.showModal({
      title: '删除「' + label + '」？',
      confirmText: '删除',
      confirmColor: '#c25e7e',
      success: async function (res) {
        if (!res.confirm || self._unloaded || self.data.saving) return;
        self.setData({ saving: true });
        wx.showLoading({ title: '删除中', mask: true });
        try {
          await store.mutateLedger('deleteEntry', id);
          wx.hideLoading();
          if (self._unloaded) return;
          if (self.data.entrySheet) motion.closeSheet(self, 'entrySheet');
          await self.refresh();
        } catch (error) {
          wx.hideLoading();
          if (self._unloaded) return;
          console.error('[ledger] 删除账目失败', error);
          wx.showToast({ title: errorTextOf(error, '删除失败'), icon: 'none' });
        } finally {
          if (!self._unloaded) self.setData({ saving: false });
        }
      },
    });
  },

  openAddCategory: function () {
    if (this.data.viewWho !== 'momo') return;
    const nextPalette = courseColors.COURSE_COLORS[(this.data.categories || []).length % courseColors.COURSE_COLORS.length];
    const meta = buildPreviewMeta(ledgerIcons.DEFAULT_LEDGER_ICON, nextPalette.key);
    motion.openSheet(this, 'categorySheet', {
      editingCatId: '',
      catName: '',
      catIcon: meta.icon,
      catIconSrc: meta.iconSrc,
      catColor: meta.color,
      catPreviewStyle: meta.previewStyle,
      catPrivate: false,
      catIconGroupIdx: 0,
      saving: false,
    });
  },

  openEditCategory: function (e) {
    if (this.data.viewWho !== 'momo') return;
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const cat = this.findCategoryById(id);
    if (!cat) return;
    const meta = buildPreviewMeta(cat.icon, cat.color);
    let grpIdx = 0;
    for (let i = 0; i < ICON_GROUPS_VIEW.length; i += 1) {
      if ((ICON_GROUPS_VIEW[i].items || []).some(function (it) { return it.id === meta.icon; })) {
        grpIdx = i;
        break;
      }
    }
    motion.openSheet(this, 'categorySheet', {
      editingCatId: cat._id,
      catName: cat.name || '',
      catIcon: meta.icon,
      catIconSrc: meta.iconSrc,
      catColor: meta.color,
      catPreviewStyle: meta.previewStyle,
      catPrivate: Boolean(cat.private),
      catIconGroupIdx: grpIdx,
      saving: false,
    });
  },

  closeCategorySheet: function () {
    motion.closeSheet(this, 'categorySheet');
  },

  onCatNameInput: function (e) {
    this.setData({ catName: e.detail.value });
  },

  pickCatColor: function (e) {
    const key = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key;
    if (!courseColors.isValidColor(key)) return;
    const meta = buildPreviewMeta(this.data.catIcon, key);
    this.setData({
      catColor: meta.color,
      catPreviewStyle: meta.previewStyle,
    });
  },

  pickCatIconGroup: function (e) {
    const idx = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= ICON_GROUPS_VIEW.length) return;
    this.setData({ catIconGroupIdx: idx });
  },

  pickCatIcon: function (e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    if (!ledgerIcons.isValidLedgerIcon(id)) return;
    const meta = buildPreviewMeta(id, this.data.catColor);
    this.setData({
      catIcon: meta.icon,
      catIconSrc: meta.iconSrc,
      catPreviewStyle: meta.previewStyle,
    });
  },

  toggleCatPrivate: function () {
    this.setData({ catPrivate: !this.data.catPrivate });
  },

  async saveCategory() {
    if (this.data.viewWho !== 'momo' || this.data.saving) return;
    const name = String(this.data.catName || '').trim();
    if (!name) {
      return wx.showToast({ title: '请输入分类名称', icon: 'none' });
    }
    const isEdit = Boolean(this.data.editingCatId);
    const payload = {
      name: name,
      icon: this.data.catIcon,
      color: this.data.catColor,
      private: Boolean(this.data.catPrivate),
    };
    this.setData({ saving: true });
    wx.showLoading({ title: '保存中', mask: true });
    try {
      await store.mutateLedger(isEdit ? 'updateCategory' : 'createCategory', this.data.editingCatId || '', payload);
      wx.hideLoading();
      this.setData({ saving: false });
      motion.closeSheet(this, 'categorySheet');
      await this.refresh();
    } catch (error) {
      wx.hideLoading();
      this.setData({ saving: false });
      console.error('[ledger] 保存分类失败', error);
      wx.showToast({ title: errorTextOf(error, '保存失败'), icon: 'none' });
    }
  },

  removeCategoryById: function (e) {
    if (this.data.viewWho !== 'momo' || this.data.saving) return;
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const id = ds.id || this.data.editingCatId;
    if (!id) return;
    const cat = this.findCategoryById(id);
    const name = (cat && cat.name) || this.data.catName || '该分类';
    const self = this;
    wx.showModal({
      title: '删除「' + name + '」？',
      content: '删除后该分类下的历史账目仍会保留',
      confirmText: '删除',
      confirmColor: '#c25e7e',
      success: async function (res) {
        if (!res.confirm || self._unloaded || self.data.saving) return;
        self.setData({ saving: true });
        wx.showLoading({ title: '删除中', mask: true });
        try {
          await store.mutateLedger('deleteCategory', id);
          wx.hideLoading();
          if (self._unloaded) return;
          if (self.data.activeFolderId === id) {
            self.setData({ activeFolderId: '' });
          }
          if (self.data.categorySheet) motion.closeSheet(self, 'categorySheet');
          await self.refresh();
        } catch (error) {
          wx.hideLoading();
          if (self._unloaded) return;
          console.error('[ledger] 删除分类失败', error);
          wx.showToast({ title: errorTextOf(error, '删除失败'), icon: 'none' });
        } finally {
          if (!self._unloaded) self.setData({ saving: false });
        }
      },
    });
  },
});
