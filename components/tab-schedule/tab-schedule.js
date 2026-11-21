const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const periods = require('../../utils/periods.js');
const scheduleEditor = require('../../utils/schedule-editor.js');
const courseColors = require('../../utils/course-colors.js');
const tabBehavior = require('../../utils/tab-behavior.js');

const WEEK = ['一', '二', '三', '四', '五', '六', '日'];
const CELL_HEIGHT = 100;

/** 概念版皮肤：标题与每格课程的色板槽位 */
const CONCEPT_META = {
  village: { title: '课程花圃' },
  press: { title: '本周课表' },
  comic: { title: '课表分镜' },
  fridge: { title: '本周磁贴课表' },
};

/** 概念版「今天」下拉到的日期区间：本周一到周日 */
function weekRangeText(now) {
  const base = now || new Date();
  const offset = (base.getDay() + 6) % 7;
  const monday = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return monday.getMonth() + 1 + '月' + monday.getDate() + '日 – ' +
    (sunday.getMonth() + 1) + '月' + sunday.getDate() + '日';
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

        let span = 1;
        if (cell) {
          for (let i = rowIndex + 1; i < cell.end; i += 1) {
            const next = grid[i][dayIndex];
            if (!next || next._id !== cell._id) break;
            span += 1;
          }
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

    // 课程表单
    editing: false,
    formId: '',
    formName: '',
    formRoom: '',
    formDayIndex: 0,
    formStartIndex: 0,
    formEndIndex: 0,
    formColor: '',
    colorOptions: courseColors.COURSE_COLORS,
    startOptions: [],
    endOptions: [],
    weekOptions: WEEK.map(function (d) {
      return '周' + d;
    }),

    // 作息自定义弹层
    editingSchedule: false,
    scheduleRows: [],
    schedPresets: periods.SCHEDULE_PRESETS,
    schedBuilderOpen: false,
    schedBuilder: {
      morningCount: 4,
      morningStart: '08:00',
      afternoonCount: 4,
      afternoonStart: '14:00',
      eveningCount: 3,
      eveningStart: '18:30',
      lessonMinutes: 50,
      breakMinutes: 10,
      bigBreakMinutes: 20,
    },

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
  },

  observers: {
    skinKey: function (skinKey) {
      // 概念版标题随皮肤切换；表格格子的色板槽位也按新皮肤重算
      const meta = CONCEPT_META[skinKey];
      this.setData({
        conceptTitle: meta ? meta.title : CONCEPT_META.village.title,
        conceptRows: buildConceptRows(this.data.grid),
      });
    },
  },

  methods: {
    async refresh() {
      try {
        const results = await Promise.all([
          store.loadProfile(),
          store.fetchAll('course'),
        ]);
        const profile = results[0];
        const courses = results[1];

        this._profile = profile;
        this._courses = courses;

        this.setData({
          loading: false,
          momoName: profile.momoName || '我',
          taName: profile.taName || 'Ta',
          momoAvatar: profile.momoAvatar || '',
          taAvatar: profile.taAvatar || '',
        });
        this.applyWho(this.data.viewWho);
      } catch (error) {
        console.error('[schedule] 加载失败', error);
        this.setData({ loading: false });
        wx.showToast({ title: '加载失败，下拉重试', icon: 'none' });
      }
    },

    applyWho(who) {
      const profile = this._profile || store.DEFAULT_PROFILE;
      const courses = this._courses || [];
      const schedule =
        who === 'ta' ? profile.scheduleTa : profile.scheduleMomo;
      const now = new Date();
      const todayDay = time.weekdayIndex(now);

      const state = periods.periodState(schedule, now);
      const nowIndex = state.state === 'class' ? state.index : 0;

      const mine = courses.filter(function (c) {
        return c.who === who;
      });
      const colorMap = courseColors.buildColorMap(mine);
      const courseById = {};
      mine.forEach(function (c) {
        if (c && c._id) courseById[c._id] = c;
      });

      const todayCourses = periods
        .dayList(courses, who, schedule, now, todayDay)
        .map(function (item) {
          const raw = (item._id && courseById[item._id]) || item;
          const c = courseColors.resolveCourseColor(raw, colorMap);
          return Object.assign({}, item, { colorSolid: c.solid });
        });

      this.setData({
        viewWho: who,
        todayDay: todayDay,
        schedule: schedule,
        conceptRange: weekRangeText(now),
        rows: schedule.map(function (p, i) {
          return {
            index: i + 1,
            startTime: periods.hhmm(p.start),
            endTime: periods.hhmm(p.end),
            timeText: periods.rangeText(p),
            gapBefore: i > 0 && p.start - schedule[i - 1].end >= 60,
            isNow: i + 1 === nowIndex,
          };
        }),
        grid: this.buildGrid(
          courses,
          who,
          schedule.length,
          schedule,
          nowIndex,
          todayDay,
          colorMap
        ),
        nowIndex: nowIndex,
        stateText: periods.stateText(state),
        todayCourses: todayCourses,
        startOptions: schedule.map(function (p, i) {
          return '第' + (i + 1) + '节 ' + periods.hhmm(p.start);
        }),
      });

      // 概念版表格由 grid 派生，需要在 grid 落地后再算一次
      this.setData({ conceptRows: buildConceptRows(this.data.grid) });

      if (this.data.editing) this.setData({ endOptions: this.endOptionsFor(this.data.formStartIndex) });
    },

    switchWho: function (e) {
      const who = e.currentTarget.dataset.who;
      if (who === this.data.viewWho) return;
      this.applyWho(who);
    },

    buildGrid(courses, who, total, schedule, nowIndex, todayDay, colorMap) {
      const mine = (courses || []).filter(function (c) {
        return c.who === who;
      });
      const sched = schedule || [];
      const resolvedMap = colorMap || courseColors.buildColorMap(mine);

      const grid = [];
      for (let p = 1; p <= total; p += 1) {
        const row = [];
        for (let d = 0; d < 7; d += 1) {
          const c = mine.filter(function (x) {
            const start = Number(x.start) || 1;
            const end = Number(x.end || x.start) || start;
            return Number(x.day) === d && p >= start && p <= end;
          })[0];

          if (!c) {
            row.push(null);
            continue;
          }
          const start = Number(c.start) || 1;
          const end = Math.min(total, Math.max(start, Number(c.end || c.start) || start));
          const span = end - start + 1;
          let extraGaps = 0;
          if (p === start && span > 1) {
            for (let k = start; k < end; k += 1) {
              if (sched[k] && sched[k - 1] && sched[k].start - sched[k - 1].end >= 60) {
                extraGaps += 1;
              }
            }
          }
          const isNow = d === todayDay && nowIndex >= start && nowIndex <= end;
          const palette = courseColors.resolveCourseColor(c, resolvedMap);
          row.push({
            _id: c._id,
            fullName: c.name || '',
            name: periods.shortName(c.name || '', 20),
            room: c.room || '',
            day: d,
            start: start,
            end: end,
            color: c.color || '',
            isNow: isNow,
            isStart: p === start,
            isEnd: p === end,
            showText: p === start,
            span: span,
            blockHeight: span * CELL_HEIGHT + (span - 1) * 4 + extraGaps * 18,
            blockStyle: courseColors.blockStyleOf(palette, isNow),
            nameStyle: 'color: ' + palette.text + ';',
            roomStyle: 'color: ' + palette.roomText + ';',
            dotStyle: 'background: rgba(' + palette.rgb + ', 0.94);',
          });
        }
        grid.push(row);
      }
      return grid;
    },

    // ---------------- 课程表单 ----------------

    openAdd: function (e) {
      if (this.data.viewWho !== 'momo') return;
      const day =
        e && e.currentTarget.dataset.day !== undefined
          ? Number(e.currentTarget.dataset.day)
          : this.data.todayDay;
      this.syncTabBar(true);
      this.setData({
        editing: true,
        formId: '',
        formName: '',
        formRoom: '',
        formDayIndex: day,
        formStartIndex: 0,
        formEndIndex: 0,
        formColor: '',
        endOptions: this.endOptionsFor(0),
      });
    },

    openEdit: function (e) {
      if (this.data.viewWho !== 'momo') return;
      const day = Number(e.currentTarget.dataset.day);
      const period = Number(e.currentTarget.dataset.period);
      const cell = (this.data.grid[period] || [])[day];

      if (!cell) {
        this.syncTabBar(true);
        this.setData({
          editing: true,
          formId: '',
          formName: '',
          formRoom: '',
          formDayIndex: day,
          formStartIndex: period,
          formEndIndex: period,
          formColor: '',
          endOptions: this.endOptionsFor(period),
        });
        return;
      }

      this.syncTabBar(true);
      this.setData({
        editing: true,
        formId: cell._id,
        formName: cell.fullName || cell.name,
        formRoom: cell.room,
        formDayIndex: cell.day,
        formStartIndex: cell.start - 1,
        formEndIndex: Math.min(this.data.schedule.length - 1, cell.end - 1),
        formColor: cell.color || '',
        endOptions: this.endOptionsFor(cell.start - 1),
      });
    },

    endOptionsFor(startIndex) {
      return this.data.schedule.slice(startIndex).map(function (p, i) {
        return '第' + (startIndex + i + 1) + '节 ' + periods.hhmm(p.end);
      });
    },

    closeForm: function () {
      this.syncTabBar(false);
      this.setData({ editing: false });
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
        color: this.data.formColor || '',
      };
      if (!this.data.schedule[payload.start - 1] || !this.data.schedule[payload.end - 1]) {
        return this.toast('请选择有效节次');
      }
      const id = this.data.formId;
      const courses = this._courses || [];
      const current = courses.find(function (course) { return course._id === id; });
      const sameSlot = current && Number(current.day) === payload.day &&
        Number(current.start) === payload.start && Number(current.end || current.start) === payload.end;
      if (!sameSlot && courses.some(function (course) {
        return course._id !== id && course.who === payload.who && Number(course.day) === payload.day &&
          Number(course.start) <= payload.end && Number(course.end || course.start) >= payload.start;
      })) {
        return this.toast('所选节次已有课程');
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
        this.setData({ editing: false });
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
      const id = this.data.formId;
      if (!id) return;
      const self = this;
      wx.showModal({
        title: '删除课程？',
        confirmText: '删除',
        confirmColor: '#c25e7e',
        success: async function (res) {
          if (!res.confirm) return;
          try {
            await store.removeItem('course', id);
            self.syncTabBar(false);
            self.setData({ editing: false });
            self.refresh();
          } catch (error) {
            console.error('[schedule] 删除失败', error);
            self.toast('删除失败');
          }
        },
      });
    },

    // ---------------- 作息自定义 ----------------

    openScheduleEditor: function () {
      if (this.data.viewWho !== 'momo') return;
      const profile = this._profile || store.DEFAULT_PROFILE;
      const state = scheduleEditor.buildEditorState(profile.scheduleMomo);
      this.syncTabBar(true);
      this.setData(Object.assign({ editingSchedule: true }, state));
    },

    closeScheduleEditor: function () {
      this.syncTabBar(false);
      this.setData({ editingSchedule: false });
    },

    toggleSchedBuilder: function () {
      this.setData({ schedBuilderOpen: !this.data.schedBuilderOpen });
    },

    pickSchedPreset: function (e) {
      const key = e.currentTarget.dataset.key;
      const res = scheduleEditor.applyPreset(key);
      if (res) this.setData(res);
    },

    onBuilderTime: function (e) {
      const field = e.currentTarget.dataset.field;
      const key = 'schedBuilder.' + field;
      this.setData({ [key]: e.detail.value });
    },

    stepBuilderVal: function (e) {
      const field = e.currentTarget.dataset.field;
      const delta = Number(e.currentTarget.dataset.delta) || 0;
      const min = Number(e.currentTarget.dataset.min);
      const max = Number(e.currentTarget.dataset.max);
      const cur = Number(this.data.schedBuilder[field]) || 0;
      const next = Math.max(min, Math.min(max, cur + delta));
      const key = 'schedBuilder.' + field;
      this.setData({ [key]: next });
    },

    applyScheduleBuilder: function () {
      const res = scheduleEditor.applyBuilder(this.data.schedBuilder);
      this.setData(Object.assign({ schedBuilderOpen: false }, res));
      this.toast('已生成 ' + res.scheduleRows.length + ' 节');
    },

    onPeriodStart: function (e) {
      const i = Number(e.currentTarget.dataset.i);
      this.setData({
        scheduleRows: scheduleEditor.updatePeriodStart(this.data.scheduleRows, i, e.detail.value),
      });
    },

    onPeriodEnd: function (e) {
      const i = Number(e.currentTarget.dataset.i);
      this.setData({
        scheduleRows: scheduleEditor.updatePeriodEnd(this.data.scheduleRows, i, e.detail.value),
      });
    },

    addPeriodRow: function () {
      const res = scheduleEditor.addPeriod(this.data.scheduleRows);
      if (res.error) return this.toast(res.error);
      this.setData({ scheduleRows: res.rows });
    },

    removePeriodRow: function (e) {
      const i = Number(e.currentTarget.dataset.i);
      const res = scheduleEditor.removePeriod(this.data.scheduleRows, i);
      if (res.error) return this.toast(res.error);
      this.setData({ scheduleRows: res.rows });
    },

    resetSchedule: function () {
      const self = this;
      const profile = this._profile || {};
      const defaultKey = profile.myRole === 'B' ? 'ta' : 'momo';
      wx.showModal({
        title: '恢复默认作息？',
        content: '恢复默认时间，保存后生效',
        confirmText: '恢复',
        success: function (res) {
          if (!res.confirm) return;
          const def = periods.defaultSchedule(defaultKey);
          const state = scheduleEditor.buildEditorState(def);
          self.setData(state);
        },
      });
    },

    async saveSchedule() {
      const check = scheduleEditor.extractAndValidate(this.data.scheduleRows);
      if (!check.ok) {
        return this.toast(check.message);
      }

      wx.showLoading({ title: '保存中', mask: true });
      try {
        const profile = this._profile || (await store.loadProfile());
        const patch = { scheduleMomo: check.schedule };
        const saved = await store.saveProfile(patch, true);
        const latest = saved || Object.assign({}, profile, patch);
        this._profile = latest;
        if (getApp() && getApp().globalData) getApp().globalData.profile = latest;
        wx.hideLoading();
        this.syncTabBar(false);
        this.setData({ editingSchedule: false });
        this.refresh();
        if (typeof this.triggerEvent === 'function') {
          this.triggerEvent('profilechange', { source: 'schedule', profile: latest });
        }
      } catch (error) {
        wx.hideLoading();
        console.error('[schedule] 保存作息失败', error);
        this.toast('保存失败');
      }
    },

    toast(text) {
      wx.showToast({ title: text, icon: 'none' });
    },
  },
});
