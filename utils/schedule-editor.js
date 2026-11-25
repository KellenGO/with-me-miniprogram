/**
 * 作息自定义器共享逻辑（供「课表」与「我的」共同复用）。
 */

const periods = require('./periods.js');
const courseWeeks = require('./course-weeks.js');
const time = require('./time.js');

function initialData() {
  return {
    scheduleRows: [],
    schedPresets: periods.SCHEDULE_PRESETS,
    schedBuilderOpen: false,
    schedBuilder: periods.inferBuilderDefaults(),
    termStartDate: '',
    termStartDefault: courseWeeks.toMondayStr(time.formatDate(new Date())),
  };
}

function toRows(schedule) {
  return (schedule || []).map(function (p, i) {
    return {
      index: i + 1,
      start: p.start,
      end: p.end,
      startText: periods.hhmm(p.start),
      endText: periods.hhmm(p.end),
    };
  });
}

function buildEditorState(schedule, termStart) {
  const clean = periods.normalize(schedule, 'momo');
  return {
    scheduleRows: toRows(clean),
    schedPresets: periods.SCHEDULE_PRESETS,
    schedBuilder: periods.inferBuilderDefaults(clean),
    schedBuilderOpen: false,
    termStartDate: courseWeeks.toMondayStr(termStart || ''),
    termStartDefault: courseWeeks.toMondayStr(time.formatDate(new Date())),
  };
}

function applyPreset(key) {
  const preset = periods.SCHEDULE_PRESETS.find(function (p) {
    return p.key === key;
  });
  if (!preset) return null;
  const { key: presetKey, label, ...builder } = preset;
  return {
    scheduleRows: toRows(periods.generateSchedule(builder)),
    schedBuilder: builder,
  };
}

function toMinutes(hhmmStr) {
  const m = periods.parseTimeMinutes(hhmmStr);
  return m >= 0 ? m : 0;
}

function updatePeriodStart(rows, index, hhmmStr) {
  const next = (rows || []).slice();
  const row = next[index];
  if (!row) return next;
  const start = Math.min(toMinutes(hhmmStr), 23 * 60 + 54);
  const duration = Math.max(5, row.end - row.start);
  const end = Math.min(start + duration, 23 * 60 + 59);
  next[index] = Object.assign({}, row, {
    start: start,
    end: end,
    startText: periods.hhmm(start),
    endText: periods.hhmm(end),
  });
  return next;
}

function updatePeriodEnd(rows, index, hhmmStr) {
  const next = (rows || []).slice();
  const row = next[index];
  if (!row) return next;
  const rawEnd = toMinutes(hhmmStr);
  const end = rawEnd > row.start ? rawEnd : Math.min(row.start + 5, 23 * 60 + 59);
  next[index] = Object.assign({}, row, {
    end: end,
    endText: periods.hhmm(end),
  });
  return next;
}

function addPeriod(rows) {
  const list = (rows || []).slice();
  if (list.length >= 18) return { rows: list, error: '最多 18 节课' };
  const last = list[list.length - 1];
  const duration = last ? Math.max(15, last.end - last.start) : 45;
  const start = last ? last.end + 10 : 8 * 60;
  const end = Math.min(start + duration, 23 * 60 + 59);
  if (start >= 23 * 60 + 59 || end <= start) return { rows: list, error: '时间已到当天末尾' };
  list.push({
    index: list.length + 1,
    start: start,
    end: end,
    startText: periods.hhmm(start),
    endText: periods.hhmm(end),
  });
  return { rows: list, error: '' };
}

function removePeriod(rows, index) {
  const list = (rows || []).slice();
  if (list.length <= 1) return { rows: list, error: '至少保留 1 节课' };
  list.splice(index, 1);
  return {
    rows: list.map(function (r, i) {
      return Object.assign({}, r, { index: i + 1 });
    }),
    error: '',
  };
}

function extractAndValidate(rows) {
  const schedule = (rows || []).map(function (r) {
    return { start: Number(r.start), end: Number(r.end) };
  });
  const check = periods.validateSchedule(schedule);
  return {
    ok: check.ok,
    message: check.message,
    schedule: schedule,
  };
}

const methods = {
  toggleSchedBuilder() {
    this.setData({ schedBuilderOpen: !this.data.schedBuilderOpen });
  },

  pickSchedPreset(e) {
    const state = applyPreset(e.currentTarget.dataset.key);
    if (state) this.setData(state);
  },

  onBuilderTime(e) {
    this.setData({ ['schedBuilder.' + e.currentTarget.dataset.field]: e.detail.value });
  },

  stepBuilderVal(e) {
    const { field, delta, min, max } = e.currentTarget.dataset;
    const current = Number(this.data.schedBuilder[field]) || 0;
    const next = Math.max(Number(min), Math.min(Number(max), current + (Number(delta) || 0)));
    this.setData({ ['schedBuilder.' + field]: next });
  },

  applyScheduleBuilder() {
    const rows = toRows(periods.generateSchedule(this.data.schedBuilder));
    this.setData({ schedBuilderOpen: false, scheduleRows: rows });
    wx.showToast({ title: '已生成 ' + rows.length + ' 节', icon: 'none' });
  },

  onPeriodStart(e) {
    const index = Number(e.currentTarget.dataset.i);
    this.setData({ scheduleRows: updatePeriodStart(this.data.scheduleRows, index, e.detail.value) });
  },

  onPeriodEnd(e) {
    const index = Number(e.currentTarget.dataset.i);
    this.setData({ scheduleRows: updatePeriodEnd(this.data.scheduleRows, index, e.detail.value) });
  },

  addPeriodRow() {
    const result = addPeriod(this.data.scheduleRows);
    if (result.error) return wx.showToast({ title: result.error, icon: 'none' });
    this.setData({ scheduleRows: result.rows });
  },

  removePeriodRow(e) {
    const result = removePeriod(this.data.scheduleRows, Number(e.currentTarget.dataset.i));
    if (result.error) return wx.showToast({ title: result.error, icon: 'none' });
    this.setData({ scheduleRows: result.rows });
  },

  onTermStartChange(e) {
    const picked = String((e && e.detail && e.detail.value) || '').trim();
    const monday = courseWeeks.toMondayStr(picked);
    if (!monday) return;
    this.setData({ termStartDate: monday });
    if (monday !== picked) {
      wx.showToast({ title: '已对齐到周一 ' + monday, icon: 'none' });
    }
  },

  clearTermStart() {
    this.setData({ termStartDate: '' });
  },

  resetSchedule() {
    if (!this.data.editingSchedule) return;
    const defaultKey = this._profile && this._profile.myRole === 'B' ? 'ta' : 'momo';
    const keepTermStart = this.data.termStartDate || '';
    wx.showModal({
      title: '恢复默认作息？',
      content: '恢复默认时间，保存后生效',
      confirmText: '恢复',
      success: (res) => {
        if (res.confirm) this.setData(buildEditorState(periods.defaultSchedule(defaultKey), keepTermStart));
      },
    });
  },
};

module.exports = {
  initialData: initialData,
  buildEditorState: buildEditorState,
  extractAndValidate: extractAndValidate,
  methods: methods,
};
