/**
 * 我的页：两个人的资料、各自的作息。
 *
 * 这一页的交互原则：**改了就是保存了**。
 * 原来有个「保存资料」按钮，但它既占地方又容易忘点 ——
 * 改完日期以为生效了，其实没点按钮。所以现在全部即时写入：
 *   昵称改完失焦就存、日期选完就存、头像换完就存。
 * 没有保存按钮，也就没有「忘记保存」这件事。
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const periods = require('../../utils/periods.js');
const images = require('../../utils/images.js');

Page({
  data: {
    loading: true,
    cloudReady: false,
    inviteCode: '',
    partnerJoined: false,
    daysTogether: 0,
    startDateText: '',
    today: '',

    momoName: '我',
    taName: 'Ta',
    momoAvatar: '',
    taAvatar: '',
    momoBio: '',
    taBio: '',
    draftMomoName: '',
    draftTaName: '',
    draftMomoBio: '',
    draftStartDate: '',

    // 作息摘要：上午几点开始、每节多长
    momoMeta: '',
    taMeta: '',

    editingSchedule: '',
    scheduleRows: [],
  },

  onLoad: function () {
    this.setData({ today: time.formatDate(new Date()) });
    this.refresh();
  },

  onShow: function () {
    if (!this.data.loading) this.refresh();
  },

  /** 页面被切走 / 返回上一页时，把还没落库的昵称存掉。 */
  onHide: function () {
    this.flushNames();
  },

  onUnload: function () {
    this.flushNames();
  },

  onPullDownRefresh: function () {
    this.flushNames();
    const self = this;
    this.refresh().then(function () {
      wx.stopPullDownRefresh();
    });
  },

  async refresh() {
    try {
      // 先确认云到底通不通，再决定页面上的提示
      const session = await store.ensureSession(true);
      const cloudReady = Boolean(session && session.cloudReady);
      if (cloudReady && !session.paired) {
        wx.reLaunch({ url: '/pages/pair/pair' });
        return;
      }
      const profile = await store.loadProfile();
      const app = getApp();
      if (app && app.globalData) app.globalData.cloudReady = cloudReady;
      this._profile = profile;

      this.setData({
        loading: false,
        daysTogether: time.daysTogether(profile.startDate, new Date()),
        startDateText: time.fullDateText(profile.startDate),
        momoName: profile.momoName || '我',
        taName: profile.taName || 'Ta',
        momoAvatar: profile.momoAvatar || '',
        taAvatar: profile.taAvatar || '',
        momoBio: profile.momoBio || '',
        taBio: profile.taBio || '',
        draftMomoName: profile.momoName || '我',
        draftTaName: profile.taName || 'Ta',
        draftMomoBio: profile.momoBio || '',
        draftStartDate: profile.startDate || '',
        momoMeta: this.metaOf(profile.scheduleMomo),
        taMeta: this.metaOf(profile.scheduleTa),
        cloudReady: cloudReady,
        inviteCode: (session && session.inviteCode) || profile.inviteCode || '',
        partnerJoined: Boolean((session && session.partnerJoined) || profile.partnerJoined),
      });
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

  /** 作息摘要：「8:00 起 · 每节 50 分钟」 */
  metaOf(schedule) {
    const list = schedule || [];
    if (list.length === 0) return '未设置';
    const first = list[0];
    const lesson = first.end - first.start;
    return periods.hhmm(first.start) + ' 起 · 每节 ' + lesson + ' 分钟';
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
      await store.saveProfile(profile);
      this._profile = profile;
      this._draftMomoBio = momoBio;
      getApp().globalData.profile = profile;
      this.setData({ momoBio: momoBio, draftMomoBio: momoBio });
    } catch (error) {
      console.error('[mine] 存签名失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  /** 昵称输入框失焦时落库。空名字不存，避免把名字清掉。 */
  async saveName() {
    // 直接把当前 draft 读出来存，不依赖 data 里的旧值
    const momoName = String(this._draftMomo || this.data.draftMomoName || '').trim();
    const taName = String(this._draftTa || this.data.draftTaName || '').trim();
    if (momoName === '' || taName === '') return;

    const profile = this._profile || (await store.loadProfile());
    if (profile.momoName === momoName && profile.taName === taName) return;

    profile.momoName = momoName;
    profile.taName = taName;
    try {
      await store.saveProfile(profile);
      this._profile = profile;
      getApp().globalData.profile = profile;
      this.setData({ momoName: momoName, taName: taName });
    } catch (error) {
      console.error('[mine] 存昵称失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  /**
   * 离开这一页时兜底保存一次。
   *
   * 为什么需要：`type="nickname"` 的输入框在真机上走的是微信的安全键盘，
   * 部分机型/版本下 bindblur 不一定准时触发；只靠失焦保存会漏数据。
   * 所以在页面隐藏、卸载、下拉刷新前都补一次。
   */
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
    // 不 await：页面都要走了，别卡住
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
      await store.saveProfile(profile);
      this._profile = profile;
      getApp().globalData.profile = profile;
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
      await store.saveProfile(profile);
      this._profile = profile;
      getApp().globalData.profile = profile;
      wx.hideLoading();
      this.setData({ momoAvatar: saved });
    } catch (error) {
      wx.hideLoading();
      console.error('[mine] 头像上传失败', error);
      wx.showToast({ title: images.errorTitle(error), icon: 'none' });
    }
  },

  /**
   * 把临时文件存到本地持久目录，返回可以长期使用的路径。
   * 已经有本地存档失败的情况也要兜住：失败就退回临时路径，这次能看到效果。
   */
  persistLocal(tempPath) {
    return new Promise(function (resolve) {
      wx.saveFile({
        tempFilePath: tempPath,
        success: function (res) {
          resolve(res.savedFilePath);
        },
        fail: function () {
          resolve(tempPath);
        },
      });
    });
  },

  // ---------------- 状态 ----------------

  async clearStatus(e) {
    const who = (e && e.currentTarget && e.currentTarget.dataset.who) || 'momo';
    if (who !== 'momo') return;
    const key = 'statusMomo';
    try {
      const profile = this._profile || (await store.loadProfile());
      profile[key] = { kind: 'idle', text: '', at: 0 };
      await store.saveProfile(profile);
      this._profile = profile;
      getApp().globalData.profile = profile;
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
    const schedule = profile.scheduleMomo;

    this.setData({
      editingSchedule: who,
      scheduleRows: schedule.map(function (p, i) {
        return {
          index: i + 1,
          start: p.start,
          end: p.end,
          startText: periods.hhmm(p.start),
          endText: periods.hhmm(p.end),
        };
      }),
    });
  },

  closeSchedule: function () {
    this.setData({ editingSchedule: '' });
  },

  onPeriodStart: function (e) {
    const i = Number(e.currentTarget.dataset.i);
    const rows = this.data.scheduleRows.slice();
    const row = rows[i];
    if (!row) return;

    const start = this.toMinutes(e.detail.value);
    // 结束时间跟着推，保持这一节的时长不变
    const duration = row.end - row.start;
    row.start = start;
    row.end = Math.min(start + duration, 24 * 60);
    row.startText = periods.hhmm(row.start);
    row.endText = periods.hhmm(row.end);
    rows[i] = row;
    this.setData({ scheduleRows: rows });
  },

  onPeriodEnd: function (e) {
    const i = Number(e.currentTarget.dataset.i);
    const rows = this.data.scheduleRows.slice();
    const row = rows[i];
    if (!row) return;

    const end = this.toMinutes(e.detail.value);
    row.end = end > row.start ? end : row.start + 5;
    row.endText = periods.hhmm(row.end);
    rows[i] = row;
    this.setData({ scheduleRows: rows });
  },

  toMinutes(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
    if (!m) return 0;
    return Number(m[1]) * 60 + Number(m[2]);
  },

  resetSchedule: function () {
    const who = this.data.editingSchedule;
    if (!who) return;
    const self = this;
    wx.showModal({
      title: '恢复默认作息？',
      content: '恢复默认时间，保存后生效',
      confirmText: '恢复',
      success: function (res) {
        if (!res.confirm) return;
        const schedule = periods.defaultSchedule(who);
        self.setData({
          scheduleRows: schedule.map(function (p, i) {
            return {
              index: i + 1,
              start: p.start,
              end: p.end,
              startText: periods.hhmm(p.start),
              endText: periods.hhmm(p.end),
            };
          }),
        });
      },
    });
  },

  async saveSchedule() {
    const who = this.data.editingSchedule;
    if (!who) return;

    const schedule = this.data.scheduleRows.map(function (r) {
      return { start: r.start, end: r.end };
    });

    for (let i = 0; i < schedule.length; i += 1) {
      if (schedule[i].end <= schedule[i].start) {
        return wx.showToast({
          title: '第 ' + (i + 1) + ' 节时间无效',
          icon: 'none',
        });
      }
    }

    wx.showLoading({ title: '保存中', mask: true });
    try {
      const profile = this._profile || (await store.loadProfile());
      profile[who === 'ta' ? 'scheduleTa' : 'scheduleMomo'] = schedule;
      await store.saveProfile(profile);
      this._profile = profile;
      getApp().globalData.profile = profile;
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

  onShareAppMessage: function () {
    const code = !this.data.partnerJoined ? (this.data.inviteCode || store.getInviteCode()) : '';
    return {
      title: code ? '邀请你加入 With ME（匹配码：' + code + '）' : 'With ME · 情侣空间',
      path: code ? '/pages/pair/pair?inviteCode=' + encodeURIComponent(code) : '/pages/pair/pair',
    };
  },
});
