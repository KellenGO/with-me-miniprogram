/**
 * 作息自定义器共享逻辑（供「课表」与「我的」共同复用）。
 */

const periods = require('./periods.js');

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

function buildEditorState(schedule) {
  const clean = periods.normalize(schedule, 'momo');
  return {
    scheduleRows: toRows(clean),
    schedPresets: periods.SCHEDULE_PRESETS,
    schedBuilder: periods.inferBuilderDefaults(clean),
    schedBuilderOpen: false,
  };
}

function applyPreset(key) {
  const preset = periods.SCHEDULE_PRESETS.filter(function (p) {
    return p.key === key;
  })[0];
  if (!preset) return null;
  const generated = periods.generateSchedule(preset);
  return {
    scheduleRows: toRows(generated),
    schedBuilder: {
      morningCount: preset.morningCount,
      morningStart: preset.morningStart,
      afternoonCount: preset.afternoonCount,
      afternoonStart: preset.afternoonStart,
      eveningCount: preset.eveningCount,
      eveningStart: preset.eveningStart,
      lessonMinutes: preset.lessonMinutes,
      breakMinutes: preset.breakMinutes,
      bigBreakMinutes: preset.bigBreakMinutes,
    },
  };
}

function applyBuilder(builder) {
  const generated = periods.generateSchedule(builder);
  return {
    scheduleRows: toRows(generated),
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
  const start = toMinutes(hhmmStr);
  const duration = Math.max(5, row.end - row.start);
  const end = Math.min(start + duration, 23 * 60 + 59);
  next[index] = Object.assign({}, row, {
    start: start,
    end: end > start ? end : Math.min(start + 5, 23 * 60 + 59),
    startText: periods.hhmm(start),
    endText: periods.hhmm(end > start ? end : Math.min(start + 5, 23 * 60 + 59)),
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
  const start = last ? Math.min(last.end + 10, 23 * 60 + 40) : 8 * 60;
  const end = Math.min(start + duration, 23 * 60 + 59);
  if (end <= start) return { rows: list, error: '时间已到当天末尾' };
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

module.exports = {
  buildEditorState: buildEditorState,
  applyPreset: applyPreset,
  applyBuilder: applyBuilder,
  updatePeriodStart: updatePeriodStart,
  updatePeriodEnd: updatePeriodEnd,
  addPeriod: addPeriod,
  removePeriod: removePeriod,
  extractAndValidate: extractAndValidate,
};
