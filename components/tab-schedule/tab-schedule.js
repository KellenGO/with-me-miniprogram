const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const periods = require('../../utils/periods.js');
const scheduleEditor = require('../../utils/schedule-editor.js');
const courseColors = require('../../utils/course-colors.js');
const tabBehavior = require('../../utils/tab-behavior.js');
const motion = require('../../utils/motion.js');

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
    editingMounted: false,
    editingVisible: false,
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
    editingScheduleMounted: false,
    editingScheduleVisible: false,
    ...scheduleEditor.initialData(),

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
      motion.clearTimers(this);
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
        const mediaUrls = await store.getMediaUrls([profile.momoAvatar, profile.taAvatar]);
        const resolve = function (src) {
          return (src && mediaUrls.get(src)) || src || '';
        };

        this._profile = profile;
        this._courses = courses;

        this.setData({
          loading: false,
          momoName: profile.momoName || '我',
          taName: profile.taName || 'Ta',
          momoAvatar: resolve(profile.momoAvatar),
          taAvatar: resolve(profile.taAvatar),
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
      const colorMap = courseColors.buildColorMap(mine);
      const courseById = {};
      mine.forEach(function (c) {
        if (c && c._id) courseById[c._id] = c;
      });

      const todayCourses = periods
        .dayList(mine, who, schedule, now, todayDay)
        .map(function (item) {
          const raw = (item._id && courseById[item._id]) || item;
          const c = courseColors.resolveCourseColor(raw, colorMap);
          return Object.assign({}, item, { colorSolid: c.solid });
        });

      const grid = this.buildGrid(mine, rows, nowIndex, todayDay, colorMap);
      this.setData({
        viewWho: who,
        todayDay: todayDay,
        schedule: schedule,
        conceptRange: weekRangeText(now),
        rows: rows,
        grid: grid,
        conceptRows: buildConceptRows(grid),
        nowIndex: nowIndex,
        stateText: periods.stateText(state),
        todayCourses: todayCourses,
        startOptions: rows.map(function (row) {
          return '第' + row.index + '节 ' + row.startTime;
        }),
      });

      if (this.data.editing) this.setData({ endOptions: this.endOptionsFor(this.data.formStartIndex) });
    },

    switchWho: function (e) {
      const who = e.currentTarget.dataset.who;
      if (who === this.data.viewWho) return;
      this.applyWho(who);
    },

    buildGrid(courses, rows, nowIndex, todayDay, colorMap) {
      const grid = rows.map(() => Array(WEEK.length).fill(null));
      for (const course of courses) {
        const day = Number(course.day);
        if (!Number.isInteger(day) || day < 0 || day >= WEEK.length) continue;
        const start = Number(course.start) || 1;
        const end = Math.min(rows.length, Number(course.end || course.start) || start);
        const first = Math.max(1, Math.ceil(start));
        if (first > end) continue;

        const span = end - start + 1;
        const height = span * CELL_HEIGHT + (span - 1) * 4;
        const isNow = day === todayDay && nowIndex >= start && nowIndex <= end;
        const palette = courseColors.resolveCourseColor(course, colorMap);
        const cell = {
          _id: course._id,
          fullName: course.name || '',
          name: periods.shortName(course.name || '', 20),
          room: course.room || '',
          day: day,
          start: start,
          end: end,
          color: course.color || '',
          isNow: isNow,
          span: span,
          blockStyle: courseColors.blockStyleOf(palette, isNow),
          nameStyle: 'color: ' + palette.text + ';',
          roomStyle: 'color: ' + palette.roomText + ';',
          dotStyle: 'background: rgba(' + palette.rgb + ', 0.94);',
        };

        for (let period = first; period <= end; period += 1) {
          // 旧数据有重叠时，仍优先显示列表中第一门课。
          if (grid[period - 1][day]) continue;
          const isStart = period === start;
          let blockHeight = height;
          if (isStart) {
            for (let i = period; i < end; i += 1) {
              if (rows[i].gapBefore) blockHeight += 18;
            }
          }
          grid[period - 1][day] = {
            ...cell,
            isStart: isStart,
            isEnd: period === end,
            showText: isStart,
            blockHeight: blockHeight,
          };
        }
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
      motion.openSheet(this, 'editing', {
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
        motion.openSheet(this, 'editing', {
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
      motion.openSheet(this, 'editing', {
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
            motion.closeSheet(self, 'editing');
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
      motion.openSheet(this, 'editingSchedule', state);
    },

    closeScheduleEditor: function () {
      this.syncTabBar(false);
      motion.closeSheet(this, 'editingSchedule');
    },

    ...scheduleEditor.methods,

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
        motion.closeSheet(this, 'editingSchedule');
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
