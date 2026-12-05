/** 时光留声：音频校验、时长探测与全局单例播放控制。 */
const store = require('./store.js');

const MAX_DURATION_SEC = 300;
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const ALLOWED_EXTS = ['mp3', 'm4a', 'wav', 'aac'];

function sanitizeDuration(sec) {
  const num = Number(sec);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.max(0, Math.min(600, Math.round(num)));
}

function sanitizeName(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .replace(/\.(mp3|m4a|wav|aac)$/i, '')
    .trim()
    .slice(0, 28);
}

function formatDuration(sec) {
  const total = sanitizeDuration(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
}

function extractExt(pathOrName) {
  if (typeof pathOrName !== 'string') return '';
  const clean = pathOrName.split('?')[0].split('#')[0].trim();
  const match = /\.([a-zA-Z0-9]+)$/.exec(clean);
  return match ? match[1].toLowerCase() : '';
}

function fromRecord(item) {
  if (!item || typeof item.voiceUrl !== 'string' || !item.voiceUrl) return null;
  return {
    url: item.voiceUrl,
    duration: sanitizeDuration(item.voiceDuration),
    name: sanitizeName(item.voiceName),
  };
}

function validateLocalAudio(file) {
  if (!file || typeof file.path !== 'string' || !file.path) {
    return { ok: false, error: '未选择音频文件' };
  }
  const ext = extractExt(file.name) || extractExt(file.path);
  if (ALLOWED_EXTS.indexOf(ext) < 0) {
    return { ok: false, error: '仅支持 mp3、m4a、wav、aac 格式' };
  }
  if (typeof file.size === 'number' && Number.isFinite(file.size) && file.size > MAX_FILE_BYTES) {
    return { ok: false, error: '音频文件不能超过 15MB' };
  }
  return {
    ok: true,
    ext: ext,
    name: sanitizeName(file.name || ''),
  };
}

function buildCloudPath(isFootprint, ext) {
  const cleanExt = ALLOWED_EXTS.indexOf(String(ext || '').toLowerCase()) >= 0
    ? String(ext).toLowerCase()
    : 'mp3';
  const prefix = isFootprint ? 'footprint-voice-' : 'voice-';
  return 'timeline/' + prefix + Date.now() + '-' + store.newId() + '.' + cleanExt;
}

function errorTitle(error) {
  const msg = String((error && (error.errMsg || error.message)) || '');
  if (/permission|denied|authority|forbidden|权限/i.test(msg)) return '音频存储无权限';
  if (/quota|limit|storage.*full|space|空间/i.test(msg)) return '音频存储空间不足';
  if (/env|environment|云环境/i.test(msg)) return '云存储未就绪';
  if (/network|timeout|网络|超时/i.test(msg)) return '网络异常，请重试';
  return '音频保存失败';
}

function probeDuration(filePath) {
  if (!filePath || typeof wx === 'undefined' || typeof wx.createInnerAudioContext !== 'function') {
    return Promise.resolve(0);
  }
  return new Promise(function (resolve) {
    let settled = false;
    let ctx = null;
    let timer = null;
    function finish(sec) {
      if (settled) return;
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (ctx) {
        try {
          if (typeof ctx.destroy === 'function') ctx.destroy();
        } catch (_) {}
        ctx = null;
      }
      resolve(sanitizeDuration(sec));
    }
    try {
      ctx = wx.createInnerAudioContext();
    } catch (_) {
      finish(0);
      return;
    }
    timer = setTimeout(function () {
      finish(ctx && ctx.duration ? ctx.duration : 0);
    }, 1500);
    function checkDuration() {
      const dur = Number(ctx && ctx.duration);
      if (Number.isFinite(dur) && dur > 0) finish(dur);
    }
    if (typeof ctx.onCanplay === 'function') ctx.onCanplay(checkDuration);
    if (typeof ctx.onTimeUpdate === 'function') ctx.onTimeUpdate(checkDuration);
    if (typeof ctx.onError === 'function') {
      ctx.onError(function () { finish(0); });
    }
    ctx.src = filePath;
    if (ctx.duration) checkDuration();
  });
}

// ---------------- 全局单例播放控制器 ----------------

const listeners = new Set();
let audioCtx = null;
let audioOptionConfigured = false;
let state = {
  src: '',
  playing: false,
  loading: false,
  currentTime: 0,
  duration: 0,
  error: '',
};

function getState() {
  return Object.assign({}, state);
}

function notify() {
  const snapshot = getState();
  Array.from(listeners).forEach(function (fn) {
    try {
      fn(snapshot);
    } catch (_) {}
  });
}

function updateState(patch) {
  state = Object.assign({}, state, patch);
  notify();
}

function ensureAudioContext() {
  if (audioCtx) return audioCtx;
  if (typeof wx === 'undefined' || typeof wx.createInnerAudioContext !== 'function') {
    return null;
  }
  if (!audioOptionConfigured && typeof wx.setInnerAudioOption === 'function') {
    audioOptionConfigured = true;
    try {
      wx.setInnerAudioOption({ obeyMuteSwitch: false });
    } catch (_) {}
  }
  const ctx = wx.createInnerAudioContext();
  audioCtx = ctx;

  if (typeof ctx.onPlay === 'function') {
    ctx.onPlay(function () {
      const dur = sanitizeDuration(ctx.duration) || state.duration;
      updateState({ playing: true, loading: false, duration: dur, error: '' });
    });
  }
  if (typeof ctx.onPause === 'function') {
    ctx.onPause(function () {
      updateState({ playing: false, loading: false });
    });
  }
  if (typeof ctx.onStop === 'function') {
    ctx.onStop(function () {
      updateState({ playing: false, loading: false, currentTime: 0 });
    });
  }
  if (typeof ctx.onEnded === 'function') {
    ctx.onEnded(function () {
      updateState({ playing: false, loading: false, currentTime: state.duration });
    });
  }
  if (typeof ctx.onWaiting === 'function') {
    ctx.onWaiting(function () {
      if (state.src) updateState({ loading: true });
    });
  }
  if (typeof ctx.onCanplay === 'function') {
    ctx.onCanplay(function () {
      const dur = sanitizeDuration(ctx.duration) || state.duration;
      updateState({ loading: false, duration: dur });
    });
  }
  if (typeof ctx.onTimeUpdate === 'function') {
    ctx.onTimeUpdate(function () {
      const cur = Number.isFinite(Number(ctx.currentTime)) ? Math.max(0, Number(ctx.currentTime)) : state.currentTime;
      const dur = sanitizeDuration(ctx.duration) || state.duration;
      updateState({ currentTime: cur, duration: dur, loading: false });
    });
  }
  if (typeof ctx.onError === 'function') {
    ctx.onError(function () {
      updateState({ playing: false, loading: false, error: '音频播放失败' });
    });
  }
  return ctx;
}

function subscribe(fn) {
  if (typeof fn !== 'function') return function () {};
  listeners.add(fn);
  try {
    fn(getState());
  } catch (_) {}
  return function () {
    listeners.delete(fn);
  };
}

function togglePlayback(src, fallbackDuration) {
  if (!src) return;
  const ctx = ensureAudioContext();
  if (!ctx) return;

  if (state.src === src && state.playing) {
    if (typeof ctx.pause === 'function') ctx.pause();
    return;
  }
  if (state.src === src && !state.playing) {
    const dur = state.duration || sanitizeDuration(fallbackDuration);
    if (dur > 0 && state.currentTime >= dur - 0.3 && typeof ctx.seek === 'function') {
      ctx.seek(0);
      updateState({ currentTime: 0, error: '' });
    }
    if (typeof ctx.play === 'function') ctx.play();
    return;
  }

  if (state.src && typeof ctx.stop === 'function') {
    try { ctx.stop(); } catch (_) {}
  }
  updateState({
    src: src,
    playing: false,
    loading: true,
    currentTime: 0,
    duration: sanitizeDuration(fallbackDuration),
    error: '',
  });
  ctx.src = src;
  if (typeof ctx.play === 'function') ctx.play();
}

function seekPlayback(src, seconds) {
  if (!src || state.src !== src) return;
  const ctx = ensureAudioContext();
  if (!ctx) return;
  const maxSec = state.duration > 0 ? state.duration : MAX_DURATION_SEC;
  const num = Number(seconds);
  const clamped = Number.isFinite(num) ? Math.max(0, Math.min(maxSec, num)) : 0;
  if (typeof ctx.seek === 'function') ctx.seek(clamped);
  updateState({ currentTime: clamped });
}

function stopPlayback() {
  if (audioCtx && (state.src || state.playing || state.loading)) {
    try {
      if (typeof audioCtx.stop === 'function') audioCtx.stop();
    } catch (_) {}
  }
  if (state.playing || state.loading || state.currentTime !== 0 || state.src) {
    updateState({
      src: '',
      playing: false,
      loading: false,
      currentTime: 0,
      error: '',
    });
  }
}

function resetPlaybackForTest() {
  if (audioCtx) {
    try {
      if (typeof audioCtx.stop === 'function') audioCtx.stop();
      if (typeof audioCtx.destroy === 'function') audioCtx.destroy();
    } catch (_) {}
    audioCtx = null;
  }
  audioOptionConfigured = false;
  listeners.clear();
  state = {
    src: '',
    playing: false,
    loading: false,
    currentTime: 0,
    duration: 0,
    error: '',
  };
}

module.exports = {
  MAX_DURATION_SEC: MAX_DURATION_SEC,
  MAX_FILE_BYTES: MAX_FILE_BYTES,
  ALLOWED_EXTS: ALLOWED_EXTS,
  sanitizeDuration: sanitizeDuration,
  sanitizeName: sanitizeName,
  formatDuration: formatDuration,
  extractExt: extractExt,
  fromRecord: fromRecord,
  validateLocalAudio: validateLocalAudio,
  buildCloudPath: buildCloudPath,
  errorTitle: errorTitle,
  probeDuration: probeDuration,
  subscribe: subscribe,
  getState: getState,
  togglePlayback: togglePlayback,
  seekPlayback: seekPlayback,
  stopPlayback: stopPlayback,
  resetPlaybackForTest: resetPlaybackForTest,
};
