const store = require('../../utils/store.js');
const images = require('../../utils/images.js');
const time = require('../../utils/time.js');
const status = require('../../utils/status.js');
const timeline = require('../../utils/timeline.js');
const promiseUtil = require('../../utils/promise.js');
const tabBehavior = require('../../utils/tab-behavior.js');
const motion = require('../../utils/motion.js');

const MOOD_EMOJI = {
  happy: '😊', 开心: '😊',
  love: '🥰', 想你: '🥰',
  calm: '😌', 平静: '😌',
  tired: '😪', 累了: '😪',
  sad: '🥲', 难过: '🥲',
  angry: '😤', 生气: '😤',
};

Component({
  behaviors: [tabBehavior],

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
    myBio: '',
    taBio: '',

    myStatusHas: false,
    myStatusKind: 'idle',
    myStatusIcon: 'sun',
    myStatusText: '',
    myStatusNote: '',
    myStatusRemain: '',
    myStatusAutoTag: '',

    taStatusHas: false,
    taStatusKind: 'idle',
    taStatusIcon: 'sun',
    taStatusText: '',
    taStatusNote: '',
    taStatusRemain: '',
    taStatusAutoTag: '',

    statusSheet: false,
    statusSheetMounted: false,
    statusSheetVisible: false,
    statusMode: 'manual',
    statusDraftKind: 'idle',
    statusDraftIcon: 'sun',
    statusDraftLabel: '空闲',
    statusNote: '',

    autoClassEnabled: false,
    autoRules: [],
    autoStatusChoices: status.STATUS_OPTIONS.filter(function (o) {
      return o.kind !== 'idle';
    }),
    ruleStart: '23:00',
    ruleEnd: '07:30',
    ruleKind: 'sleep',
    ruleIcon: 'zzz',
    ruleLabel: '睡觉',
    ruleNote: '',
    rulePickingKind: false,

    lastMessage: null,
    unreadCount: 0,
    nextMilestone: null,
    promiseSummary: {
      totalCount: 0,
      pendingCount: 0,
      doneCount: 0,
      needMyAgreeCount: 0,
      highlightTitle: '',
      highlightState: 'empty',
      progressText: '',
    },
    recent: [],
    hasRecent: false,
    statusGroups: status.STATUS_GROUPS,
  },

  lifetimes: {
    attached: function () {
      this.refresh();
    },
    detached: function () {
      motion.clearTimers(this);
    },
  },

  methods: {
    async refresh() {
      try {
        const session = await store.ensureSession();
        if (store.shouldShowPairGate()) {
          wx.reLaunch({ url: '/pages/pair/pair' });
          return;
        }
        if (session && getApp() && getApp().globalData) {
          getApp().globalData.cloudReady = session.cloudReady;
        }
        const results = await Promise.all([
          store.loadProfile(),
          store.fetchAll('milestone'),
          store.fetchAll('course'),
          store.fetchAll('timeline'),
          store.fetchAll('message'),
          store.fetchAll('promise').catch(function (err) {
            console.warn('[home] 约定暂不可用', err);
            return [];
          }),
        ]);
        const profile = results[0];
        const milestones = results[1];
        const courses = results[2];
        const records = results[3];
        const messages = results[4];
        const promises = results[5];
        const now = new Date();
        const nextMilestone = this.findNext(milestones, now);
        const recent = this.recentList(records, profile);
        const mediaIds = [
          profile.momoAvatar,
          profile.taAvatar,
          nextMilestone && nextMilestone.bgImage,
        ].concat(recent.map(function (item) { return item.photo; }));
        const mediaUrls = typeof store.getMediaUrls === 'function'
          ? await store.getMediaUrls(mediaIds)
          : new Map();
        this.render(profile, milestones, courses, records, messages, mediaUrls, promises);
        if (getApp() && getApp().globalData) {
          getApp().globalData.profile = profile;
        }
      } catch (error) {
        if (error && error.code === 'NOT_PAIRED') {
          wx.reLaunch({ url: '/pages/pair/pair' });
          return;
        }
        console.error('[home] 加载失败', error);
        this.setData({
          loading: false,
          errorText: '加载失败，下拉重试',
        });
      }
    },

    render(profile, milestones, courses, timeline, messages, mediaUrls, promises) {
      const resolve = function (src) {
        return images.display(src, mediaUrls);
      };
      const now = new Date();
      const start = time.parseDate(profile.startDate);

      const momo = this.buildPerson(profile, courses, 'momo', now);
      const ta = this.buildPerson(profile, courses, 'ta', now);
      const autoMomo = status.normalizeAutoConfig(profile.statusAutoMomo);
      const rawNext = this.findNext(milestones, now);
      const nextMilestone = rawNext && rawNext.bgImage
        ? Object.assign({}, rawNext, { bgImage: resolve(rawNext.bgImage) })
        : rawNext;
      const recent = this.recentList(timeline, profile).map(function (item) {
        return Object.assign({}, item, {
          photo: resolve(item.photo),
          whoAvatar: resolve(item.whoAvatar),
        });
      });

      this.setData({
        loading: false,
        errorText: '',
        daysTogether: time.daysTogether(profile.startDate, now),
        startDateText: start ? this.fullDateText(start) : '',
        todayText: time.monthDayText(time.formatDate(now)) + ' · ' + time.weekdayText(now),
        weekdayText: time.weekdayText(now),
        momoName: profile.momoName || '我',
        taName: profile.taName || 'Ta',
        momoAvatar: resolve(profile.momoAvatar),
        taAvatar: resolve(profile.taAvatar),
        myBio: momo.bio,
        taBio: ta.bio,
        myStatusHas: momo.hasStatus,
        myStatusKind: momo.manualKind,
        myStatusIcon: momo.statusIcon,
        myStatusText: momo.text,
        myStatusNote: momo.note,
        myStatusRemain: momo.remain,
        myStatusAutoTag: momo.autoTag,
        taStatusHas: ta.hasStatus,
        taStatusKind: ta.manualKind,
        taStatusIcon: ta.statusIcon,
        taStatusText: ta.text,
        taStatusNote: ta.note,
        taStatusRemain: ta.remain,
        taStatusAutoTag: ta.autoTag,
        autoClassEnabled: autoMomo.classEnabled,
        autoRules: this.decorAutoRules(autoMomo.rules),
        ...this.summarizeMessages(messages, profile),
        nextMilestone: nextMilestone,
        promiseSummary: promiseUtil.summarizeForHome(promises),
        recent: recent,
        hasRecent: recent.length > 0,
      });
    },

    decorAutoRules(rules) {
      return (rules || []).map(function (r) {
        const def = status.findStatus(r.kind) || {};
        return Object.assign({}, r, {
          icon: def.icon || 'sun',
          label: r.text || def.text || '',
        });
      });
    },

    buildPerson(profile, courses, who, now) {
      const resolved = status.resolvePersonStatus(profile, courses, who, now);

      return {
        bio: String((who === 'ta' ? profile.taBio : profile.momoBio) || '').trim(),
        manualKind: resolved.manualKind,
        hasStatus: resolved.hasStatus,
        statusIcon: resolved.icon,
        text: resolved.text,
        note: resolved.note,
        remain: resolved.remain,
        autoTag: resolved.autoTag,
      };
    },

    fullDateText(d) {
      return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
    },

    summarizeMessages(messages, profile) {
      let seenAt = 0;
      try {
        seenAt = typeof store.getMessageSeenAt === 'function'
          ? store.getMessageSeenAt()
          : (Number(wx.getStorageSync('message_seen_at')) || 0);
      } catch (e) {
        /* 本地读取失败时按未读处理 */
      }

      let unreadCount = 0;
      let last = null;
      let latestAt = -Infinity;
      let latestFromTa = false;
      for (const message of messages || []) {
        const fromTa = message.from === 'ta' || message.who === 'ta';
        const at = Number(message.at);
        if (fromTa && at > seenAt) unreadCount += 1;
        // 同一时间的留言沿用原顺序，显示列表中靠后的那条。
        if ((at || 0) >= latestAt) {
          last = message;
          latestAt = at || 0;
          latestFromTa = fromTa;
        }
      }

      const lastMessage = last ? {
        text: last.text || '',
        whoName: latestFromTa ? profile.taName || 'Ta' : profile.momoName || '我',
        who: latestFromTa ? 'ta' : 'momo',
      } : null;
      return { lastMessage, unreadCount };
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
      const monthDay = best.info.dateText.match(/(\d+)月(\d+)日/);
      return {
        title: best.m.title,
        heading: best.info.isToday ? '今天' : (best.info.dir === 'backward' ? '最近的日子' : '下一个日子'),
        dateText: best.info.dateText,
        shortDate: monthDay ? monthDay[1].padStart(2, '0') + '/' + monthDay[2].padStart(2, '0') : '',
        weekdayText: best.info.weekdayText,
        dirText: best.info.dirText || '就是',
        mainText: best.info.mainText,
        unit: best.info.unit,
        isToday: best.info.isToday,
        dir: best.info.dir,
        bgImage: best.m.bgImage || '',
      };
    },

    recentList(records, profile) {
      const nowMs = Date.now();
      return (records || [])
        .filter((item) => timeline.isVisible(item, nowMs))
        .sort(timeline.newestFirst)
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

    goCalendar: function () {
      if (typeof this.triggerEvent === 'function') {
        this.triggerEvent('switchtab', { index: 1 });
      }
    },

    goTimeline: function () {
      if (typeof this.triggerEvent === 'function') {
        this.triggerEvent('switchtab', { index: 2 });
      }
    },

    goMessage: function () {
      wx.navigateTo({ url: '/pages/message/message' });
    },

    goPromise: function () {
      wx.navigateTo({ url: '/pages/promise/promise' });
    },

    goMine: function () {
      wx.navigateTo({ url: '/pages/mine/mine' });
    },

    openSheetFor() {
      const curKind = this.data.myStatusKind;
      const curNote = this.data.myStatusNote;
      const opt = status.findStatus(curKind) || status.findStatus('idle');
      const prof = (getApp().globalData && getApp().globalData.profile) || {};
      const autoMomo = status.normalizeAutoConfig(prof.statusAutoMomo);
      this.syncTabBar(true);
      motion.openSheet(this, 'statusSheet', {
        statusMode: 'manual',
        statusDraftKind: opt ? opt.kind : 'idle',
        statusDraftIcon: opt ? opt.icon : 'sun',
        statusDraftLabel: opt ? opt.text : '空闲',
        statusNote: curKind && curKind !== 'idle' ? (curNote || '') : '',
        autoClassEnabled: autoMomo.classEnabled,
        autoRules: this.decorAutoRules(autoMomo.rules),
        rulePickingKind: false,
      });
    },

    openStatusSheet: function (e) {
      const who = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.who) || 'momo';
      if (who !== 'momo') return;
      this.openSheetFor();
    },

    closeStatusSheet: function () {
      this.syncTabBar(false);
      motion.closeSheet(this, 'statusSheet', { rulePickingKind: false });
    },

    toggleAutoMode: function () {
      this.setData({
        statusMode: this.data.statusMode === 'auto' ? 'manual' : 'auto',
        rulePickingKind: false,
      });
    },

    goStatusHistory: function () {
      this.syncTabBar(false);
      motion.closeSheet(this, 'statusSheet');
      wx.navigateTo({ url: '/pages/status-history/status-history' });
    },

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
      return opt.kind === 'idle' ? this.clearStatus() : this.updateStatus(opt);
    },

    clearStatus() {
      return this.updateStatus(null);
    },

    async updateStatus(opt) {
      const clearing = !opt;
      try {
        const latest = await store.saveMyStatus(opt, this.data.statusNote);
        if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
        const next = latest.statusMomo;
        const isIdle = next.kind === 'idle';
        this.syncTabBar(false);
        motion.closeSheet(this, 'statusSheet', {
          rulePickingKind: clearing ? false : this.data.rulePickingKind,
          myStatusHas: !isIdle,
          myStatusKind: next.kind,
          myStatusIcon: next.icon || 'sun',
          myStatusText: isIdle ? '没设状态' : next.text,
          myStatusNote: isIdle ? '' : next.note || '',
          myStatusRemain: isIdle ? '' : status.remainingText(next),
          myStatusAutoTag: '',
        });
        this.refresh();
        if (clearing) wx.showToast({ title: '已清除', icon: 'none' });
      } catch (error) {
        console.error('[home] 更新状态失败', error);
        wx.showToast({ title: clearing ? '清除失败' : '保存失败', icon: 'none' });
      }
    },

    async saveAutoConfig(nextCfg) {
      const clean = status.normalizeAutoConfig(nextCfg);
      try {
        const saved = await store.saveProfile({ statusAutoMomo: clean }, true);
        const latest = saved || (await store.loadProfile());
        if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
        this.setData({
          autoClassEnabled: clean.classEnabled,
          autoRules: this.decorAutoRules(clean.rules),
        });
        this.refresh();
        if (typeof this.triggerEvent === 'function') {
          this.triggerEvent('profilechange', { source: 'home', profile: latest });
        }
      } catch (error) {
        console.error('[home] 保存自动状态失败', error);
        wx.showToast({ title: '保存失败', icon: 'none' });
      }
    },

    toggleAutoClass: function () {
      this.saveAutoConfig({
        classEnabled: !this.data.autoClassEnabled,
        rules: this.data.autoRules,
      });
    },

    toggleAutoRule: function (e) {
      const idx = Number(e.currentTarget.dataset.index);
      const rules = (this.data.autoRules || []).slice();
      if (!rules[idx]) return;
      rules[idx] = Object.assign({}, rules[idx], { enabled: !rules[idx].enabled });
      this.saveAutoConfig({
        classEnabled: this.data.autoClassEnabled,
        rules: rules,
      });
    },

    removeAutoRule: function (e) {
      const idx = Number(e.currentTarget.dataset.index);
      const rules = (this.data.autoRules || []).filter(function (_, i) {
        return i !== idx;
      });
      this.saveAutoConfig({
        classEnabled: this.data.autoClassEnabled,
        rules: rules,
      });
    },

    onRuleStartChange: function (e) {
      this.setData({ ruleStart: e.detail.value });
    },

    onRuleEndChange: function (e) {
      this.setData({ ruleEnd: e.detail.value });
    },

    toggleRuleKindPicker: function () {
      this.setData({ rulePickingKind: !this.data.rulePickingKind });
    },

    pickRuleKind: function (e) {
      const kind = e.currentTarget.dataset.kind;
      const opt = status.findStatus(kind);
      if (!opt) return;
      this.setData({
        ruleKind: opt.kind,
        ruleIcon: opt.icon,
        ruleLabel: opt.text,
        rulePickingKind: false,
      });
    },

    onRuleNoteInput: function (e) {
      this.setData({ ruleNote: e.detail.value });
    },

    addAutoRule: function () {
      const start = this.data.ruleStart;
      const end = this.data.ruleEnd;
      if (!start || !end || start === end) {
        return wx.showToast({ title: '起止时间不能相同', icon: 'none' });
      }
      const opt = status.findStatus(this.data.ruleKind) || status.findStatus('sleep');
      if (!opt) return;
      const rules = (this.data.autoRules || []).slice();
      rules.push({
        id: 'rule_' + Date.now(),
        start: start,
        end: end,
        kind: opt.kind,
        text: opt.text,
        note: String(this.data.ruleNote || '').trim(),
        enabled: true,
      });
      this.setData({ ruleNote: '', rulePickingKind: false });
      this.saveAutoConfig({
        classEnabled: this.data.autoClassEnabled,
        rules: rules,
      });
    },
  },
});
