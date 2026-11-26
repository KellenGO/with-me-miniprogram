const store = require('../../utils/store.js');
const images = require('../../utils/images.js');
const time = require('../../utils/time.js');
const periods = require('../../utils/periods.js');
const scheduleEditor = require('../../utils/schedule-editor.js');
const scheduleImport = require('../../utils/schedule-import.js');
const courseWeeks = require('../../utils/course-weeks.js');
const courseColors = require('../../utils/course-colors.js');
const tabBehavior = require('../../utils/tab-behavior.js');
const motion = require('../../utils/motion.js');
const keyboard = require('../../utils/keyboard.js');

const WEEK = ['一', '二', '三', '四', '五', '六', '日'];
const CELL_HEIGHT = 100;

/** 概念版皮肤：标题与每格课程的色板槽位 */
const CONCEPT_META = {
  village: { title: '课程花圃' },
  press: { title: '本周课表' },
  comic: { title: '课表分镜' },
  fridge: { title: '本周磁贴课表' },
};

function buildWeeksFields(prefix, rawWeeks, open) {
  const weeks = courseWeeks.normalizeWeeks(rawWeeks);
  const chipTotal = Math.min(
    courseWeeks.MAX_WEEKS,
    Math.max(courseWeeks.DEFAULT_TOTAL_WEEKS, weeks.length ? weeks[weeks.length - 1] : 0)
  );
  const preset = courseWeeks.detectPreset(weeks, courseWeeks.DEFAULT_TOTAL_WEEKS);
  const isOpen = open !== undefined ? Boolean(open) : false;
  const out = {};
  out[prefix + 'Weeks'] = weeks;
  out[prefix + 'WeeksLabel'] = courseWeeks.formatWeeks(weeks) || '每周';
  out[prefix + 'WeeksPreset'] = preset;
  out[prefix + 'WeeksOpen'] = isOpen;
  out[prefix === 'form' ? 'formWeekChips' : 'importWeekChips'] = courseWeeks.buildWeekGrid(
    weeks,
    chipTotal
  );
  return out;
}

/**
 * 概念版表格：把同一门课连续占用的节次合成一个格子。
 * 自动配色使用皮肤色板，手动选色沿用课程的颜色。
 */
function buildConceptRows(grid) {
  const coveredUntil = WEEK.map(function () { return 0; });
  return (grid || []).map(function (row, rowIndex) {
    return {
      key: 'r' + rowIndex,
      cells: (row || []).map(function (cell, dayIndex) {
        if (rowIndex < coveredUntil[dayIndex]) return null;

        const span = cell ? cell.span : 1;
        if (cell) {
          coveredUntil[dayIndex] = rowIndex + span;
        }

        const custom = cell && courseColors.isValidColor(cell.color) ? courseColors.getColor(cell.color) : null;
        return {
          key: dayIndex,
          filled: Boolean(cell),
          span: span,
          // 有课才轮色：空格子保持纸色，四色按 (节次 + 星期) % 4
          tint: (rowIndex + dayIndex) % 4,
          colorStyle: custom ? 'background: ' + custom.bg + '; color: ' + custom.text + ';' : '',
          name: cell ? cell.name : '',
          room: (cell && cell.room) || '',
          isNow: Boolean(cell && cell.isNow),
          day: dayIndex,
          period: rowIndex,
        };
      }).filter(Boolean),
    };
  });
}

