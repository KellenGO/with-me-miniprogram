/**
 * 我的页：两个人的资料、主题皮肤和各自的作息。
 *
 * 交互原则：改了就是保存了（无保存按钮）。
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const periods = require('../../utils/periods.js');
const images = require('../../utils/images.js');
const theme = require('../../utils/theme.js');
const status = require('../../utils/status.js');
const scheduleEditor = require('../../utils/schedule-editor.js');
const confirmLeaveSpace = require('../../utils/pair-confirm.js');
const motion = require('../../utils/motion.js');
const keyboard = require('../../utils/keyboard.js');

/** 概念版页头标题：四套皮肤都叫「我的」（见协作手册的文案表） */
const CONCEPT_TITLE = {
  village: '我的',
  press: '我的',
  comic: '我的',
  fridge: '我的',
};

Page({
  data: {
    loading: true,
    cloudReady: false,
    cloudError: '',
    inviteCode: '',
    partnerJoined: false,
    serverStorageVerified: false,
    pairBusy: false,
    daysTogether: 0,
    startDateText: '',
    today: '',

    themeStyle: theme.buildThemeStyle('oat'),
    myTint: 'oat',
    taTint: 'rose',
    myTheme: 'oat',
    skinKey: theme.DEFAULT_SKIN,
    conceptLayout: false,
    conceptTitle: '我的',
    themeList: theme.THEME_LIST,
    skinList: theme.SKIN_LIST,
    savingAppearance: false,

    momoName: '我',
    taName: 'Ta',
    momoAvatar: '',
    taAvatar: '',
    momoBio: '',
    taBio: '',
    momoGender: '',
    taGender: '',
    draftMomoName: '',
    draftMomoBio: '',
    draftMomoGender: '',
    draftStartDate: '',

    momoMeta: '',
    taMeta: '',
    conceptMomoMeta: '',
    conceptTaMeta: '',
    conceptMomoState: '',
    conceptTaState: '',

    myStatus: { hasStatus: false, isManual: false, manualKind: 'idle', icon: 'sun', text: '未设置', note: '', meta: '' },
    taStatus: { hasStatus: false, isManual: false, manualKind: 'idle', icon: 'sun', text: '未设置', note: '', meta: '' },
    editingProfile: false,
    editingProfileMounted: false,
    editingProfileVisible: false,
    editingStatus: false,
    editingStatusMounted: false,
    editingStatusVisible: false,
    statusDraftKind: 'idle',
    statusDraftIcon: 'sun',
    statusDraftLabel: '空闲',
    statusCustomIcon: 'sparkles',
    statusCustomText: '',
    statusDraftNote: '',
    statusGroups: status.STATUS_GROUPS,
    statusIcons: status.STATUS_ICONS,

    editingSchedule: '',
    editingScheduleMounted: false,
    editingScheduleVisible: false,
    ...scheduleEditor.initialData(),
    ...keyboard.initialData(),
  },

  onLoad: function () {
    const t0 = this.applyThemeState(null);
    this.setData(Object.assign({ today: time.formatDate(new Date()) }, t0));
    theme.syncNavBar(t0.myTheme);
    this.refresh();
  },

  onUnload: function () {
    this._unloaded = true;
    this._refreshSeq = (this._refreshSeq || 0) + 1;
    motion.clearTimers(this);
  },

  noop: function () {},

  ...keyboard.methods,

  onShow: function () {
    if (!this.data.loading) this.refresh();
  },

  onHide: function () {
    keyboard.reset(this);
  },

  onPullDownRefresh: function () {
    this.refresh().then(function () {
      wx.stopPullDownRefresh();
    });
  },

  applyThemeState(profile) {
    const t = theme.applyFromProfile(profile);
    return {
      themeStyle: t.themeStyle,
      myTint: t.myTint,
      taTint: t.taTint,
      myTheme: t.myTheme,
      skinKey: t.skinKey,
      // 四套概念皮肤走 concepts.wxml 的版式，其余（stickers）仍是旧版式
      conceptLayout: theme.hasConceptLayout(t.skinKey),
      // 概念版页头标题四套皮肤都是「我的」，这里仍由皮肤重算一次，
      // 方便以后像其他页那样换文案只改这一处。
      conceptTitle: CONCEPT_TITLE[t.skinKey] || CONCEPT_TITLE.village,
    };
  },

  async refresh() {
    const seq = (this._refreshSeq || 0) + 1;
    this._refreshSeq = seq;
    try {
      const session = await store.ensureSession(true);
      if (this._unloaded || seq !== this._refreshSeq) return;
      const cloudReady = Boolean(session && session.cloudReady);
      if (cloudReady && !session.paired) {
        wx.reLaunch({ url: '/pages/pair/pair' });
        return;
      }
      const results = await Promise.all([
        store.loadProfile(),
        store.fetchAll('course').catch(function () { return []; }),
      ]);
      if (this._unloaded || seq !== this._refreshSeq) return;
      const profile = results[0];
      const courses = results[1];
      const mediaUrls = await store.getMediaUrls([profile.momoAvatar, profile.taAvatar]);
      if (this._unloaded || seq !== this._refreshSeq) return;
      const resolve = function (src) {
        return images.display(src, mediaUrls);
      };
      const app = getApp();
      if (app && app.globalData) {
        app.globalData.cloudReady = cloudReady;
        app.globalData.profile = profile;
      }
      this._profile = profile;
      this._courses = courses;
      const themePatch = this.applyThemeState(profile);
      theme.syncNavBar(themePatch.myTheme);

      const myStatus = this.buildStatusRow(profile, courses, 'momo');
      const taStatus = this.buildStatusRow(profile, courses, 'ta');
      const patch = Object.assign({
        loading: false,
        daysTogether: time.daysTogether(profile.startDate, new Date()),
        startDateText: time.fullDateText(profile.startDate),
        momoName: profile.momoName || '我',
        taName: profile.taName || 'Ta',
        momoAvatar: resolve(profile.momoAvatar),
        taAvatar: resolve(profile.taAvatar),
        momoBio: profile.momoBio || '',
        taBio: profile.taBio || '',
        momoGender: profile.momoGender || '',
        taGender: profile.taGender || '',
        draftStartDate: profile.startDate || '',
        momoMeta: this.metaOf(profile.scheduleMomo),
        taMeta: this.metaOf(profile.scheduleTa),
        conceptMomoMeta: this.conceptMetaOf(profile.scheduleMomo),
        conceptTaMeta: this.conceptMetaOf(profile.scheduleTa),
        myStatus: myStatus,
        taStatus: taStatus,
        conceptMomoState: this.conceptStateOf(myStatus),
        conceptTaState: this.conceptStateOf(taStatus),
        cloudReady: cloudReady,
        cloudError: cloudReady ? '' : (session && session.cloudError) || '',
        inviteCode: (session && session.inviteCode) || profile.inviteCode || '',
        partnerJoined: profile.partnerJoined !== undefined
          ? Boolean(profile.partnerJoined)
          : Boolean(session && session.partnerJoined),
        serverStorageVerified: Boolean(session && session.serverStorageVerified),
      }, themePatch);
      if (!this.data.editingProfile) {
        patch.draftMomoName = profile.momoName || '我';
        patch.draftMomoBio = profile.momoBio || '';
        patch.draftMomoGender = profile.momoGender || '';
      }
      this.setData(patch);
    } catch (error) {
      if (this._unloaded || seq !== this._refreshSeq) return;
      if (error && error.code === 'NOT_PAIRED') {
        wx.reLaunch({ url: '/pages/pair/pair' });
        return;
      }
      console.error('[mine] 加载失败', error);
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },

  metaOf(schedule) {
    const list = schedule || [];
    if (list.length === 0) return '未设置';
    const first = list[0];
    const lesson = first.end - first.start;
    return periods.hhmm(first.start) + ' 起 · 每节 ' + lesson + ' 分钟';
  },

  /** 概念版作息行：参考稿写「08:00 · 50 分钟」（开始时间 · 单节时长） */
  conceptMetaOf(schedule) {
    const list = schedule || [];
    if (list.length === 0) return '未设置';
    const first = list[0];
    const lesson = first.end - first.start;
    return periods.hhmm(first.start) + ' · ' + lesson + ' 分钟';
  },

  /** 概念版状态行：参考稿是一行「上课 · 高数」，备注跟在状态后面，超长由样式截断 */
  conceptStateOf(row) {
    if (!row || !row.hasStatus) return '未设状态';
    const note = String(row.note || '').trim();
    return note ? row.text + ' · ' + note : row.text;
  },

  // ---------------- 主题皮肤 ----------------

  pickTheme(e) {
    return this.saveAppearance(e.currentTarget.dataset.key, false);
  },

  pickSkin(e) {
    return this.saveAppearance(e.currentTarget.dataset.key, true);
  },

  async saveAppearance(key, isSkin) {
    const isValid = isSkin ? theme.isValidSkin : theme.isValidTheme;
    const field = isSkin ? 'momoSkin' : 'momoTheme';
    const selection = isSkin ? 'skinKey' : 'myTheme';
    const writeLocal = isSkin ? theme.writeLocalSkin : theme.writeLocalTheme;
    if (this.data.savingAppearance || !isValid(key) || this.data[selection] === key) return;

    this._refreshSeq = (this._refreshSeq || 0) + 1;
    this.setData({ savingAppearance: true });
    let previous;
    try {
      const current = this._profile || (await store.loadProfile());
      previous = this.applyThemeState(current);
      const patch = { [field]: key };
      const profile = Object.assign({}, current, patch);
      const next = this.applyThemeState(profile);
      writeLocal(key);
      if (!isSkin) theme.syncNavBar(next.myTheme);
      this.setData(next);

      const saved = await store.saveProfile(patch, true);
      const latest = saved || profile;
      this._profile = latest;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      const themePatch = this.applyThemeState(latest);
      if (themePatch.myTheme !== next.myTheme) theme.syncNavBar(themePatch.myTheme);
      this.setData(themePatch);
    } catch (error) {
      if (previous) {
        writeLocal(previous[selection]);
        if (!isSkin) theme.syncNavBar(previous.myTheme);
        this.setData(previous);
      }
      console.error('[mine] 保存外观失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    } finally {
      this.setData({ savingAppearance: false });
    }
  },

  // ---------------- 资料编辑弹层（昵称、签名、性别） ----------------

  openProfileSheet: function () {
    const name = this.data.momoName || '我';
    const bio = this.data.momoBio || '';
    const gender = this.data.momoGender || '';
    this._draftMomo = name;
    this._draftMomoBio = bio;
    motion.openSheet(this, 'editingProfile', {
      draftMomoName: name,
      draftMomoBio: bio,
      draftMomoGender: gender,
    });
  },

  closeProfileSheet: function () {
    motion.closeSheet(this, 'editingProfile');
  },

  pickDraftGender: function (e) {
    const gender = e.currentTarget.dataset.gender;
    if (gender !== 'male' && gender !== 'female') return;
    this.setData({ draftMomoGender: gender });
  },

  onMomoNameInput: function (e) {
    this._draftMomo = e.detail.value;
    this.setData({ draftMomoName: e.detail.value });
  },

  onMomoNameBlur: function (e) {
    if (e && e.detail && typeof e.detail.value === 'string') {
      this._draftMomo = e.detail.value;
      this.setData({ draftMomoName: e.detail.value });
    }
    this.onKbBlur(e);
  },

  onMomoBioInput: function (e) {
    this._draftMomoBio = e.detail.value;
    this.setData({ draftMomoBio: e.detail.value });
  },

  async saveProfileSheet() {
    if (this._savingProfile) return;
    const rawName = this._draftMomo !== undefined ? this._draftMomo : this.data.draftMomoName;
    const momoName = String(rawName || '').trim().slice(0, 12);
    if (!momoName) {
      wx.showToast({ title: '昵称不能为空', icon: 'none' });
      return;
    }
    const rawBio = this._draftMomoBio !== undefined ? this._draftMomoBio : this.data.draftMomoBio;
    const momoBio = String(rawBio || '').trim().slice(0, 32);
    const nextGender = this.data.draftMomoGender === 'male' || this.data.draftMomoGender === 'female'
      ? this.data.draftMomoGender
      : (this.data.momoGender || '');

    this._savingProfile = true;
    try {
      this._refreshSeq = (this._refreshSeq || 0) + 1;
      const profile = this._profile || (await store.loadProfile());
      if (this._unloaded) return;

      if (
        profile.momoName === momoName &&
        (profile.momoBio || '') === momoBio &&
        (profile.momoGender || '') === nextGender
      ) {
        motion.closeSheet(this, 'editingProfile');
        return;
      }

      const patch = { momoName: momoName, momoBio: momoBio, momoGender: nextGender };
      const saved = await store.saveProfile(patch, true);
      if (this._unloaded) return;
      const latest = saved || Object.assign({}, profile, patch);
      this._profile = latest;
      this._draftMomo = momoName;
      this._draftMomoBio = momoBio;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      motion.closeSheet(this, 'editingProfile', {
        momoName: momoName,
        momoBio: momoBio,
        momoGender: latest.momoGender || '',
        draftMomoName: momoName,
        draftMomoBio: momoBio,
        draftMomoGender: latest.momoGender || '',
      });
    } catch (error) {
      console.error('[mine] 保存资料失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    } finally {
      this._savingProfile = false;
    }
  },

  // ---------------- 日期：选完即保存 ----------------

  async onStartDateChange(e) {
    const value = e.detail.value;
    if (!time.parseDate(value)) return;

    try {
      this._refreshSeq = (this._refreshSeq || 0) + 1;
      const profile = this._profile || (await store.loadProfile());
      if (this._unloaded || profile.startDate === value) return;

      const patch = { startDate: value };
      const saved = await store.saveProfile(patch, true);
      if (this._unloaded) return;
      const latest = saved || Object.assign({}, profile, patch);
      this._profile = latest;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      this.setData({
        draftStartDate: value,
        startDateText: time.fullDateText(value),
        daysTogether: time.daysTogether(value, new Date()),
      });
      wx.showToast({ title: '已保存', icon: 'none' });
    } catch (error) {
      console.error('[mine] 存日期失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  // ---------------- 头像：选完即保存 ----------------

  async onChooseAvatar(e) {
    const who = e.currentTarget.dataset.who;
    if (who !== 'momo') return;
    const tempPath = e.detail.avatarUrl;
    if (!tempPath) return;

    let uploadedOk = false;
    wx.showLoading({ title: '上传中', mask: true });
    try {
      this._refreshSeq = (this._refreshSeq || 0) + 1;
      const profile = this._profile || (await store.loadProfile());
      const cloudPath = 'avatars/me-' + store.newId() + '.jpg';
      const saved = await images.save(tempPath, cloudPath);
      uploadedOk = true;
      const patch = { momoAvatar: saved };
      const updated = await store.saveProfile(patch, true);
      if (this._unloaded) return;
      this._profile = updated || Object.assign({}, profile, patch);
      if (getApp() && getApp().globalData) getApp().globalData.profile = this._profile;
      wx.hideLoading();
      this.setData({ momoAvatar: saved.indexOf('cloud://') === 0 ? tempPath : saved });
    } catch (error) {
      wx.hideLoading();
      console.error('[mine] 头像上传失败', error);
      wx.showToast({ title: uploadedOk ? '保存失败' : images.errorTitle(error), icon: 'none' });
    }
  },

  // ---------------- 状态 ----------------

  buildStatusRow(profile, courses, who) {
    const resolved = status.resolvePersonStatus(profile, courses, who, new Date());
    const parts = [];
    if (resolved.note) parts.push(resolved.note);
    if (resolved.remain) parts.push(resolved.remain);
    else if (resolved.autoTag) parts.push(resolved.autoTag);
    return {
      hasStatus: resolved.hasStatus,
      isManual: resolved.isManual,
      manualKind: resolved.manualKind,
      icon: resolved.icon,
      text: resolved.hasStatus ? resolved.text : '未设置',
      note: resolved.note || '',
      meta: parts.join(' · '),
    };
  },

  goStatusHistory: function () {
    wx.navigateTo({ url: '/pages/status-history/status-history' });
  },

  goMessage: function () {
    wx.navigateTo({ url: '/pages/message/message' });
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

  openStatusSheet: function (e) {
    const who = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.who) || 'momo';
    if (who !== 'momo') return;
    const cur = this.data.myStatus || {};
    const isCustom = cur.isManual && cur.manualKind === 'custom';
    const kind = cur.isManual ? cur.manualKind : 'idle';
    const opt = isCustom ? null : (status.findStatus(kind) || status.findStatus('idle'));
    const customIcon = isCustom && status.isValidIcon(cur.icon) ? cur.icon : 'sparkles';
    const customText = isCustom ? String(cur.text || '').trim() : '';
    motion.openSheet(this, 'editingStatus', {
      statusDraftKind: isCustom ? 'custom' : (opt ? opt.kind : 'idle'),
      statusDraftIcon: isCustom ? customIcon : (opt ? opt.icon : 'sun'),
      statusDraftLabel: isCustom ? (customText || '自定义') : (opt ? opt.text : '空闲'),
      statusCustomIcon: customIcon,
      statusCustomText: customText,
      statusDraftNote: cur.isManual ? (cur.note || '') : '',
    });
  },

  closeStatusSheet: function () {
    motion.closeSheet(this, 'editingStatus');
  },

  selectStatus: function (e) {
    const kind = e.currentTarget.dataset.kind;
    const opt = status.findStatus(kind);
    if (!opt) return;
    this.setData({
      statusDraftKind: opt.kind,
      statusDraftIcon: opt.icon,
      statusDraftLabel: opt.text,
      statusDraftNote: opt.kind === 'idle' ? '' : this.data.statusDraftNote,
    });
  },

  selectCustomStatus: function () {
    const icon = status.isValidIcon(this.data.statusCustomIcon) ? this.data.statusCustomIcon : 'sparkles';
    const text = String(this.data.statusCustomText || '').trim();
    this.setData({
      statusDraftKind: 'custom',
      statusDraftIcon: icon,
      statusDraftLabel: text || '自定义',
    });
  },

  selectCustomIcon: function (e) {
    const icon = e.currentTarget.dataset.icon;
    if (!status.isValidIcon(icon)) return;
    const patch = { statusCustomIcon: icon };
    if (this.data.statusDraftKind === 'custom') {
      patch.statusDraftIcon = icon;
    }
    this.setData(patch);
  },

  onCustomTextInput: function (e) {
    const val = e.detail.value;
    const patch = { statusCustomText: val };
    if (this.data.statusDraftKind === 'custom') {
      patch.statusDraftLabel = String(val || '').trim() || '自定义';
    }
    this.setData(patch);
  },

  onStatusNoteInput: function (e) {
    this.setData({ statusDraftNote: e.detail.value });
  },

  clearStatusNote: function () {
    this.setData({ statusDraftNote: '' });
  },

  saveStatus() {
    if (this.data.statusDraftKind === 'custom') {
      const text = String(this.data.statusCustomText || '').trim();
      if (!text) {
        wx.showToast({ title: '请输入名称', icon: 'none' });
        return;
      }
      const icon = status.isValidIcon(this.data.statusCustomIcon) ? this.data.statusCustomIcon : 'sparkles';
      return this.updateStatus({ kind: 'custom', text: text, icon: icon });
    }
    const opt = status.findStatus(this.data.statusDraftKind) || status.findStatus('idle');
    if (!opt) return;
    return opt.kind === 'idle' ? this.clearStatus() : this.updateStatus(opt);
  },

  clearStatus(e) {
    const who = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.who) || 'momo';
    if (who !== 'momo') return;
    return this.updateStatus(null);
  },

  async updateStatus(opt) {
    if (this._savingStatus) return;
    this._savingStatus = true;
    const clearing = !opt;
    try {
      this._refreshSeq = (this._refreshSeq || 0) + 1;
      const latest = await store.saveMyStatus(opt, this.data.statusDraftNote);
      if (this._unloaded) return;
      this._profile = latest;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      const myStatus = this.buildStatusRow(latest, this._courses || [], 'momo');
      motion.closeSheet(this, 'editingStatus', {
        myStatus: myStatus,
        conceptMomoState: this.conceptStateOf(myStatus),
      });
      if (clearing) wx.showToast({ title: '已清除', icon: 'none' });
    } catch (error) {
      console.error('[mine] 更新状态失败', error);
      wx.showToast({ title: clearing ? '清除失败' : '保存失败', icon: 'none' });
    } finally {
      this._savingStatus = false;
    }
  },

  // ---------------- 作息 ----------------

  editSchedule: function (e) {
    const who = e.currentTarget.dataset.who;
    if (who !== 'momo') return;
    const profile = this._profile || store.DEFAULT_PROFILE;
    const state = scheduleEditor.buildEditorState(profile.scheduleMomo, profile.termStartMomo);

    motion.openSheet(this, 'editingSchedule', Object.assign({ editingSchedule: who }, state));
  },

  closeSchedule: function () {
    motion.closeSheet(this, 'editingSchedule', { editingSchedule: '' });
  },

  ...scheduleEditor.methods,

  async saveSchedule() {
    if (this._savingSchedule) return;
    const who = this.data.editingSchedule;
    if (who !== 'momo') return;

    const check = scheduleEditor.extractAndValidate(this.data.scheduleRows);
    if (!check.ok) {
      return wx.showToast({ title: check.message, icon: 'none' });
    }

    this._savingSchedule = true;
    wx.showLoading({ title: '保存中', mask: true });
    try {
      this._refreshSeq = (this._refreshSeq || 0) + 1;
      const profile = this._profile || (await store.loadProfile());
      const patch = { scheduleMomo: check.schedule, termStartMomo: this.data.termStartDate || '' };
      const saved = await store.saveProfile(patch, true);
      if (this._unloaded) return;
      const latest = saved || Object.assign({}, profile, patch);
      this._profile = latest;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      const myStatus = this.buildStatusRow(latest, this._courses || [], 'momo');
      wx.hideLoading();
      motion.closeSheet(this, 'editingSchedule', {
        editingSchedule: '',
        momoMeta: this.metaOf(latest.scheduleMomo),
        conceptMomoMeta: this.conceptMetaOf(latest.scheduleMomo),
        myStatus: myStatus,
        conceptMomoState: this.conceptStateOf(myStatus),
      });
    } catch (error) {
      wx.hideLoading();
      console.error('[mine] 保存作息失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    } finally {
      this._savingSchedule = false;
    }
  },

  // ---------------- 配对空间 ----------------

  copyInviteCode: function () {
    const code = this.data.inviteCode;
    if (!code) return;
    wx.setClipboardData({ data: code });
  },

  async refreshInviteCode() {
    if (this.data.pairBusy || !this.data.cloudReady || this.data.partnerJoined) return;
    this.setData({ pairBusy: true });
    try {
      const inviteCode = await store.regenerateCode();
      this.setData({ inviteCode: inviteCode });
      wx.showToast({ title: '已更换', icon: 'none' });
    } catch (error) {
      wx.showToast({ title: error.message || '更换失败', icon: 'none' });
    } finally {
      this.setData({ pairBusy: false });
    }
  },

  async retryPairConnection() {
    if (this.data.pairBusy) return;
    this.setData({ pairBusy: true });
    try {
      store.setLocalBypass(false);
      await this.refresh();
    } finally {
      this.setData({ pairBusy: false });
    }
  },

  async leaveSpace() {
    const coupleId = store.getCoupleId();
    if (this.data.pairBusy || !this.data.cloudReady || !coupleId) return;
    this.setData({ pairBusy: true });
    try {
      if (!await confirmLeaveSpace({ partnerJoined: this.data.partnerJoined })) return;
      if (store.getCoupleId() !== coupleId) {
        wx.showToast({ title: '配对空间已变化，请重试', icon: 'none' });
        return;
      }
      wx.showLoading({ title: '解除中', mask: true });
      try {
        await store.leaveSpace();
      } finally {
        wx.hideLoading();
      }
      getApp().globalData.profile = null;
      wx.reLaunch({ url: '/pages/pair/pair' });
    } catch (error) {
      wx.showToast({ title: error.message || '解除失败', icon: 'none' });
    } finally {
      this.setData({ pairBusy: false });
    }
  },
});
