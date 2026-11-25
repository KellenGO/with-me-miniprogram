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
  // 系统默认无衬线（保留 1 个系统字体）
  { id: 'default', name: '默认', family: '', script: 'both', sampleText: 'Aa 见字如晤', cssFallback: '-apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", sans-serif', fileID: '', url: '' },
  // 悠哉字体 Yozai Regular — lxgw/yozai-font (SIL OFL 1.1)
  { id: 'cute', name: '可爱手写', family: 'WithMeCute', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/cute.woff2', url: '' },
  // 霞鹜文楷 LXGW WenKai Regular — lxgw/LxgwWenKai (SIL OFL 1.1)
  { id: 'handwrite', name: '钢笔手写', family: 'WithMeHandwrite', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"STKaiti", "Kaiti SC", "KaiTi", "PingFang SC", "Microsoft YaHei", serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/handwrite.woff2', url: '' },
  // 小赖字体 Xiaolai Regular — lxgw/kose-font (SIL OFL 1.1)
  { id: 'xiaolai', name: '小赖少女', family: 'WithMeXiaolai', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/xiaolai.woff2', url: '' },
  // 站酷快乐体 ZCOOL KuaiLe Regular — google/fonts ofl/zcoolkuaile (SIL OFL 1.1)
  { id: 'kuaile', name: '糖果快乐', family: 'WithMeKuaile', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/kuaile.woff2', url: '' },
  // 霞鹜漫黑 LXGW Marker Gothic Regular — lxgw/LxgwMarkerGothic (SIL OFL 1.1)
  { id: 'marker', name: '软萌马克', family: 'WithMeMarker', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/marker.woff2', url: '' },
  // 龙藏体 Long Cang Regular — google/fonts ofl/longcang (SIL OFL 1.1)
  { id: 'ballpoint', name: '清秀手札', family: 'WithMeBallpoint', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"STKaiti", "Kaiti SC", "KaiTi", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/ballpoint.woff2', url: '' },
  // 思源宋体 Source Han Serif SC — adobe-fonts/source-han-serif (SIL OFL 1.1，保留 1 个正经宋体)
  { id: 'serif', name: '复古宋体', family: 'WithMeSerif', script: 'zh', sampleText: 'Aa 见字如晤', cssFallback: '"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", Georgia, "PingFang SC", "Microsoft YaHei", serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/serif.woff2', url: '' },
  // Patrick Hand Regular — google/fonts ofl/patrickhand，仅含拉丁字集，中文自然回退可爱/圆润字体 (SIL OFL 1.1)
  { id: 'en-cute', name: '奶萌圆笔', family: 'WithMeEnCute', script: 'en', sampleText: 'Aa Letter', cssFallback: '"WithMeCute", "WithMeXiaolai", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/en-cute.woff2', url: '' },
  // Indie Flower Regular — google/fonts ofl/indieflower，仅含拉丁字集，中文自然回退手写/楷体 (SIL OFL 1.1)
  { id: 'en-doodle', name: '童趣涂鸦', family: 'WithMeEnDoodle', script: 'en', sampleText: 'Aa Letter', cssFallback: '"WithMeXiaolai", "WithMeCute", "STKaiti", "Kaiti SC", "KaiTi", "PingFang SC", "Microsoft YaHei", sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/en-doodle.woff2', url: '' },
  // Fredoka Medium (wdth=100, wght=500) — google/fonts ofl/fredoka，仅含拉丁字集，中文自然回退萌圆体 (SIL OFL 1.1)
  { id: 'en-bubble', name: '棉花糖体', family: 'WithMeEnBubble', script: 'en', sampleText: 'Aa Letter', cssFallback: '"WithMeKuaile", "WithMeMarker", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/en-bubble.woff2', url: '' },
  // Pacifico Regular — google/fonts ofl/pacifico，仅含拉丁字集，中文自然回退可爱/手写体 (SIL OFL 1.1)
  { id: 'en-cream', name: '奶油手刷', family: 'WithMeEnCream', script: 'en', sampleText: 'Aa Letter', cssFallback: '"WithMeCute", "WithMeHandwrite", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/en-cream.woff2', url: '' },
  // Caveat Regular (wght=400) — google/fonts ofl/caveat，仅含拉丁字集，中文自然回退楷体 (SIL OFL 1.1)
  { id: 'en-hand', name: '随性手写', family: 'WithMeEnHand', script: 'en', sampleText: 'Aa Letter', cssFallback: '"STKaiti", "Kaiti SC", "KaiTi", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/en-hand.woff2', url: '' },
  // Dancing Script Medium (wght=500) — google/fonts ofl/dancingscript，仅含拉丁字集，中文自然回退楷体/宋体 (SIL OFL 1.1)
  { id: 'en-script', name: '浪漫花体', family: 'WithMeEnScript', script: 'en', sampleText: 'Aa Letter', cssFallback: '"STKaiti", "Kaiti SC", "KaiTi", "Songti SC", "PingFang SC", "Microsoft YaHei", serif', fileID: 'cloud://cloud1-d8gqi5is99e70295c.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/en-script.woff2', url: '' },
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

function resolveViaCloudFnBatch(fileIDs) {
  if (!Array.isArray(fileIDs) || fileIDs.length === 0) return Promise.resolve({});
  if (!wx.cloud || typeof wx.cloud.callFunction !== 'function') {
    return Promise.reject(new Error('字体链接获取失败'));
  }
  const map = Object.create(null);
  const chunks = [];
  for (let i = 0; i < fileIDs.length; i += 16) {
    chunks.push(fileIDs.slice(i, i + 16));
  }
  return Promise.all(chunks.map(function (chunk) {
    return wx.cloud.callFunction({
      name: 'coupleSync',
      data: { action: 'getFontUrls', fileList: chunk },
    }).then(function (res) {
      const list = (res && res.result && res.result.fileList) || [];
      list.forEach(function (item, idx) {
        const id = (item && item.fileID) || (list.length === chunk.length ? chunk[idx] : '');
        if (item && id && item.tempFileURL) {
          map[id] = item.tempFileURL;
        }
      });
    });
  })).then(function () {
    return map;
  });
}

function resolveViaCloudFn(fileID) {
  return resolveViaCloudFnBatch([fileID]).then(function (map) {
    const url = map[fileID] || '';
    if (!url) throw new Error('字体链接获取失败');
    return url;
  });
}

function resolveBatchUrls(fileIDs) {
  const unique = Array.from(new Set((fileIDs || []).filter(function (id) {
    return typeof id === 'string' && id.indexOf('cloud://') === 0;
  })));
  if (unique.length === 0 || !wx.cloud) return Promise.resolve(Object.create(null));

  const out = Object.create(null);
  const direct = typeof wx.cloud.getTempFileURL === 'function'
    ? Promise.resolve().then(function () {
        return wx.cloud.getTempFileURL({ fileList: unique });
      }).then(function (res) {
        const list = (res && res.fileList) || [];
        list.forEach(function (item, idx) {
          const id = (item && item.fileID) || (list.length === unique.length ? unique[idx] : '');
          if (item && id && item.tempFileURL) {
            out[id] = item.tempFileURL;
          }
        });
      }).catch(function () {})
    : Promise.resolve();

  return direct.then(function () {
    const missing = unique.filter(function (id) { return !out[id]; });
    if (missing.length === 0) return out;
    return resolveViaCloudFnBatch(missing).then(function (fallback) {
      Object.keys(fallback).forEach(function (k) { out[k] = fallback[k]; });
      return out;
    }).catch(function () {
      return out;
    });
  });
}

function resolveUrl(font) {
  if (font.url) return Promise.resolve(font.url);
  if (font.fileID.indexOf('cloud://') !== 0) return Promise.resolve(font.fileID);
  if (!wx.cloud) return Promise.reject(new Error('云开发不可用'));

  const direct = typeof wx.cloud.getTempFileURL === 'function'
    ? Promise.resolve().then(function () {
        return wx.cloud.getTempFileURL({ fileList: [font.fileID] });
      }).then(function (res) {
        const url = firstTempUrl(res);
        if (!url) throw new Error('字体链接获取失败');
        return url;
      })
    : Promise.reject(new Error('getTempFileURL 不可用'));

  return direct.catch(function () {
    return resolveViaCloudFn(font.fileID);
  });
}

function ensureFontLoadedWithUrl(fontId, resolvedUrl) {
  const font = getFont(fontId);
  if (!hasSource(font)) return Promise.resolve({ ok: true, status: 'fallback' });
  if (_status[font.id] === 'loaded') return Promise.resolve({ ok: true, status: 'loaded' });
  if (_pending[font.id]) return _pending[font.id];
  if (typeof wx === 'undefined' || typeof wx.loadFontFace !== 'function') {
    return Promise.resolve({ ok: false, status: 'fallback' });
  }

  _status[font.id] = 'loading';
  const urlPromise = resolvedUrl ? Promise.resolve(resolvedUrl) : resolveUrl(font);
  const pending = urlPromise
    .then(function (url) {
      if (typeof wx === 'undefined' || typeof wx.loadFontFace !== 'function') {
        throw new Error('loadFontFace 不可用');
      }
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

function ensureFontLoaded(fontId) {
  return ensureFontLoadedWithUrl(fontId, '');
}

function preloadFonts(fontIds) {
  const seen = Object.create(null);
  const list = (Array.isArray(fontIds) ? fontIds : []).filter(function (id) {
    if (!id || seen[id]) return false;
    seen[id] = true;
    return true;
  });
  const toResolve = [];
  list.forEach(function (id) {
    const f = getFont(id);
    if (!hasSource(f) || _status[f.id] === 'loaded' || _pending[f.id]) return;
    if (!f.url && f.fileID.indexOf('cloud://') === 0) {
      toResolve.push(f.fileID);
    }
  });
  if (toResolve.length <= 1) {
    return Promise.all(list.map(ensureFontLoaded));
  }
  return resolveBatchUrls(toResolve).then(function (urlMap) {
    return Promise.all(list.map(function (id) {
      const f = getFont(id);
      const url = f && f.fileID ? urlMap[f.fileID] || '' : '';
      return ensureFontLoadedWithUrl(id, url);
    }));
  });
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
