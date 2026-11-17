/**
 * 首页：在一起多少天 + 两个人此刻在做什么 + 最近的日子 + 最近的记录。
 *
 * 布局思路：一屏之内给出「我们在一起多久」「Ta 现在干嘛」「最近有什么好事」，
 * 不需要横滑，也不需要点进去才知道。
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const periods = require('../../utils/periods.js');

// 状态定义搬到 utils/status.js，那里按场景分了组
const status = require('../../utils/status.js');
const ripple = require('../../utils/ripple.js');
const haptic = require('../../utils/haptic.js');
Page({
  data: {
    loading: true,
    errorText: '',

    daysTogether: 0,
    startDateText: '',
    todayText: '',
    weekdayText: '',

    momoName: '我',
    taName: 'Ta',
    momoAvatar: '',
    taAvatar: '',

    /** 我的状态（独立一条，随时可改） */
    myStatusIcon: 'sun',
    myStatusText: '',
    myStatusRemain: '',
    /** Ta 的状态 */
    taStatusIcon: 'sun',
    taStatusText: '',
    taStatusRemain: '',

    /** 状态面板开着没 */
    statusSheet: false,
    /** 状态格子上的波纹 */
    statusRipples: [],

    lastMessage: null,
    unreadCount: 0,
    nextMilestone: null,
    recent: [],
    hasRecent: false,
    statusGroups: status.STATUS_GROUPS,
  },

  onLoad: function () {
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

  async refresh() {
    try {
      const results = await Promise.all([
        store.loadProfile(),
        store.fetchAll('milestone').catch(function () { return []; }),
        store.fetchAll('course').catch(function () { return []; }),
        store.fetchAll('timeline').catch(function () { return []; }),
        store.fetchAll('message').catch(function () { return []; }),
      ]);
      this.render(results[0], results[1], results[2], results[3], results[4]);
      getApp().globalData.profile = results[0];
    } catch (error) {
      console.error('[home] 加载失败', error);
      this.setData({
        loading: false,
        errorText: '加载失败，下拉重试',
      });
    }
  },

  render(profile, milestones, courses, timeline, messages) {
    const now = new Date();
    const start = time.parseDate(profile.startDate);

    const momo = this.buildPerson(profile, courses, 'momo', now);
    const ta = this.buildPerson(profile, courses, 'ta', now);

    this.setData({
      loading: false,
      errorText: '',
      daysTogether: time.daysTogether(profile.startDate, now),
      startDateText: start ? this.fullDateText(start) : '',
      // 「今天是周一 11月16日」——把今天说清楚，别让人误会成在一起的那天
      todayText: time.weekdayText(now) + ' ' + time.monthDayText(time.formatDate(now)),
      weekdayText: time.weekdayText(now),
      momoName: profile.momoName || '我',
      taName: profile.taName || 'Ta',
      momoAvatar: profile.momoAvatar || '',
      taAvatar: profile.taAvatar || '',
      // 我的状态做成独立一条，随时能改
      myStatusIcon: momo.statusIcon,
      myStatusText: momo.text,
      myStatusRemain: momo.remain,
      // Ta 的状态单独一块，粉色
      taStatusIcon: ta.statusIcon,
      taStatusText: ta.text,
      taStatusRemain: ta.remain,
      lastMessage: this.lastMessage(messages, profile),
      unreadCount: this.unreadCount(messages),
      nextMilestone: this.findNext(milestones, now),
      recent: this.recentList(timeline, profile),
      hasRecent: this.recentList(timeline, profile).length > 0,
    });
  },

  /**
   * 拼出一个人的此刻。
   *
   * 优先显示「正在上什么课」，因为没有状态的时候上课是最准确的信息；
   * 状态和课都没有，就按作息说「课间 / 还没上课」。
   */
  buildPerson(profile, courses, who, now) {
    const name = (who === 'ta' ? profile.taName : profile.momoName) || 'Ta';
    const avatar = (who === 'ta' ? profile.taAvatar : profile.momoAvatar) || '';
    const schedule = who === 'ta' ? profile.scheduleTa : profile.scheduleMomo;
    const status = (who === 'ta' ? profile.statusTa : profile.statusMomo) || {};

    const st = this.resolveStatus(status);
    const state = periods.periodState(schedule, now);
    const course = periods.courseNow(courses, who, schedule, now);

    // 正在上课时，「在上什么课」比手动状态更值得显示。
    let icon = st.icon;
    let text = st.text;

    if (course) {
      icon = 'class';
      const room = course.room ? ' · ' + course.room : '';
      text = course.name + room;
    } else if (st.isIdle) {
      // 没手动设状态，就按课表说话
      if (state.state === 'class') {
        icon = 'class';
        text = '第 ' + state.index + ' 节';
      } else if (state.state === 'break') {
        icon = 'idle';
        text = '课间';
      } else if (state.state === 'rest') {
        icon = 'idle';
        text = '午休';
      } else if (state.state === 'after') {
        icon = 'idle';
        text = '今天的课上完了';
      }
    }

    return {
      who: who,
      name: name,
      initial: name.slice(0, 1),
      avatar: avatar,
      statusIcon: icon,
      // 状态图标的颜色跟着这个人走：自己蓝、Ta 粉
      tint: who === 'ta' ? 'pink' : 'accent',
      text: text,
      // 状态还剩多久（24 小时后自动消失）
      remain: st.remain || '',
      // 有没有在「忙」——决定文字颜色深浅
      busy: Boolean(course) || !st.isIdle,
    };
  },

  /**
   * 状态对象 -> 图标、文字、剩余时间。
   *
   * 状态活 24 小时就自动消失（status.isAlive 判断）。
   * 不再用原来那个「4 小时」的土办法 —— 时间尺度太短，
   * 下午设的状态晚饭后就没了，不合理。
   */
  resolveStatus(st) {
    if (!status.isAlive(st)) {
      return { icon: 'sun', text: '没设状态', isIdle: true, remain: '' };
    }
    const opt = status.findStatus(st.kind);
    const icon = st.icon || (opt ? opt.icon : 'sun');
    const text = st.text || (opt ? opt.text : '');
    return {
      icon: icon,
      text: text,
      isIdle: false,
      remain: status.remainingText(st),
    };
  },

  /** 2026年11月16日 */
  fullDateText(d) {
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  },

  /**
   * 挑出首页该展示的那个日子。
   *
   * 规则：优先「今天」；其次最近要到的（还有几天）；
   * 一个还没到的都没有时，退回最近的纪念日（已经多少天）。
   * 这样首页永远有个盼头，也不会空着。
   */
  /** 最新一条留言，首页只展示摘要。 */
  lastMessage(messages, profile) {
    const list = (messages || []).slice().sort(function (a, b) {
      return (Number(a.at) || 0) - (Number(b.at) || 0);
    });
    if (list.length === 0) return null;
    const last = list[list.length - 1];
    const name =
      last.from === 'ta' || last.who === 'ta'
        ? profile.taName || 'Ta'
        : profile.momoName || '我';
    return { text: last.text || '', whoName: name };
  },

  /**
   * 未读数：对方发的、且晚于「我上次看留言」的时间。
   * 用本地存的时间戳做已读标记，不占数据库。
   */
  unreadCount(messages) {
    let seenAt = 0;
    try {
      seenAt = Number(wx.getStorageSync('message_seen_at')) || 0;
    } catch (e) {
      seenAt = 0;
    }
    return (messages || []).filter(function (m) {
      const fromTa = m.from === 'ta' || m.who === 'ta';
      return fromTa && Number(m.at) > seenAt;
    }).length;
  },

  findNext(milestones, now) {
    const infos = (milestones || [])
      .map(function (m) {
        const info = time.dayInfo(m, now);
        return info ? { m: m, info: info } : null;
      })
      .filter(Boolean);

    if (infos.length === 0) return null;

    // 今天 > 还没到（近的优先） > 已经过去（近的优先）
    infos.sort(function (a, b) {
      if (a.info.isToday !== b.info.isToday) return a.info.isToday ? -1 : 1;
      const af = a.info.dir === 'forward';
      const bf = b.info.dir === 'forward';
      if (af !== bf) return af ? -1 : 1;
      return a.info.days - b.info.days;
    });

    const best = infos[0];
    return {
      title: best.m.title,
      dateText: best.info.dateText,
      weekdayText: best.info.weekdayText,
      dirText: best.info.dirText || '就是',
      mainText: best.info.mainText,
      unit: best.info.unit,
      isToday: best.info.isToday,
      dir: best.info.dir,
    };
  },

  /** 时光里最近三条，首页只给个引子。 */
  recentList(timeline, profile) {
    return (timeline || [])
      .slice()
      .sort(function (a, b) {
        const da = String(a.date || '');
        const db2 = String(b.date || '');
        if (da !== db2) return da < db2 ? 1 : -1;
        return (b._createdAt || 0) - (a._createdAt || 0);
      })
      .slice(0, 3)
      .map(function (item) {
        const whoName =
          item.who === 'ta' ? profile.taName || 'Ta' : profile.momoName || '我';
        return {
          _id: item._id,
          text: item.text || '',
          mood: item.mood || '',
          photo: item.photoUrl || '',
          whoName: whoName,
          whoClass: item.who === 'ta' ? 'ta' : 'momo',
          dateText: time.relativeDayText(item.date, new Date()),
        };
      });
  },

  // ---------------- 交互 ----------------

  goCalendar: function () {
    wx.switchTab({ url: '/pages/calendar/calendar' });
  },

  goTimeline: function () {
    wx.switchTab({ url: '/pages/timeline/timeline' });
  },

  goSchedule: function () {
    wx.switchTab({ url: '/pages/schedule/schedule' });
  },

  goMessage: function () {
    // 进留言页就算已读，回来时红点消失
    try {
      wx.setStorageSync('message_seen_at', Date.now());
    } catch (e) {
      /* 存不上不影响跳转 */
    }
    this.setData({ unreadCount: 0 });
    wx.navigateTo({ url: '/pages/message/message' });
  },

  goMine: function () {
    wx.navigateTo({ url: '/pages/mine/mine' });
  },

  /** 点头像那块 -> 切这个人的状态。 */
  tapPerson: function (e) {
    const who = e.currentTarget.dataset.who;
    this.chooseStatus(who === 'ta' ? 'statusTa' : 'statusMomo');
  },

  /**
   * 打开「我现在」的状态面板。
   *
   * 为什么不用 wx.showActionSheet：状态有 10 个，ActionSheet 最多 6 个，
   * 而且纯文字列表看不出「上课」「打游戏」的区别。这里用带图标的面板，
   * 一眼就能挑，而且能在常用位置常驻。
   */
  openStatusSheet: function () {
    this.setData({ statusSheet: true });
  },

  closeStatusSheet: function () {
    this.setData({ statusSheet: false });
  },

  /** 去看状态记录（历史）。 */
  goStatusHistory: function () {
    this.setData({ statusSheet: false });
    wx.navigateTo({ url: '/pages/status-history/status-history' });
  },

  /** 状态格子上的波纹：从手指落下的位置扩散。 */
  onStatusRipple: function (e) {
    const r = ripple.makeRipple(e, 200);
    this.setData({ statusRipples: ripple.pushRipple(this.data.statusRipples, r) });
  },

  /** 从面板里选一个状态。 */
  pickStatus: function (e) {
    haptic.light();
    const kind = e.currentTarget.dataset.kind;
    const opt = status.findStatus(kind);
    if (!opt) return;

    if (opt.kind === 'music') {
      const self = this;
      wx.showModal({
        title: '歌曲名称',
        editable: true,
        placeholderText: '歌曲名称（选填）',
        success: function (m) {
          if (!m.confirm) return;
          self.applyStatus('statusMomo', opt, String(m.content || '').trim());
        },
      });
      return;
    }
    this.applyStatus('statusMomo', opt, '');
  },

  chooseStatus(key) {
    const self = this;
    wx.showActionSheet({
      itemList: status.STATUS_OPTIONS.map(function (o) {
        return o.text;
      }),
      success: function (res) {
        const opt = status.STATUS_OPTIONS[res.tapIndex];
        if (!opt) return;
        if (opt.kind === 'music') {
          wx.showModal({
            title: '歌曲名称',
            editable: true,
            placeholderText: '歌曲名称（选填）',
            success: function (m) {
              if (!m.confirm) return;
              self.applyStatus(key, opt, String(m.content || '').trim());
            },
          });
          return;
        }
        self.applyStatus(key, opt, '');
      },
    });
  },

  /**
   * 写入状态，并记进历史。
   *
   * 为什么记历史：状态会 24 小时后自动消失，但「那天我在干嘛」
   * 是回头看时想知道的东西。像微信的个性签名一样，
   * 换掉的旧状态留在历史里，随时能翻。
   */
  async applyStatus(key, opt, detail) {
    // 用最新读到的 profile，别拿可能是旧的 globalData
    let profile;
    try {
      profile = await store.loadProfile();
    } catch (error) {
      profile = Object.assign({}, getApp().globalData.profile || {});
    }

    const next = status.makeStatus(opt);
    if (opt.kind === 'music' && detail) next.text = detail;

    profile[key] = next;

    // 追加历史（最多保留最近 60 条）
    profile.statusHistory = status.pushHistory(profile.statusHistory, {
      who: key === 'statusTa' ? 'ta' : 'momo',
      kind: next.kind,
      text: next.text,
      icon: next.icon,
      at: next.at,
    });

    try {
      await store.saveProfile(profile);
      getApp().globalData.profile = profile;
      this.setData({ statusSheet: false });
      this.refresh();
    } catch (error) {
      console.error('[home] 保存状态失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },
});
