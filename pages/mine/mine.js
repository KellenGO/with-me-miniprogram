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
    inviteCode: '',
    partnerJoined: false,
    daysTogether: 0,
    startDateText: '',
    today: '',

    themeStyle: theme.buildThemeStyle('oat'),
    myTint: 'oat',
    taTint: 'rose',
    myTheme: 'oat',
    taTheme: 'rose',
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
    draftTaName: '',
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
    editingStatus: false,
    statusDraftKind: 'idle',
    statusDraftIcon: 'sun',
    statusDraftLabel: '空闲',
    statusDraftNote: '',
    statusGroups: status.STATUS_GROUPS,

    editingSchedule: '',
    scheduleRows: [],
    schedPresets: periods.SCHEDULE_PRESETS,
    schedBuilderOpen: false,
    schedBuilder: {
      morningCount: 4,
      morningStart: '08:00',
      afternoonCount: 4,
      afternoonStart: '14:00',
      eveningCount: 3,
      eveningStart: '18:30',
      lessonMinutes: 50,
      breakMinutes: 10,
      bigBreakMinutes: 20,
    },
  },

  onLoad: function () {
    const t0 = this.applyThemeState(null);
    this.setData(Object.assign({ today: time.formatDate(new Date()) }, t0));
    theme.syncNavBar(t0.myTheme);
    this.refresh();
  },

  onShow: function () {
    if (!this.data.loading) this.refresh();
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
      taTheme: t.taTheme,
      skinKey: t.skinKey,
      // 四套概念皮肤走 concepts.wxml 的版式，其余（stickers）仍是旧版式
      conceptLayout: theme.hasConceptLayout(t.skinKey),
      // 概念版页头标题四套皮肤都是「我的」，这里仍由皮肤重算一次，
      // 方便以后像其他页那样换文案只改这一处。
      conceptTitle: CONCEPT_TITLE[t.skinKey] || CONCEPT_TITLE.village,
    };
  },

  async refresh() {
    try {
      const session = await store.ensureSession(true);
      const cloudReady = Boolean(session && session.cloudReady);
      if (cloudReady && !session.paired) {
        wx.reLaunch({ url: '/pages/pair/pair' });
        return;
      }
      const results = await Promise.all([
        store.loadProfile(),
        store.fetchAll('course').catch(function () { return []; }),
      ]);
      const profile = results[0];
      const courses = results[1];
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
      this.setData(Object.assign({
        loading: false,
        daysTogether: time.daysTogether(profile.startDate, new Date()),
        startDateText: time.fullDateText(profile.startDate),
        momoName: profile.momoName || '我',
        taName: profile.taName || 'Ta',
        momoAvatar: profile.momoAvatar || '',
        taAvatar: profile.taAvatar || '',
        momoBio: profile.momoBio || '',
        taBio: profile.taBio || '',
        momoGender: profile.momoGender || '',
        taGender: profile.taGender || '',
        draftMomoName: profile.momoName || '我',
        draftTaName: profile.taName || 'Ta',
        draftMomoBio: profile.momoBio || '',
        draftMomoGender: profile.momoGender || '',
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
        inviteCode: (session && session.inviteCode) || profile.inviteCode || '',
        partnerJoined: Boolean((session && session.partnerJoined) || profile.partnerJoined),
      }, themePatch));
    } catch (error) {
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

  // ---------------- 性别与主题皮肤 ----------------

  async pickGender(e) {
    const gender = e.currentTarget.dataset.gender;
    if (gender !== 'male' && gender !== 'female') return;
    const profile = this._profile || (await store.loadProfile());
    if (profile.momoGender === gender) return;

    try {
      const patch = { momoGender: gender };
      const saved = await store.saveProfile(patch, true);
      const latest = saved || Object.assign({}, profile, patch);
      this._profile = latest;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      this.setData({
        momoGender: latest.momoGender || '',
        draftMomoGender: latest.momoGender || '',
      });
    } catch (error) {
      console.error('[mine] 保存性别失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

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
    this.setData({
      editingProfile: true,
      draftMomoName: name,
      draftMomoBio: bio,
      draftMomoGender: gender,
    });
  },

  closeProfileSheet: function () {
    this.setData({ editingProfile: false });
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

  onTaNameInput: function (e) {
    this._draftTa = e.detail.value;
    this.setData({ draftTaName: e.detail.value });
  },

  onMomoBioInput: function (e) {
    this._draftMomoBio = e.detail.value;
    this.setData({ draftMomoBio: e.detail.value });
  },

  async saveProfileSheet() {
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

    const profile = this._profile || (await store.loadProfile());

    if (
      profile.momoName === momoName &&
      (profile.momoBio || '') === momoBio &&
      (profile.momoGender || '') === nextGender
    ) {
      this.setData({ editingProfile: false });
      return;
    }

    try {
      const patch = { momoName: momoName, momoBio: momoBio, momoGender: nextGender };
      const saved = await store.saveProfile(patch, true);
      const latest = saved || Object.assign({}, profile, patch);
      this._profile = latest;
      this._draftMomo = momoName;
      this._draftMomoBio = momoBio;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      this.setData({
        editingProfile: false,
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
    }
  },

  async saveBio() {
    const raw = this._draftMomoBio !== undefined ? this._draftMomoBio : this.data.draftMomoBio;
    const momoBio = String(raw || '').trim().slice(0, 32);

    const profile = this._profile || (await store.loadProfile());
    if ((profile.momoBio || '') === momoBio) return;

    try {
      const patch = { momoBio: momoBio };
      const saved = await store.saveProfile(patch, true);
      const latest = saved || Object.assign({}, profile, patch);
      this._profile = latest;
      this._draftMomoBio = momoBio;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      this.setData({ momoBio: momoBio, draftMomoBio: momoBio });
    } catch (error) {
      console.error('[mine] 存签名失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  async saveName() {
    const momoName = String(this._draftMomo || this.data.draftMomoName || '').trim();
    const taName = String(this._draftTa || this.data.draftTaName || '').trim();
    if (momoName === '' || taName === '') return;

    const profile = this._profile || (await store.loadProfile());
    if (profile.momoName === momoName && profile.taName === taName) return;

    try {
      const patch = { momoName: momoName, taName: taName };
      const saved = await store.saveProfile(patch, true);
      const latest = saved || Object.assign({}, profile, patch);
      this._profile = latest;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      this.setData({ momoName: momoName, taName: taName });
    } catch (error) {
      console.error('[mine] 存昵称失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  flushNames() {
    const profile = this._profile;
    if (profile) {
      const bioRaw = this._draftMomoBio !== undefined ? this._draftMomoBio : this.data.draftMomoBio;
      const momoBio = String(bioRaw || '').trim().slice(0, 32);
      if ((profile.momoBio || '') !== momoBio) this.saveBio();
    }
    const momoName = String(this._draftMomo || this.data.draftMomoName || '').trim();
    const taName = String(this._draftTa || this.data.draftTaName || '').trim();
    if (momoName === '' || taName === '') return;
    if (!profile) return;
    if (profile.momoName === momoName && profile.taName === taName) return;
    this.saveName();
  },

  // ---------------- 日期：选完即保存 ----------------

  async onStartDateChange(e) {
    const value = e.detail.value;
    if (!time.parseDate(value)) return;

    const profile = this._profile || (await store.loadProfile());
    if (profile.startDate === value) return;

    try {
      const patch = { startDate: value };
      const saved = await store.saveProfile(patch, true);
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

    const profile = this._profile || (await store.loadProfile());

    wx.showLoading({ title: '上传中', mask: true });
    try {
      const cloudPath = 'avatars/me-' + store.newId() + '.jpg';
      const saved = await images.save(tempPath, cloudPath);
      const patch = { momoAvatar: saved };
      const updated = await store.saveProfile(patch, true);
      this._profile = updated || Object.assign({}, profile, patch);
      if (getApp() && getApp().globalData) getApp().globalData.profile = this._profile;
      wx.hideLoading();
      this.setData({ momoAvatar: saved });
    } catch (error) {
      wx.hideLoading();
      console.error('[mine] 头像上传失败', error);
      wx.showToast({ title: images.errorTitle(error), icon: 'none' });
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
    const kind = cur.isManual ? cur.manualKind : 'idle';
    const opt = status.findStatus(kind) || status.findStatus('idle');
    this.setData({
      editingStatus: true,
      statusDraftKind: opt ? opt.kind : 'idle',
      statusDraftIcon: opt ? opt.icon : 'sun',
      statusDraftLabel: opt ? opt.text : '空闲',
      statusDraftNote: cur.isManual ? (cur.note || '') : '',
    });
  },

  closeStatusSheet: function () {
    this.setData({ editingStatus: false });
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

  onStatusNoteInput: function (e) {
    this.setData({ statusDraftNote: e.detail.value });
  },

  clearStatusNote: function () {
    this.setData({ statusDraftNote: '' });
  },

  async saveStatus() {
    const opt = status.findStatus(this.data.statusDraftKind) || status.findStatus('idle');
    if (!opt) return;
    if (opt.kind === 'idle') {
      await this.clearStatus();
      return;
    }
    try {
      const profile = this._profile || (await store.loadProfile());
      status.applyManualStatus(profile, 'momo', opt, this.data.statusDraftNote);
      const saved = await store.saveProfile(profile);
      const latest = saved || profile;
      this._profile = latest;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      this.setData({
        editingStatus: false,
        myStatus: this.buildStatusRow(latest, this._courses || [], 'momo'),
      });
    } catch (error) {
      console.error('[mine] 保存状态失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  async clearStatus(e) {
    const who = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.who) || 'momo';
    if (who !== 'momo') return;
    try {
      const profile = this._profile || (await store.loadProfile());
      status.clearManualStatus(profile, 'momo');
      const saved = await store.saveProfile(profile);
      const latest = saved || profile;
      this._profile = latest;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      this.setData({
        editingStatus: false,
        myStatus: this.buildStatusRow(latest, this._courses || [], 'momo'),
      });
      wx.showToast({ title: '已清除', icon: 'none' });
    } catch (error) {
      console.error('[mine] 重置状态失败', error);
      wx.showToast({ title: '清除失败', icon: 'none' });
    }
  },

  // ---------------- 作息 ----------------

  editSchedule: function (e) {
    const who = e.currentTarget.dataset.who;
    if (who !== 'momo') return;
    const profile = this._profile || store.DEFAULT_PROFILE;
    const state = scheduleEditor.buildEditorState(profile.scheduleMomo);

    this.setData(Object.assign({ editingSchedule: who }, state));
  },

  closeSchedule: function () {
    this.setData({ editingSchedule: '' });
  },

  toggleSchedBuilder: function () {
    this.setData({ schedBuilderOpen: !this.data.schedBuilderOpen });
  },

  pickSchedPreset: function (e) {
    const key = e.currentTarget.dataset.key;
    const res = scheduleEditor.applyPreset(key);
    if (res) this.setData(res);
  },

  onBuilderTime: function (e) {
    const field = e.currentTarget.dataset.field;
    const key = 'schedBuilder.' + field;
    this.setData({ [key]: e.detail.value });
  },

  stepBuilderVal: function (e) {
    const field = e.currentTarget.dataset.field;
    const delta = Number(e.currentTarget.dataset.delta) || 0;
    const min = Number(e.currentTarget.dataset.min);
    const max = Number(e.currentTarget.dataset.max);
    const cur = Number(this.data.schedBuilder[field]) || 0;
    const next = Math.max(min, Math.min(max, cur + delta));
    const key = 'schedBuilder.' + field;
    this.setData({ [key]: next });
  },

  applyScheduleBuilder: function () {
    const res = scheduleEditor.applyBuilder(this.data.schedBuilder);
    this.setData(Object.assign({ schedBuilderOpen: false }, res));
    wx.showToast({ title: '已生成 ' + res.scheduleRows.length + ' 节', icon: 'none' });
  },

  onPeriodStart: function (e) {
    const i = Number(e.currentTarget.dataset.i);
    this.setData({
      scheduleRows: scheduleEditor.updatePeriodStart(this.data.scheduleRows, i, e.detail.value),
    });
  },

  onPeriodEnd: function (e) {
    const i = Number(e.currentTarget.dataset.i);
    this.setData({
      scheduleRows: scheduleEditor.updatePeriodEnd(this.data.scheduleRows, i, e.detail.value),
    });
  },

  addPeriodRow: function () {
    const res = scheduleEditor.addPeriod(this.data.scheduleRows);
    if (res.error) return wx.showToast({ title: res.error, icon: 'none' });
    this.setData({ scheduleRows: res.rows });
  },

  removePeriodRow: function (e) {
    const i = Number(e.currentTarget.dataset.i);
    const res = scheduleEditor.removePeriod(this.data.scheduleRows, i);
    if (res.error) return wx.showToast({ title: res.error, icon: 'none' });
    this.setData({ scheduleRows: res.rows });
  },

  resetSchedule: function () {
    const who = this.data.editingSchedule;
    if (!who) return;
    const self = this;
    const profile = this._profile || {};
    const defaultKey = profile.myRole === 'B' ? 'ta' : 'momo';
    wx.showModal({
      title: '恢复默认作息？',
      content: '恢复默认时间，保存后生效',
      confirmText: '恢复',
      success: function (res) {
        if (!res.confirm) return;
        const schedule = periods.defaultSchedule(defaultKey);
        self.setData(scheduleEditor.buildEditorState(schedule));
      },
    });
  },

  async saveSchedule() {
    const who = this.data.editingSchedule;
    if (!who) return;

    const check = scheduleEditor.extractAndValidate(this.data.scheduleRows);
    if (!check.ok) {
      return wx.showToast({ title: check.message, icon: 'none' });
    }

    wx.showLoading({ title: '保存中', mask: true });
    try {
      const profile = this._profile || (await store.loadProfile());
      const patch = { [who === 'ta' ? 'scheduleTa' : 'scheduleMomo']: check.schedule };
      const saved = await store.saveProfile(patch, true);
      this._profile = saved || Object.assign({}, profile, patch);
      if (getApp() && getApp().globalData) getApp().globalData.profile = this._profile;
      wx.hideLoading();
      this.setData({ editingSchedule: '' });
      this.refresh();
    } catch (error) {
      wx.hideLoading();
      console.error('[mine] 保存作息失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  // ---------------- 配对空间 ----------------

  copyInviteCode: function () {
    const code = this.data.inviteCode;
    if (!code) return;
    wx.setClipboardData({ data: code });
  },

  leaveSpace: function () {
    wx.showModal({
      title: '解除配对？',
      content: '解除后可重新创建或输入匹配码加入空间',
      confirmText: '解除',
      confirmColor: '#944D53',
      success: async function (res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '处理中', mask: true });
        try {
          await store.leaveSpace();
          getApp().globalData.profile = null;
          wx.hideLoading();
          wx.reLaunch({ url: '/pages/pair/pair' });
        } catch (error) {
          wx.hideLoading();
          wx.showToast({ title: error.message || '操作失败', icon: 'none' });
        }
      },
    });
  },

  goPair: function () {
    store.setLocalBypass(false);
    wx.reLaunch({ url: '/pages/pair/pair' });
  },
});
