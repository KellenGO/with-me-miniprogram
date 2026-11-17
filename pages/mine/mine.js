/**
 * 我的页：两个人的资料、性别与主题色、各自的作息。
 *
 * 交互原则：改了就是保存了（无保存按钮）。
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const periods = require('../../utils/periods.js');
const images = require('../../utils/images.js');
const theme = require('../../utils/theme.js');
const scheduleEditor = require('../../utils/schedule-editor.js');

Page({
  data: {
    loading: true,
    cloudReady: false,
    inviteCode: '',
    partnerJoined: false,
    daysTogether: 0,
    startDateText: '',
    today: '',

    themeStyle: theme.buildThemeStyle('blue', 'pink'),
    myTint: 'accent',
    taTint: 'pink',
    myTheme: 'blue',
    taTheme: 'pink',
    taThemeColor: theme.THEMES.pink.primary,
    themeList: theme.THEME_LIST,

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
    draftStartDate: '',

    momoMeta: '',
    taMeta: '',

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
    this.setData({ today: time.formatDate(new Date()) });
    this.refresh();
  },

  onShow: function () {
    if (!this.data.loading) this.refresh();
  },

  onHide: function () {
    this.flushNames();
  },

  onUnload: function () {
    this.flushNames();
  },

  onPullDownRefresh: function () {
    this.flushNames();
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
      taThemeColor: theme.getTheme(t.taTheme).primary,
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
      const profile = await store.loadProfile();
      const app = getApp();
      if (app && app.globalData) {
        app.globalData.cloudReady = cloudReady;
        app.globalData.profile = profile;
      }
      this._profile = profile;
      const themePatch = this.applyThemeState(profile);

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
        draftStartDate: profile.startDate || '',
        momoMeta: this.metaOf(profile.scheduleMomo),
        taMeta: this.metaOf(profile.scheduleTa),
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

  // ---------------- 性别与主题色：点选即保存 ----------------

  async pickGender(e) {
    const gender = e.currentTarget.dataset.gender;
    if (gender !== 'male' && gender !== 'female') return;
    const profile = this._profile || (await store.loadProfile());
    const curTheme = profile.momoTheme || '';
    const nextGender = profile.momoGender === gender ? profile.momoGender : gender;
    let nextTheme = curTheme;
    // 默认蓝/粉随性别切换；若用户已自选其它色则保留
    if (!curTheme || curTheme === 'blue' || curTheme === 'pink') {
      nextTheme = theme.defaultThemeForGender(nextGender, curTheme || 'blue');
    }
    if (profile.momoGender === nextGender && profile.momoTheme === nextTheme) return;

    profile.momoGender = nextGender;
    profile.momoTheme = nextTheme;
    try {
      const saved = await store.saveProfile(profile);
      const latest = saved || profile;
      this._profile = latest;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      const themePatch = this.applyThemeState(latest);
      this.setData(Object.assign({
        momoGender: latest.momoGender || '',
      }, themePatch));
    } catch (error) {
      console.error('[mine] 保存性别失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  async pickTheme(e) {
    const key = e.currentTarget.dataset.key;
    if (!theme.isValidTheme(key)) return;
    const profile = this._profile || (await store.loadProfile());
    if (profile.momoTheme === key) return;

    profile.momoTheme = key;
    try {
      const saved = await store.saveProfile(profile);
      const latest = saved || profile;
      this._profile = latest;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      this.setData(this.applyThemeState(latest));
    } catch (error) {
      console.error('[mine] 保存主题色失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  // ---------------- 昵称：失焦即保存 ----------------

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

  async saveBio() {
    const raw = this._draftMomoBio !== undefined ? this._draftMomoBio : this.data.draftMomoBio;
    const momoBio = String(raw || '').trim().slice(0, 32);

    const profile = this._profile || (await store.loadProfile());
    if ((profile.momoBio || '') === momoBio) return;

    profile.momoBio = momoBio;
    try {
      const saved = await store.saveProfile(profile);
      const latest = saved || profile;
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

    profile.momoName = momoName;
    profile.taName = taName;
    try {
      const saved = await store.saveProfile(profile);
      const latest = saved || profile;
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

    profile.startDate = value;
    try {
      const saved = await store.saveProfile(profile);
      const latest = saved || profile;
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
      profile.momoAvatar = saved;
      const updated = await store.saveProfile(profile);
      this._profile = updated || profile;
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

  async clearStatus(e) {
    const who = (e && e.currentTarget && e.currentTarget.dataset.who) || 'momo';
    if (who !== 'momo') return;
    const key = 'statusMomo';
    try {
      const profile = this._profile || (await store.loadProfile());
      profile[key] = { kind: 'idle', text: '', at: 0 };
      const saved = await store.saveProfile(profile);
      this._profile = saved || profile;
      if (getApp() && getApp().globalData) getApp().globalData.profile = this._profile;
      wx.showToast({ title: '已清除', icon: 'none' });
    } catch (error) {
      console.error('[mine] 重置状态失败', error);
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
      profile[who === 'ta' ? 'scheduleTa' : 'scheduleMomo'] = check.schedule;
      const saved = await store.saveProfile(profile);
      this._profile = saved || profile;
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
      confirmColor: '#b8607b',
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
