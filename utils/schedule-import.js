/**
 * 课表截图导入解析、校验与冲突标注（纯函数，无微信环境依赖）。
 */

var courseWeeks = require('./course-weeks.js');

var WEEK_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

var DAY_NAME_MAP = {
  '周一': 0, '星期一': 0, '礼拜一': 0, '一': 0, mon: 0, monday: 0,
  '周二': 1, '星期二': 1, '礼拜二': 1, '二': 1, tue: 1, tues: 1, tuesday: 1,
  '周三': 2, '星期三': 2, '礼拜三': 2, '三': 2, wed: 2, wednesday: 2,
  '周四': 3, '星期四': 3, '礼拜四': 3, '四': 3, thu: 3, thur: 3, thurs: 3, thursday: 3,
  '周五': 4, '星期五': 4, '礼拜五': 4, '五': 4, fri: 4, friday: 4,
  '周六': 5, '星期六': 5, '礼拜六': 5, '六': 5, sat: 5, saturday: 5,
  '周日': 6, '周天': 6, '星期日': 6, '星期天': 6, '礼拜日': 6, '礼拜天': 6, '日': 6, '天': 6, sun: 6, sunday: 6,
};

function cleanText(raw, maxLen) {
  var text = String(raw === undefined || raw === null ? '' : raw)
    .replace(/\s+/g, ' ')
    .trim();
  return maxLen > 0 ? text.slice(0, maxLen) : text;
}

function parsePeriodInt(raw) {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) ? raw : -1;
  }
  if (typeof raw === 'string') {
    var trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
  }
  return -1;
}

/**
 * 解析星期为 0..6（0=周一 ... 6=周日），无法识别返回 -1。
 *
 * @param {any} raw
 * @returns {number}
 */
function parseDayIndex(raw) {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 0 && raw <= 6 ? raw : -1;
  }
  if (typeof raw !== 'string') return -1;
  var text = raw.replace(/\s+/g, '').trim().toLowerCase();
  if (!text) return -1;
  if (/^[0-6]$/.test(text)) return Number(text);
  return Object.prototype.hasOwnProperty.call(DAY_NAME_MAP, text) ? DAY_NAME_MAP[text] : -1;
}

function isScheduleJsonCandidate(parsed) {
  if (!parsed || typeof parsed !== 'object') return false;
  if (!Array.isArray(parsed)) return Array.isArray(parsed.courses);
  return parsed.some(function (item) {
    return item && typeof item === 'object' && !Array.isArray(item);
  });
}

function findBalancedJson(text) {
  var firstFallback = null;
  for (var i = 0; i < text.length; i += 1) {
    var ch = text[i];
    if (ch !== '{' && ch !== '[') continue;
    var stack = [ch];
    var inStr = false;
    var escaped = false;
    for (var j = i + 1; j < text.length; j += 1) {
      var c = text[j];
      if (inStr) {
        if (escaped) {
          escaped = false;
        } else if (c === '\\') {
          escaped = true;
        } else if (c === '"') {
          inStr = false;
        }
        continue;
      }
      if (c === '"') {
        inStr = true;
        continue;
      }
      if (c === '{' || c === '[') {
        stack.push(c);
      } else if (c === '}' || c === ']') {
        var open = stack[stack.length - 1];
        if ((c === '}' && open === '{') || (c === ']' && open === '[')) {
          stack.pop();
          if (stack.length === 0) {
            var slice = text.slice(i, j + 1);
            try {
              var parsed = JSON.parse(slice);
              if (isScheduleJsonCandidate(parsed)) return parsed;
              if (firstFallback === null) firstFallback = parsed;
              break;
            } catch (e) {
              break;
            }
          }
        } else {
          break;
        }
      }
    }
  }
  return firstFallback;
}

/**
 * 从模型输出文本或对象中提取 JSON 载荷。
 *
 * @param {any} rawText
 * @returns {any}
 */
