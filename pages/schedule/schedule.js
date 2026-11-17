/**
 * 课表页：一次只显示一个人的课表，顶部分段控件切换。
 *
 * 为什么不再并排：两个人的作息完全不同 —— 节次数量（11 vs 10）、
 * 每节时长（50 vs 45 分钟）、上课时间都不一样。并排显示时，
 * 「第 5 节」在两列里指的是两个不同的时刻，读起来是错的。
 * 所以改成一份完整的课表 + 切换，切换时行数、时间都跟着变。
 *
 * 数据：
 *   profile.scheduleMomo / scheduleTa  每节 { start, end }，单位分钟
 *   course 集合  who / name / room / day(0=周一) / start / end
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const periods = require('../../utils/periods.js');

const WEEK = ['一', '二', '三', '四', '五', '六', '日'];

Page({
  data: {
    loading: true,
    week: WEEK,
    todayDay: 0,

    /** 当前看谁 */
    viewWho: 'momo',
    momoName: '我',
    taName: 'Ta',
    momoAvatar: '',
    taAvatar: '',

    /** 当前这个人的作息：[{start,end}] */
    schedule: [],
    /** 网格：行是节次，列是周一到周日 */
    grid: [],
    /** 每节的「08:00-08:50」，显示在行首 */
    rows: [],
    nowIndex: 0,
    stateText: '',
    todayCourses: [],

    // 表单
    editing: false,
    formId: '',
    formName: '',
    formRoom: '',
    formDayIndex: 0,
    formStartIndex: 0,
    formEndIndex: 0,
    startOptions: [],
    endOptions: [],
    weekOptions: WEEK.map(function (d) {
      return '周' + d;
    }),
  },

  onLoad: function () {
    this.setData({ todayDay: time.weekdayIndex(new Date()) });
    this.refresh();
  },

  onShow: function () {
    this.syncTabBar(this.data.editing);
    if (!this.data.loading) this.refresh();
  },

  syncTabBar(hidden) {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 4, hidden: Boolean(hidden) });
    }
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

  /** 切换 / 首次渲染某个人。 */
  applyWho(who) {
    const profile = this._profile || store.DEFAULT_PROFILE;
    const courses = this._courses || [];
    const schedule =
      who === 'ta' ? profile.scheduleTa : profile.scheduleMomo;
    const now = new Date();

    const state = periods.periodState(schedule, now);
    const nowIndex = state.state === 'class' ? state.index : 0;

    this.setData({
      viewWho: who,
      schedule: schedule,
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
      grid: this.buildGrid(courses, who, schedule.length, schedule),
      nowIndex: nowIndex,
      stateText: periods.stateText(state),
      todayCourses: periods.dayList(
        courses,
        who,
        schedule,
        now,
        time.weekdayIndex(now)
      ),
      startOptions: schedule.map(function (p, i) {
        return '第' + (i + 1) + '节 ' + periods.hhmm(p.start);
      }),
    });

    if (this.data.editing) this.setData({ endOptions: this.endOptionsFor(this.data.formStartIndex) });
  },

  switchWho: function (e) {
    const who = e.currentTarget.dataset.who;
    if (who === this.data.viewWho) return;
    this.applyWho(who);
  },

  onSegTouchStart: function (e) {
    const t = e && e.changedTouches && e.changedTouches[0];
    this._segTouchX = t ? t.clientX : 0;
  },

  onSegTouchEnd: function (e) {
    const t = e && e.changedTouches && e.changedTouches[0];
    if (!t || !this._segTouchX) return;
    const dx = t.clientX - this._segTouchX;
    this._segTouchX = 0;
    if (dx > 24 && this.data.viewWho !== 'ta') this.applyWho('ta');
    else if (dx < -24 && this.data.viewWho !== 'momo') this.applyWho('momo');
  },

  /**
   * 生成网格：行 = 节次，列 = 周一到周日。
   * 跨节的课在每一格都放同一门课，并算出起始格的跨行高度 blockHeight（rpx），
   * 让连排课直观合成为一整块，点击任意覆盖节次都能打开编辑。
   */
  buildGrid(courses, who, total, schedule) {
    const mine = (courses || []).filter(function (c) {
      return c.who === who;
    });
    const sched = schedule || [];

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
        row.push({
          _id: c._id,
          name: periods.shortName(c.name || '', 14),
          room: c.room || '',
          day: d,
          start: start,
          end: end,
          isStart: p === start,
          isEnd: p === end,
          // 一门课占多节时，起始格渲染跨行整块
          showText: p === start,
          span: span,
          blockHeight: span * 88 + (span - 1) * 4 + extraGaps * 18,
        });
      }
      grid.push(row);
    }
    return grid;
  },

  // ---------------- 表单 ----------------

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
      endOptions: this.endOptionsFor(0),
    });
  },

  /** 点格子新增或编辑。 */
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
        endOptions: this.endOptionsFor(period),
      });
      return;
    }

    this.syncTabBar(true);
    this.setData({
      editing: true,
      formId: cell._id,
      formName: cell.name,
      formRoom: cell.room,
      formDayIndex: cell.day,
      formStartIndex: cell.start - 1,
      formEndIndex: cell.end - 1,
      endOptions: this.endOptionsFor(cell.start - 1),
    });
  },

  /** 结束节次下拉：早于开始节次的位置留空，选不到。 */
  endOptionsFor(startIndex) {
    return this.data.schedule.map(function (p, i) {
      return i >= startIndex ? '第' + (i + 1) + '节 ' + periods.hhmm(p.end) : '';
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
    this.setData({ formEndIndex: Number(e.detail.value) });
  },

  async save() {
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
    };

    wx.showLoading({ title: '保存中', mask: true });
    try {
      if (this.data.formId) {
        await store.updateItem('course', this.data.formId, payload);
      } else {
        await store.addItem('course', payload);
      }
      wx.hideLoading();
      this.syncTabBar(false);
      this.setData({ editing: false });
      this.refresh();
    } catch (error) {
      wx.hideLoading();
      console.error('[schedule] 保存失败', error);
      this.toast('保存失败');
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

  toast(text) {
    wx.showToast({ title: text, icon: 'none' });
  },
});
