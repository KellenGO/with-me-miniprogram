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
    pairBusy: false,
    encryptionMigrationAvailable: false,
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
    statusDraftNote: '',
    statusGroups: status.STATUS_GROUPS,

    editingSchedule: '',
    editingScheduleMounted: false,
    editingScheduleVisible: false,
    ...scheduleEditor.initialData(),
  },

  onLoad: function () {
    const t0 = this.applyThemeState(null);
    this.setData(Object.assign({ today: time.formatDate(new Date()) }, t0));
    theme.syncNavBar(t0.myTheme);
    this.refresh();
  },

  onUnload: function () {
    motion.clearTimers(this);
  },

  noop: function () {},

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
      if (session && session.encryptionProtected) {
        this.setData({ cloudReady, partnerJoined: session.partnerJoined, encryptionMigrationAvailable: session.encryptionMigrationAvailable });
      }
      const results = await Promise.all([
        store.loadProfile(),
        store.fetchAll('course').catch(function () { return []; }),
      ]);
      const profile = results[0];
      const courses = results[1];
      const mediaUrls = await store.getMediaUrls([profile.momoAvatar, profile.taAvatar]);
      const resolve = function (src) {
        return (src && mediaUrls.get(src)) || src || '';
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
      this.setData(Object.assign({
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
        draftMomoName: profile.momoName || '我',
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
        cloudError: cloudReady ? '' : (session && session.cloudError) || '',
        inviteCode: (session && session.inviteCode) || profile.inviteCode || '',
        partnerJoined: Boolean((session && session.partnerJoined) || profile.partnerJoined),
        encryptionMigrationAvailable: Boolean(session && session.encryptionMigrationAvailable),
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
      motion.closeSheet(this, 'editingProfile');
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
    }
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
      this.setData({ momoAvatar: saved.indexOf('cloud://') === 0 ? tempPath : saved });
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
    motion.openSheet(this, 'editingStatus', {
      statusDraftKind: opt ? opt.kind : 'idle',
      statusDraftIcon: opt ? opt.icon : 'sun',
      statusDraftLabel: opt ? opt.text : '空闲',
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

  onStatusNoteInput: function (e) {
    this.setData({ statusDraftNote: e.detail.value });
  },

  clearStatusNote: function () {
    this.setData({ statusDraftNote: '' });
  },

  saveStatus() {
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
    const clearing = !opt;
    try {
      const latest = await store.saveMyStatus(opt, this.data.statusDraftNote);
      this._profile = latest;
      if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
      motion.closeSheet(this, 'editingStatus', {
        myStatus: this.buildStatusRow(latest, this._courses || [], 'momo'),
      });
      if (clearing) wx.showToast({ title: '已清除', icon: 'none' });
    } catch (error) {
      console.error('[mine] 更新状态失败', error);
      wx.showToast({ title: clearing ? '清除失败' : '保存失败', icon: 'none' });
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
    const who = this.data.editingSchedule;
    if (!who) return;

    const check = scheduleEditor.extractAndValidate(this.data.scheduleRows);
    if (!check.ok) {
      return wx.showToast({ title: check.message, icon: 'none' });
    }

    wx.showLoading({ title: '保存中', mask: true });
    try {
      const profile = this._profile || (await store.loadProfile());
      const patch = who === 'ta'
        ? { scheduleTa: check.schedule }
        : { scheduleMomo: check.schedule, termStartMomo: this.data.termStartDate || '' };
      const saved = await store.saveProfile(patch, true);
      this._profile = saved || Object.assign({}, profile, patch);
      if (getApp() && getApp().globalData) getApp().globalData.profile = this._profile;
      wx.hideLoading();
      motion.closeSheet(this, 'editingSchedule', { editingSchedule: '' });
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

  async prepareEncryption() {
    if (this.data.pairBusy || !this.data.partnerJoined) return;
    this.setData({ pairBusy: true });
    try {
      const setup = await store.encryptionSetup();
      let status = await setup.status();
      if (status.state === 'enable') status = await setup.register();
      if (status.state === 'waiting') {
        wx.showToast({ title: '等待对方登记设备', icon: 'none' });
        return;
      }
      if (status.state === 'restore') {
        const input = await wx.showModal({ title: '恢复设备', editable: true, placeholderText: '恢复码' });
        if (input.confirm) await setup.restore(input.content);
        return;
      }
      if (status.state === 'verify') {
        const input = await wx.showModal({ title: '核对双方设备', content: status.code, editable: true, placeholderText: '对方设备的核对码' });
        if (input.confirm) {
          await setup.verify(input.content);
          wx.showToast({ title: '设备已核对', icon: 'none' });
        }
        return;
      }
      const option = await wx.showActionSheet({ itemList: ['复制恢复码', '准备密文副本'] });
      if (option.tapIndex === 0) {
        await wx.setClipboardData({ data: await setup.backup() });
      } else if (option.tapIndex === 1) {
        wx.showLoading({ title: '核对密文副本', mask: true });
        let result;
        try {
          result = await setup.prepareCopies();
          result.summaries = await setup.reviewCopies();
        } finally {
          wx.hideLoading();
        }
        const blocked = result.blocked ? '\n' + result.blocked + ' 项旧数据待处理' : '';
        const media = result.mediaRecords ? '\n其中 ' + result.mediaRecords + ' 条含图片' : '';
        const counts = result.summaries.map(side => side.count + '/' + side.total).join(' · ');
        await wx.showModal({ title: '密文副本', content: '已核对 ' + result.count + ' 条' + blocked + media + '\n双方进度 ' + counts, showCancel: false });
      }
    } catch (error) {
      if (!/cancel/i.test(String(error && error.errMsg || ''))) {
        wx.showToast({ title: error.message || '加密准备失败', icon: 'none' });
      }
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
