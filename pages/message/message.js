/**
 * 留言页：轻量异步便签板。
 *
 * 和「时光」的分工：
 *   时光 = 认真记录、图文排版、贴纸、录音留存与时光胶囊。
 *   留言 = 随手贴一句短文字纸条，不催回复、不做实时聊天室。
 *
 * 未读机制：
 *   对方新留的纸条以全宽置顶展示并盖上小火漆；
 *   点击拆开火漆后，先原地揭开火漆，再通过 FLIP 平滑落回错落便签流。
 */

const store = require('../../utils/store.js');
const images = require('../../utils/images.js');
const time = require('../../utils/time.js');
const theme = require('../../utils/theme.js');
const motion = require('../../utils/motion.js');
const keyboard = require('../../utils/keyboard.js');

function readSeenAt() {
  try {
    return typeof store.getMessageSeenAt === 'function' ? Number(store.getMessageSeenAt()) || 0 : 0;
  } catch (error) {
    console.warn('[message] 读取已读时间失败', error);
    return 0;
  }
}

function writeSeenAt(ts) {
  if (!(ts > 0) || typeof store.setMessageSeenAt !== 'function') return;
  try {
    store.setMessageSeenAt(ts);
  } catch (error) {
    console.warn('[message] 保存已读时间失败', error);
  }
}

