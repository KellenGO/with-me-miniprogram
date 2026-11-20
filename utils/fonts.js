/**
 * 信纸字体：从微信云存储按需加载（均采用免费可商用 SIL OFL 1.1 开源字体）。
 *
 * 字体文件不进小程序主包（严格控制主包 < 2MB），已预设云存储 fileID，运行时通过 wx.loadFontFace
 * 按需下载并缓存；也可在运行时调用 configureFontSources / setFontUrlOverride 覆盖来源。
 * 中英文混排设计：en-* 字体仅包含拉丁字符与西文标点（0 个 CJK 码位），中文字符按字逐一自然回退至
 * 风格匹配的 cssFallback 系统中文字体栈，避免缺字方块。未加载完成前自动退回系统字体栈，不报错。
 * 上传与配置步骤见 docs/字体上传指引.md。
 */

const DEFAULT_FONT_ID = 'default';

const FONT_LIST = [
  // 系统默认无衬线
  { id: 'default', name: '默认', family: '', script: 'both', sampleText: 'Aa 见字如晤', cssFallback: '-apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", sans-serif', fileID: '', url: '' },
  // 霞鹜文楷 LXGW WenKai Regular — lxgw/LxgwWenKai (SIL OFL 1.1)
  { id: 'handwrite', name: '钢笔手写', family: 'WithMeHandwrite', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"STKaiti", "Kaiti SC", "KaiTi", "PingFang SC", "Microsoft YaHei", serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/handwrite.woff2', url: '' },
  // 悠哉字体 Yozai Regular — lxgw/yozai-font (SIL OFL 1.1)
  { id: 'cute', name: '可爱手写', family: 'WithMeCute', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/cute.woff2', url: '' },
  // 思源宋体 Source Han Serif SC — adobe-fonts/source-han-serif (SIL OFL 1.1)
  { id: 'serif', name: '复古宋体', family: 'WithMeSerif', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", Georgia, "PingFang SC", "Microsoft YaHei", serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/serif.woff2', url: '' },
  // 马善政毛笔楷书 Ma Shan Zheng Regular — google/fonts ofl/mashanzheng (SIL OFL 1.1)
  { id: 'brush', name: '毛笔行楷', family: 'WithMeBrush', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"STKaiti", "Kaiti SC", "KaiTi", "PingFang SC", "Microsoft YaHei", serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/brush.woff2', url: '' },
  // 龙藏体 Long Cang Regular — google/fonts ofl/longcang (SIL OFL 1.1)
  { id: 'ballpoint', name: '清秀手札', family: 'WithMeBallpoint', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"STKaiti", "Kaiti SC", "KaiTi", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/ballpoint.woff2', url: '' },
  // 站酷小薇体 ZCOOL XiaoWei Regular — google/fonts ofl/zcoolxiaowei (SIL OFL 1.1)
  { id: 'xiaowei', name: '文艺小薇', family: 'WithMeXiaowei', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", Georgia, "PingFang SC", "Microsoft YaHei", serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/xiaowei.woff2', url: '' },
  // Caveat Regular (wght=400) — google/fonts ofl/caveat，仅含拉丁字集，中文自然回退楷体 (SIL OFL 1.1)
  { id: 'en-hand', name: '英文手写', family: 'WithMeEnHand', script: 'en', sampleText: 'Aa Letter', cssFallback: '"STKaiti", "Kaiti SC", "KaiTi", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/en-hand.woff2', url: '' },
  // Dancing Script Medium (wght=500) — google/fonts ofl/dancingscript，仅含拉丁字集，中文自然回退楷体/宋体 (SIL OFL 1.1)
  { id: 'en-script', name: '英文花体', family: 'WithMeEnScript', script: 'en', sampleText: 'Aa Letter', cssFallback: '"STKaiti", "Kaiti SC", "KaiTi", "Songti SC", "PingFang SC", "Microsoft YaHei", serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/en-script.woff2', url: '' },
  // Lora Regular (wght=400) — google/fonts ofl/lora，仅含拉丁字集，中文自然回退宋体 (SIL OFL 1.1)
  { id: 'en-serif', name: '英文衬线', family: 'WithMeEnSerif', script: 'en', sampleText: 'Aa Letter', cssFallback: 'Georgia, "Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "PingFang SC", "Microsoft YaHei", serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/en-serif.woff2', url: '' },
  // JetBrains Mono Regular (wght=400) — google/fonts ofl/jetbrainsmono，仅含拉丁字集，中文自然回退无衬线 (SIL OFL 1.1)
  { id: 'en-mono', name: '英文打字机', family: 'WithMeEnMono', script: 'en', sampleText: 'Aa Letter', cssFallback: '"Menlo", "Consolas", "Courier New", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", monospace, sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/en-mono.woff2', url: '' },
];

const hasOwn = Object.prototype.hasOwnProperty;

const FONT_MAP = {};
FONT_LIST.forEach(function (f) { FONT_MAP[f.id] = f; });

/** fontId -> 'loading' | 'loaded' | 'fallback' | 'failed' */
let _status = Object.create(null);
/** fontId -> Promise */
let _pending = Object.create(null);

function hasFontId(fontId) {
  return typeof fontId === 'string' && hasOwn.call(FONT_MAP, fontId);
}

function resolveFontId(fontId, templateId) {
  if (hasFontId(fontId)) return fontId;
  if (templateId) {
    try {
      const tpl = require('./stationery.js').getTemplate(templateId);
      if (tpl && hasFontId(tpl.defaultFont)) return tpl.defaultFont;
    } catch (e) { /* ignore */ }
  }
  return DEFAULT_FONT_ID;
}

function getFont(fontId) {
  return hasFontId(fontId) ? FONT_MAP[fontId] : FONT_MAP[DEFAULT_FONT_ID];
}

function getFontById(fontId) {
  return getFont(fontId);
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
  const sourceMap = map && typeof map === 'object' ? map : {};
  Object.keys(sourceMap).forEach(function (id) {
    if (!hasFontId(id) || !hasOwn.call(sourceMap, id)) return;
    const f = FONT_MAP[id];
    const src = sourceMap[id];
    if (!f || !src) return;
    if (typeof src.fileID === 'string') f.fileID = src.fileID;
    if (typeof src.url === 'string') f.url = src.url;
    delete _status[id];
    delete _pending[id];
  });
}

function setFontUrlOverride(fontId, url) {
  if (!hasFontId(fontId)) return;
  const f = FONT_MAP[fontId];
  if (!f) return;
  f.url = typeof url === 'string' ? url : '';
  delete _status[fontId];
  delete _pending[fontId];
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
  const pending = resolveUrl(font)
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
      if (_pending[font.id] === pending) {
        _status[font.id] = 'loaded';
        delete _pending[font.id];
      }
      return { ok: true, status: 'loaded' };
    })
    .catch(function (error) {
      console.warn('[fonts] 加载失败，使用系统字体', font.id, error);
      if (_pending[font.id] === pending) {
        _status[font.id] = 'failed';
        delete _pending[font.id];
      }
      return { ok: false, status: 'failed' };
    });
  _pending[font.id] = pending;
  return pending;
}

function preloadFonts(fontIds) {
  const seen = Object.create(null);
  const list = (Array.isArray(fontIds) ? fontIds : []).filter(function (id) {
    if (!id || seen[id]) return false;
    seen[id] = true;
    return true;
  });
  return Promise.all(list.map(ensureFontLoaded));
}

function resetFontCache() {
  _status = Object.create(null);
  _pending = Object.create(null);
}

module.exports = {
  DEFAULT_FONT_ID: DEFAULT_FONT_ID,
  FONT_LIST: FONT_LIST,
  FONT_MAP: FONT_MAP,
  resolveFontId: resolveFontId,
  getFont: getFont,
  getFontById: getFontById,
  getFontFamilyCss: getFontFamilyCss,
  getCanvasFontFamily: getCanvasFontFamily,
  getFontStatus: getFontStatus,
  configureFontSources: configureFontSources,
  setFontUrlOverride: setFontUrlOverride,
  ensureFontLoaded: ensureFontLoaded,
  preloadFonts: preloadFonts,
  resetFontCache: resetFontCache,
};
