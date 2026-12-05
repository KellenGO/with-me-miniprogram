const store = require('../../utils/store.js');
const images = require('../../utils/images.js');
const time = require('../../utils/time.js');
const status = require('../../utils/status.js');
const promiseUtil = require('../../utils/promise.js');
const ledgerUtil = require('../../utils/ledger.js');
const tabBehavior = require('../../utils/tab-behavior.js');
const motion = require('../../utils/motion.js');
const keyboard = require('../../utils/keyboard.js');

Component({
  behaviors: [tabBehavior],

  data: {
    loading: true,
    errorText: '',

    daysTogether: 0,
    startDateText: '',
    todayText: '',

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
    myStatusBgRaw: '',
    myStatusBg: '',
    myStatusRemain: '',
    myStatusAutoTag: '',

    taStatusHas: false,
    taStatusKind: 'idle',
    taStatusIcon: 'sun',
    taStatusText: '',
    taStatusNote: '',
    taStatusBg: '',
    taStatusRemain: '',
    taStatusAutoTag: '',

    statusSheet: false,
    statusSheetMounted: false,
    statusSheetVisible: false,
    statusMode: 'manual',
    statusStep: 'pick',
    statusEditSource: 'pick',
    statusCustomOpen: false,
    statusCustomIcon: 'sparkles',
    statusCustomText: '',
    statusDraftKind: 'idle',
    statusDraftIcon: 'sparkles',
    statusDraftLabel: '',
    statusNote: '',
    statusDraftBg: '',
    statusDraftBgPreview: '',
    statusBgUploading: false,
    recentStatuses: [],

    autoClassEnabled: false,
    autoRules: [],
    autoStatusChoices: status.STATUS_OPTIONS.filter(function (o) {
      return o.kind !== 'idle';
    }).concat([{ kind: 'custom', text: '自定义', icon: 'sparkles' }]),
    ruleStart: '23:00',
    ruleEnd: '07:30',
    ruleKind: 'sleep',
    ruleIcon: 'zzz',
    ruleLabel: '睡觉',
    ruleCustomIcon: 'sparkles',
    ruleCustomText: '',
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
    ledgerSummary: {
      monthKey: '',
      monthLabel: '',
      entryCount: 0,
      expenseCents: 0,
      incomeCents: 0,
      expenseText: '',
      incomeText: '',
      countText: '',
      summaryText: '',
    },
    statusGroups: status.PICKER_GROUPS,
    statusIcons: status.STATUS_ICONS,
  },

  lifetimes: {
    attached: function () {
      this.refresh();
    },
    detached: function () {
      this._detached = true;
      this._refreshSeq = (this._refreshSeq || 0) + 1;
      this.cleanupUnsavedStatusBg();
      motion.clearTimers(this);
    },
  },

  methods: {
    async refresh() {
      if (this.data.statusBgUploading || this._savingStatus) return;
      const seq = (this._refreshSeq || 0) + 1;
      this._refreshSeq = seq;
      try {
        const session = await store.ensureSession();
        if (this._detached || seq !== this._refreshSeq) return;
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
          store.fetchAll('message'),
          store.fetchAll('promise').catch(function (err) {
            console.warn('[home] 约定暂不可用', err);
            return [];
          }),
          store.fetchAll('ledger').catch(function (err) {
            console.warn('[home] 记账暂不可用', err);
            return [];
          }),
        ]);
        if (this._detached || seq !== this._refreshSeq) return;
        const profile = results[0];
        const milestones = results[1];
        const courses = results[2];
        const messages = results[3];
        const promises = results[4];
        const ledgerDocs = results[5];
        const now = new Date();
        const nextMilestone = this.findNext(milestones, now);
        const mediaIds = [
          profile.momoAvatar,
          profile.taAvatar,
          profile.statusMomo && profile.statusMomo.bgImage,
          profile.statusTa && profile.statusTa.bgImage,
          nextMilestone && nextMilestone.bgImage,
        ];
        const mediaUrls = typeof store.getMediaUrls === 'function'
          ? await store.getMediaUrls(mediaIds)
          : new Map();
        if (this._detached || seq !== this._refreshSeq) return;
        this.render(profile, milestones, courses, messages, mediaUrls, promises, ledgerDocs, nextMilestone, now);
        if (getApp() && getApp().globalData) {
          getApp().globalData.profile = profile;
        }
      } catch (error) {
        if (this._detached || seq !== this._refreshSeq) return;
        if (error && error.code === 'NOT_PAIRED') {
          wx.reLaunch({ url: '/pages/pair/pair' });
          return;
        }
        console.error('[home] 加载失败', error);
        if (this._loadedOnce) {
          this.setData({ loading: false, errorText: '' });
          if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
            wx.showToast({ title: '刷新失败', icon: 'none' });
          }
        } else {
          this.setData({
            loading: false,
            errorText: '加载失败，下拉重试',
          });
        }
      }
    },

    render(profile, milestones, courses, messages, mediaUrls, promises, ledgerDocs, precomputedNext, precomputedNow) {
      const resolve = function (src) {
        return images.display(src, mediaUrls);
      };
      const now = precomputedNow || new Date();
      const start = time.parseDate(profile.startDate);
      this._courses = Array.isArray(courses) ? courses : [];
      this._loadedOnce = true;

      this._statusBgRetried = '';
      const momo = this.buildPerson(profile, this._courses, 'momo', now, resolve);
      const ta = this.buildPerson(profile, this._courses, 'ta', now, resolve);
      const autoMomo = status.normalizeAutoConfig(profile.statusAutoMomo);
      const rawNext = precomputedNext !== undefined ? precomputedNext : this.findNext(milestones, now);
      const nextMilestone = rawNext && rawNext.bgImage
        ? Object.assign({}, rawNext, { bgImage: resolve(rawNext.bgImage) })
        : rawNext;

      this.setData({
        loading: false,
        errorText: '',
        daysTogether: time.daysTogether(profile.startDate, now),
        startDateText: start ? time.fullDateText(start) : '',
        todayText: time.monthDayText(time.formatDate(now)) + ' · ' + time.weekdayText(now),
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
        myStatusBgRaw: momo.bgImageRaw,
        myStatusBg: momo.bgImage,
        myStatusRemain: momo.remain,
        myStatusAutoTag: momo.autoTag,
        taStatusHas: ta.hasStatus,
        taStatusKind: ta.manualKind,
        taStatusIcon: ta.statusIcon,
        taStatusText: ta.text,
        taStatusNote: ta.note,
        taStatusBg: ta.bgImage,
        taStatusRemain: ta.remain,
        taStatusAutoTag: ta.autoTag,
        autoClassEnabled: autoMomo.classEnabled,
        autoRules: this.decorAutoRules(autoMomo.rules),
        recentStatuses: status.recentStatuses(profile.statusHistory, 6, 'momo'),
        ...this.summarizeMessages(messages, profile),
        nextMilestone: nextMilestone,
        promiseSummary: promiseUtil.summarizeForHome(promises),
        ledgerSummary: ledgerUtil.summarizeForHome(ledgerDocs, now),
      });
    },

    decorAutoRules(rules) {
      return (rules || []).map(function (r) {
        const def = status.findStatus(r.kind) || {};
        return Object.assign({}, r, {
          icon: status.isValidIcon(r.icon) ? r.icon : (def.icon || 'sun'),
          label: r.text || def.text || '',
        });
      });
    },

    buildPerson(profile, courses, who, now, resolve) {
      const resolved = status.resolvePersonStatus(profile, courses, who, now);
      const bgImageRaw = resolved.bgImage || '';

      return {
        bio: String((who === 'ta' ? profile.taBio : profile.momoBio) || '').trim(),
        manualKind: resolved.manualKind,
        hasStatus: resolved.hasStatus,
        statusIcon: resolved.icon,
        text: resolved.text,
        note: resolved.note,
        bgImageRaw: bgImageRaw,
        bgImage: bgImageRaw && resolve ? resolve(bgImageRaw) : '',
        remain: resolved.remain,
        autoTag: resolved.autoTag,
      };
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

    goCalendar: function () {
      if (typeof this.triggerEvent === 'function') {
        this.triggerEvent('switchtab', { index: 1 });
      }
    },

    goMessage: function () {
      wx.navigateTo({ url: '/pages/message/message' });
    },

    goPromise: function () {
      wx.navigateTo({ url: '/pages/promise/promise' });
    },

    goLedger: function () {
      wx.navigateTo({ url: '/pages/ledger/ledger' });
    },

    goMine: function () {
      wx.navigateTo({ url: '/pages/mine/mine' });
    },

    openSheetFor() {
      const curKind = this.data.myStatusKind;
      const curNote = this.data.myStatusNote;
      const curBgRaw = curKind && curKind !== 'idle' ? (this.data.myStatusBgRaw || '') : '';
      const curBgPreview = curBgRaw ? (this.data.myStatusBg || '') : '';
      const isIdle = !curKind || curKind === 'idle';
      const isCustom = curKind === 'custom';
      const opt = (isIdle || isCustom) ? null : (status.findStatus(curKind) || status.findStatus('idle'));
      const customIcon = isCustom && status.isValidIcon(this.data.myStatusIcon) ? this.data.myStatusIcon : 'sparkles';
      const customText = isCustom ? String(this.data.myStatusText || '').trim() : '';
      const prof = (getApp().globalData && getApp().globalData.profile) || {};
      const autoMomo = status.normalizeAutoConfig(prof.statusAutoMomo);
      this._origStatusBg = curBgRaw;
      this._sessionStatusBgUploads = [];
      this._draftBgRetried = '';
      this.syncTabBar(true);
      motion.openSheet(this, 'statusSheet', {
        statusMode: 'manual',
        statusStep: isIdle ? 'pick' : 'edit',
        statusEditSource: isIdle ? 'pick' : 'home',
        statusCustomOpen: false,
        statusCustomIcon: 'sparkles',
        statusCustomText: '',
        statusDraftKind: isIdle ? 'idle' : (isCustom ? 'custom' : (opt ? opt.kind : 'idle')),
        statusDraftIcon: isIdle ? 'sparkles' : (isCustom ? customIcon : (opt ? opt.icon : 'sparkles')),
        statusDraftLabel: isIdle ? '' : (isCustom ? customText : (opt ? opt.text : '')),
        statusNote: !isIdle ? (curNote || '') : '',
        statusDraftBg: curBgRaw,
        statusDraftBgPreview: curBgPreview,
        statusBgUploading: false,
        recentStatuses: status.recentStatuses(prof.statusHistory, 6, 'momo'),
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
      this.cleanupUnsavedStatusBg();
      this._origStatusBg = '';
      this.syncTabBar(false);
      motion.closeSheet(this, 'statusSheet', {
        rulePickingKind: false,
        statusCustomOpen: false,
        statusBgUploading: false,
      });
    },

    toggleAutoMode: function () {
      keyboard.reset(this, true);
      const nextMode = this.data.statusMode === 'auto' ? 'manual' : 'auto';
      const patch = {
        statusMode: nextMode,
        statusCustomOpen: false,
        rulePickingKind: false,
      };
      if (nextMode === 'manual') {
        patch.statusStep = 'pick';
      }
      this.setData(patch);
    },

    goStatusHistory: function () {
      this.cleanupUnsavedStatusBg();
      this._origStatusBg = '';
      this.syncTabBar(false);
      motion.closeSheet(this, 'statusSheet');
      wx.navigateTo({ url: '/pages/status-history/status-history' });
    },

    previewTaStatusBg: function () {
      if (!this.data.taStatusHas || !this.data.taStatusBg) return;
      wx.previewImage({
        current: this.data.taStatusBg,
        urls: [this.data.taStatusBg],
      });
    },

    cleanupUnsavedStatusBg: function (keepFileID) {
      const list = Array.isArray(this._sessionStatusBgUploads) ? this._sessionStatusBgUploads : [];
      this._sessionStatusBgUploads = [];
      if (this._statusBgLoading) {
        this._statusBgLoading = null;
        wx.hideLoading();
      }
      list.forEach(function (fileID) {
        if (fileID && fileID !== keepFileID) {
          images.remove(fileID).catch(function () {});
        }
      });
    },

    extOf: function (path) {
      const m = /\.([a-zA-Z0-9]+)$/.exec(String(path || ''));
      return m ? '.' + m[1].toLowerCase() : '.jpg';
    },

    chooseStatusBg: async function () {
      const uploads = this._sessionStatusBgUploads;
      const isCurrent = () => !this._detached && this.data.statusSheet &&
        this._sessionStatusBgUploads === uploads;
      if (!uploads || !isCurrent() || this.data.statusBgUploading) return;
      this.setData({ statusBgUploading: true });
      try {
        const res = await wx.chooseMedia({
          count: 1,
          mediaType: ['image'],
          sizeType: ['compressed'],
        });
        const file = res && res.tempFiles && res.tempFiles[0];
        if (!file || !file.tempFilePath || !isCurrent()) return;

        let fileID;
        let previewUrl = '';
        wx.showLoading({ title: '上传中', mask: true });
        this._statusBgLoading = uploads;
        try {
          const uploadPath = await images.prepareUpload(file.tempFilePath);
          if (!isCurrent()) return;
          const ext = this.extOf(uploadPath);
          const cloudPath = 'status/' + Date.now() + '-' + store.newId() + ext;
          fileID = await images.save(uploadPath, cloudPath);
          if (isCurrent()) previewUrl = await images.previewUploaded(fileID, uploadPath);
        } finally {
          if (this._statusBgLoading === uploads) {
            this._statusBgLoading = null;
            wx.hideLoading();
          }
        }
        if (!isCurrent()) {
          images.remove(fileID).catch(function () {});
          return;
        }
        const prevDraft = this.data.statusDraftBg;
        const prevIndex = uploads.indexOf(prevDraft);
        if (prevDraft !== fileID && prevIndex >= 0) {
          images.remove(prevDraft).catch(function () {});
          uploads.splice(prevIndex, 1);
        }
        if (uploads.indexOf(fileID) < 0) uploads.push(fileID);
        this._draftBgRetried = '';
        this.setData({
          statusDraftBg: fileID,
          statusDraftBgPreview: previewUrl,
        });
      } catch (error) {
        if (!isCurrent() || (error && /cancel/i.test(error.errMsg || ''))) return;
        console.error('[home] 状态背景图上传失败', error);
        wx.showToast({ title: images.errorTitle(error), icon: 'none' });
      } finally {
        if (isCurrent()) {
          this.setData({ statusBgUploading: false });
        }
      }
    },

    clearStatusBg: function () {
      const curDraft = this.data.statusDraftBg;
      const uploads = Array.isArray(this._sessionStatusBgUploads) ? this._sessionStatusBgUploads : [];
      const index = uploads.indexOf(curDraft);
      if (index >= 0) {
        images.remove(curDraft).catch(function () {});
        uploads.splice(index, 1);
      }
      this.setData({
        statusDraftBg: '',
        statusDraftBgPreview: '',
      });
    },

    onMyStatusBgError: async function (e) {
      const raw = this.data.myStatusBgRaw || '';
      const cur = this.data.myStatusBg || '';
      console.error('[home] 状态背景图加载失败', { raw: raw, src: cur, detail: e && e.detail });
      if (raw.indexOf('cloud://') === 0 && this._statusBgRetried !== raw) {
        this._statusBgRetried = raw;
        if (typeof store.invalidateMediaUrl === 'function') store.invalidateMediaUrl(raw);
        let fresh = '';
        try {
          if (typeof store.getMediaUrls === 'function') {
            const urls = await store.getMediaUrls([raw]);
            fresh = images.display(raw, urls) || '';
          }
          if (!fresh && typeof images.previewUploaded === 'function') {
            fresh = await images.previewUploaded(raw, '');
          }
        } catch (_) {
          fresh = '';
        }
        if (this._detached || this.data.myStatusBgRaw !== raw) return;
        if (fresh && fresh !== cur) {
          this.setData({ myStatusBg: fresh });
        } else if (cur) {
          this.setData({ myStatusBg: '' });
        }
        return;
      }
      if (!this._detached && cur) {
        this.setData({ myStatusBg: '' });
      }
    },

    onDraftBgError: async function (e) {
      const raw = this.data.statusDraftBg || '';
      const cur = this.data.statusDraftBgPreview || '';
      console.error('[home] 状态预览图加载失败', { raw: raw, src: cur, detail: e && e.detail });
      if (raw.indexOf('cloud://') === 0 && this._draftBgRetried !== raw) {
        this._draftBgRetried = raw;
        if (typeof store.invalidateMediaUrl === 'function') store.invalidateMediaUrl(raw);
        let fresh = '';
        try {
          if (typeof store.getMediaUrls === 'function') {
            const urls = await store.getMediaUrls([raw]);
            fresh = images.display(raw, urls) || '';
          }
          if (!fresh && typeof images.previewUploaded === 'function') {
            fresh = await images.previewUploaded(raw, '');
          }
        } catch (_) {
          fresh = '';
        }
        if (this._detached || this.data.statusDraftBg !== raw) return;
        if (fresh && fresh !== cur) {
          this.setData({ statusDraftBgPreview: fresh });
        } else if (cur) {
          this.setData({ statusDraftBgPreview: '' });
        }
        return;
      }
      if (!this._detached && cur) {
        this.setData({ statusDraftBgPreview: '' });
      }
    },

    toggleCustomCard: function () {
      const nextOpen = !this.data.statusCustomOpen;
      if (!nextOpen) keyboard.reset(this, true);
      this.setData({ statusCustomOpen: nextOpen });
    },

    onCustomNameInput: function (e) {
      this.setData({ statusCustomText: e.detail.value });
    },

    selectCustomCardIcon: function (e) {
      const icon = e.currentTarget.dataset.icon;
      if (!status.isValidIcon(icon)) return;
      this.setData({ statusCustomIcon: icon });
    },

    confirmCustomStatus: function () {
      const text = String(this.data.statusCustomText || '').trim();
      if (!text) {
        wx.showToast({ title: '请输入名称', icon: 'none' });
        return;
      }
      const icon = status.isValidIcon(this.data.statusCustomIcon) ? this.data.statusCustomIcon : 'sparkles';
      keyboard.reset(this, true);
      this.setData({
        statusDraftKind: 'custom',
        statusDraftIcon: icon,
        statusDraftLabel: text,
        statusCustomOpen: false,
        statusStep: 'edit',
        statusEditSource: 'pick',
      });
    },

    selectRecentStatus: function (e) {
      const idx = Number(e.currentTarget.dataset.idx);
      const list = this.data.recentStatuses || [];
      const item = list[idx];
      if (!item) return;
      keyboard.reset(this, true);
      this.setData({
        statusDraftKind: item.kind,
        statusDraftIcon: item.icon,
        statusDraftLabel: item.text,
        statusCustomOpen: false,
        statusStep: 'edit',
        statusEditSource: 'pick',
      });
    },

    selectStatus: function (e) {
      const kind = e.currentTarget.dataset.kind;
      const opt = status.findStatus(kind);
      if (!opt || opt.kind === 'idle') return;
      keyboard.reset(this, true);
      this.setData({
        statusDraftKind: opt.kind,
        statusDraftIcon: opt.icon,
        statusDraftLabel: opt.text,
        statusCustomOpen: false,
        statusStep: 'edit',
        statusEditSource: 'pick',
      });
    },

    backToStatusPick: function () {
      keyboard.reset(this, true);
      const patch = {
        statusStep: 'pick',
        statusCustomOpen: false,
      };
      if (this.data.statusDraftKind === 'custom') {
        patch.statusCustomText = this.data.statusDraftLabel || '';
        patch.statusCustomIcon = status.isValidIcon(this.data.statusDraftIcon) ? this.data.statusDraftIcon : 'sparkles';
      }
      this.setData(patch);
    },

    resumeCurrentStatus: function () {
      const curKind = this.data.myStatusKind;
      if (!curKind || curKind === 'idle') return;
      const isCustom = curKind === 'custom';
      const opt = isCustom ? null : status.findStatus(curKind);
      const icon = isCustom
        ? (status.isValidIcon(this.data.myStatusIcon) ? this.data.myStatusIcon : 'sparkles')
        : (opt ? opt.icon : 'sparkles');
      const label = isCustom ? String(this.data.myStatusText || '').trim() : (opt ? opt.text : '');
      keyboard.reset(this, true);
      this.setData({
        statusDraftKind: isCustom ? 'custom' : (opt ? opt.kind : 'idle'),
        statusDraftIcon: icon,
        statusDraftLabel: label,
        statusCustomOpen: false,
        statusStep: 'edit',
        statusEditSource: 'pick',
      });
    },

    onStatusNoteInput: function (e) {
      this.setData({ statusNote: e.detail.value });
    },

    saveStatus: function () {
      if (this.data.statusBgUploading) {
        wx.showToast({ title: '图片上传中', icon: 'none' });
        return;
      }
      if (this.data.statusDraftKind === 'custom') {
        const text = String(this.data.statusDraftLabel || '').trim();
        if (!text) {
          wx.showToast({ title: '请输入名称', icon: 'none' });
          return;
        }
        const icon = status.isValidIcon(this.data.statusDraftIcon) ? this.data.statusDraftIcon : 'sparkles';
        return this.updateStatus({ kind: 'custom', text: text, icon: icon });
      }
      const opt = status.findStatus(this.data.statusDraftKind);
      if (!opt || opt.kind === 'idle') {
        wx.showToast({ title: '请先选择状态', icon: 'none' });
        return;
      }
      return this.updateStatus(opt);
    },

    clearStatus() {
      return this.updateStatus(null);
    },

    async updateStatus(opt) {
      if (this._savingStatus) return;
      this._savingStatus = true;
      const clearing = !opt;
      const draftBg = clearing ? '' : (this.data.statusDraftBg || '');
      const draftPreview = clearing ? '' : (this.data.statusDraftBgPreview || '');
      try {
        this._refreshSeq = (this._refreshSeq || 0) + 1;
        const latest = await store.saveMyStatus(opt, this.data.statusNote, draftBg);
        if (this._detached) return;
        this.cleanupUnsavedStatusBg(draftBg);
        this._origStatusBg = '';
        if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
        const momo = this.buildPerson(latest, this._courses || [], 'momo', new Date());
        let nextBg = '';
        if (momo.bgImageRaw) {
          if (momo.bgImageRaw.indexOf('cloud://') === 0 && typeof store.getMediaUrls === 'function') {
            const mediaUrls = await store.getMediaUrls([momo.bgImageRaw]);
            if (this._detached) return;
            nextBg = images.display(momo.bgImageRaw, mediaUrls) || '';
          }
          if (!nextBg) {
            nextBg = draftPreview || (momo.bgImageRaw === this.data.myStatusBgRaw ? this.data.myStatusBg : '');
          }
        }
        this._statusBgRetried = '';
        this.syncTabBar(false);
        motion.closeSheet(this, 'statusSheet', {
          rulePickingKind: clearing ? false : this.data.rulePickingKind,
          statusCustomOpen: false,
          statusBgUploading: false,
          recentStatuses: status.recentStatuses(latest.statusHistory, 6, 'momo'),
          myStatusHas: momo.hasStatus,
          myStatusKind: momo.manualKind,
          myStatusIcon: momo.statusIcon,
          myStatusText: momo.text,
          myStatusNote: momo.note,
          myStatusBgRaw: momo.bgImageRaw,
          myStatusBg: nextBg,
          myStatusRemain: momo.remain,
          myStatusAutoTag: momo.autoTag,
        });
        if (clearing) wx.showToast({ title: '已结束', icon: 'none' });
      } catch (error) {
        console.error('[home] 更新状态失败', error);
        wx.showToast({ title: clearing ? '结束失败' : '保存失败', icon: 'none' });
      } finally {
        this._savingStatus = false;
      }
    },

    saveAutoConfig(update) {
      const pending = this._autoConfigSave || Promise.resolve();
      this._autoConfigSave = pending.then(async () => {
        if (this._detached) return false;
        try {
          const next = update({
            classEnabled: this.data.autoClassEnabled,
            rules: this.data.autoRules,
          });
          if (!next) return false;
          const clean = status.normalizeAutoConfig(next);
          this._refreshSeq = (this._refreshSeq || 0) + 1;
          const saved = await store.saveProfile({ statusAutoMomo: clean }, true);
          if (this._detached) return false;
          const latest = saved || (await store.loadProfile());
          if (this._detached) return false;
          if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
          const momo = this.buildPerson(latest, this._courses || [], 'momo', new Date());
          const nextMyStatusBg = momo.bgImageRaw && momo.bgImageRaw === this.data.myStatusBgRaw
            ? this.data.myStatusBg
            : '';
          this.setData({
            autoClassEnabled: clean.classEnabled,
            autoRules: this.decorAutoRules(clean.rules),
            myStatusHas: momo.hasStatus,
            myStatusKind: momo.manualKind,
            myStatusIcon: momo.statusIcon,
            myStatusText: momo.text,
            myStatusNote: momo.note,
            myStatusBgRaw: momo.bgImageRaw,
            myStatusBg: nextMyStatusBg,
            myStatusRemain: momo.remain,
            myStatusAutoTag: momo.autoTag,
          });
          if (typeof this.triggerEvent === 'function') {
            this.triggerEvent('profilechange', { source: 'home', profile: latest });
          }
          return true;
        } catch (error) {
          console.error('[home] 保存自动状态失败', error);
          if (!this._detached) wx.showToast({ title: '保存失败', icon: 'none' });
          return false;
        }
      });
      return this._autoConfigSave;
    },

    toggleAutoClass: function () {
      return this.saveAutoConfig(({ classEnabled, rules }) => ({ classEnabled: !classEnabled, rules }));
    },

    toggleAutoRule: function (e) {
      const id = e.currentTarget.dataset.id;
      return this.saveAutoConfig(({ classEnabled, rules }) => {
        const idx = rules.findIndex((rule) => rule.id === id);
        if (idx < 0) return null;
        const nextRules = rules.slice();
        nextRules[idx] = Object.assign({}, rules[idx], { enabled: !rules[idx].enabled });
        return { classEnabled, rules: nextRules };
      });
    },

    removeAutoRule: function (e) {
      const id = e.currentTarget.dataset.id;
      return this.saveAutoConfig(({ classEnabled, rules }) => {
        const nextRules = rules.filter((rule) => rule.id !== id);
        return nextRules.length < rules.length ? { classEnabled, rules: nextRules } : null;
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
      if (kind === 'custom') {
        const icon = status.isValidIcon(this.data.ruleCustomIcon) ? this.data.ruleCustomIcon : 'sparkles';
        const text = String(this.data.ruleCustomText || '').trim();
        this.setData({
          ruleKind: 'custom',
          ruleIcon: icon,
          ruleLabel: text || '自定义',
          rulePickingKind: true,
        });
        return;
      }
      const opt = status.findStatus(kind);
      if (!opt) return;
      this.setData({
        ruleKind: opt.kind,
        ruleIcon: opt.icon,
        ruleLabel: opt.text,
        rulePickingKind: false,
      });
    },

    pickRuleCustomIcon: function (e) {
      const icon = e.currentTarget.dataset.icon;
      if (!status.isValidIcon(icon)) return;
      const patch = { ruleCustomIcon: icon };
      if (this.data.ruleKind === 'custom') {
        patch.ruleIcon = icon;
      }
      this.setData(patch);
    },

    onRuleCustomTextInput: function (e) {
      const val = e.detail.value;
      const patch = { ruleCustomText: val };
      if (this.data.ruleKind === 'custom') {
        patch.ruleLabel = String(val || '').trim() || '自定义';
      }
      this.setData(patch);
    },

    onRuleNoteInput: function (e) {
      this.setData({ ruleNote: e.detail.value });
    },

    async addAutoRule() {
      if (this._addingAutoRule) return;
      const start = this.data.ruleStart;
      const end = this.data.ruleEnd;
      if (!start || !end || start === end) {
        return wx.showToast({ title: '起止时间不能相同', icon: 'none' });
      }
      let opt;
      if (this.data.ruleKind === 'custom') {
        const text = String(this.data.ruleCustomText || '').trim();
        if (!text) {
          return wx.showToast({ title: '请输入名称', icon: 'none' });
        }
        const icon = status.isValidIcon(this.data.ruleCustomIcon) ? this.data.ruleCustomIcon : 'sparkles';
        opt = { kind: 'custom', text: text, icon: icon };
      } else {
        opt = status.findStatus(this.data.ruleKind) || status.findStatus('sleep');
      }
      if (!opt) return;
      const rule = {
        id: 'rule_' + store.newId(),
        start: start,
        end: end,
        kind: opt.kind,
        icon: opt.icon,
        text: opt.text,
        note: String(this.data.ruleNote || '').trim(),
        enabled: true,
      };
      this._addingAutoRule = true;
      try {
        const ok = await this.saveAutoConfig(({ classEnabled, rules }) => ({ classEnabled, rules: rules.concat(rule) }));
        if (ok && !this._detached) {
          this.setData({ ruleNote: '', ruleCustomText: '', rulePickingKind: false });
        }
      } finally {
        this._addingAutoRule = false;
      }
    },
  },
});
