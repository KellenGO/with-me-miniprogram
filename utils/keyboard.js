/**
 * 弹窗 / 底部弹层统一键盘避让：
 * - 关闭系统默认 adjust-position，改由 keyboardHeight 控制弹层避让
 * - 失焦与高度归零做短防抖，避免先点击保存/取消时按钮下移导致首击落空，
 *   也避免同弹层内跨输入框切换时高度瞬间归零闪动
 */

function clampHeight(raw) {
  var n = Math.round(Number(raw) || 0);
  if (!(n > 0)) return 0;
  var winH = 0;
  try {
    if (typeof wx !== 'undefined') {
      if (typeof wx.getWindowInfo === 'function') {
        var wi = wx.getWindowInfo();
        if (wi && wi.windowHeight) winH = Number(wi.windowHeight) || 0;
      }
      if (!(winH > 0) && typeof wx.getSystemInfoSync === 'function') {
        var sys = wx.getSystemInfoSync();
        if (sys && sys.windowHeight) winH = Number(sys.windowHeight) || 0;
      }
    }
  } catch (e) {
    /* 忽略系统信息读取异常 */
  }
  if (winH > 0) {
    var cap = Math.round(winH * 0.72);
    if (n > cap) n = cap;
  }
  return n;
}

function initialData() {
  return {
    keyboardHeight: 0,
    kbScrollTarget: '',
  };
}

function supportsKeyboard(inst) {
  return Boolean(
    inst &&
    typeof inst.setData === 'function' &&
    inst.data &&
    Object.prototype.hasOwnProperty.call(inst.data, 'keyboardHeight')
  );
}

function ensureState(inst) {
  if (!inst._kbState) {
    inst._kbState = {
      focused: false,
      target: '',
      height: 0,
      blurTimer: null,
      zeroTimer: null,
      scrollTimer: null,
      retriggerTimer: null,
      globalListener: null,
      openSheets: Object.create(null),
    };
  }
  return inst._kbState;
}

function hasOpenSheet(st) {
  if (!st || !st.openSheets) return false;
  var keys = Object.keys(st.openSheets);
  for (var i = 0; i < keys.length; i += 1) {
    if (st.openSheets[keys[i]]) return true;
  }
  return false;
}

function clearTimerField(st, field) {
  if (st && st[field]) {
    clearTimeout(st[field]);
    st[field] = null;
  }
}

function clearAllTimers(st) {
  clearTimerField(st, 'blurTimer');
  clearTimerField(st, 'zeroTimer');
  clearTimerField(st, 'scrollTimer');
  clearTimerField(st, 'retriggerTimer');
}

function triggerScroll(inst, st, target) {
  clearTimerField(st, 'scrollTimer');
  clearTimerField(st, 'retriggerTimer');
  if (!target) return;
  st.scrollTimer = setTimeout(function () {
    st.scrollTimer = null;
    if (!inst || !inst.data || !(inst.data.keyboardHeight > 0) || st.target !== target) return;
    if (inst.data.kbScrollTarget === target) {
      inst.setData({ kbScrollTarget: '' });
      st.retriggerTimer = setTimeout(function () {
        st.retriggerTimer = null;
        if (!inst || !inst.data || !(inst.data.keyboardHeight > 0) || st.target !== target) return;
        inst.setData({ kbScrollTarget: target });
      }, 16);
    } else {
      inst.setData({ kbScrollTarget: target });
    }
  }, 50);
}

function applyHeight(inst, rawHeight, immediateZero, forceScroll) {
  if (!supportsKeyboard(inst)) return;
  var st = ensureState(inst);
  var h = clampHeight(rawHeight);
  if (h > 0) {
    clearTimerField(st, 'blurTimer');
    clearTimerField(st, 'zeroTimer');
    var changed = st.height !== h || inst.data.keyboardHeight !== h;
    st.height = h;
    if (changed) {
      inst.setData({ keyboardHeight: h });
    }
    if (st.target && (changed || forceScroll)) {
      triggerScroll(inst, st, st.target);
    }
    return;
  }

  if (immediateZero) {
    clearAllTimers(st);
    st.height = 0;
    st.focused = false;
    st.target = '';
    if (inst.data.keyboardHeight !== 0 || inst.data.kbScrollTarget) {
      inst.setData({ keyboardHeight: 0, kbScrollTarget: '' });
    }
    return;
  }

  if (st.zeroTimer || (st.height === 0 && inst.data.keyboardHeight === 0)) return;
  st.zeroTimer = setTimeout(function () {
    st.zeroTimer = null;
    st.height = 0;
    if (inst && inst.data && (inst.data.keyboardHeight !== 0 || inst.data.kbScrollTarget)) {
      inst.setData({ keyboardHeight: 0, kbScrollTarget: '' });
    }
  }, 90);
}