function extractJsonPayload(rawText) {
  if (rawText !== null && typeof rawText === 'object') return rawText;
  if (typeof rawText !== 'string') return null;

  var trimmed = rawText.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed);
  } catch (e) {
    /* 继续尝试剥离代码围栏或混杂文本 */
  }

  var fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenceMatch && fenceMatch[1]) {
    var inner = fenceMatch[1].trim();
    try {
      return JSON.parse(inner);
    } catch (e) {
      var fromFence = findBalancedJson(inner);
      if (fromFence !== null) return fromFence;
    }
  }

  return findBalancedJson(trimmed);
}

/**
 * 清洗单条识别结果。
 *
 * @param {any} raw
 * @returns {{name:string, room:string, day:number, start:number, end:number, note:string}|null}
 */
function normalizeCourseItem(raw) {
  if (!raw || typeof raw !== 'object') return null;

  var nameRaw = raw.name !== undefined ? raw.name : raw.courseName !== undefined ? raw.courseName : raw.title;
  var roomRaw = raw.room !== undefined ? raw.room : raw.location !== undefined ? raw.location : raw.classroom;
  var rawName = cleanText(nameRaw, 0);
  var rawRoom = cleanText(roomRaw, 0).replace(/^[@＠]+/, '').replace(/[@＠]+$/, '').trim();
  if (!rawRoom) {
    var atIdx = rawName.search(/[@＠]/);
    if (atIdx >= 0) {
      rawRoom = rawName.slice(atIdx + 1).replace(/^[@＠]+/, '').replace(/[@＠]+$/, '').trim();
      rawName = rawName.slice(0, atIdx).trim();
    }
  }
  rawName = rawName.replace(/[@＠]+$/, '').trim();
  var name = cleanText(rawName, 20);
  if (!name) return null;

  var room = cleanText(rawRoom, 20);

  var day = parseDayIndex(raw.day !== undefined ? raw.day : raw.weekday);
  if (day < 0) return null;

  var start = parsePeriodInt(raw.start !== undefined ? raw.start : raw.startPeriod);
  if (start < 1 || start > 18) return null;

  var rawEnd = parsePeriodInt(raw.end !== undefined ? raw.end : raw.endPeriod);
  var end = rawEnd >= start && rawEnd <= 18 ? rawEnd : start;

  var weeksSource = raw.weeks !== undefined && raw.weeks !== '' ? raw.weeks : raw.note;
  var weeks = courseWeeks.normalizeWeeks(weeksSource);
  var weeksText = courseWeeks.formatWeeks(weeks);
  var rawNote = cleanText(raw.note, 16);
  var note = weeks.length === 0 && rawNote && !/^(?:每周|全周|全学期|all)$/i.test(rawNote) ? rawNote : '';

  return {
    name: name,
    room: room,
    day: day,
    start: start,
    end: end,
    weeks: weeks,
    weeksText: weeksText,
    note: note,
  };
}

/**
 * 解析并去重排序课表识别结果。
 *
 * @param {any} raw
 * @returns {{courses: Array<object>, maxPeriod: number}}
 */
function normalizeParsedResult(raw) {
  var payload = extractJsonPayload(raw);
  var list = Array.isArray(payload)
    ? payload
    : payload && Array.isArray(payload.courses)
      ? payload.courses
      : [];

  var seen = Object.create(null);
  var normalized = [];
  var maxPeriod = 0;

  for (var i = 0; i < list.length; i += 1) {
    var item = normalizeCourseItem(list[i]);
    if (!item) continue;
    var dedupKey = [item.day, item.start, item.end, item.name, item.room, item.weeks.join(',')].join('|');
    if (seen[dedupKey]) continue;
    seen[dedupKey] = true;
    if (item.end > maxPeriod) maxPeriod = item.end;
    normalized.push(item);
  }

  normalized.sort(function (a, b) {
    if (a.day !== b.day) return a.day - b.day;
    if (a.start !== b.start) return a.start - b.start;
    if (a.end !== b.end) return a.end - b.end;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });

  var courses = normalized.map(function (item, idx) {
    return Object.assign({}, item, {
      uid: 'imp_' + idx,
      checked: true,
    });
  });

  return {
    courses: courses,
    maxPeriod: maxPeriod,
  };
}

