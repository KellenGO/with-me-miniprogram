/**
 * 留言页：像微信聊天一样，两个人留短消息。
 *
 * 和「时光」的区别（这是刻意分开的两个东西）：
 *   时光 = 日记，一天一条、要认真写、有心情和配图、按月翻。
 *   留言 = 聊天，随手一句、随时发、像微信一样一条条冒出来。
 *
 * 为什么不做成真正的 WebSocket 实时聊天：
 * 小程序要实时必开云函数 + 长连接，成本和复杂度都上一个台阶，
 * 而两个人用、一天几十条的量，轮询就够了。这里用「进入页面时拉一次
 * + 每 8 秒静默拉一次」，够用且简单。
 *
 * 数据：message 集合
 *   from  'momo' | 'ta'
 *   text  内容
 *   at    发送时间（毫秒）
 */

const store = require('../../utils/store.js');
const images = require('../../utils/images.js');
const time = require('../../utils/time.js');
const theme = require('../../utils/theme.js');
const motion = require('../../utils/motion.js');

/** 轮询间隔。太快费流量，太慢没有「在聊天」的感觉。 */
const POLL_MS = 8000;

Page({
  data: {
    loading: true,
    list: [],
    /** 输入框里的内容 */
    draft: '',
    /** 发送中，防连点 */
    sending: false,
    /** 我是谁 —— 决定气泡在左还是右 */
    me: 'momo',
    momoName: '我',
    taName: 'Ta',
    scrollTo: '',
    justSentId: '',
    keyboardHeight: 0,
    themeStyle: theme.buildThemeStyle('oat'),
    skinKey: theme.DEFAULT_SKIN,
    myTint: 'oat',
    conceptLayout: false,
  },

  onLoad: function () {
    const t0 = theme.applyFromProfile(null);
    this.setData({
      themeStyle: t0.themeStyle,
      skinKey: t0.skinKey,
      myTint: t0.myTint,
      conceptLayout: theme.hasConceptLayout(t0.skinKey),
    });
    theme.syncNavBar(t0.myTheme);
    this._lastNavTheme = t0.myTheme;
  },

  onShow: function () {
    this._visible = true;
    this.refresh();
    this.startPolling();
  },

  onHide: function () {
    this._visible = false;
    this._refreshSeq = (this._refreshSeq || 0) + 1;
    this._refreshing = false;
    this.stopPolling();
    if (this.data.keyboardHeight !== 0) {
      this.setData({ keyboardHeight: 0 });
    }
  },

  onUnload: function () {
    this._unloaded = true;
    this.onHide();
    motion.clearTimers(this);
  },

  /** 开始静默轮询新消息。 */
  startPolling() {
    this.stopPolling();
    const self = this;
    this._timer = setInterval(function () {
      self.refresh(true);
    }, POLL_MS);
  },

  stopPolling() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  },

  /**
   * 拉消息。
   *
   * @param {boolean} [silent] 轮询调用时静默，不显示 loading、不弹错
   */
  async refresh(silent) {
    if (silent && this._refreshing) return;
    const seq = (this._refreshSeq || 0) + 1;
    this._refreshSeq = seq;
    this._refreshing = true;
    try {
      const results = await Promise.all([
        store.fetchAll('message'),
        store.loadProfile(),
      ]);
      if (seq !== this._refreshSeq) return;
      const raw = results[0];
      const profile = results[1];
      const mediaUrls = await store.getMediaUrls([profile.momoAvatar, profile.taAvatar]);
      if (seq !== this._refreshSeq) return;

      const now = new Date();
      this._lastAt = 0;
      this._lastDayKey = '';
      const next = raw
        .slice()
        .sort(function (a, b) {
          return (Number(a.at) || 0) - (Number(b.at) || 0);
        })
        .map((item) => this.decorate(item, profile, mediaUrls, now));

      const previous = this.data.list;
      const changed = next.length !== previous.length || next.some(function (item, index) {
        return Object.keys(item).some(function (key) { return item[key] !== previous[index][key]; });
      });
      const t = theme.applyFromProfile(profile);
      if (this._lastNavTheme !== t.myTheme) {
        this._lastNavTheme = t.myTheme;
        theme.syncNavBar(t.myTheme);
      }
      const nextMeta = {
        loading: false,
        me: 'momo',
        momoName: profile.momoName || '我',
        taName: profile.taName || 'Ta',
        themeStyle: t.themeStyle,
        skinKey: t.skinKey,
        myTint: t.myTint,
        conceptLayout: theme.hasConceptLayout(t.skinKey),
      };
      const patch = {};
      Object.keys(nextMeta).forEach((key) => {
        if (this.data[key] !== nextMeta[key]) patch[key] = nextMeta[key];
      });
      if (changed || !silent) {
        patch.list = next;
        const last = next[next.length - 1];
        const previousLast = previous[previous.length - 1];
        if (!last || !silent || last._id !== (previousLast && previousLast._id)) {
          patch.scrollTo = last ? 'm' + last._id : '';
        }
      }
      if (Object.keys(patch).length > 0) {
        this.setData(patch);
      }
      if (this._visible) {
        const seenAt = raw.reduce(function (latest, item) {
          return item.who === 'ta' || item.from === 'ta' ? Math.max(latest, Number(item.at) || 0) : latest;
        }, 0);
        try {
          if (seenAt > 0) {
            store.setMessageSeenAt(seenAt);
          }
        } catch (error) {
          console.warn('[message] 保存已读时间失败', error);
        }
      }
    } catch (error) {
      if (seq !== this._refreshSeq) return;
      if (error && error.code === 'NOT_PAIRED') {
        this.stopPolling();
        wx.reLaunch({ url: '/pages/pair/pair' });
        return;
      }
      if (!silent) {
        console.error('[message] 加载失败', error);
        this.setData({ loading: false });
        wx.showToast({ title: '加载失败', icon: 'none' });
      }
    } finally {
      if (seq === this._refreshSeq) this._refreshing = false;
    }
  },

  /** 补上左右位置、时间分组这些展示用的字段。 */
  decorate(item, profile, mediaUrls, now) {
    const from = item.who === 'ta' || item.from === 'ta' ? 'ta' : 'momo';
    const mine = from === this.data.me;
    const rawAvatar = from === 'ta' ? profile.taAvatar || '' : profile.momoAvatar || '';
    const avatar = images.display(rawAvatar, mediaUrls);

    const ts = Number(item.at) || 0;
    let showTime = false;
    let timeText = '';
    if (ts > 0) {
      const at = new Date(ts);
      const dayKey = time.formatDate(at);
      const prevGap = this._lastAt ? ts - this._lastAt : Infinity;
      const dayChanged = Boolean(this._lastDayKey) && dayKey !== this._lastDayKey;
      this._lastAt = ts;
      this._lastDayKey = dayKey;

      // 隔了 5 分钟以上或跨天时显示日期+时间，像微信那样
      showTime = prevGap > 5 * 60 * 1000 || dayChanged;
      timeText = time.formatChatTime(at, now);
    }

    return {
      _id: item._id,
      text: item.text || '',
      from: from,
      mine: mine,
      side: mine ? 'right' : 'left',
      avatarClass: from,
      avatar: avatar,
      initial: (from === 'ta' ? profile.taName || 'Ta' : profile.momoName || '我').slice(0, 1),
      showTime: showTime,
      timeText: timeText,
    };
  },

  // ---------------- 发送 ----------------

  onInput: function (e) {
    this.setData({ draft: e.detail.value });
  },

  onKeyboardHeight: function (e) {
    const h = Math.max(0, Number(e && e.detail && e.detail.height) || 0);
    if (h === this.data.keyboardHeight) return;
    const list = this.data.list || [];
    const lastId = h > 0 && list.length > 0 ? 'm' + list[list.length - 1]._id : '';
    this.setData({ keyboardHeight: h, scrollTo: '' }, () => {
      if (lastId) this.setData({ scrollTo: lastId });
    });
  },

  onInputBlur: function () {
    if (this.data.keyboardHeight !== 0) {
      this.setData({ keyboardHeight: 0 });
    }
  },

  async send() {
    const draft = this.data.draft;
    const text = String(draft || '').trim();
    if (text === '') return;
    if (this.data.sending) return;

    this.setData({ sending: true });
    try {
      const created = await store.addItem('message', {
        from: this.data.me,
        text: text,
        at: Date.now(),
      });
      const sentId = (created && created._id) || '';
      if (this._unloaded) return;
      this.setData({
        draft: this.data.draft === draft ? '' : this.data.draft,
        sending: false,
        justSentId: sentId,
      });
      if (this._visible !== false && !this._unloaded) await this.refresh();
      if (this._unloaded || this._visible === false) return;
      const activeSentId = sentId || (this.data.list && this.data.list.length > 0 ? this.data.list[this.data.list.length - 1]._id : '');
      if (activeSentId) {
        if (!sentId) this.setData({ justSentId: activeSentId });
        motion.scheduleTimer(this, 'justSent', () => {
          if (!this._unloaded && this.data.justSentId === activeSentId) {
            this.setData({ justSentId: '' });
          }
        }, 420);
      }
    } catch (error) {
      console.error('[message] 发送失败', error);
      if (!this._unloaded) {
        this.setData({ sending: false });
        wx.showToast({ title: '发送失败', icon: 'none' });
      }
    }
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

  /** 长按删除自己发的。 */
  deleteMsg: function (e) {
    const id = e.currentTarget.dataset.id;
    const msg = this.data.list.filter(function (m) {
      return m._id === id;
    })[0];
    if (!msg) return;
    if (!msg.mine) {
      // 别人的消息不给删，避免误删对方的话
      return wx.showToast({ title: '这条是' + (this.data.taName || 'Ta') + '发的', icon: 'none' });
    }

    const self = this;
    wx.showModal({
      title: '删除留言？',
      confirmText: '删除',
      confirmColor: '#c25e7e',
      success: async function (res) {
        if (!res.confirm) return;
        try {
          await store.removeItem('message', id);
          if (self._visible && !self._unloaded) self.refresh();
        } catch (error) {
          console.error('[message] 删除失败', error);
          wx.showToast({ title: '删除失败', icon: 'none' });
        }
      },
    });
  },
});