function handleFocus(inst, e) {
  if (!supportsKeyboard(inst)) return;
  var st = ensureState(inst);
  clearTimerField(st, 'blurTimer');
  clearTimerField(st, 'zeroTimer');
  st.focused = true;
  var target = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.kbTarget) || '';
  st.target = target;
  var h = clampHeight(e && e.detail && e.detail.height);
  if (h > 0) {
    applyHeight(inst, h, false, true);
  } else if ((st.height > 0 || inst.data.keyboardHeight > 0) && target) {
    triggerScroll(inst, st, target);
  }
}

function handleBlur(inst) {
  if (!supportsKeyboard(inst)) return;
  var st = ensureState(inst);
  st.focused = false;
  clearTimerField(st, 'blurTimer');
  st.blurTimer = setTimeout(function () {
    st.blurTimer = null;
    if (!st.focused) {
      applyHeight(inst, 0, true);
    }
  }, 150);
}

function handleHeightChange(inst, e) {
  applyHeight(inst, e && e.detail && e.detail.height, false);
}

function attach(inst, sheetKey, patchOut) {
  if (!supportsKeyboard(inst)) return;
  var st = ensureState(inst);
  var hadOpen = hasOpenSheet(st);
  st.openSheets[sheetKey || '_default'] = true;
  if (!hadOpen) {
    clearAllTimers(st);
    st.height = 0;
    st.focused = false;
    st.target = '';
    if (inst.data.keyboardHeight !== 0 || inst.data.kbScrollTarget) {
      if (patchOut) {
        patchOut.keyboardHeight = 0;
        patchOut.kbScrollTarget = '';
      } else {
        inst.setData({ keyboardHeight: 0, kbScrollTarget: '' });
      }
    }
  }
  if (!st.globalListener && typeof wx !== 'undefined' && typeof wx.onKeyboardHeightChange === 'function') {
    var listener = function (res) {
      if (inst._kbState === st && st.globalListener === listener && hasOpenSheet(st)) {
        applyHeight(inst, res && res.height, false);
      }
    };
    try {
      wx.onKeyboardHeightChange(listener);
      st.globalListener = listener;
    } catch (e) {
      /* 忽略监听注册异常 */
    }
  }
}

function detach(inst, sheetKey, patchOut) {
  if (!supportsKeyboard(inst)) return;
  var st = ensureState(inst);
  delete st.openSheets[sheetKey || '_default'];
  if (hasOpenSheet(st)) return;

  if (st.globalListener && typeof wx !== 'undefined' && typeof wx.offKeyboardHeightChange === 'function') {
    try {
      wx.offKeyboardHeightChange(st.globalListener);
    } catch (e) {
      /* 忽略取消监听异常 */
    }
  }
  st.globalListener = null;

  var shouldHide = st.height > 0 || st.focused || inst.data.keyboardHeight > 0;
  clearAllTimers(st);
  st.height = 0;
  st.focused = false;
  st.target = '';

  if (patchOut) {
    if (inst.data.keyboardHeight !== 0) patchOut.keyboardHeight = 0;
    if (inst.data.kbScrollTarget) patchOut.kbScrollTarget = '';
  } else if (inst.data.keyboardHeight !== 0 || inst.data.kbScrollTarget) {
    inst.setData({ keyboardHeight: 0, kbScrollTarget: '' });
  }

  if (shouldHide && typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
    try {
      wx.hideKeyboard();
    } catch (e) {
      /* 忽略收起键盘异常 */
    }
  }
}

function reset(inst, hideKb) {
  if (!supportsKeyboard(inst)) return;
  var st = ensureState(inst);
  var shouldHide = Boolean(hideKb) && (st.height > 0 || st.focused || inst.data.keyboardHeight > 0);
  applyHeight(inst, 0, true);
  if (shouldHide && typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
    try {
      wx.hideKeyboard();
    } catch (e) {
      /* 忽略收起键盘异常 */
    }
  }
}

function cleanup(inst) {
  if (!inst || !inst._kbState) return;
  var st = inst._kbState;
  if (st.globalListener && typeof wx !== 'undefined' && typeof wx.offKeyboardHeightChange === 'function') {
    try {
      wx.offKeyboardHeightChange(st.globalListener);
    } catch (e) {
      /* 忽略取消监听异常 */
    }
  }
  clearAllTimers(st);
  inst._kbState = null;
}

var methods = {
  onKbFocus: function (e) {
    handleFocus(this, e);
  },
  onKbBlur: function (e) {
    handleBlur(this, e);
  },
  onKbHeightChange: function (e) {
    handleHeightChange(this, e);
  },
};

module.exports = {
  initialData: initialData,
  supportsKeyboard: supportsKeyboard,
  clampHeight: clampHeight,
  handleFocus: handleFocus,
  handleBlur: handleBlur,
  handleHeightChange: handleHeightChange,
  attach: attach,
  detach: detach,
  reset: reset,
  cleanup: cleanup,
  methods: methods,
};
