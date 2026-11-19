/**
 * 信纸字体：从微信云存储按需加载。
 *
 * 字体文件太大（3~10MB）不能进代码包，上传到云存储后把 fileID 填进下方 FONT_LIST，
 * 或运行时调用 configureFontSources。未配置时自动退回系统字体栈，不报错。
 * 上传步骤见 docs/字体上传指引.md。
 */

const DEFAULT_FONT_ID = 'default';

const FONT_LIST = [
  { id: 'default', name: '默认', family: '', cssFallback: '-apple-system, "PingFang SC", "Helvetica Neue", sans-serif', fileID: '', url: '' },
  // 霞鹜文楷 LXGW WenKai（OFL）
  { id: 'handwrite', name: '钢笔手写', family: 'WithMeHandwrite', cssFallback: '"STKaiti", "Kaiti SC", "KaiTi", serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/handwrite.woff2', url: '' },
  // 悠哉字体 Yozai（OFL）
  { id: 'cute', name: '可爱手写', family: 'WithMeCute', cssFallback: '"PingFang SC", "Hiragino Sans GB", sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/cute.woff2', url: '' },
  // 思源宋体 Source Han Serif SC（OFL）
  { id: 'serif', name: '复古宋体', family: 'WithMeSerif', cssFallback: '"Songti SC", "STSong", "SimSun", Georgia, serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/serif.woff2', url: '' },
];

const FONT_MAP = {};
FONT_LIST.forEach(function (f) { FONT_MAP[f.id] = f; });

/** fontId -> 'loading' | 'loaded' | 'fallback' | 'failed' */
let _status = {};
/** fontId -> Promise */
let _pending = {};

function resolveFontId(fontId, templateId) {
  if (FONT_MAP[fontId]) return fontId;
  if (templateId) {
    try {
      const tpl = require('./stationery.js').getTemplate(templateId);
      if (tpl && FONT_MAP[tpl.defaultFont]) return tpl.defaultFont;
    } catch (e) { /* ignore */ }
  }
  return DEFAULT_FONT_ID;
}

function getFont(fontId) {
  return FONT_MAP[fontId] || FONT_MAP[DEFAULT_FONT_ID];
}

function hasSource(font) {
  return Boolean(font && font.family && (font.url || font.fileID));
}

/** 给 WXSS style 用的 font-family 值。未加载成功时只用回退栈，避免空白字。 */
function getFontFamilyCss(fontId) {
  const f = getFont(fontId);
  if (f.family && _status[f.id] === 'loaded') return '"' + f.family + '", ' + f.cssFallback;
  return f.cssFallback;
}

/** Canvas 2D 的 font 简写里用的 family。 */
function getCanvasFontFamily(fontId) {
  return getFontFamilyCss(fontId);
}

function getFontStatus(fontId) {
  const f = getFont(fontId);
  if (!hasSource(f)) return 'fallback';
  return _status[f.id] || 'idle';
}

/** 运行时覆盖字体来源：{ handwrite: { fileID, url }, ... } */
function configureFontSources(map) {
  Object.keys(map || {}).forEach(function (id) {
    const f = FONT_MAP[id];
    if (!f || !map[id]) return;
    if (typeof map[id].fileID === 'string') f.fileID = map[id].fileID;
    if (typeof map[id].url === 'string') f.url = map[id].url;
    delete _status[id];
    delete _pending[id];
  });
}

function firstTempUrl(res) {
  const list = res && res.fileList;
  const item = Array.isArray(list) ? list[0] : null;
  return item && item.tempFileURL ? item.tempFileURL : '';
}

function resolveViaCloudFn(fileID) {
  if (!wx.cloud || typeof wx.cloud.callFunction !== 'function') {
    return Promise.reject(new Error('字体链接获取失败'));
  }
  return wx.cloud.callFunction({
    name: 'coupleSync',
    data: { action: 'getFontUrls', fileList: [fileID] },
  }).then(function (res) {
    const url = firstTempUrl(res && res.result);
    if (!url) throw new Error('字体链接获取失败');
    return url;
  });
}

function resolveUrl(font) {
  if (font.url) return Promise.resolve(font.url);
  if (font.fileID.indexOf('cloud://') !== 0) return Promise.resolve(font.fileID);
  if (!wx.cloud) return Promise.reject(new Error('云开发不可用'));

  const direct = typeof wx.cloud.getTempFileURL === 'function'
    ? wx.cloud.getTempFileURL({ fileList: [font.fileID] }).then(function (res) {
        const url = firstTempUrl(res);
        if (!url) throw new Error('字体链接获取失败');
        return url;
      })
    : Promise.reject(new Error('getTempFileURL 不可用'));

  return direct.catch(function () {
    return resolveViaCloudFn(font.fileID);
  });
}

function ensureFontLoaded(fontId) {
  const font = getFont(fontId);
  if (!hasSource(font)) return Promise.resolve({ ok: true, status: 'fallback' });
  if (_status[font.id] === 'loaded') return Promise.resolve({ ok: true, status: 'loaded' });
  if (_pending[font.id]) return _pending[font.id];
  if (typeof wx === 'undefined' || typeof wx.loadFontFace !== 'function') {
    return Promise.resolve({ ok: false, status: 'fallback' });
  }

  _status[font.id] = 'loading';
  _pending[font.id] = resolveUrl(font)
    .then(function (url) {
      return new Promise(function (resolve, reject) {
        wx.loadFontFace({
          family: font.family,
          source: 'url("' + url + '")',
          global: true,
          scopes: ['webview', 'native'],
          success: resolve,
          fail: reject,
        });
      });
    })
    .then(function () {
      _status[font.id] = 'loaded';
      delete _pending[font.id];
      return { ok: true, status: 'loaded' };
    })
    .catch(function (error) {
      console.warn('[fonts] 加载失败，使用系统字体', font.id, error);
      _status[font.id] = 'failed';
      delete _pending[font.id];
      return { ok: false, status: 'failed' };
    });
  return _pending[font.id];
}

function preloadFonts(fontIds) {
  const seen = {};
  const list = (fontIds || []).filter(function (id) {
    if (!id || seen[id]) return false;
    seen[id] = true;
    return true;
  });
  return Promise.all(list.map(ensureFontLoaded));
}

function resetFontCache() {
  _status = {};
  _pending = {};
}

module.exports = {
  DEFAULT_FONT_ID: DEFAULT_FONT_ID,
  FONT_LIST: FONT_LIST,
  FONT_MAP: FONT_MAP,
  resolveFontId: resolveFontId,
  getFont: getFont,
  getFontFamilyCss: getFontFamilyCss,
  getCanvasFontFamily: getCanvasFontFamily,
  getFontStatus: getFontStatus,
  configureFontSources: configureFontSources,
  ensureFontLoaded: ensureFontLoaded,
  preloadFonts: preloadFonts,
  resetFontCache: resetFontCache,
};
