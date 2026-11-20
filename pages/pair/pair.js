const store = require('../../utils/store.js');
const theme = require('../../utils/theme.js');

Page({
  data: {
    loading: true,
    busy: false,
    cloudReady: false,
    cloudError: '',
    paired: false,
    partnerJoined: false,
    inviteCode: '',
    joinCode: '',
    hasIncomingCode: false,
    themeStyle: theme.buildThemeStyle('oat'),
    skinKey: theme.DEFAULT_SKIN,
    myTint: 'oat',
  },

  onLoad: function (options) {
    const t0 = theme.applyFromProfile(null);
    const patch = {
      themeStyle: t0.themeStyle,
      skinKey: t0.skinKey,
      myTint: t0.myTint,
    };
    const raw = (options && (options.inviteCode || options.code)) || '';
    const code = decodeURIComponent(String(raw)).trim().toUpperCase();
    if (code) {
      this._incomingCode = code;
      patch.joinCode = code;
      patch.hasIncomingCode = true;
    }
    this.setData(patch);
    theme.syncNavBar(t0.myTheme);
    this.initSession(false);
  },

  onShow: function () {
    if (!this.data.loading && this.data.cloudReady && this.data.paired && !this.data.partnerJoined) {
      this.initSession(true);
    }
  },

  async initSession(force) {
    try {
      const session = await store.ensureSession(Boolean(force));
      const app = getApp();
      if (app && app.globalData) {
        app.globalData.cloudReady = session.cloudReady;
        app.globalData.modeChecked = true;
        if (session.profile) app.globalData.profile = session.profile;
      }

      if (session.cloudReady && session.paired) {
        const entered = store.hasSpaceEntered(session.coupleId);
        // 若另一半刚加入或自己此前已点过进入小屋，且并非带着新匹配码点开分享卡片，直接进首页
        if (session.partnerJoined || (entered && !this._incomingCode)) {
          wx.reLaunch({ url: '/pages/main/main' });
          return;
        }
      }

      const t = theme.applyFromProfile(session && session.profile);
      theme.syncNavBar(t.myTheme);
      this.setData({
        loading: false,
        cloudReady: Boolean(session.cloudReady),
        cloudError: session.cloudError || '',
        paired: Boolean(session.paired),
        partnerJoined: Boolean(session.partnerJoined),
        inviteCode: session.inviteCode || '',
        themeStyle: t.themeStyle,
        skinKey: t.skinKey,
        myTint: t.myTint,
      });
    } catch (error) {
      console.error('[pair] 会话检查失败', error);
      this.setData({
        loading: false,
        cloudReady: false,
        cloudError: '连接失败',
      });
    }
  },

  onCodeInput: function (e) {
    const val = String((e && e.detail && e.detail.value) || '').trim().toUpperCase();
    this.setData({ joinCode: val });
  },

  async createSpace() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    wx.showLoading({ title: '创建中', mask: true });
    try {
      const session = await store.createSpace();
      const app = getApp();
      if (app && app.globalData && session.profile) {
        app.globalData.profile = session.profile;
      }
      wx.hideLoading();
      this.setData({
        busy: false,
        paired: true,
        partnerJoined: Boolean(session.partnerJoined),
        inviteCode: session.inviteCode || '',
      });
    } catch (error) {
      wx.hideLoading();
      this.setData({ busy: false });
      wx.showToast({ title: error.message || '创建失败', icon: 'none' });
    }
  },

  async joinByCode() {
    if (this.data.busy) return;
    const code = String(this.data.joinCode || '').trim().toUpperCase();
    if (!code) {
      return wx.showToast({ title: '请输入匹配码', icon: 'none' });
    }
    this.setData({ busy: true });
    wx.showLoading({ title: '配对中', mask: true });
    try {
      const session = await store.joinSpace(code);
      const app = getApp();
      if (app && app.globalData && session.profile) {
        app.globalData.profile = session.profile;
      }
      wx.hideLoading();
      this.setData({ busy: false });
      wx.showToast({ title: '配对成功', icon: 'success' });
      setTimeout(function () {
        wx.reLaunch({ url: '/pages/main/main' });
      }, 350);
    } catch (error) {
      wx.hideLoading();
      this.setData({ busy: false });
      wx.showToast({ title: error.message || '加入失败', icon: 'none' });
    }
  },

  copyCode: function () {
    const code = this.data.inviteCode;
    if (!code) return;
    wx.setClipboardData({ data: code });
  },

  async regenerateCode() {
    if (this.data.busy || this.data.partnerJoined) return;
    this.setData({ busy: true });
    try {
      const nextCode = await store.regenerateCode();
      this.setData({ busy: false, inviteCode: nextCode });
      wx.showToast({ title: '已更换', icon: 'none' });
    } catch (error) {
      this.setData({ busy: false });
      wx.showToast({ title: error.message || '更换失败', icon: 'none' });
    }
  },

  enterHome: function () {
    const coupleId = store.getCoupleId();
    if (coupleId) store.markSpaceEntered(coupleId);
    wx.reLaunch({ url: '/pages/main/main' });
  },

  leaveSpace: function () {
    const self = this;
    wx.showModal({
      title: '退出空间？',
      confirmText: '退出',
      confirmColor: '#944D53',
      success: async function (res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '处理中', mask: true });
        try {
          await store.leaveSpace();
          wx.hideLoading();
          self.setData({
            paired: false,
            partnerJoined: false,
            inviteCode: '',
          });
        } catch (error) {
          wx.hideLoading();
          wx.showToast({ title: error.message || '退出失败', icon: 'none' });
        }
      },
    });
  },

  retryCloud: function () {
    this.setData({ loading: true });
    this.initSession(true);
  },

  enterLocal: function () {
    store.setLocalBypass(true);
    wx.reLaunch({ url: '/pages/main/main' });
  },
});
