const store = require('../../utils/store.js');
const theme = require('../../utils/theme.js');
const confirmLeaveSpace = require('../../utils/pair-confirm.js');

const PAIR_POLL_MS = 5000;

/** 概念版皮肤：页头插画（配对页的四种形态来自参考稿） */
const CONCEPT_ART = {
  village: '/images/journal/umbrella-pets.png',
  press: '/images/journal/camera-dog.png',
  comic: '/images/journal/back-to-back.png',
  fridge: '/images/journal/envelope-kitten.png',
};

function conceptArtOf(skinKey) {
  return CONCEPT_ART[skinKey] || CONCEPT_ART.village;
}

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
    canGoBack: false,
    themeStyle: theme.buildThemeStyle('oat'),
    skinKey: theme.DEFAULT_SKIN,
    myTint: 'oat',
    conceptLayout: false,
    pairArt: CONCEPT_ART.village,
  },

  onLoad: function (options) {
    this._sessionSeq = 0;
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    const t0 = theme.applyFromProfile(null);
    const patch = {
      canGoBack: Boolean(pages && pages.length > 1),
      themeStyle: t0.themeStyle,
      skinKey: t0.skinKey,
      myTint: t0.myTint,
      conceptLayout: theme.hasConceptLayout(t0.skinKey),
      pairArt: conceptArtOf(t0.skinKey),
    };
    const raw = (options && (options.inviteCode || options.code)) || '';
    let decoded = String(raw);
    try {
      decoded = decodeURIComponent(decoded);
    } catch (e) {
      /* 非法百分号编码时保留原始字符串 */
    }
    const code = decoded.trim().toUpperCase();
    if (code) {
      this._incomingCode = code;
      patch.joinCode = code;
    }
    this.setData(patch);
    theme.syncNavBar(t0.myTheme);
    this.initSession(false);
  },

  onShow: function () {
    this._visible = true;
    if (!this.data.loading && this.data.cloudReady && this.data.paired && !this.data.partnerJoined) {
      this.initSession(true);
    }
    this.syncPairPoll();
  },

  onHide: function () {
    this._visible = false;
    this._sessionSeq = (this._sessionSeq || 0) + 1;
    this.stopPairPoll();
  },

  onUnload: function () {
    this._visible = false;
    this._unloaded = true;
    this._sessionSeq = (this._sessionSeq || 0) + 1;
    if (this._redirectTimer) {
      clearTimeout(this._redirectTimer);
      this._redirectTimer = null;
    }
    this.stopPairPoll();
  },

  onPullDownRefresh: function () {
    this.initSession(true).finally(function () {
      if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh();
    });
  },

  startPairPoll: function () {
    this.stopPairPoll();
    if (!this._visible || !this.data.cloudReady || !this.data.paired || this.data.partnerJoined) {
      return;
    }
    const self = this;
    this._pairTimer = setInterval(function () {
      if (!self._visible || self.data.busy || self._polling) return;
      if (!self.data.cloudReady || !self.data.paired || self.data.partnerJoined) {
        self.stopPairPoll();
        return;
      }
      self._polling = true;
      self.initSession(true, true).finally(function () {
        self._polling = false;
      });
    }, PAIR_POLL_MS);
  },

  stopPairPoll: function () {
    if (this._pairTimer) {
      clearInterval(this._pairTimer);
      this._pairTimer = null;
    }
  },

  syncPairPoll: function () {
    if (this._visible && this.data.cloudReady && this.data.paired && !this.data.partnerJoined) {
      this.startPairPoll();
    } else {
      this.stopPairPoll();
    }
  },

  async initSession(force, fromPoll) {
    const seq = (this._sessionSeq || 0) + 1;
    this._sessionSeq = seq;
    try {
      const session = await store.ensureSession(Boolean(force));
      if (this._unloaded || seq !== this._sessionSeq || (fromPoll && !this._visible)) return;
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
          this.stopPairPoll();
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
        conceptLayout: theme.hasConceptLayout(t.skinKey),
        pairArt: conceptArtOf(t.skinKey),
      });
      this.syncPairPoll();
    } catch (error) {
      if (this._unloaded || seq !== this._sessionSeq) return;
      if (fromPoll && this.data.cloudReady && this.data.paired && !this.data.partnerJoined) {
        return;
      }
      this.stopPairPoll();
      console.error('[pair] 会话检查失败', error);
      this.setData({
        loading: false,
        cloudReady: false,
        cloudError: (error && error.message) || '连接失败',
      });
    }
  },

  onCodeInput: function (e) {
    const val = String((e && e.detail && e.detail.value) || '').trim().toUpperCase();
    this.setData({ joinCode: val });
  },

  async createSpace() {
    if (this.data.busy) return;
    this._sessionSeq = (this._sessionSeq || 0) + 1;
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
      this.syncPairPoll();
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
    this._sessionSeq = (this._sessionSeq || 0) + 1;
    this.setData({ busy: true });
    let loadingShown = false;
    try {
      if (this.data.paired && !this.data.partnerJoined && store.hasSpaceEntered(store.getCoupleId())) {
        const confirmed = await new Promise(function (resolve, reject) {
          wx.showModal({
            title: '加入新空间？',
            content: '当前单人空间将被关闭',
            confirmText: '加入',
            confirmColor: '#944D53',
            success: function (res) { resolve(Boolean(res && res.confirm)); },
            fail: reject,
          });
        });
        if (!confirmed) {
          this.setData({ busy: false });
          return;
        }
      }
      wx.showLoading({ title: '配对中', mask: true });
      loadingShown = true;
      const session = await store.joinSpace(code);
      const app = getApp();
      if (app && app.globalData && session.profile) {
        app.globalData.profile = session.profile;
      }
      wx.hideLoading();
      loadingShown = false;
      this.stopPairPoll();
      wx.showToast({ title: '配对成功', icon: 'success' });
      const self = this;
      this._redirectTimer = setTimeout(function () {
        self._redirectTimer = null;
        if (self._unloaded) return;
        wx.reLaunch({ url: '/pages/main/main' });
      }, 350);
    } catch (error) {
      if (loadingShown) wx.hideLoading();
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
    this._sessionSeq = (this._sessionSeq || 0) + 1;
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
    this._sessionSeq = (this._sessionSeq || 0) + 1;
    this.stopPairPoll();
    const coupleId = store.getCoupleId();
    if (coupleId) store.markSpaceEntered(coupleId);
    wx.reLaunch({ url: '/pages/main/main' });
  },

  async leaveSpace() {
    const coupleId = store.getCoupleId();
    if (this.data.busy || !coupleId) return;
    this._sessionSeq = (this._sessionSeq || 0) + 1;
    this.setData({ busy: true });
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
      this.stopPairPoll();
      getApp().globalData.profile = null;
      this.setData({ paired: false, partnerJoined: false, inviteCode: '' });
    } catch (error) {
      wx.showToast({ title: error.message || '解除失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },

  retryCloud: function () {
    this.setData({ loading: true });
    this.initSession(true);
  },

  enterLocal: function () {
    this._sessionSeq = (this._sessionSeq || 0) + 1;
    this.stopPairPoll();
    store.setLocalBypass(true);
    wx.reLaunch({ url: '/pages/main/main' });
  },

  /** 概念版页头的返回：没有上一页时，已配对则进入小屋，否则留在配对页 */
  onConceptBack: function () {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    if (pages && pages.length > 1) {
      wx.navigateBack();
      return;
    }
    if (this.data.paired) {
      this.enterHome();
    }
  },
});
