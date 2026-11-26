/** 交互动效工具：两段式弹层开关、FLIP 共享元素计算、定时器管理 */
var keyboard = require('./keyboard.js');

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function ensureTimers(inst) {
  if (!inst._motionTimers) inst._motionTimers = Object.create(null);
  return inst._motionTimers;
}
function clearSlot(slot) {
  if (!slot) return;
  if (typeof slot.openCancel === 'function') { slot.openCancel(); slot.openCancel = null; }
  if (slot.closeTimer) { clearTimeout(slot.closeTimer); slot.closeTimer = null; }
}
function nextFrame(fn, delay) {
  var cancelled = false, timer = null;
  var wait = typeof delay === 'number' ? delay : 24;
  var run = function () { timer = null; if (!cancelled && typeof fn === 'function') fn(); };
  if (typeof wx !== 'undefined' && typeof wx.nextTick === 'function') {
    wx.nextTick(function () { if (!cancelled) timer = setTimeout(run, wait); });
  } else {
    timer = setTimeout(run, Math.max(16, wait));
  }
  return function () { cancelled = true; if (timer) { clearTimeout(timer); timer = null; } };
}
function scheduleTimer(inst, name, fn, delay) {
  if (!inst) return;
  var timers = ensureTimers(inst);
  if (timers[name] && timers[name].rawTimer) clearTimeout(timers[name].rawTimer);
  timers[name] = { rawTimer: setTimeout(function () { if (timers[name]) timers[name].rawTimer = null; if (typeof fn === 'function') fn(); }, delay) };
}
function cancelTimer(inst, name) {
  if (!inst || !inst._motionTimers || !inst._motionTimers[name]) return;
  var e = inst._motionTimers[name];
  if (e.rawTimer) { clearTimeout(e.rawTimer); e.rawTimer = null; }
  clearSlot(e);
}
function openSheet(inst, key, extraData) {
  if (!inst || typeof inst.setData !== 'function') return;
  var timers = ensureTimers(inst);
  var slot = timers[key] || (timers[key] = { openCancel: null, closeTimer: null });
  clearSlot(slot);
  var patch = Object.assign({}, extraData || {});
  if (!extraData || !Object.prototype.hasOwnProperty.call(extraData, key)) patch[key] = true;
  patch[key + 'Mounted'] = true;
  patch[key + 'Visible'] = false;
  keyboard.attach(inst, key, patch);
  inst.setData(patch);
  slot.openCancel = nextFrame(function () {
    slot.openCancel = null;
    if (inst && inst.data && inst.data[key]) {
      var p = {}; p[key + 'Visible'] = true;
      inst.setData(p);
    }
  });
}
function closeSheet(inst, key, extraData, duration, unmountExtra) {
  if (!inst || typeof inst.setData !== 'function') return;
  var dur = typeof duration === 'number' ? duration : 300;
  var timers = ensureTimers(inst);
  var slot = timers[key] || (timers[key] = { openCancel: null, closeTimer: null });
  clearSlot(slot);
  var cur = inst.data ? inst.data[key] : false;
  var patch = Object.assign({}, extraData || {});
  if (!extraData || !Object.prototype.hasOwnProperty.call(extraData, key)) patch[key] = typeof cur === 'string' ? '' : false;
  patch[key + 'Visible'] = false;
  keyboard.detach(inst, key, patch);
  inst.setData(patch);
  slot.closeTimer = setTimeout(function () {
    slot.closeTimer = null;
    if (inst && inst.data && !inst.data[key]) {
      var u = Object.assign({}, unmountExtra || {});
      u[key + 'Mounted'] = false;
      inst.setData(u);
    }
  }, dur);
}
function triggerSwitchAnim(inst, field, dir, duration) {
  if (!inst || !field) return '';
  var d = dir === 'prev' || dir === 'next' ? dir : 'fade';
  if (!inst._switchAnimAlt) inst._switchAnimAlt = Object.create(null);
  var alt = inst._switchAnimAlt[field] ? 'b' : 'a';
  inst._switchAnimAlt[field] = !inst._switchAnimAlt[field];
  var cls = 'fx-switch--' + d + '-' + alt;
  var wait = typeof duration === 'number' ? duration : 260;
  var timerName = 'sw_' + field;
  scheduleTimer(inst, timerName, function () {
    if (inst && inst.data && inst.data[field] === cls && typeof inst.setData === 'function') {
      var patch = {};
      patch[field] = '';
      inst.setData(patch);
    }
  }, wait);
  var entry = inst._motionTimers && inst._motionTimers[timerName];
  if (entry && entry.rawTimer && typeof entry.rawTimer.unref === 'function') {
    entry.rawTimer.unref();
  }
  return cls;
}
function clearTimers(inst) {
  keyboard.cleanup(inst);
  inst._switchAnimAlt = null;
  if (!inst || !inst._motionTimers) return;
  Object.keys(inst._motionTimers).forEach(function (k) {
    var e = inst._motionTimers[k];
    clearSlot(e);
    if (e && e.rawTimer) { clearTimeout(e.rawTimer); e.rawTimer = null; }
  });
  inst._motionTimers = null;
}
function computeHeroTransform(rect, winWidth, winHeight, radiusPx) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0) || !(winWidth > 0) || !(winHeight > 0)) {
    return { valid: false, scale: 1, tx: 0, ty: 0, bottomClip: 0, radius: 0, transform: '', clipPath: '', style: '' };
  }
  var rPx = typeof radiusPx === 'number' && radiusPx >= 0 ? radiusPx : 16;
  var scale = clamp(rect.width / winWidth, 0.22, 1);
  var tx = Math.round(rect.left * 10) / 10;
  var ty = Math.round(rect.top * 10) / 10;
  var bottomClip = Math.max(0, Math.round((winHeight - rect.height / scale) * 10) / 10);
  var radius = Math.round((rPx / scale) * 10) / 10;
  var transform = 'translate3d(' + tx + 'px,' + ty + 'px,0) scale(' + scale.toFixed(4) + ')';
  var clipPath = 'inset(0px 0px ' + bottomClip + 'px 0px round ' + radius + 'px)';
  return { valid: true, scale: scale, tx: tx, ty: ty, bottomClip: bottomClip, radius: radius, transform: transform, clipPath: clipPath, style: 'transform:' + transform + ';clip-path:' + clipPath + ';' };
}
module.exports = { nextFrame: nextFrame, scheduleTimer: scheduleTimer, cancelTimer: cancelTimer, openSheet: openSheet, closeSheet: closeSheet, clearTimers: clearTimers, computeHeroTransform: computeHeroTransform, triggerSwitchAnim: triggerSwitchAnim };
