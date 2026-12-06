const store = require('../../utils/store.js');
const theme = require('../../utils/theme.js');
const time = require('../../utils/time.js');

const TABS = [
  { key: 'home', text: '首页', title: 'With ME' },
  { key: 'calendar', text: '日子', title: '日子' },
  { key: 'timeline', text: '时光', title: '时光' },
  { key: 'album', text: '相册', title: '相册' },
  { key: 'schedule', text: '课表', title: '课表' },
];

function coverDateText(now, skinKey) {
  const date = time.formatDate(now);
  return skinKey === 'press'
    ? date.replace(/-/g, '.') + '　' + time.weekdayText(now)
    : time.monthDayText(date) + ' · ' + time.weekdayText(now);
}

Page({
  data: {
    tabs: TABS,
    activeTab: 0,
    swiperCurrent: 0,
    mounted: [true, false, false, false, false],
    winWidth: 375,
    modalOpen: false,
    tabBarHidden: false,
    tapSignal: null,
    themeStyle: theme.buildThemeStyle('oat'),
    skinKey: theme.DEFAULT_SKIN,
    myTint: 'oat',
    taTint: 'rose',
    conceptLayout: false,
    coverDate: '',
    coverNames: '',
  },

  onLoad: function (options) {
    this._tapSeq = 0;
    const width = this.readWinWidth();
    const initialTab = Math.max(0, Math.min(4, Number((options && options.tab) || 0) || 0));
    const mounted = [true, false, false, false, false];
    mounted[initialTab] = true;

    const patch = {
      winWidth: width,
      activeTab: initialTab,
      swiperCurrent: initialTab,
      mounted: mounted,
    };
    this.setData(patch);
    const app = getApp();
    this.applyAppearance(app && app.globalData && app.globalData.profile);
    this.syncSessionAndTheme();
  },

  onReady: function () {
    // 首页首帧之后静默预挂载其余标签页，保证左右滑动时零白屏闪烁
    const self = this;
    this._premountTimer = setTimeout(function () {
      self._premountTimer = null;
      if (self._unloaded) return;
      self.setData({ mounted: [true, true, true, true, true] });
    }, 120);
  },

  onShow: function () {
    if (this._shownOnce) {
      this.syncSessionAndTheme();
      this.refreshTab(this.data.activeTab);
    }
    this._shownOnce = true;
    this.scheduleDayRefresh();
  },

  onHide: function () {
    clearTimeout(this._dayRefreshTimer);
  },

  onUnload: function () {
    this._unloaded = true;
    clearTimeout(this._dayRefreshTimer);
    if (this._premountTimer) {
      clearTimeout(this._premountTimer);
      this._premountTimer = null;
    }
  },

  scheduleDayRefresh() {
    const now = new Date();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    this._dayRefreshTimer = setTimeout(() => {
      this.scheduleDayRefresh();
      this.setData({ coverDate: coverDateText(new Date(), this.data.skinKey) });
      const tab = this.data.activeTab;
      if (tab === 0 || tab === 1) this.refreshTab(tab);
    }, tomorrow - now);
  },

  readWinWidth() {
    try {
      if (typeof wx.getWindowInfo === 'function') {
        const info = wx.getWindowInfo();
        if (info && info.windowWidth) return info.windowWidth;
      }
      if (typeof wx.getSystemInfoSync === 'function') {
        const sys = wx.getSystemInfoSync();
        if (sys && sys.windowWidth) return sys.windowWidth;
      }
    } catch (e) {
      /* 使用默认宽度 */
    }
    return 375;
  },

  async syncSessionAndTheme() {
    try {
      const session = await store.ensureSession();
      if (this._unloaded) return;
      if (store.shouldShowPairGate()) {
        wx.reLaunch({ url: '/pages/pair/pair' });
        return;
      }
      const app = getApp();
      if (app && app.globalData) {
        app.globalData.cloudReady = Boolean(session && session.cloudReady);
      }
      const profile = await store.loadProfile();
      if (this._unloaded) return;
      if (app && app.globalData) {
        app.globalData.profile = profile;
      }
      this.applyAppearance(profile);
    } catch (error) {
      if (this._unloaded) return;
      if (error && error.code === 'NOT_PAIRED') {
        wx.reLaunch({ url: '/pages/pair/pair' });
      }
    }
  },

  applyAppearance(profile) {
    const t = theme.applyFromProfile(profile);
    const conceptLayout = theme.hasConceptLayout(t.skinKey);
    this.setData({
      themeStyle: t.themeStyle,
      skinKey: t.skinKey,
      myTint: t.myTint,
      taTint: t.taTint,
      conceptLayout: conceptLayout,
      coverDate: coverDateText(new Date(), t.skinKey),
      coverNames: profile ? (profile.momoName || '我') + ' & ' + (profile.taName || 'Ta') : '',
    }, () => this.updateTitle(this.data.activeTab));
    theme.syncNavBar(t.myTheme);
  },

  updateTitle(index) {
    const tab = TABS[index];
    if (!tab) return;
    if (typeof wx.setNavigationBarTitle === 'function') {
      wx.setNavigationBarTitle({ title: this.data.conceptLayout ? '' : tab.title });
    }
  },

  ensureMounted(index) {
    if (this.data.mounted[index]) return;
    const key = 'mounted[' + index + ']';
    this.setData({ [key]: true });
  },

  switchToTab: function (arg) {
    const index =
      typeof arg === 'number'
        ? arg
        : arg && typeof arg.index === 'number'
          ? arg.index
          : Number(arg && arg.detail && arg.detail.index);
    if (isNaN(index) || index < 0 || index > 4) return;
    this.ensureMounted(index);
    const prev = this.data.activeTab;
    if (this.data.swiperCurrent === index && prev !== index) {
      this.setData({ activeTab: index, swiperCurrent: prev }, () => {
        if (!this._unloaded && this.data.activeTab === index) {
          this.setData({ swiperCurrent: index });
        }
      });
    } else {
      this.setData({
        activeTab: index,
        swiperCurrent: index,
      });
    }
    this.updateTitle(index);
    if (prev !== index) {
      this.refreshTab(index, { enterTab: true });
    }
  },

  onChildSwitchTab: function (e) {
    const index = Number(e && e.detail && e.detail.index);
    if (isNaN(index) || index < 0 || index > 4) return;
    this._tapSeq += 1;
    this.setData({
      tapSignal: { index: index, seq: this._tapSeq },
    });
    this.switchToTab(index);
  },

  onTapActiveTab: function (e) {
    const index = Number(e && e.index);
    const comp = this.selectComponent('#tab-' + index);
    if (comp && typeof comp.scrollToTop === 'function') {
      comp.scrollToTop();
    }
  },

  onSwiperChange: function (e) {
    const detail = (e && e.detail) || {};
    const cur = Number(detail.current);
    if (isNaN(cur) || cur < 0 || cur > 4) return;
    if (detail.source === 'touch') {
      this.ensureMounted(cur);
      this.setData({ activeTab: cur });
      this.updateTitle(cur);
      this.refreshTab(cur, { enterTab: true });
    }
  },

  onSwiperSettled: function (e) {
    const cur = Number(e && e.current);
    if (isNaN(cur) || cur < 0 || cur > 4) return;
    this.ensureMounted(cur);
    const patch = {};
    if (this.data.activeTab !== cur) patch.activeTab = cur;
    if (this.data.swiperCurrent !== cur) patch.swiperCurrent = cur;
    if (Object.keys(patch).length > 0) this.setData(patch);
    this.updateTitle(cur);
  },

  refreshTab(index, opts) {
    const comp = this.selectComponent('#tab-' + index);
    if (comp && typeof comp.refresh === 'function') {
      comp.refresh(opts);
    }
  },

  onModalChange: function (e) {
    const open = Boolean(e && e.detail && e.detail.open);
    this.setData({
      modalOpen: open,
      tabBarHidden: open,
    });
  },

  onProfileChange: function (e) {
    const profile = (e && e.detail && e.detail.profile) || (getApp().globalData && getApp().globalData.profile);
    if (profile) {
      this.applyAppearance(profile);
    }
    // 同步通知首页与课表刷新（例如课表修改了作息后首页自动上课状态同步更新）
    const source = e && e.detail && e.detail.source;
    if (source !== 'home') this.refreshTab(0);
    if (source !== 'schedule' && this.data.mounted[4]) this.refreshTab(4);
  },
});