function splitSections(items) {
  const unreadList = [];
  const readList = [];
  for (let i = 0; i < items.length; i += 1) {
    if (items[i].unread) {
      unreadList.push(items[i]);
    } else {
      readList.push(items[i]);
    }
  }
  return {
    unreadList: unreadList,
    readList: readList,
    unreadCount: unreadList.length,
    list: unreadList.concat(readList),
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

Page({
  data: {
    loading: true,
    list: [],
    unreadList: [],
    readList: [],
    unreadCount: 0,
    composing: false,
    composingMounted: false,
    composingVisible: false,
    draft: '',
    draftLen: 0,
    sending: false,
    justSentId: '',
    unsealingId: '',
    slidingId: '',
    removingId: '',
    flipPhase: '',
    me: 'momo',
    momoName: '我',
    taName: 'Ta',
    themeStyle: theme.buildThemeStyle('oat'),
    skinKey: theme.DEFAULT_SKIN,
    myTint: 'oat',
    conceptLayout: false,
    ...keyboard.initialData(),
  },

  onLoad: function () {
    this._unloaded = false;
    this._motionSeq = 0;
    this._unsealLock = false;
    this._flipFrameCancel = null;
    this._unsealedIds = Object.create(null);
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
  },

  onHide: function () {
    this._visible = false;
    this._refreshSeq = (this._refreshSeq || 0) + 1;
    this._refreshing = false;
    this._cancelNoteMotion();
    keyboard.reset(this);
  },

  onUnload: function () {
    this._unloaded = true;
    this.onHide();
    motion.clearTimers(this);
  },

  onPullDownRefresh: function () {
    this.refresh(true).then(function () {
      if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh();
    });
  },

  ...keyboard.methods,

  noop: function () {},

  _cancelNoteMotion: function () {
    this._motionSeq = (this._motionSeq || 0) + 1;
    this._unsealLock = false;
    if (typeof this._flipFrameCancel === 'function') {
      this._flipFrameCancel();
      this._flipFrameCancel = null;
    }
    motion.cancelTimer(this, 'unsealPeel');
    motion.cancelTimer(this, 'unsealSlide');
    motion.cancelTimer(this, 'removeNote');
    motion.cancelTimer(this, 'justSent');
  },

  _setDataAsync: function (patch) {
    const self = this;
    return new Promise(function (resolve) {
      self.setData(patch, resolve);
    });
  },

  _waitMotionBeat: function (name, ms) {
    const self = this;
    return new Promise(function (resolve) {
      motion.scheduleTimer(self, name, resolve, ms);
    });
  },

  _waitMotionFrame: function (ms) {
    const self = this;
    return new Promise(function (resolve) {
      if (typeof self._flipFrameCancel === 'function') {
        self._flipFrameCancel();
      }
      self._flipFrameCancel = motion.nextFrame(function () {
        self._flipFrameCancel = null;
        resolve();
      }, ms);
    });
  },

  _measureNoteCards: function () {
    if (typeof wx === 'undefined' || typeof wx.createSelectorQuery !== 'function') {
      return Promise.resolve(null);
    }
    const self = this;
    return new Promise(function (resolve) {
      let query;
      try {
        query = wx.createSelectorQuery().in(self);
      } catch (e) {
        query = null;
      }
      if (!query) {
        try {
          query = wx.createSelectorQuery();
        } catch (e2) {
          return resolve(null);
        }
      }
      if (!query || typeof query.selectAll !== 'function') return resolve(null);

      let settled = false;
      const finish = function (rects) {
        if (settled) return;
        settled = true;
        resolve(Array.isArray(rects) ? rects : null);
      };
      try {
        query
          .selectAll('.js-note-card')
          .fields({ dataset: true, rect: true, size: true }, function (rects) {
            finish(rects);
          })
          .exec(function (res) {
            if (!settled && Array.isArray(res)) {
              finish(res[0]);
            } else if (!settled) {
              finish(null);
            }
          });
      } catch (e) {
        finish(null);
      }
    });
  },

  computeNoteFlip: function (beforeIds, afterIds, rects, unreadCountBefore, unreadCountAfter, unsealedId) {
    if (!Array.isArray(beforeIds) || !Array.isArray(afterIds) || !Array.isArray(rects)) return null;
    if (beforeIds.length === 0 || beforeIds.length !== afterIds.length) return null;

    const rectById = Object.create(null);
    for (let i = 0; i < rects.length; i += 1) {
      const r = rects[i];
      const rid = (r && r.dataset && r.dataset.id) || (r && r.id);
      if (rid && Number.isFinite(r.top) && Number.isFinite(r.height)) {
        rectById[rid] = r;
      }
    }

    for (let i = 0; i < beforeIds.length; i += 1) {
      if (!rectById[beforeIds[i]]) return null;
    }
    for (let i = 0; i < afterIds.length; i += 1) {
      if (!rectById[afterIds[i]]) return null;
    }

    let gap = 14;
    for (let i = 0; i < beforeIds.length - 1; i += 1) {
      if (i === unreadCountBefore - 1) continue;
      const cur = rectById[beforeIds[i]];
      const nxt = rectById[beforeIds[i + 1]];
      const d = nxt.top - (cur.top + cur.height);
      if (Number.isFinite(d) && d >= 0 && d <= 60) {
        gap = d;
        break;
      }
    }

    let dividerExtra = 14;
    if (unreadCountBefore > 0 && beforeIds.length > unreadCountBefore) {
      const lastUnread = rectById[beforeIds[unreadCountBefore - 1]];
      const firstRead = rectById[beforeIds[unreadCountBefore]];
      const boundaryGap = firstRead.top - (lastUnread.top + lastUnread.height);
      if (Number.isFinite(boundaryGap) && boundaryGap >= gap) {
        dividerExtra = boundaryGap - gap;
      }
    }

    let sampleReadWidth = 0;
    if (unreadCountBefore < beforeIds.length) {
      const readRect = rectById[beforeIds[unreadCountBefore]];
      if (readRect && Number.isFinite(readRect.width) && readRect.width > 0) {
        sampleReadWidth = readRect.width;
      }
    }
    const unsealedRect = rectById[unsealedId];
    let unsealedSx = 1.136;
    if (unsealedRect && Number.isFinite(unsealedRect.width) && sampleReadWidth > 0) {
      unsealedSx = unsealedRect.width / sampleReadWidth;
    }
    unsealedSx = Math.round(clamp(unsealedSx, 1, 1.25) * 1000) / 1000;

    const predictedTop = Object.create(null);
    let cursorTop = rectById[beforeIds[0]].top;
    for (let i = 0; i < afterIds.length; i += 1) {
      const id = afterIds[i];
      predictedTop[id] = cursorTop;
      cursorTop += rectById[id].height;
      if (i < afterIds.length - 1) {
        cursorTop += gap;
        if (unreadCountAfter > 0 && i === unreadCountAfter - 1) {
          cursorTop += dividerExtra;
        }
      }
    }

    const out = Object.create(null);
    for (let i = 0; i < afterIds.length; i += 1) {
      const id = afterIds[i];
      out[id] = {
        flipY: Math.round(clamp(rectById[id].top - predictedTop[id], -900, 900)),
        flipSx: id === unsealedId ? unsealedSx : 1,
      };
    }
    return out;
  },

  async refresh(silent) {
    if (silent && this._refreshing) return;
    const seq = (this._refreshSeq || 0) + 1;
    this._refreshSeq = seq;
    this._refreshing = true;
    this._cancelNoteMotion();
    try {
      const results = await Promise.all([
        store.fetchAll('message'),
        store.loadProfile(),
      ]);
      if (seq !== this._refreshSeq || this._unloaded) return;
      const raw = results[0];
      const profile = results[1];
      const mediaUrls = await store.getMediaUrls([profile.momoAvatar, profile.taAvatar]);
      if (seq !== this._refreshSeq || this._unloaded) return;

      const now = new Date();
      const seenAt = readSeenAt();
      const unsealed = this._unsealedIds || Object.create(null);
      const decorated = raw
        .slice()
        .sort(function (a, b) {
          return (Number(b.at) || 0) - (Number(a.at) || 0);
        })
        .map((item) => this.decorate(item, profile, mediaUrls, now, seenAt, unsealed));

      const sections = splitSections(decorated);
      const t = theme.applyFromProfile(profile);
      if (this._lastNavTheme !== t.myTheme) {
        this._lastNavTheme = t.myTheme;
        theme.syncNavBar(t.myTheme);
      }

      this.setData({
        loading: false,
        me: 'momo',
        momoName: profile.momoName || '我',
        taName: profile.taName || 'Ta',
        themeStyle: t.themeStyle,
        skinKey: t.skinKey,
        myTint: t.myTint,
        conceptLayout: theme.hasConceptLayout(t.skinKey),
        unreadList: sections.unreadList,
        readList: sections.readList,
        unreadCount: sections.unreadCount,
        list: sections.list,
        unsealingId: '',
        slidingId: '',
        removingId: '',
        flipPhase: '',
      });
    } catch (error) {
      if (seq !== this._refreshSeq || this._unloaded) return;
      if (error && error.code === 'NOT_PAIRED') {
        wx.reLaunch({ url: '/pages/pair/pair' });
        return;
      }
      console.error('[message] 加载失败', error);
      if (!silent) {
        this.setData({ loading: false });
      }
      wx.showToast({ title: '加载失败', icon: 'none' });
    } finally {
      if (seq === this._refreshSeq) this._refreshing = false;
    }
  },

  decorate(item, profile, mediaUrls, now, seenAt, unsealed) {
    const from = item.who === 'ta' || item.from === 'ta' ? 'ta' : 'momo';
    const mine = from === 'momo';
    const rawAvatar = from === 'ta' ? profile.taAvatar || '' : profile.momoAvatar || '';
    const avatar = images.display(rawAvatar, mediaUrls);
    const whoName = from === 'ta' ? (profile.taName || 'Ta') : (profile.momoName || '我');
    const at = Number(item.at) || 0;
    const timeText = at > 0 ? time.formatChatTime(new Date(at), now) : '';
    const unread = !mine && at > seenAt && !unsealed[item._id];

    return {
      _id: item._id,
      text: item.text || '',
      from: from,
      mine: mine,
      whoName: whoName,
      avatarClass: from,
      avatar: avatar,
      initial: whoName.slice(0, 1),
      at: at,
      timeText: timeText,
      unread: unread,
      flipY: 0,
      flipSx: 1,
    };
  },

  /** 点击未读留言：原地揭开火漆，再通过 FLIP 平滑落入已读便签流。 */
  async unsealMsg(e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    if (!id || this._unsealLock) return;
    const unreadListBefore = this.data.unreadList || [];
    const unreadHit = unreadListBefore.find(function (item) {
      return item._id === id;
    });
    if (!unreadHit) return;

    if (!this._unsealedIds) this._unsealedIds = Object.create(null);
    this._unsealedIds[id] = true;

    const prevSeenAt = readSeenAt();
    let watermark = prevSeenAt;
    const taAsc = (this.data.list || [])
      .filter(function (item) { return !item.mine && item.at > prevSeenAt; })
      .sort(function (a, b) { return a.at - b.at; });

    for (let i = 0; i < taAsc.length; i += 1) {
      if (!this._unsealedIds[taAsc[i]._id]) break;
      watermark = taAsc[i].at;
    }
    if (watermark > prevSeenAt) {
      writeSeenAt(watermark);
    }

    const beforeIds = (this.data.list || []).map(function (item) { return item._id; });
    const unreadCountBefore = unreadListBefore.length;
    const updated = (this.data.list || [])
      .map(function (item) {
        return item._id === id
          ? Object.assign({}, item, { unread: false, flipY: 0, flipSx: 1 })
          : Object.assign({}, item, { flipY: 0, flipSx: 1 });
      })
      .sort(function (a, b) {
        return (Number(b.at) || 0) - (Number(a.at) || 0);
      });
    const sections = splitSections(updated);
    const afterIds = sections.list.map(function (item) { return item._id; });

    const hasSelectorQuery = typeof wx !== 'undefined' && typeof wx.createSelectorQuery === 'function';
    if (!hasSelectorQuery) {
      this.setData({
        unreadList: sections.unreadList,
        readList: sections.readList,
        unreadCount: sections.unreadCount,
        list: sections.list,
        unsealingId: '',
        slidingId: '',
        flipPhase: '',
      });
      return;
    }

    this._unsealLock = true;
    const seq = (this._motionSeq || 0) + 1;
    this._motionSeq = seq;

    try {
      const beforeRects = await this._measureNoteCards();
      if (this._unloaded || this._motionSeq !== seq) return;

      // Stage 1：火漆就地揭开，淡出未读高亮与分割线
      this.setData({ unsealingId: id, justSentId: '' });
      await this._waitMotionBeat('unsealPeel', 200);
      if (this._unloaded || this._motionSeq !== seq) return;

      // Stage 2：FLIP 逆变换对齐旧位置，下一帧平滑滑入新位置
      const offsets = this.computeNoteFlip(
        beforeIds,
        afterIds,
        beforeRects,
        unreadCountBefore,
        sections.unreadList.length,
        id
      );

      if (offsets) {
        const applyOffsets = function (arr) {
          return arr.map(function (it) {
            const off = offsets[it._id];
            return Object.assign({}, it, {
              flipY: off ? off.flipY : 0,
              flipSx: off ? off.flipSx : 1,
            });
          });
        };
        const invertedUnread = applyOffsets(sections.unreadList);
        const invertedRead = applyOffsets(sections.readList);
        await this._setDataAsync({
          unreadList: invertedUnread,
          readList: invertedRead,
          unreadCount: sections.unreadCount,
          list: invertedUnread.concat(invertedRead),
          unsealingId: '',
          slidingId: id,
          flipPhase: 'invert',
        });
        await this._waitMotionFrame(32);
        if (this._unloaded || this._motionSeq !== seq) return;

        this.setData({
          unreadList: sections.unreadList,
          readList: sections.readList,
          list: sections.list,
          flipPhase: 'play',
        });
        await this._waitMotionBeat('unsealSlide', 440);
        if (this._unloaded || this._motionSeq !== seq) return;
      }

      this.setData({
        unreadList: sections.unreadList,
        readList: sections.readList,
        unreadCount: sections.unreadCount,
        list: sections.list,
        unsealingId: '',
        slidingId: '',
        flipPhase: '',
      });
    } finally {
      if (this._motionSeq === seq) {
        this._unsealLock = false;
      }
    }
  },

  // ---------------- 贴一张便签 ----------------

  openCompose: function () {
    motion.openSheet(this, 'composing', { draft: '', draftLen: 0 });
  },

  closeCompose: function () {
    motion.closeSheet(this, 'composing');
  },

  onInput: function (e) {
    const val = String((e && e.detail && e.detail.value) || '');
    this.setData({
      draft: val,
      draftLen: val.length,
    });
  },

  async send() {
    const text = String(this.data.draft || '').trim();
    if (text === '' || this.data.sending) return;

    keyboard.reset(this, true);
    this.setData({ sending: true });
    try {
      const created = await store.addItem('message', {
        from: this.data.me,
        text: text,
        at: Date.now(),
      });
      if (this._unloaded) return;
      const sentId = (created && created._id) || '';
      motion.closeSheet(this, 'composing', {
        draft: '',
        draftLen: 0,
        sending: false,
      });
      if (this._visible !== false && !this._unloaded) {
        await this.refresh(true);
      }
      if (this._unloaded) return;
      const activeId = sentId || ((this.data.readList && this.data.readList[0] && this.data.readList[0]._id) || '');
      if (activeId) {
        this.setData({ justSentId: activeId });
        motion.scheduleTimer(this, 'justSent', () => {
          if (!this._unloaded && this.data.justSentId === activeId) {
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

  /** 删除自己贴的留言。 */
  deleteMsg: function (e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    const msg = (this.data.list || []).filter(function (m) {
      return m._id === id;
    })[0];
    if (!msg) return;
    if (!msg.mine) {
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
          if (!self._visible || self._unloaded) return;
          const seq = (self._motionSeq || 0) + 1;
          self._motionSeq = seq;
          self.setData({ removingId: id });
          await self._waitMotionBeat('removeNote', 220);
          if (self._unloaded || self._motionSeq !== seq) return;
          self.setData({ removingId: '' });
          self.refresh(true);
        } catch (error) {
          console.error('[message] 删除失败', error);
          if (!self._unloaded) {
            self.setData({ removingId: '' });
            wx.showToast({ title: '删除失败', icon: 'none' });
          }
        }
      },
    });
  },
});