Component({
  behaviors: [tabBehavior],

  data: {
    loading: true,
    week: WEEK,
    todayDay: 0,

    viewWho: 'momo',
    momoName: '我',
    taName: 'Ta',
    momoAvatar: '',
    taAvatar: '',

    schedule: [],
    grid: [],
    rows: [],
    nowIndex: 0,
    stateText: '',
    todayCourses: [],
    schedAnimClass: '',

    // 周次切换
    showWeekBar: false,
    viewWeek: 1,
    currentWeek: 0,
    maxWeek: courseWeeks.DEFAULT_TOTAL_WEEKS,
    isCurrentWeek: true,
    highlightToday: true,
    weekStatusLabel: '',
    weekNumOptions: Array.from({ length: courseWeeks.DEFAULT_TOTAL_WEEKS }, function (_, i) {
      return '第 ' + (i + 1) + ' 周';
    }),

    // 课程表单
    editing: false,
    editingMounted: false,
    editingVisible: false,
    formId: '',
    formName: '',
    formRoom: '',
    formDayIndex: 0,
    formStartIndex: 0,
    formEndIndex: 0,
    formColor: '',
    ...buildWeeksFields('form', [], false),
    colorOptions: courseColors.COURSE_COLORS,
    startOptions: [],
    endOptions: [],
    weekOptions: WEEK.map(function (d) {
      return '周' + d;
    }),

    // 作息自定义弹层
    editingSchedule: false,
    editingScheduleMounted: false,
    editingScheduleVisible: false,
    ...scheduleEditor.initialData(),

    // 课表截图导入弹层
    importing: false,
    importingMounted: false,
    importingVisible: false,
    importMode: 'replace',
    importDrafts: [],
    importSelectedCount: 0,
    importIssueCount: 0,
    importCanConfirm: false,
    importEditIndex: -1,
    importFormName: '',
    importFormRoom: '',
    importFormDayIndex: 0,
    importFormStartIndex: 0,
    importFormEndIndex: 0,
    ...buildWeeksFields('importForm', [], false),
    importStartOptions: [],
    importEndOptions: [],

    // 概念版（四套皮肤）派生字段
    conceptTitle: CONCEPT_META.village.title,
    conceptRange: '',
    conceptRows: [],
  },

  lifetimes: {
    attached: function () {
      this.setData({ todayDay: time.weekdayIndex(new Date()) });
      this.refresh();
    },
    detached: function () {
      this._detached = true;
      this._refreshSeq = (this._refreshSeq || 0) + 1;
      motion.clearTimers(this);
    },
  },

  observers: {
    skinKey: function (skinKey) {
      // 概念版标题随皮肤切换
      const meta = CONCEPT_META[skinKey];
      const nextTitle = meta ? meta.title : CONCEPT_META.village.title;
      if (nextTitle !== this.data.conceptTitle) {
        this.setData({ conceptTitle: nextTitle });
      }
    },
  },

  methods: {
    async refresh() {
      const seq = (this._refreshSeq || 0) + 1;
      this._refreshSeq = seq;
      try {
        const results = await Promise.all([
          store.loadProfile(),
          store.fetchAll('course'),
        ]);
        if (this._detached || seq !== this._refreshSeq) return;
        const profile = results[0];
        const courses = results[1];
        const mediaUrls = await store.getMediaUrls([profile.momoAvatar, profile.taAvatar]);
        if (this._detached || seq !== this._refreshSeq) return;
        const resolve = function (src) {
          return images.display(src, mediaUrls);
        };

        this._profile = profile;
        this._courses = courses;

        const keepWeek = this._hasAppliedWeek ? this.data.viewWeek : null;
        this.applyWho(this.data.viewWho, keepWeek, {
          loading: false,
          momoName: profile.momoName || '我',
          taName: profile.taName || 'Ta',
          momoAvatar: resolve(profile.momoAvatar),
          taAvatar: resolve(profile.taAvatar),
        });
      } catch (error) {
        if (this._detached || seq !== this._refreshSeq) return;
        console.error('[schedule] 加载失败', error);
        this.setData({ loading: false });
        wx.showToast({ title: '加载失败，下拉重试', icon: 'none' });
      }
    },

    applyWho(who, preferredWeek, extraPatch) {
      const profile = this._profile || store.DEFAULT_PROFILE;
      const courses = this._courses || [];
      const schedule =
        who === 'ta' ? profile.scheduleTa : profile.scheduleMomo;
      const termStart =
        who === 'ta' ? profile.termStartTa : profile.termStartMomo;
      const now = new Date();
      const todayDay = time.weekdayIndex(now);

      const state = periods.periodState(schedule, now);
      const nowIndex = state.state === 'class' ? state.index : 0;
      const rows = schedule.map(function (period, index) {
        const startTime = periods.hhmm(period.start);
        const endTime = periods.hhmm(period.end);
        return {
          index: index + 1,
          startTime: startTime,
          endTime: endTime,
          timeText: startTime + '-' + endTime,
          gapBefore: index > 0 && period.start - schedule[index - 1].end >= 60,
          isNow: index + 1 === nowIndex,
        };
      });

      const mine = courses.filter(function (c) {
        return c.who === who;
      });
      const info = courseWeeks.weekInfo(termStart, now);
      const hasScoped = courseWeeks.hasAnyWeekScoped(mine);
      const showWeekBar = info.configured || hasScoped;
      const maxWeek = Math.min(
        courseWeeks.MAX_WEEKS,
        Math.max(
          courseWeeks.maxWeekOfCourses(mine),
          info.week > 0 ? Math.min(courseWeeks.MAX_WEEKS, info.week) : courseWeeks.DEFAULT_TOTAL_WEEKS
        )
      );
      const rawWeek = Number(preferredWeek);
      const viewWeek =
        Number.isInteger(rawWeek) && rawWeek >= 1 && rawWeek <= maxWeek
          ? rawWeek
          : Math.min(maxWeek, Math.max(1, info.displayWeek));
      const isCurrentWeek =
        info.configured && info.status === 'active' && viewWeek === info.week;
      const weekStatusLabel = !info.configured
        ? ''
        : info.status === 'before'
          ? '未开学'
          : info.status === 'after'
            ? '已结课'
            : isCurrentWeek
              ? '本周'
              : '';
      const weekNumOptions = Array.from({ length: maxWeek }, function (_, idx) {
        const w = idx + 1;
        return info.configured && info.status === 'active' && w === info.week
          ? '第 ' + w + ' 周（本周）'
          : '第 ' + w + ' 周';
      });
      this._hasAppliedWeek = true;

      const colorMap = courseColors.buildColorMap(mine);
      const courseById = {};
      mine.forEach(function (c) {
        if (c && c._id) courseById[c._id] = c;
      });

      const visibleCourses = showWeekBar
        ? mine.filter(function (c) {
            return courseWeeks.isCourseInWeek(c, viewWeek);
          })
        : mine;

      const todayCourses = periods
        .dayList(mine, who, schedule, now, todayDay, info.activeWeek)
        .map(function (item) {
          const raw = (item._id && courseById[item._id]) || item;
          const c = courseColors.resolveCourseColor(raw, colorMap);
          return Object.assign({}, item, { colorSolid: c.solid });
        });

      const highlightNow = !showWeekBar || !info.configured || isCurrentWeek;
      const grid = this.buildGrid(
        visibleCourses,
        rows,
        highlightNow ? nowIndex : 0,
        todayDay,
        colorMap
      );
      this.setData(Object.assign({
        viewWho: who,
        todayDay: todayDay,
        schedule: schedule,
        conceptRange: courseWeeks.weekDateRange(termStart, showWeekBar ? viewWeek : 0, now),
        showWeekBar: showWeekBar,
        viewWeek: viewWeek,
        currentWeek: info.status === 'active' ? info.week : 0,
        maxWeek: maxWeek,
        isCurrentWeek: isCurrentWeek,
        highlightToday: highlightNow,
        weekStatusLabel: weekStatusLabel,
        weekNumOptions: weekNumOptions,
        rows: rows,
        grid: grid,
        conceptRows: buildConceptRows(grid),
        nowIndex: highlightNow ? nowIndex : 0,
        stateText: periods.stateText(state),
        todayCourses: todayCourses,
        startOptions: rows.map(function (row) {
          return '第' + row.index + '节 ' + row.startTime;
        }),
        importStartOptions: this.buildImportStartOptions(rows),
      }, extraPatch || {}));

      if (this.data.editing) this.setData({ endOptions: this.endOptionsFor(this.data.formStartIndex) });
    },

    switchWho: function (e) {
      const who = e.currentTarget.dataset.who;
      if (who === this.data.viewWho) return;
      const dir = who === 'ta' ? 'next' : 'prev';
      this.applyWho(who, null, {
        schedAnimClass: motion.triggerSwitchAnim(this, 'schedAnimClass', dir),
      });
    },

    prevWeek: function () {
      if (this.data.viewWeek <= 1) return;
      this.applyWho(this.data.viewWho, this.data.viewWeek - 1, {
        schedAnimClass: motion.triggerSwitchAnim(this, 'schedAnimClass', 'prev'),
      });
    },

    nextWeek: function () {
      if (this.data.viewWeek >= this.data.maxWeek) return;
      this.applyWho(this.data.viewWho, this.data.viewWeek + 1, {
        schedAnimClass: motion.triggerSwitchAnim(this, 'schedAnimClass', 'next'),
      });
    },

    onWeekPick: function (e) {
      const next = Number(e.detail.value) + 1;
      if (!Number.isInteger(next) || next === this.data.viewWeek) return;
      const dir = next > this.data.viewWeek ? 'next' : 'prev';
      this.applyWho(this.data.viewWho, next, {
        schedAnimClass: motion.triggerSwitchAnim(this, 'schedAnimClass', dir),
      });
    },

    backToCurrentWeek: function () {
      if (!this.data.currentWeek || this.data.viewWeek === this.data.currentWeek) return;
      const dir = this.data.currentWeek > this.data.viewWeek ? 'next' : 'prev';
      this.applyWho(this.data.viewWho, this.data.currentWeek, {
        schedAnimClass: motion.triggerSwitchAnim(this, 'schedAnimClass', dir),
      });
    },

    buildGrid(courses, rows, nowIndex, todayDay, colorMap) {
      const grid = rows.map(() => Array(WEEK.length).fill(null));
      for (const course of courses) {
        const day = Number(course.day);
        if (!Number.isInteger(day) || day < 0 || day >= WEEK.length) continue;
        const start = Math.max(1, Math.floor(Number(course.start) || 1));
        const end = Math.min(rows.length, Math.floor(Number(course.end || course.start) || start));
        if (start > end) continue;

        const palette = courseColors.resolveCourseColor(course, colorMap);
        const cell = {
          _id: course._id,
          fullName: course.name || '',
          name: periods.shortName(course.name || '', 20),
          room: course.room || '',
          day: day,
          start: start,
          end: end,
          weeks: courseWeeks.normalizeWeeks(course.weeks),
          color: course.color || '',
          nameStyle: 'color: ' + palette.text + ';',
          roomStyle: 'color: ' + palette.roomText + ';',
          dotStyle: 'background: rgba(' + palette.rgb + ', 0.94);',
        };

        // 旧课有重叠时，按连续空格排版，点击仍编辑原来的课程节次。
        let first = start;
        while (first <= end) {
          if (grid[first - 1][day]) {
            first += 1;
            continue;
          }
          let last = first;
          let gapHeight = 0;
          while (last < end && !grid[last][day]) {
            if (rows[last].gapBefore) gapHeight += 18;
            last += 1;
          }
          const span = last - first + 1;
          const isNow = day === todayDay && nowIndex >= first && nowIndex <= last;
          const block = {
            ...cell,
            isNow: isNow,
            span: span,
            blockStyle: courseColors.blockStyleOf(palette, isNow),
            blockHeight: span * CELL_HEIGHT + (span - 1) * 4 + gapHeight,
          };
          for (let period = first; period <= last; period += 1) {
            grid[period - 1][day] = {
              ...block,
              isStart: period === first,
              isEnd: period === last,
              showText: period === first,
            };
          }
          first = last + 1;
        }
      }
      return grid;
    },

    // ---------------- 课程表单 ----------------

    openAdd: function (e) {
      if (this.data.loading || this.data.viewWho !== 'momo') return;
      const day =
        e && e.currentTarget.dataset.day !== undefined
          ? Number(e.currentTarget.dataset.day)
          : this.data.todayDay;
      this.syncTabBar(true);
      motion.openSheet(this, 'editing', Object.assign({
        formId: '',
        formName: '',
        formRoom: '',
        formDayIndex: day,
        formStartIndex: 0,
        formEndIndex: 0,
        formColor: '',
        endOptions: this.endOptionsFor(0),
      }, buildWeeksFields('form', [], false)));
    },

    openEdit: function (e) {
      if (this.data.loading || this.data.viewWho !== 'momo') return;
      const day = Number(e.currentTarget.dataset.day);
      const period = Number(e.currentTarget.dataset.period);
      const id = e.currentTarget.dataset.id || '';
      const matched = id
        ? (this._courses || []).find(function (c) { return c && c._id === id; })
        : null;
      const cell = matched || (this.data.grid[period] || [])[day];

      if (!cell) {
        this.syncTabBar(true);
        motion.openSheet(this, 'editing', Object.assign({
          formId: '',
          formName: '',
          formRoom: '',
          formDayIndex: day,
          formStartIndex: period,
          formEndIndex: period,
          formColor: '',
          endOptions: this.endOptionsFor(period),
        }, buildWeeksFields('form', [], false)));
        return;
      }

      const maxIdx = Math.max(0, this.data.schedule.length - 1);
      const startIdx = Math.max(0, Math.min(maxIdx, (Number(cell.start) || 1) - 1));
      const endIdx = Math.max(startIdx, Math.min(maxIdx, (Number(cell.end || cell.start) || 1) - 1));
      const cellName = matched ? (matched.name || '') : (cell.fullName || cell.name);
      this.syncTabBar(true);
      motion.openSheet(this, 'editing', Object.assign({
        formId: cell._id,
        formName: cellName,
        formRoom: cell.room || '',
        formDayIndex: Number(cell.day),
        formStartIndex: startIdx,
        formEndIndex: endIdx,
        formColor: cell.color || '',
        endOptions: this.endOptionsFor(startIdx),
      }, buildWeeksFields('form', cell.weeks, false)));
    },

    endOptionsFor(startIndex) {
      return this.data.schedule.slice(startIndex).map(function (p, i) {
        return '第' + (startIndex + i + 1) + '节 ' + periods.hhmm(p.end);
      });
    },

    closeForm: function () {
      this.syncTabBar(false);
      motion.closeSheet(this, 'editing');
    },

    onNameInput: function (e) {
      this.setData({ formName: e.detail.value });
    },

    onRoomInput: function (e) {
      this.setData({ formRoom: e.detail.value });
    },

    onDayChange: function (e) {
      this.setData({ formDayIndex: Number(e.detail.value) });
    },

    onStartChange: function (e) {
      const start = Number(e.detail.value);
      this.setData({
        formStartIndex: start,
        formEndIndex: Math.max(start, this.data.formEndIndex),
        endOptions: this.endOptionsFor(start),
      });
    },

    onEndChange: function (e) {
      this.setData({ formEndIndex: this.data.formStartIndex + Number(e.detail.value) });
    },

    pickCourseColor: function (e) {
      const key = e.currentTarget.dataset.key || '';
      this.setData({ formColor: key });
    },

    pickWeeksPreset: function (e) {
      const target = e.currentTarget.dataset.target === 'importForm' ? 'importForm' : 'form';
      const preset = e.currentTarget.dataset.preset;
      if (preset === 'custom') {
        this.setData({ [target + 'WeeksOpen']: !this.data[target + 'WeeksOpen'] });
        return;
      }
      const weeks = courseWeeks.presetWeeks(preset, courseWeeks.DEFAULT_TOTAL_WEEKS);
      this.setData(buildWeeksFields(target, weeks, false));
    },

    pickWeekRange: function (e) {
      const target = e.currentTarget.dataset.target === 'importForm' ? 'importForm' : 'form';
      const range = e.currentTarget.dataset.range;
      const weeks = courseWeeks.presetWeeks(range, courseWeeks.DEFAULT_TOTAL_WEEKS);
      this.setData(buildWeeksFields(target, weeks, true));
    },

    toggleWeekChip: function (e) {
      const target = e.currentTarget.dataset.target === 'importForm' ? 'importForm' : 'form';
      const num = Number(e.currentTarget.dataset.num);
      if (!Number.isInteger(num) || num < 1 || num > courseWeeks.MAX_WEEKS) return;
      const cur = (this.data[target + 'Weeks'] || []).slice();
      const idx = cur.indexOf(num);
      if (idx >= 0) cur.splice(idx, 1);
      else cur.push(num);
      const chips = this.data[target + 'WeekChips'] || [];
      const total = chips.length || courseWeeks.DEFAULT_TOTAL_WEEKS;
      const norm = courseWeeks.normalizeWeeks(cur);
      const next = norm.length === total && norm[0] === 1 && norm[norm.length - 1] === total ? [] : norm;
      this.setData(buildWeeksFields(target, next, true));
    },

    async save() {
      if (this._savingCourse) return;
      const name = String(this.data.formName || '').trim();
      if (name === '') return this.toast('请输入课程名称');
      if (this.data.formEndIndex < this.data.formStartIndex)
        return this.toast('结束节次不能早于开始节次');

      const payload = {
        who: this.data.viewWho,
        name: name,
        room: String(this.data.formRoom || '').trim(),
        day: this.data.formDayIndex,
        start: this.data.formStartIndex + 1,
        end: this.data.formEndIndex + 1,
        weeks: courseWeeks.normalizeWeeks(this.data.formWeeks),
        color: this.data.formColor || '',
      };
      if (!this.data.schedule[payload.start - 1] || !this.data.schedule[payload.end - 1]) {
        return this.toast('请选择有效节次');
      }
      const id = this.data.formId;
      const courses = this._courses || [];
      if (courses.some(function (course) {
        return course._id !== id && course.who === payload.who && Number(course.day) === payload.day &&
          Number(course.start) <= payload.end && Number(course.end || course.start) >= payload.start &&
          courseWeeks.weeksOverlap(payload.weeks, course.weeks);
      })) {
        return this.toast('所选时段与周次已有课程');
      }

      this._savingCourse = true;
      wx.showLoading({ title: '保存中', mask: true });
      try {
        if (id) {
          await store.updateItem('course', id, payload);
        } else {
          await store.addItem('course', payload);
        }
        wx.hideLoading();
        this.syncTabBar(false);
        motion.closeSheet(this, 'editing');
        await this.refresh();
      } catch (error) {
        wx.hideLoading();
        console.error('[schedule] 保存失败', error);
        this.toast('保存失败');
      } finally {
        this._savingCourse = false;
      }
    },

    removeById: function () {
      if (this._savingCourse || this._removing) return;
      const id = this.data.formId;
      if (!id) return;
      const self = this;
      wx.showModal({
        title: '删除课程？',
        confirmText: '删除',
        confirmColor: '#c25e7e',
        success: async function (res) {
          if (!res.confirm || self._removing) return;
          self._removing = true;
          wx.showLoading({ title: '删除中', mask: true });
          try {
            await store.removeItem('course', id);
            wx.hideLoading();
            if (self.data.editing && self.data.formId === id) {
              self.syncTabBar(false);
              motion.closeSheet(self, 'editing');
            }
            self.refresh();
          } catch (error) {
            wx.hideLoading();
            console.error('[schedule] 删除失败', error);
            self.toast('删除失败');
          } finally {
            self._removing = false;
          }
        },
      });
    },

    // ---------------- 作息自定义 ----------------

    openScheduleEditor: function () {
      if (this.data.loading || this.data.viewWho !== 'momo') return;
      const profile = this._profile || store.DEFAULT_PROFILE;
      const state = scheduleEditor.buildEditorState(profile.scheduleMomo, profile.termStartMomo);
      this.syncTabBar(true);
      motion.openSheet(this, 'editingSchedule', state);
    },

    closeScheduleEditor: function () {
      this.syncTabBar(false);
      motion.closeSheet(this, 'editingSchedule');
    },

    ...scheduleEditor.methods,

    async saveSchedule() {
      if (this._savingSchedule) return;
      const check = scheduleEditor.extractAndValidate(this.data.scheduleRows);
      if (!check.ok) {
        return this.toast(check.message);
      }

      this._savingSchedule = true;
      wx.showLoading({ title: '保存中', mask: true });
      try {
        const profile = this._profile || (await store.loadProfile());
        const patch = {
          scheduleMomo: check.schedule,
          termStartMomo: this.data.termStartDate || '',
        };
        const saved = await store.saveProfile(patch, true);
        const latest = saved || Object.assign({}, profile, patch);
        this._profile = latest;
        if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
        wx.hideLoading();
        this.syncTabBar(false);
        motion.closeSheet(this, 'editingSchedule');
        this._hasAppliedWeek = false;
        this.refresh();
        if (typeof this.triggerEvent === 'function') {
          this.triggerEvent('profilechange', { source: 'schedule', profile: latest });
        }
      } catch (error) {
        wx.hideLoading();
        console.error('[schedule] 保存作息失败', error);
        this.toast('保存失败');
      } finally {
        this._savingSchedule = false;
      }
    },

    // ---------------- 课表截图导入 ----------------

    buildImportStartOptions(rows) {
      const list = Array.isArray(rows) ? rows : [];
      const total = Math.max(list.length, 18);
      const out = [];
      for (let i = 0; i < total; i += 1) {
        const row = list[i];
        out.push(row ? '第' + (i + 1) + '节 ' + row.startTime : '第' + (i + 1) + '节');
      }
      return out;
    },

    buildImportEndOptions(startIndex) {
      const schedule = Array.isArray(this.data.schedule) ? this.data.schedule : [];
      const total = Math.max(schedule.length, 18);
      const out = [];
      for (let i = startIndex; i < total; i += 1) {
        const period = schedule[i];
        out.push(period ? '第' + (i + 1) + '节 ' + periods.hhmm(period.end) : '第' + (i + 1) + '节');
      }
      return out;
    },

    buildImportState(drafts, mode) {
      const importMode = mode === 'append' ? 'append' : 'replace';
      const maxPeriods = (this.data.schedule && this.data.schedule.length) || 18;
      const annotated = scheduleImport.annotateDrafts(drafts, this._courses || [], importMode, maxPeriods);
      return {
        importMode: importMode,
        importDrafts: annotated.items,
        importSelectedCount: annotated.selectedCount,
        importIssueCount: annotated.issueCount,
        importCanConfirm: annotated.canImport,
      };
    },

    chooseScheduleImage() {
      return new Promise(function (resolve, reject) {
        if (typeof wx.chooseMedia === 'function') {
          wx.chooseMedia({
            count: 1,
            mediaType: ['image'],
            sizeType: ['original', 'compressed'],
            sourceType: ['album', 'camera'],
            success: function (res) {
              const file = res && res.tempFiles && res.tempFiles[0];
              resolve(file && file.tempFilePath ? { tempFilePath: file.tempFilePath, size: Number(file.size) || 0 } : null);
            },
            fail: function (err) {
              const msg = String((err && err.errMsg) || '');
              if (/cancel/i.test(msg)) resolve(null);
              else reject(err);
            },
          });
          return;
        }
        wx.chooseImage({
          count: 1,
          sizeType: ['original', 'compressed'],
          sourceType: ['album', 'camera'],
          success: function (res) {
            const path = res && res.tempFilePaths && res.tempFilePaths[0];
            const file = res && res.tempFiles && res.tempFiles[0];
            resolve(path ? { tempFilePath: path, size: Number(file && file.size) || 0 } : null);
          },
          fail: function (err) {
            const msg = String((err && err.errMsg) || '');
            if (/cancel/i.test(msg)) resolve(null);
            else reject(err);
          },
        });
      });
    },

    async prepareUploadImage(file) {
      let size = Number(file && file.size) || 0;
      if (!size && typeof wx.getFileInfo === 'function') {
        size = await new Promise(function (resolve) {
          wx.getFileInfo({
            filePath: file.tempFilePath,
            success: function (info) { resolve(Number(info && info.size) || 0); },
            fail: function () { resolve(0); },
          });
        });
      }
      if (size > 1.5 * 1024 * 1024 && typeof wx.compressImage === 'function') {
        try {
          const compressed = await new Promise(function (resolve, reject) {
            wx.compressImage({
              src: file.tempFilePath,
              quality: 80,
              success: resolve,
              fail: reject,
            });
          });
          if (compressed && compressed.tempFilePath) {
            return compressed.tempFilePath;
          }
        } catch (e) {
          /* 压缩失败时沿用原图 */
        }
      }
      return file.tempFilePath;
    },

    openImport: function () {
      this.pickAndRecognizeSchedule(false);
    },

    repickImport: function () {
      this.pickAndRecognizeSchedule(true);
    },

    async pickAndRecognizeSchedule(isRepick) {
      if (this.data.loading || this.data.viewWho !== 'momo' || this._pickingImport) return;
      this._pickingImport = true;
      let loadingShown = false;
      try {
        const file = await this.chooseScheduleImage();
        if (!file || !file.tempFilePath) return;

        wx.showLoading({ title: '识别中', mask: true });
        loadingShown = true;
        const uploadPath = await this.prepareUploadImage(file);
        const res = await store.parseScheduleImage(uploadPath, this.data.schedule.length || 0);
        wx.hideLoading();
        loadingShown = false;

        const parsed = scheduleImport.normalizeParsedResult(res);
        if (parsed.courses.length === 0) {
          wx.showModal({
            title: '未识别到课程',
            content: '未从图片中识别出课程，请换一张清晰的课表截图重试。',
            showCancel: false,
          });
          return;
        }

        const mode = isRepick ? this.data.importMode : 'replace';
        const state = this.buildImportState(parsed.courses, mode);
        if (isRepick && this.data.importing) {
          this.setData(Object.assign(state, { importEditIndex: -1 }));
        } else {
          this.syncTabBar(true);
          motion.openSheet(this, 'importing', Object.assign(state, { importEditIndex: -1 }));
        }
      } catch (error) {
        if (loadingShown) wx.hideLoading();
        console.error('[schedule] 截图识别失败', error);
        wx.showModal({
          title: '识别失败',
          content: String((error && error.message) || '截图识别失败，请重试'),
          showCancel: false,
        });
      } finally {
        this._pickingImport = false;
      }
    },

    closeImport: function () {
      this.syncTabBar(false);
      motion.closeSheet(this, 'importing', null, undefined, { importEditIndex: -1 });
    },

    setImportMode: function (e) {
      const mode = e.currentTarget.dataset.mode === 'append' ? 'append' : 'replace';
      if (mode === this.data.importMode) return;
      this.setData(this.buildImportState(this.data.importDrafts, mode));
    },

    toggleImportItem: function (e) {
      const idx = Number(e.currentTarget.dataset.index);
      const list = (this.data.importDrafts || []).slice();
      if (!list[idx]) return;
      list[idx] = Object.assign({}, list[idx], { checked: !list[idx].checked });
      this.setData(this.buildImportState(list, this.data.importMode));
    },

    removeImportItem: function (e) {
      const idx = Number(e.currentTarget.dataset.index);
      const list = (this.data.importDrafts || []).slice();
      if (!list[idx]) return;
      list.splice(idx, 1);
      this.setData(this.buildImportState(list, this.data.importMode));
    },

    editImportItem: function (e) {
      const idx = Number(e.currentTarget.dataset.index);
      const item = (this.data.importDrafts || [])[idx];
      if (!item) return;
      const startIdx = Math.max(0, Math.min(17, (Number(item.start) || 1) - 1));
      const endIdx = Math.max(startIdx, Math.min(17, (Number(item.end) || startIdx + 1) - 1));
      this.setData(Object.assign({
        importEditIndex: idx,
        importFormName: item.name || '',
        importFormRoom: item.room || '',
        importFormDayIndex: Math.max(0, Math.min(6, Number(item.day) || 0)),
        importFormStartIndex: startIdx,
        importFormEndIndex: endIdx,
        importEndOptions: this.buildImportEndOptions(startIdx),
      }, buildWeeksFields('importForm', item.weeks, false)));
    },

    onImportNameInput: function (e) {
      this.setData({ importFormName: e.detail.value });
    },

    onImportRoomInput: function (e) {
      this.setData({ importFormRoom: e.detail.value });
    },

    onImportDayChange: function (e) {
      this.setData({ importFormDayIndex: Number(e.detail.value) });
    },

    onImportStartChange: function (e) {
      const start = Number(e.detail.value);
      this.setData({
        importFormStartIndex: start,
        importFormEndIndex: Math.max(start, this.data.importFormEndIndex),
        importEndOptions: this.buildImportEndOptions(start),
      });
    },

    onImportEndChange: function (e) {
      this.setData({ importFormEndIndex: this.data.importFormStartIndex + Number(e.detail.value) });
    },

    saveImportEdit: function () {
      const idx = this.data.importEditIndex;
      const list = (this.data.importDrafts || []).slice();
      if (idx < 0 || !list[idx]) {
        this.setData({ importEditIndex: -1 });
        return;
      }
      const name = String(this.data.importFormName || '').replace(/\s+/g, ' ').trim().slice(0, 20);
      if (!name) return this.toast('请输入课程名称');
      const room = String(this.data.importFormRoom || '').replace(/\s+/g, ' ').trim().slice(0, 20);
      const start = this.data.importFormStartIndex + 1;
      const end = Math.max(start, this.data.importFormEndIndex + 1);
      const weeks = courseWeeks.normalizeWeeks(this.data.importFormWeeks);
      list[idx] = Object.assign({}, list[idx], {
        name: name,
        room: room,
        day: this.data.importFormDayIndex,
        start: start,
        end: end,
        weeks: weeks,
        weeksText: courseWeeks.formatWeeks(weeks),
        note: weeks.length > 0 ? '' : (list[idx].note || ''),
        checked: true,
      });
      keyboard.reset(this, true);
      this.setData(Object.assign(this.buildImportState(list, this.data.importMode), { importEditIndex: -1 }));
    },

    cancelImportEdit: function () {
      keyboard.reset(this, true);
      this.setData({ importEditIndex: -1 });
    },

    async confirmImport() {
      if (this._importingCourses) return;
      const state = this.buildImportState(this.data.importDrafts, this.data.importMode);
      this.setData(state);
      if (state.importSelectedCount === 0) return this.toast('请至少勾选一门课程');
      if (state.importIssueCount > 0) return this.toast('请先处理标红冲突或超节项');

      const payloads = scheduleImport.toCoursePayloads(state.importDrafts);
      if (payloads.length === 0) return this.toast('没有可导入的课程');

      const mode = state.importMode;
      const existingMine = (this._courses || []).filter(function (c) {
        return c && (!c.who || c.who === 'momo');
      });

      this._importingCourses = true;
      let loadingShown = false;
      try {
        if (mode === 'replace' && existingMine.length > 0) {
          const confirmed = await new Promise(function (resolve) {
            wx.showModal({
              title: '替换现有课表？',
              content: '将清空当前 ' + existingMine.length + ' 门课程并写入 ' + payloads.length + ' 门新课程。',
              confirmText: '替换',
              confirmColor: '#c25e7e',
              success: function (res) { resolve(Boolean(res && res.confirm)); },
              fail: function () { resolve(false); },
            });
          });
          if (!confirmed) return;
        }

        wx.showLoading({ title: '导入中', mask: true });
        loadingShown = true;
        const res = await store.importCourses(payloads, mode);
        wx.hideLoading();
        loadingShown = false;
        this.syncTabBar(false);
        motion.closeSheet(this, 'importing', null, undefined, { importEditIndex: -1 });
        await this.refresh();
        this.toast('已导入 ' + ((res && res.importedCount) || payloads.length) + ' 门课程');
      } catch (error) {
        if (loadingShown) wx.hideLoading();
        console.error('[schedule] 批量导入失败', error);
        wx.showModal({
          title: '导入失败',
          content: String((error && error.message) || '导入失败，请重试'),
          showCancel: false,
        });
      } finally {
        this._importingCourses = false;
      }
    },

    toast(text) {
      wx.showToast({ title: text, icon: 'none' });
    },
  },
});