function slotsOverlap(aDay, aStart, aEnd, bDay, bStart, bEnd) {
  return Number(aDay) === Number(bDay) && Number(aStart) <= Number(bEnd) && Number(aEnd) >= Number(bStart);
}

/**
 * 为导入草稿标注星期/节次文案以及越界、冲突错误。
 *
 * @param {Array<object>} drafts
 * @param {Array<object>} existingCourses
 * @param {'replace'|'append'} mode
 * @param {number} maxPeriods
 * @returns {{items: Array<object>, selectedCount: number, issueCount: number, canImport: boolean}}
 */
function annotateDrafts(drafts, existingCourses, mode, maxPeriods) {
  var list = Array.isArray(drafts) ? drafts : [];
  var limit = Number(maxPeriods) > 0 ? Number(maxPeriods) : 18;
  var importMode = mode === 'append' ? 'append' : 'replace';
  var existingMine = (Array.isArray(existingCourses) ? existingCourses : []).filter(function (c) {
    return c && (!c.who || c.who === 'momo');
  });

  var selectedCount = 0;
  var issueCount = 0;

  var items = list.map(function (rawItem, idx) {
    var item = Object.assign({}, rawItem);
    var checked = item.checked !== false;
    var weeks = courseWeeks.normalizeWeeks(item.weeks);
    item.weeks = weeks;
    item.weeksText = courseWeeks.formatWeeks(weeks);
    item.checked = checked;
    item.dayLabel = WEEK_LABELS[item.day] || '';
    item.spanLabel = item.end > item.start ? '第' + item.start + '-' + item.end + '节' : '第' + item.start + '节';

    if (!checked) {
      item.errorText = '';
      return item;
    }

    selectedCount += 1;
    var errorText = '';
    if (item.start < 1 || item.end < item.start || item.end > limit) {
      errorText = item.end < item.start ? '节次无效' : '超出 ' + limit + ' 节';
    } else {
      for (var j = 0; j < list.length; j += 1) {
        if (j === idx) continue;
        var other = list[j];
        if (!other || other.checked === false) continue;
        if (
          slotsOverlap(item.day, item.start, item.end, other.day, other.start, other.end) &&
          courseWeeks.weeksOverlap(weeks, other.weeks)
        ) {
          errorText = '时段冲突';
          break;
        }
      }
      if (!errorText && importMode === 'append') {
        for (var k = 0; k < existingMine.length; k += 1) {
          var cur = existingMine[k];
          var curStart = Number(cur.start) || 1;
          var curEnd = Number(cur.end || cur.start) || curStart;
          if (
            slotsOverlap(item.day, item.start, item.end, cur.day, curStart, curEnd) &&
            courseWeeks.weeksOverlap(weeks, cur.weeks)
          ) {
            errorText = '与现有冲突';
            break;
          }
        }
      }
    }

    if (errorText) issueCount += 1;
    item.errorText = errorText;
    return item;
  });

  return {
    items: items,
    selectedCount: selectedCount,
    issueCount: issueCount,
    canImport: selectedCount > 0 && issueCount === 0,
  };
}

/**
 * 将已勾选草稿转换为 course 集合写入载荷。
 *
 * @param {Array<object>} drafts
 * @returns {Array<{who:string, name:string, room:string, day:number, start:number, end:number, weeks:number[], color:string}>}
 */
function toCoursePayloads(drafts) {
  return (Array.isArray(drafts) ? drafts : [])
    .filter(function (item) {
      return item && item.checked !== false;
    })
    .map(function (item) {
      return {
        who: 'momo',
        name: item.name,
        room: item.room || '',
        day: item.day,
        start: item.start,
        end: item.end,
        weeks: courseWeeks.normalizeWeeks(item.weeks),
        color: '',
      };
    });
}

module.exports = {
  WEEK_LABELS: WEEK_LABELS,
  parseDayIndex: parseDayIndex,
  extractJsonPayload: extractJsonPayload,
  normalizeCourseItem: normalizeCourseItem,
  normalizeParsedResult: normalizeParsedResult,
  annotateDrafts: annotateDrafts,
  toCoursePayloads: toCoursePayloads,
};
