/**
 * 首页：在一起多少天 + 两个人此刻在做什么 + 留言 + 最近的日子 + 最近的记录。
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const periods = require('../../utils/periods.js');
const status = require('../../utils/status.js');

const MOOD_EMOJI = {
  happy: '😊', 开心: '😊',
  love: '🥰', 想你: '🥰',
  calm: '😌', 平静: '😌',
  tired: '😪', 累了: '😪',
  sad: '🥲', 难过: '🥲',
  angry: '😤', 生气: '😤',
};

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

    /** 我的状态 */
    myStatusKind: 'idle',
    myStatusIcon: 'sun',
    myStatusText: '',
    myStatusNote: '',
    myStatusRemain: '',
    /** Ta 的状态 */
    taStatusKind: 'idle',
    taStatusIcon: 'sun',
    taStatusText: '',
    taStatusNote: '',
    taStatusRemain: '',

    /** 状态面板 & 微信式“说点什么”草稿 */
    statusSheet: false,
    statusTarget: 'momo',
    statusDraftKind: 'idle',
    statusDraftIcon: 'sun',
    statusDraftLabel: '空闲',
    statusNote: '',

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
    const recent = this.recentList(timeline, profile);

    this.setData({
      loading: false,
      errorText: '',
      daysTogether: time.daysTogether(profile.startDate, now),
      startDateText: start ? this.fullDateText(start) : '',
      todayText: time.monthDayText(time.formatDate(now)) + ' · ' + time.weekdayText(now),
      weekdayText: time.weekdayText(now),
      momoName: profile.momoName || '我',
      taName: profile.taName || 'Ta',
      momoAvatar: profile.momoAvatar || '',
      taAvatar: profile.taAvatar || '',
      myStatusKind: momo.manualKind,
      myStatusIcon: momo.statusIcon,
      myStatusText: momo.text,
      myStatusNote: momo.note,
      myStatusRemain: momo.remain,
      taStatusKind: ta.manualKind,
      taStatusIcon: ta.statusIcon,
      taStatusText: ta.text,
      taStatusNote: ta.note,
      taStatusRemain: ta.remain,
      lastMessage: this.lastMessage(messages, profile),
      unreadCount: this.unreadCount(messages),
      nextMilestone: this.findNext(milestones, now),
      recent: recent,
      hasRecent: recent.length > 0,
    });
  },

  /**
   * 拼出一个人的此刻。
   * 图标名必须对应 images/st/<icon>-{accent,pink}.png。
   */
  buildPerson(profile, courses, who, now) {
    const name = (who === 'ta' ? profile.taName : profile.momoName) || 'Ta';
    const avatar = (who === 'ta' ? profile.taAvatar : profile.momoAvatar) || '';
    const schedule = who === 'ta' ? profile.scheduleTa : profile.scheduleMomo;
    const rawStatus = (who === 'ta' ? profile.statusTa : profile.statusMomo) || {};

    const st = this.resolveStatus(rawStatus);
    const state = periods.periodState(schedule, now);
    const course = periods.courseNow(courses, who, schedule, now);

    let icon = st.icon;
    let text = st.text;
    let note = st.note;

    if (course) {
      icon = 'school';
      text = course.name;
      note = course.room || st.note || '';
    } else if (st.isIdle) {
      if (state.state === 'class') {
        icon = 'school';
        text = '第 ' + state.index + ' 节';
      } else if (state.state === 'break') {
        icon = 'sun';
        text = '课间';
      } else if (state.state === 'rest') {
        icon = 'coffee';
        text = '午休';
      } else if (state.state === 'after') {
        icon = 'sun';
        text = '今天的课上完了';
      }
    }

    return {
      who: who,
      name: name,
      initial: name.slice(0, 1),
      avatar: avatar,
      manualKind: st.kind,
      statusIcon: icon,
      tint: who === 'ta' ? 'pink' : 'accent',
      text: text,
      note: note,
      remain: st.remain || '',
      busy: Boolean(course) || !st.isIdle,
    };
  },

  resolveStatus(st) {
    if (!status.isAlive(st)) {
      return { kind: 'idle', icon: 'sun', text: '没设状态', note: '', isIdle: true, remain: '' };
    }
    const opt = status.findStatus(st.kind);
    const icon = st.icon || (opt ? opt.icon : 'sun');
    const baseText = opt ? opt.text : (st.text || '');
    const legacyCustom = !st.note && opt && st.text && st.text !== opt.text ? st.text : '';
    const note = st.note || legacyCustom || '';
    return {
      kind: st.kind || 'idle',
      icon: icon,
      text: baseText,
      note: note,
      isIdle: false,
      remain: status.remainingText(st),
    };
  },

  fullDateText(d) {
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  },

  lastMessage(messages, profile) {
    const list = (messages || []).slice().sort(function (a, b) {
      return (Number(a.at) || 0) - (Number(b.at) || 0);
    });
    if (list.length === 0) return null;
    const last = list[list.length - 1];
    const fromTa = last.from === 'ta' || last.who === 'ta';
    const name = fromTa ? profile.taName || 'Ta' : profile.momoName || '我';
    return {
      text: last.text || '',
      whoName: name,
      who: fromTa ? 'ta' : 'momo',
    };
  },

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

  recentList(timeline, profile) {
    const nowMs = Date.now();
    return (timeline || [])
      .filter(function (item) {
        if (item.who !== 'ta') return true;
        if (item.visibility === 'self') return false;
        const visibleAt = Number(item.visibleAt) || 0;
        return visibleAt <= 0 || nowMs >= visibleAt;
      })
      .slice()
      .sort(function (a, b) {
        const da = String(a.date || '');
        const db2 = String(b.date || '');
        if (da !== db2) return da < db2 ? 1 : -1;
        return (b._createdAt || 0) - (a._createdAt || 0);
      })
      .slice(0, 3)
      .map(function (item) {
        const isTa = item.who === 'ta';
        const whoName = isTa ? profile.taName || 'Ta' : profile.momoName || '我';
        const mood = item.mood || '';
        return {
          _id: item._id,
          title: item.title || '',
          text: item.text || '',
          previewText: String(item.text || '').replace(/\s*\n+\s*/g, ' ').trim(),
          mood: mood,
          moodEmoji: MOOD_EMOJI[mood] || '',
          photo: item.photoUrl || '',
          whoName: whoName,
          whoAvatar: isTa ? profile.taAvatar || '' : profile.momoAvatar || '',
          whoClass: isTa ? 'ta' : 'momo',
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

  openSheetFor() {
    const curKind = this.data.myStatusKind;
    const curNote = this.data.myStatusNote;
    const opt = status.findStatus(curKind) || status.findStatus('idle');
    this.setData({
      statusSheet: true,
      statusTarget: 'momo',
      statusDraftKind: opt ? opt.kind : 'idle',
      statusDraftIcon: opt ? opt.icon : 'sun',
      statusDraftLabel: opt ? opt.text : '空闲',
      statusNote: curKind && curKind !== 'idle' ? (curNote || '') : '',
    });
  },

  tapPerson: function (e) {
    const who = (e && e.currentTarget && e.currentTarget.dataset.who) || 'momo';
    if (who !== 'momo') return;
    this.openSheetFor();
  },

  openStatusSheet: function (e) {
    const who = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.who) || 'momo';
    if (who !== 'momo') return;
    this.openSheetFor();
  },

  closeStatusSheet: function () {
    this.setData({ statusSheet: false });
  },

  goStatusHistory: function () {
    this.setData({ statusSheet: false });
    wx.navigateTo({ url: '/pages/status-history/status-history' });
  },

  /** 面板里点选状态格：更新草稿并切换呼吸高亮。 */
  selectStatus: function (e) {
    const kind = e.currentTarget.dataset.kind;
    const opt = status.findStatus(kind);
    if (!opt) return;
    this.setData({
      statusDraftKind: opt.kind,
      statusDraftIcon: opt.icon,
      statusDraftLabel: opt.text,
      statusNote: opt.kind === 'idle' ? '' : this.data.statusNote,
    });
  },

  onStatusNoteInput: function (e) {
    this.setData({ statusNote: e.detail.value });
  },

  clearStatusNote: function () {
    this.setData({ statusNote: '' });
  },

  saveStatus: function () {
    const opt = status.findStatus(this.data.statusDraftKind) || status.findStatus('idle');
    if (!opt) return;
    const note = opt.kind === 'idle' ? '' : String(this.data.statusNote || '').trim();
    this.applyStatus('statusMomo', opt, note);
  },

  /** 快捷设状态（亦供脚本测试直接调用）。 */
  pickStatus: function (e) {
    const kind = e.currentTarget.dataset.kind;
    const opt = status.findStatus(kind);
    if (!opt) return;
    this.applyStatus('statusMomo', opt, '');
  },

  async applyStatus(key, opt, note) {
    let profile;
    try {
      profile = await store.loadProfile();
    } catch (error) {
      profile = Object.assign({}, getApp().globalData.profile || {});
    }

    const cleanNote = String(note || '').trim();
    const next = status.makeStatus({ kind: opt.kind, note: cleanNote });
    profile[key] = next;

    profile.statusHistory = status.pushHistory(profile.statusHistory, {
      who: key === 'statusTa' ? 'ta' : 'momo',
      kind: next.kind,
      text: next.text,
      note: next.note || '',
      icon: next.icon,
      at: next.at,
    });

    try {
      await store.saveProfile(profile);
      getApp().globalData.profile = profile;
      const isIdle = next.kind === 'idle';
      const patch = { statusSheet: false };
      if (key === 'statusTa') {
        patch.taStatusKind = next.kind;
        patch.taStatusIcon = next.icon;
        patch.taStatusText = isIdle ? '没设状态' : next.text;
        patch.taStatusNote = isIdle ? '' : cleanNote;
        patch.taStatusRemain = isIdle ? '' : status.remainingText(next);
      } else {
        patch.myStatusKind = next.kind;
        patch.myStatusIcon = next.icon;
        patch.myStatusText = isIdle ? '没设状态' : next.text;
        patch.myStatusNote = isIdle ? '' : cleanNote;
        patch.myStatusRemain = isIdle ? '' : status.remainingText(next);
      }
      this.setData(patch);
      this.refresh();
    } catch (error) {
      console.error('[home] 保存状态失败', error);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },
});
