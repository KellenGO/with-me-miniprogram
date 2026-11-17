const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const status = require('../../utils/status.js');
const tabBehavior = require('../../utils/tab-behavior.js');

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
    statusMode: 'manual',
    statusTarget: 'momo',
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
    recent: [],
    hasRecent: false,
    statusGroups: status.STATUS_GROUPS,
  },

  lifetimes: {
    attached: function () {
      this.refresh();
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
          store.fetchAll('milestone').catch(function () { return []; }),
          store.fetchAll('course').catch(function () { return []; }),
          store.fetchAll('timeline').catch(function () { return []; }),
          store.fetchAll('message').catch(function () { return []; }),
        ]);
        this.render(results[0], results[1], results[2], results[3], results[4]);
        if (getApp() && getApp().globalData) {
          getApp().globalData.profile = results[0];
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

    render(profile, milestones, courses, timeline, messages) {
      const now = new Date();
      const start = time.parseDate(profile.startDate);

      const momo = this.buildPerson(profile, courses, 'momo', now);
      const ta = this.buildPerson(profile, courses, 'ta', now);
      const autoMomo = status.normalizeAutoConfig(profile.statusAutoMomo);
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
        lastMessage: this.lastMessage(messages, profile),
        unreadCount: this.unreadCount(messages),
        nextMilestone: this.findNext(milestones, now),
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
      const name = (who === 'ta' ? profile.taName : profile.momoName) || 'Ta';
      const avatar = (who === 'ta' ? profile.taAvatar : profile.momoAvatar) || '';
      const schedule = who === 'ta' ? profile.scheduleTa : profile.scheduleMomo;
      const rawStatus = (who === 'ta' ? profile.statusTa : profile.statusMomo) || {};
      const autoCfg = who === 'ta' ? profile.statusAutoTa : profile.statusAutoMomo;

      const st = this.resolveStatus(rawStatus);
      let hasStatus = !st.isIdle;
      let icon = st.icon;
      let text = st.text;
      let note = st.note;
      let remain = st.remain || '';
      let autoTag = '';

      if (st.isIdle) {
        const auto = status.resolveAutoStatus(autoCfg, courses, who, schedule, now);
        if (auto) {
          hasStatus = true;
          icon = auto.icon;
          text = auto.text;
          note = auto.note || '';
          autoTag = auto.source === 'class' ? '课表' : (auto.rangeText || '自动');
        }
      }

      return {
        who: who,
        name: name,
        initial: name.slice(0, 1),
        avatar: avatar,
        bio: String((who === 'ta' ? profile.taBio : profile.momoBio) || '').trim(),
        manualKind: st.kind,
        hasStatus: hasStatus,
        statusIcon: icon,
        tint: who === 'ta' ? 'pink' : 'accent',
        text: text,
        note: note,
        remain: remain,
        autoTag: autoTag,
        busy: hasStatus,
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
        bgImage: best.m.bgImage || '',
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

    goSchedule: function () {
      if (typeof this.triggerEvent === 'function') {
        this.triggerEvent('switchtab', { index: 4 });
      }
    },

    goMessage: function () {
      try {
        wx.setStorageSync('message_seen_at', Date.now());
      } catch (e) {
        /* 忽略 */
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
      const prof = (getApp().globalData && getApp().globalData.profile) || {};
      const autoMomo = status.normalizeAutoConfig(prof.statusAutoMomo);
      this.syncTabBar(true);
      this.setData({
        statusSheet: true,
        statusMode: 'manual',
        statusTarget: 'momo',
        statusDraftKind: opt ? opt.kind : 'idle',
        statusDraftIcon: opt ? opt.icon : 'sun',
        statusDraftLabel: opt ? opt.text : '空闲',
        statusNote: curKind && curKind !== 'idle' ? (curNote || '') : '',
        autoClassEnabled: autoMomo.classEnabled,
        autoRules: this.decorAutoRules(autoMomo.rules),
        rulePickingKind: false,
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
      this.syncTabBar(false);
      this.setData({ statusSheet: false, rulePickingKind: false });
    },

    toggleAutoMode: function () {
      this.setData({
        statusMode: this.data.statusMode === 'auto' ? 'manual' : 'auto',
        rulePickingKind: false,
      });
    },

    goStatusHistory: function () {
      this.syncTabBar(false);
      this.setData({ statusSheet: false });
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
      const note = opt.kind === 'idle' ? '' : String(this.data.statusNote || '').trim();
      this.applyStatus('statusMomo', opt, note);
    },

    async saveAutoConfig(nextCfg) {
      let profile;
      try {
        profile = await store.loadProfile();
      } catch (error) {
        profile = Object.assign({}, getApp().globalData.profile || {});
      }
      const clean = status.normalizeAutoConfig(nextCfg);
      profile.statusAutoMomo = clean;
      try {
        const saved = await store.saveProfile(profile);
        const latest = saved || profile;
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
        const saved = await store.saveProfile(profile);
        const latest = saved || profile;
        if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
        const isIdle = next.kind === 'idle';
        const patch = { statusSheet: false };
        if (key === 'statusTa') {
          patch.taStatusHas = !isIdle;
          patch.taStatusKind = next.kind;
          patch.taStatusIcon = next.icon;
          patch.taStatusText = isIdle ? '没设状态' : next.text;
          patch.taStatusNote = isIdle ? '' : cleanNote;
          patch.taStatusRemain = isIdle ? '' : status.remainingText(next);
          patch.taStatusAutoTag = '';
        } else {
          patch.myStatusHas = !isIdle;
          patch.myStatusKind = next.kind;
          patch.myStatusIcon = next.icon;
          patch.myStatusText = isIdle ? '没设状态' : next.text;
          patch.myStatusNote = isIdle ? '' : cleanNote;
          patch.myStatusRemain = isIdle ? '' : status.remainingText(next);
          patch.myStatusAutoTag = '';
        }
        this.syncTabBar(false);
        this.setData(patch);
        this.refresh();
      } catch (error) {
        console.error('[home] 保存状态失败', error);
        wx.showToast({ title: '保存失败', icon: 'none' });
      }
    },
  },
});
