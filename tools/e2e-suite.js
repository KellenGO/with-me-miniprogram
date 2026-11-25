/**
 * Opaque-Box 4-Tier E2E Test Suite (132 tests: 55 Tier 1 + 55 Tier 2 + 16 Tier 3 + 6 Tier 4)
 *
 * Usage:
 *   node tools/e2e-suite.js
 *   node tools/e2e-suite.js --tier=1
 *   node tools/e2e-suite.js --tier 2 --json
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const assert = require('assert');
const Module = require('module');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FONTS_DIR = 'C:\\Users\\Kellen\\Downloads\\withme_fonts';
const PACKAGE_LIMIT_BYTES = 2097152; // 2048 KB (2 MB)

const EXPECTED_FONT_IDS = [
  'default',
  'cute', 'handwrite', 'xiaolai', 'kuaile', 'marker', 'ballpoint', 'serif',
  'en-cute', 'en-doodle', 'en-bubble', 'en-cream', 'en-hand', 'en-script',
];
const EXPECTED_CN_FONT_IDS = ['cute', 'handwrite', 'xiaolai', 'kuaile', 'marker', 'ballpoint', 'serif'];
const EXPECTED_EN_FONT_IDS = ['en-cute', 'en-doodle', 'en-bubble', 'en-cream', 'en-hand', 'en-script'];
const EXPECTED_CLOUD_FONT_IDS = EXPECTED_CN_FONT_IDS.concat(EXPECTED_EN_FONT_IDS);

const EXPECTED_TEMPLATE_IDS = [
  'envelope', 'calendar', 'lined', 'notebook', 'autumn', 'postcard',
  'grid', 'ticket', 'polaroid', 'botanical', 'night', 'scrapbook',
  'cloudnote', 'pinknote', 'clipnote', 'indexnote', 'tapenote', 'listnote',
  'pinkcollage', 'bluenote', 'lilacvellum', 'envpage', 'pocketlist', 'photojournal',
];

// ============================================================================
// 1. CLI & Test Registry
// ============================================================================

function parseArgs(argv) {
  let tier = null;
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') {
      json = true;
    } else if (a.startsWith('--tier=')) {
      tier = Number(a.slice(7));
    } else if (a === '--tier' && i + 1 < argv.length) {
      tier = Number(argv[i + 1]);
      i += 1;
    }
  }
  if (tier !== null && (!Number.isInteger(tier) || tier < 1 || tier > 4)) {
    throw new Error('Invalid --tier value: must be 1, 2, 3, or 4');
  }
  return { tier, json };
}

const TESTS = [];
function test(id, tier, feature, fn) {
  TESTS.push({ id, tier, feature, fn });
}

// ============================================================================
// 2. Module Cache, Runtime & wx / Page / Component / Canvas / SDK Harnesses
// ============================================================================

function clearProjectRequireCache() {
  Object.keys(require.cache).forEach(function (k) {
    if (
      k.startsWith(ROOT) &&
      k.indexOf(path.join(ROOT, 'tools', 'e2e-suite.js')) !== 0 &&
      k.indexOf(path.join(ROOT, 'tools', 'node_modules')) !== 0
    ) {
      delete require.cache[k];
    }
  });
}

function deepClone(obj) {
  if (obj === undefined) return undefined;
  return JSON.parse(JSON.stringify(obj));
}

function applySetData(data, patch, cb) {
  if (patch && typeof patch === 'object') {
    Object.keys(patch).forEach(function (k) {
      if (k.indexOf('.') >= 0 || k.indexOf('[') >= 0) {
        const parts = k.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
        let target = data;
        for (let i = 0; i < parts.length - 1; i += 1) {
          if (target[parts[i]] === undefined || target[parts[i]] === null) {
            target[parts[i]] = /^\d+$/.test(parts[i + 1]) ? [] : {};
          }
          target = target[parts[i]];
        }
        target[parts[parts.length - 1]] = patch[k];
      } else {
        data[k] = patch[k];
      }
    });
  }
  if (typeof cb === 'function') cb();
}

function resolvePropDefault(def) {
  if (def && typeof def === 'object' && 'value' in def) {
    return typeof def.value === 'object' && def.value !== null ? deepClone(def.value) : def.value;
  }
  if (def === String) return '';
  if (def === Number) return 0;
  if (def === Boolean) return false;
  if (def === Array) return [];
  if (def === Object) return null;
  return undefined;
}

function createWxMock(opts) {
  const o = opts || {};
  const storage = o.storage || {};
  const files = o.files || new Set();
  const state = {
    storage,
    files,
    toasts: [],
    modals: [],
    navigations: [],
    navBacks: 0,
    navBarColors: [],
    navBarTitles: [],
    loadFontFaceCalls: [],
    getTempFileURLCalls: [],
    callFunctionCalls: [],
    uploadFileCalls: [],
    downloadFileCalls: [],
    previewImageCalls: [],
    saveToAlbumCalls: [],
    loadingDepth: 0,
  };

  const wxMock = {
    _state: state,
    getStorageSync: function (k) {
      return Object.prototype.hasOwnProperty.call(storage, k) ? deepClone(storage[k]) : '';
    },
    setStorageSync: function (k, v) {
      storage[k] = deepClone(v);
    },
    removeStorageSync: function (k) {
      delete storage[k];
    },
    showToast: function (arg) {
      state.toasts.push(arg && arg.title ? String(arg.title) : '');
    },
    showLoading: function () {
      state.loadingDepth += 1;
    },
    hideLoading: function () {
      state.loadingDepth = Math.max(0, state.loadingDepth - 1);
    },
    showModal: function (arg) {
      state.modals.push(arg || {});
      if (arg && typeof arg.success === 'function') {
        arg.success({ confirm: o.modalConfirm !== false });
      }
    },
    navigateTo: function (arg) {
      state.navigations.push(arg && arg.url ? arg.url : '');
      if (arg && typeof arg.success === 'function') arg.success();
    },
    navigateBack: function () {
      state.navBacks += 1;
    },
    switchTab: function (arg) {
      state.navigations.push(arg && arg.url ? arg.url : '');
    },
    reLaunch: function (arg) {
      state.navigations.push(arg && arg.url ? arg.url : '');
    },
    stopPullDownRefresh: function () {},
    setNavigationBarColor: function (arg) {
      state.navBarColors.push(arg || {});
    },
    setNavigationBarTitle: function (arg) {
      state.navBarTitles.push(arg || {});
    },
    getWindowInfo: function () {
      return { pixelRatio: o.pixelRatio || 2, windowWidth: 375, windowHeight: 812 };
    },
    previewImage: function (arg) {
      state.previewImageCalls.push(arg || {});
    },
    chooseMedia: o.chooseMedia || function (arg) {
      const res = { tempFiles: [{ tempFilePath: 'wxfile://tmp_photo.jpg' }] };
      if (arg && typeof arg.success === 'function') arg.success(res);
      return Promise.resolve(res);
    },
    getFileSystemManager: function () {
      return {
        saveFile: function (arg) {
          const fp = (arg && (arg.tempFilePath || arg.filePath)) || 'wxfile://tmp';
          const saved = 'saved://' + fp.replace(/^wxfile:\/\//, '');
          files.add(saved);
          if (arg && typeof arg.success === 'function') arg.success({ savedFilePath: saved });
        },
        removeSavedFile: function (arg) {
          const fp = arg && arg.filePath;
          files.delete(fp);
          if (arg && typeof arg.success === 'function') arg.success({});
        },
      };
    },
    loadFontFace: function (arg) {
      state.loadFontFaceCalls.push(arg || {});
      if (typeof o.loadFontFaceImpl === 'function') {
        return o.loadFontFaceImpl(arg);
      }
      if (o.failFontLoad) {
        if (arg && typeof arg.fail === 'function') arg.fail({ errMsg: 'loadFontFace:fail' });
        return;
      }
      if (arg && typeof arg.success === 'function') arg.success({ status: 'loaded' });
    },
    canvasToTempFilePath: function (arg) {
      if (typeof o.canvasToTempFilePathImpl === 'function') {
        return o.canvasToTempFilePathImpl(arg);
      }
      if (o.failCanvasExport) {
        if (arg && typeof arg.fail === 'function') arg.fail({ errMsg: 'canvasToTempFilePath:fail mock' });
        return;
      }
      if (arg && typeof arg.success === 'function') arg.success({ tempFilePath: 'wxfile://poster_out.png' });
    },
    saveImageToPhotosAlbum: function (arg) {
      state.saveToAlbumCalls.push(arg || {});
      if (typeof o.saveImageToPhotosAlbumImpl === 'function') {
        return o.saveImageToPhotosAlbumImpl(arg);
      }
      if (arg && typeof arg.success === 'function') arg.success({});
    },
    cloud: o.cloud === null ? null : {
      init: function () {},
      getTempFileURL: function (arg) {
        state.getTempFileURLCalls.push(arg || {});
        if (typeof o.getTempFileURLImpl === 'function') {
          return o.getTempFileURLImpl(arg);
        }
        const list = (arg && arg.fileList) || [];
        return Promise.resolve({
          fileList: list.map(function (id) {
            return { fileID: id, tempFileURL: 'https://tcb.example.com/' + encodeURIComponent(id), status: 0 };
          }),
        });
      },
      callFunction: function (arg) {
        state.callFunctionCalls.push(arg || {});
        if (typeof o.callFunctionImpl === 'function') {
          return o.callFunctionImpl(arg);
        }
        return Promise.reject(new Error('cloud.callFunction not mocked'));
      },
      uploadFile: function (arg) {
        state.uploadFileCalls.push(arg || {});
        return Promise.resolve({ fileID: 'cloud://mock/' + (arg && arg.cloudPath ? arg.cloudPath : 'file.jpg') });
      },
      downloadFile: function (arg) {
        state.downloadFileCalls.push(arg || {});
        return Promise.resolve({ tempFilePath: 'wxfile://dl_' + encodeURIComponent((arg && arg.fileID) || '') });
      },
      deleteFile: function () {
        return Promise.resolve({ fileList: [] });
      },
    },
  };

  return wxMock;
}

function createCanvasMock(opts) {
  const o = opts || {};
  const failUrls = new Set(o.failUrls || []);
  const calls = [];
  const state = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
  };
  let lastMove = { x: 0, y: 0 };
  const lines = [];

  const ctx = {
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v) { state.lineWidth = v; },
    get font() { return state.font; },
    set font(v) { state.font = v; },
    get textAlign() { return state.textAlign; },
    set textAlign(v) { state.textAlign = v; },
    get textBaseline() { return state.textBaseline; },
    set textBaseline(v) { state.textBaseline = v; },
    get shadowColor() { return state.shadowColor; },
    set shadowColor(v) { state.shadowColor = v; },
    get shadowBlur() { return state.shadowBlur; },
    set shadowBlur(v) { state.shadowBlur = v; },
    get shadowOffsetY() { return state.shadowOffsetY; },
    set shadowOffsetY(v) { state.shadowOffsetY = v; },

    setTransform: function () { calls.push({ op: 'setTransform', args: Array.from(arguments) }); },
    save: function () { calls.push({ op: 'save' }); },
    restore: function () { calls.push({ op: 'restore' }); },
    beginPath: function () { calls.push({ op: 'beginPath' }); },
    closePath: function () { calls.push({ op: 'closePath' }); },
    moveTo: function (x, y) {
      lastMove = { x, y };
      calls.push({ op: 'moveTo', x, y });
    },
    lineTo: function (x, y) {
      lines.push({ x1: lastMove.x, y1: lastMove.y, x2: x, y2: y, strokeStyle: state.strokeStyle });
      lastMove = { x, y };
      calls.push({ op: 'lineTo', x, y });
    },
    arcTo: function () { calls.push({ op: 'arcTo', args: Array.from(arguments) }); },
    fillRect: function (x, y, w, h) {
      calls.push({ op: 'fillRect', x, y, w, h, fillStyle: state.fillStyle });
    },
    strokeRect: function (x, y, w, h) {
      calls.push({ op: 'strokeRect', x, y, w, h, strokeStyle: state.strokeStyle });
    },
    fill: function () {
      calls.push({ op: 'fill', fillStyle: state.fillStyle });
    },
    stroke: function () {
      calls.push({ op: 'stroke', strokeStyle: state.strokeStyle });
    },
    fillText: function (text, x, y) {
      calls.push({ op: 'fillText', text: String(text), x, y, fillStyle: state.fillStyle, font: state.font, textAlign: state.textAlign });
    },
    drawImage: function (img, x, y, w, h) {
      calls.push({ op: 'drawImage', src: img && img._src ? img._src : '', x, y, w, h });
    },
    measureText: function (s) {
      const str = String(s || '');
      let w = 0;
      for (let i = 0; i < str.length; i += 1) {
        w += str.charCodeAt(i) > 127 ? 15 : 8.5;
      }
      return { width: w };
    },
  };

  const canvas = {
    width: 0,
    height: 0,
    _calls: calls,
    _lines: lines,
    _ctx: ctx,
    getContext: function () { return ctx; },
    createImage: function () {
      const img = {
        width: 0,
        height: 0,
        _src: '',
        onload: null,
        onerror: null,
      };
      Object.defineProperty(img, 'src', {
        get: function () { return img._src; },
        set: function (val) {
          img._src = val;
          queueMicrotask(function () {
            if (o.failAllImages || failUrls.has(val)) {
              if (typeof img.onerror === 'function') img.onerror(new Error('Image load failed: ' + val));
            } else {
              img.width = o.imageWidth || 160;
              img.height = o.imageHeight || 120;
              if (typeof img.onload === 'function') img.onload();
            }
          });
        },
      });
      return img;
    },
  };
  return canvas;
}

function instantiatePageConfig(cfg, canvasMock) {
  const inst = Object.assign({}, cfg);
  inst.data = deepClone(cfg.data || {});
  inst.setData = function (patch, cb) {
    applySetData(inst.data, patch, cb);
  };
  if (canvasMock) {
    inst.createSelectorQuery = function () {
      return {
        select: function () {
          return {
            fields: function () {
              return {
                exec: function (cb) { cb([{ node: canvasMock }]); },
              };
            },
          };
        },
      };
    };
  }
  return inst;
}

function instantiateComponentConfig(cfg, initialProps) {
  const mergedData = {};
  const propKeys = [];
  const inst = { _emitted: [] };

  (cfg.behaviors || []).forEach(function (b) {
    if (b.properties) {
      Object.keys(b.properties).forEach(function (pk) {
        propKeys.push(pk);
        mergedData[pk] = resolvePropDefault(b.properties[pk]);
      });
    }
    if (b.data) Object.assign(mergedData, deepClone(b.data));
    if (b.methods) Object.assign(inst, b.methods);
  });

  if (cfg.properties) {
    Object.keys(cfg.properties).forEach(function (pk) {
      propKeys.push(pk);
      mergedData[pk] = resolvePropDefault(cfg.properties[pk]);
    });
  }
  if (cfg.data) Object.assign(mergedData, deepClone(cfg.data));
  if (cfg.methods) Object.assign(inst, cfg.methods);

  if (initialProps && typeof initialProps === 'object') {
    Object.keys(initialProps).forEach(function (pk) {
      mergedData[pk] = initialProps[pk];
    });
  }

  inst.data = mergedData;
  inst.properties = mergedData;
  inst.triggerEvent = function (name, detail, options) {
    inst._emitted.push({ name, detail: detail === undefined ? {} : detail, options: options || {} });
  };

  function runObservers(changedKeys) {
    if (!cfg.observers) return;
    Object.keys(cfg.observers).forEach(function (pattern) {
      const fn = cfg.observers[pattern];
      if (typeof fn !== 'function') return;
      const keys = pattern.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      const shouldRun = !changedKeys || keys.some(function (k) {
        return k === '**' || changedKeys.has(k);
      });
      if (shouldRun) {
        const args = keys.map(function (k) { return inst.data[k]; });
        fn.apply(inst, args);
      }
    });
  }

  inst.setData = function (patch, cb) {
    const changed = new Set(Object.keys(patch || {}));
    applySetData(inst.data, patch, cb);
    const propChanged = new Set();
    changed.forEach(function (k) {
      if (propKeys.indexOf(k) >= 0) propChanged.add(k);
    });
    if (propChanged.size > 0) runObservers(propChanged);
  };

  inst.setProps = function (propsPatch, cb) {
    const changed = new Set(Object.keys(propsPatch || {}));
    applySetData(inst.data, propsPatch, cb);
    if (changed.size > 0) runObservers(changed);
  };

  inst.attach = function () {
    runObservers(null);
    const attached = (cfg.lifetimes && cfg.lifetimes.attached) || cfg.attached;
    if (typeof attached === 'function') attached.call(inst);
  };

  runObservers(null);
  return inst;
}

async function withRuntime(wxMock, fn) {
  const prevWx = global.wx;
  const prevPage = global.Page;
  const prevComp = global.Component;
  const prevBeh = global.Behavior;
  const prevGetApp = global.getApp;

  let capturedPage = null;
  let capturedComp = null;

  clearProjectRequireCache();
  global.wx = wxMock;
  global.Behavior = function (c) { return c; };
  global.Page = function (c) { capturedPage = c; capturedComp = null; };
  global.Component = function (c) { capturedComp = c; capturedPage = null; };
  global.getApp = function () { return { globalData: { profile: null, cloudReady: false } }; };

  const helpers = {
    loadPage: function (relPath, canvasMock) {
      capturedPage = null;
      const full = path.join(ROOT, relPath);
      delete require.cache[full];
      require(full);
      assert(capturedPage, 'Expected Page() registration in ' + relPath);
      return instantiatePageConfig(capturedPage, canvasMock);
    },
    loadComponent: function (relPath, initialProps) {
      capturedComp = null;
      const full = path.join(ROOT, relPath);
      delete require.cache[full];
      require(full);
      assert(capturedComp, 'Expected Component() registration in ' + relPath);
      return instantiateComponentConfig(capturedComp, initialProps);
    },
    ev: function (dataset, detail) {
      return { currentTarget: { dataset: dataset || {} }, detail: detail || {} };
    },
  };

  try {
    return await fn(helpers);
  } finally {
    global.wx = prevWx;
    global.Page = prevPage;
    global.Component = prevComp;
    global.Behavior = prevBeh;
    global.getApp = prevGetApp;
    clearProjectRequireCache();
  }
}

async function withCoupleSync(opts, fn) {
  const o = opts || {};
  const origLoad = Module._load;
  const target = path.join(ROOT, 'cloudfunctions', 'coupleSync', 'index.js');
  delete require.cache[target];

  const calls = { getTempFileURL: [] };
  const sdkStub = {
    DYNAMIC_CURRENT_ENV: 'mock-env',
    init: function () {},
    getWXContext: function () {
      return { OPENID: 'openid' in o ? o.openid : 'mock-openid-1' };
    },
    database: function () {
      return {
        command: { or: function (x) { return x; }, eq: function (x) { return x; } },
        collection: function () {
          return { where: function () { return { limit: function () { return { get: async function () { return { data: [] }; } }; } }; } };
        },
      };
    },
    getTempFileURL: async function (arg) {
      calls.getTempFileURL.push(arg);
      if (typeof o.getTempFileURL === 'function') return o.getTempFileURL(arg);
      return {
        fileList: ((arg && arg.fileList) || []).map(function (id) {
          return {
            fileID: id,
            tempFileURL: 'https://636c-cloud1-d8gqi5is99e70295c-1534753538.tcb.qcloud.la/' + id.replace(/^cloud:\/\/[^/]+\//, ''),
            status: 0,
          };
        }),
      };
    },
  };

  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return sdkStub;
    return origLoad.apply(this, arguments);
  };

  try {
    const mod = require(target);
    return await fn(mod, calls);
  } finally {
    Module._load = origLoad;
    delete require.cache[target];
  }
}

function tick() {
  return new Promise(function (resolve) { setTimeout(resolve, 0); });
}

// ============================================================================
// 3. Pure Node.js WOFF2 + Brotli cmap Binary Parser
// ============================================================================

const WOFF2_KNOWN_TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post',
  'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT',
  'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea',
  'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH',
  'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar',
  'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar',
  'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop',
  'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill',
];

function readUIntBase128(buf, state) {
  let accum = 0;
  for (let i = 0; i < 5; i += 1) {
    if (state.pos >= buf.length) throw new Error('Unexpected EOF in UIntBase128');
    const b = buf[state.pos++];
    if (i === 0 && b === 0x80) throw new Error('Leading zero in UIntBase128');
    if ((accum & 0xFE000000) !== 0) throw new Error('UIntBase128 overflow');
    accum = (accum << 7) | (b & 0x7F);
    if ((b & 0x80) === 0) return accum >>> 0;
  }
  throw new Error('UIntBase128 exceeds 5 bytes');
}

const _woff2Cache = Object.create(null);

function parseWoff2(filePath) {
  if (_woff2Cache[filePath]) return _woff2Cache[filePath];
  const buf = fs.readFileSync(filePath);
  if (buf.length < 48) throw new Error('File too small for WOFF2 header: ' + filePath);
  const magic = buf.toString('ascii', 0, 4);
  if (magic !== 'wOF2') throw new Error('Invalid WOFF2 magic "' + magic + '" in ' + filePath);

  const numTables = buf.readUInt16BE(12);
  const totalCompressedSize = buf.readUInt32BE(20);
  const state = { pos: 48 };
  const tables = [];
  let streamOffset = 0;

  for (let i = 0; i < numTables; i += 1) {
    const flags = buf[state.pos++];
    const idx = flags & 0x3F;
    const xform = (flags >> 6) & 0x03;
    let tag;
    if (idx === 63) {
      tag = buf.toString('ascii', state.pos, state.pos + 4);
      state.pos += 4;
    } else {
      tag = WOFF2_KNOWN_TAGS[idx];
    }
    const origLength = readUIntBase128(buf, state);
    const isTransformed = (tag === 'glyf' || tag === 'loca') ? xform !== 3 : xform !== 0;
    const transformLength = isTransformed ? readUIntBase128(buf, state) : origLength;
    tables.push({ tag, origLength, transformLength, offset: streamOffset });
    streamOffset += transformLength;
  }

  const compressed = buf.subarray(state.pos, state.pos + totalCompressedSize);
  const sfntStream = zlib.brotliDecompressSync(compressed);
  const tableTags = tables.map(function (t) { return t.tag; });
  const cmapEntry = tables.find(function (t) { return t.tag === 'cmap'; });
  if (!cmapEntry) throw new Error('Missing cmap table in ' + filePath);

  const cmap = sfntStream.subarray(cmapEntry.offset, cmapEntry.offset + cmapEntry.transformLength);
  const numSubtables = cmap.readUInt16BE(2);
  const codepoints = new Set();

  for (let s = 0; s < numSubtables; s += 1) {
    const recOff = 4 + s * 8;
    const platformID = cmap.readUInt16BE(recOff);
    const encodingID = cmap.readUInt16BE(recOff + 2);
    const subOff = cmap.readUInt32BE(recOff + 4);
    if (subOff + 4 > cmap.length) continue;
    const isUnicode = platformID === 0 || (platformID === 3 && (encodingID === 1 || encodingID === 10));
    if (!isUnicode) continue;

    const fmt = cmap.readUInt16BE(subOff);
    if (fmt === 4) {
      const segCount = cmap.readUInt16BE(subOff + 6) / 2;
      const endBase = subOff + 14;
      const startBase = endBase + segCount * 2 + 2;
      const deltaBase = startBase + segCount * 2;
      const rangeBase = deltaBase + segCount * 2;
      for (let g = 0; g < segCount; g += 1) {
        const endCode = cmap.readUInt16BE(endBase + g * 2);
        const startCode = cmap.readUInt16BE(startBase + g * 2);
        const idDelta = cmap.readInt16BE(deltaBase + g * 2);
        const idRangeOffset = cmap.readUInt16BE(rangeBase + g * 2);
        if (startCode === 0xFFFF && endCode === 0xFFFF) continue;
        for (let cp = startCode; cp <= endCode; cp += 1) {
          let glyphId = 0;
          if (idRangeOffset === 0) {
            glyphId = (cp + idDelta) & 0xFFFF;
          } else {
            const addr = rangeBase + g * 2 + idRangeOffset + (cp - startCode) * 2;
            if (addr + 2 <= cmap.length) {
              const rawGlyph = cmap.readUInt16BE(addr);
              if (rawGlyph !== 0) glyphId = (rawGlyph + idDelta) & 0xFFFF;
            }
          }
          if (glyphId !== 0) codepoints.add(cp);
        }
      }
    } else if (fmt === 12) {
      const numGroups = cmap.readUInt32BE(subOff + 12);
      for (let g = 0; g < numGroups; g += 1) {
        const gOff = subOff + 16 + g * 12;
        const startCp = cmap.readUInt32BE(gOff);
        const endCp = cmap.readUInt32BE(gOff + 4);
        const startGlyph = cmap.readUInt32BE(gOff + 8);
        for (let cp = startCp; cp <= endCp; cp += 1) {
          if (startGlyph + (cp - startCp) > 0) codepoints.add(cp);
        }
      }
    } else if (fmt === 6) {
      const firstCode = cmap.readUInt16BE(subOff + 6);
      const entryCount = cmap.readUInt16BE(subOff + 8);
      for (let idx = 0; idx < entryCount; idx += 1) {
        if (cmap.readUInt16BE(subOff + 10 + idx * 2) !== 0) codepoints.add(firstCode + idx);
      }
    }
  }

  let asciiCount = 0;
  for (let cp = 0x20; cp <= 0x7E; cp += 1) {
    if (codepoints.has(cp)) asciiCount += 1;
  }
  let cjkCount = 0;
  let highCjkCount = 0;
  codepoints.forEach(function (cp) {
    if (cp >= 0x4E00 && cp <= 0x9FFF) cjkCount += 1;
    if (cp >= 0x2E80) highCjkCount += 1;
  });

  const info = {
    filePath,
    size: buf.length,
    magic,
    tableTags,
    hasFvar: tableTags.indexOf('fvar') !== -1,
    codepoints,
    totalCodepoints: codepoints.size,
    asciiCount,
    cjkCount,
    highCjkCount,
  };
  _woff2Cache[filePath] = info;
  return info;
}

// ============================================================================
// 4. WXML AST Parser & State-Evaluated Virtual DOM Evaluator
// ============================================================================

const WXML_VOID_TAGS = {
  image: true, input: true, switch: true, icon: true, progress: true,
  checkbox: true, radio: true, slider: true, video: true, camera: true,
};

function findWxmlTagEnd(src, start) {
  let quote = null;
  for (let i = start + 1; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '>') {
      return i;
    }
  }
  return -1;
}

function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseWxmlAttrs(raw) {
  const attrs = {};
  const re = /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    const name = m[1];
    const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : true));
    attrs[name] = typeof val === 'string' ? decodeXmlEntities(val) : val;
  }
  return attrs;
}

function parseWxml(src) {
  const clean = String(src || '').replace(/<!--[\s\S]*?-->/g, '');
  const root = { type: 'element', tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  let i = 0;

  while (i < clean.length) {
    const lt = clean.indexOf('<', i);
    if (lt < 0) {
      const tail = clean.slice(i);
      if (tail) stack[stack.length - 1].children.push({ type: 'text', text: decodeXmlEntities(tail) });
      break;
    }
    if (lt > i) {
      const txt = clean.slice(i, lt);
      if (txt) stack[stack.length - 1].children.push({ type: 'text', text: decodeXmlEntities(txt) });
    }
    const gt = findWxmlTagEnd(clean, lt);
    if (gt < 0) break;
    const raw = clean.slice(lt + 1, gt);
    i = gt + 1;

    if (raw[0] === '/') {
      const closeName = raw.slice(1).trim();
      for (let k = stack.length - 1; k > 0; k -= 1) {
        if (stack[k].tag === closeName) {
          stack.length = k;
          break;
        }
      }
      continue;
    }

    const selfClose = raw.trimEnd().endsWith('/');
    const body = selfClose ? raw.trimEnd().slice(0, -1) : raw;
    const m = /^([\w-]+)/.exec(body.trim());
    if (!m) continue;
    const tag = m[1];
    const el = {
      type: 'element',
      tag,
      attrs: parseWxmlAttrs(body.trim().slice(m[0].length)),
      children: [],
    };
    stack[stack.length - 1].children.push(el);
    if (!selfClose && !WXML_VOID_TAGS[tag]) stack.push(el);
  }
  return root;
}

function walkAst(node, fn) {
  if (!node) return;
  fn(node);
  if (node.children) {
    for (let i = 0; i < node.children.length; i += 1) {
      walkAst(node.children[i], fn);
    }
  }
}

function evalJsExpr(expr, scope) {
  try {
    const target = scope && typeof scope === 'object' ? scope : {};
    const sandbox = new Proxy(target, {
      has: function (obj, prop) {
        if (prop === Symbol.unscopables) return false;
        return (prop in obj) || typeof globalThis[prop] === 'undefined';
      },
      get: function (obj, prop) {
        if (prop === Symbol.unscopables) return undefined;
        if (prop in obj) return obj[prop];
        return globalThis[prop];
      },
    });
    const fn = new Function('scope', 'with (scope) { return (' + expr + '); }');
    return fn(sandbox);
  } catch (e) {
    return undefined;
  }
}

function evalTemplateDataAttr(raw, scope) {
  if (typeof raw !== 'string') return scope;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{{') || !trimmed.endsWith('}}')) return scope;
  const inner = trimmed.slice(2, -2).trim();
  if (!inner) return {};
  const val = evalJsExpr('{' + inner + '}', scope);
  return val && typeof val === 'object' ? val : {};
}

function evalMustacheValue(raw, scope) {
  if (raw === true) return true;
  if (typeof raw !== 'string') return raw;
  const exact = /^\{\{([\s\S]+?)\}\}$/.exec(raw.trim());
  if (exact && raw.indexOf('{{') === raw.lastIndexOf('{{')) {
    return evalJsExpr(exact[1], scope);
  }
  return raw.replace(/\{\{([\s\S]+?)\}\}/g, function (_, expr) {
    const v = evalJsExpr(expr, scope);
    return v === undefined || v === null ? '' : String(v);
  });
}

function evalMustacheString(raw, scope) {
  if (raw === true) return '';
  if (typeof raw !== 'string') return String(raw || '');
  return raw.replace(/\{\{([\s\S]+?)\}\}/g, function (_, expr) {
    const v = evalJsExpr(expr, scope);
    return v === undefined || v === null ? '' : String(v);
  });
}

function collectWxmlTemplates(ast, map) {
  walkAst(ast, function (n) {
    if (n.type === 'element' && n.tag === 'template' && n.attrs.name) {
      map[n.attrs.name] = n;
    }
  });
}

function renderWxmlAst(ast, initialScope) {
  const templates = Object.create(null);
  collectWxmlTemplates(ast, templates);

  function renderChildren(nodes, scope) {
    const out = [];
    let branchConsumed = false;
    let inIfChain = false;

    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (node.type === 'text') {
        if (!inIfChain || /\S/.test(node.text)) {
          if (/\S/.test(node.text)) {
            inIfChain = false;
            branchConsumed = false;
          }
          const txt = evalMustacheString(node.text, scope);
          if (/\S/.test(txt)) out.push({ type: 'text', text: txt });
        }
        continue;
      }

      if (node.tag === 'template' && node.attrs.name) {
        continue;
      }

      const attrs = node.attrs || {};
      let shouldRender = true;

      if (Object.prototype.hasOwnProperty.call(attrs, 'wx:if')) {
        inIfChain = true;
        const ok = Boolean(evalMustacheValue(attrs['wx:if'], scope));
        branchConsumed = ok;
        shouldRender = ok;
      } else if (Object.prototype.hasOwnProperty.call(attrs, 'wx:elif')) {
        const ok = inIfChain && !branchConsumed && Boolean(evalMustacheValue(attrs['wx:elif'], scope));
        if (ok) branchConsumed = true;
        shouldRender = ok;
      } else if (Object.prototype.hasOwnProperty.call(attrs, 'wx:else')) {
        shouldRender = inIfChain && !branchConsumed;
        inIfChain = false;
        branchConsumed = false;
      } else {
        inIfChain = false;
        branchConsumed = false;
      }

      if (!shouldRender) continue;

      if (Object.prototype.hasOwnProperty.call(attrs, 'wx:for')) {
        const listVal = evalMustacheValue(attrs['wx:for'], scope);
        const arr = Array.isArray(listVal)
          ? listVal
          : typeof listVal === 'number'
            ? Array.from({ length: listVal }, function (_, idx) { return idx; })
            : [];
        const itemVar = typeof attrs['wx:for-item'] === 'string' ? attrs['wx:for-item'] : 'item';
        const indexVar = typeof attrs['wx:for-index'] === 'string' ? attrs['wx:for-index'] : 'index';
        for (let idx = 0; idx < arr.length; idx += 1) {
          const itemScope = Object.create(scope);
          itemScope[itemVar] = arr[idx];
          itemScope[indexVar] = idx;
          renderSingleElement(node, itemScope, out);
        }
      } else {
        renderSingleElement(node, scope, out);
      }
    }
    return out;
  }

  function renderSingleElement(node, scope, out) {
    if (node.tag === 'template' && node.attrs.is) {
      const tplName = evalMustacheString(node.attrs.is, scope);
      const tplAst = templates[tplName];
      if (tplAst) {
        const tplScope = Object.assign({}, evalTemplateDataAttr(node.attrs.data, scope));
        const expanded = renderChildren(tplAst.children, tplScope);
        expanded.forEach(function (c) { out.push(c); });
      }
      return;
    }

    if (node.tag === 'block' || node.tag === 'root-portal') {
      const expanded = renderChildren(node.children, scope);
      expanded.forEach(function (c) { out.push(c); });
      return;
    }

    const evalAttrs = {};
    Object.keys(node.attrs).forEach(function (k) {
      if (k.startsWith('wx:')) return;
      const v = node.attrs[k];
      evalAttrs[k] = v === true ? true : evalMustacheString(v, scope);
    });

    const el = {
      type: 'element',
      tag: node.tag,
      attrs: evalAttrs,
      children: renderChildren(node.children, scope),
    };
    out.push(el);
  }

  return {
    type: 'element',
    tag: '#root',
    attrs: {},
    children: renderChildren(ast.children, initialScope || {}),
  };
}

function getClasses(node) {
  if (!node || !node.attrs || typeof node.attrs.class !== 'string') return [];
  return node.attrs.class.trim().split(/\s+/).filter(Boolean);
}

function hasClass(node, cls) {
  return getClasses(node).indexOf(cls) !== -1;
}

function queryElements(root, predicate) {
  const out = [];
  walkAst(root, function (n) {
    if (n.type === 'element' && n.tag !== '#root' && predicate(n)) out.push(n);
  });
  return out;
}

function queryByClass(root, cls) {
  return queryElements(root, function (n) { return hasClass(n, cls); });
}

function getTextContent(node) {
  const parts = [];
  walkAst(node, function (n) {
    if (n.type === 'text' && n.text) parts.push(n.text.trim());
  });
  return parts.join(' ').trim();
}

// ============================================================================
// 5. WXSS Parser & WCAG Color Contrast Calculator
// ============================================================================

function parseWxss(src) {
  const clean = String(src || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const keyframes = [];

  function parseBlock(text, pos, media) {
    let i = pos;
    while (i < text.length) {
      while (i < text.length && /\s/.test(text[i])) i += 1;
      if (i >= text.length) break;
      if (text[i] === '}') return i + 1;

      const brace = text.indexOf('{', i);
      const semi = text.indexOf(';', i);
      if (semi !== -1 && (brace === -1 || semi < brace)) {
        i = semi + 1;
        continue;
      }
      if (brace < 0) break;

      const header = text.slice(i, brace).trim();
      if (header.startsWith('@keyframes') || header.startsWith('@-webkit-keyframes')) {
        const end = findMatchingBrace(text, brace);
        keyframes.push({ name: header.replace(/^@(?:-\w+-)?keyframes\s+/, '').trim(), body: text.slice(brace + 1, end) });
        i = end + 1;
      } else if (header.startsWith('@media')) {
        const end = parseBlock(text, brace + 1, header);
        i = end;
      } else if (header.startsWith('@')) {
        const end = findMatchingBrace(text, brace);
        i = end + 1;
      } else {
        const end = findMatchingBrace(text, brace);
        const body = text.slice(brace + 1, end);
        const decls = parseDecls(body);
        const selectors = header.split(',').map(function (s) { return s.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
        rules.push({ selector: header.replace(/\s+/g, ' ').trim(), selectors, decls, media: media || null });
        i = end + 1;
      }
    }
    return i;
  }

  function findMatchingBrace(text, openIdx) {
    let depth = 0;
    for (let i = openIdx; i < text.length; i += 1) {
      if (text[i] === '{') depth += 1;
      else if (text[i] === '}') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return text.length - 1;
  }

  function parseDecls(body) {
    const map = {};
    body.split(';').forEach(function (stmt) {
      const colon = stmt.indexOf(':');
      if (colon < 0) return;
      const prop = stmt.slice(0, colon).trim().toLowerCase();
      const val = stmt.slice(colon + 1).trim();
      if (prop) map[prop] = val;
    });
    return map;
  }

  parseBlock(clean, 0, null);
  return { rules, keyframes, raw: clean };
}

function parseColor(str) {
  if (!str || typeof str !== 'string') return null;
  const s = str.trim().toLowerCase();
  if (s === 'white') return { r: 255, g: 255, b: 255, a: 1 };
  if (s === 'black') return { r: 0, g: 0, b: 0, a: 1 };
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) {
    return {
      r: parseInt(m[1][0] + m[1][0], 16),
      g: parseInt(m[1][1] + m[1][1], 16),
      b: parseInt(m[1][2] + m[1][2], 16),
      a: 1,
    };
  }
  m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) {
    return {
      r: parseInt(m[1].slice(0, 2), 16),
      g: parseInt(m[1].slice(2, 4), 16),
      b: parseInt(m[1].slice(4, 6), 16),
      a: 1,
    };
  }
  m = /^#([0-9a-f]{8})$/i.exec(s);
  if (m) {
    return {
      r: parseInt(m[1].slice(0, 2), 16),
      g: parseInt(m[1].slice(2, 4), 16),
      b: parseInt(m[1].slice(4, 6), 16),
      a: parseInt(m[1].slice(6, 8), 16) / 255,
    };
  }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
  if (m) {
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] !== undefined ? Number(m[4]) : 1,
    };
  }
  return null;
}

function compositeOver(fg, bg) {
  const a = fg.a !== undefined ? fg.a : 1;
  if (a >= 1) return fg;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function relativeLuminance(rgb) {
  const c = [rgb.r, rgb.g, rgb.b].map(function (v) {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrastRatio(fgStr, bgStr) {
  const bg = parseColor(bgStr);
  const rawFg = parseColor(fgStr);
  if (!bg || !rawFg) return 0;
  const fg = compositeOver(rawFg, bg);
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

// ============================================================================
// 6. Package Size Calculator (project.config.json ignore rules)
// ============================================================================

function calculatePackageSize(rootDir) {
  const cfgPath = path.join(rootDir, 'project.config.json');
  const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {};
  const pkgRoot = path.resolve(rootDir, cfg.miniprogramRoot || '.');
  const cfRoot = cfg.cloudfunctionRoot ? path.resolve(rootDir, cfg.cloudfunctionRoot) : null;
  const ignores = (cfg.packOptions && Array.isArray(cfg.packOptions.ignore)) ? cfg.packOptions.ignore : [];

  const ignoredFolders = new Set();
  const ignoredFiles = new Set();
  const ignoredGlobs = [];

  ignores.forEach(function (item) {
    if (!item || !item.value) return;
    const norm = String(item.value).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (item.type === 'folder') ignoredFolders.add(path.resolve(pkgRoot, norm));
    else if (item.type === 'file') ignoredFiles.add(path.resolve(pkgRoot, norm));
    else if (item.type === 'glob') ignoredGlobs.push(norm);
  });

  if (cfRoot) ignoredFolders.add(cfRoot);

  const appPath = path.join(pkgRoot, 'app.json');
  const appCfg = fs.existsSync(appPath) ? JSON.parse(fs.readFileSync(appPath, 'utf8')) : {};
  const subRoots = (appCfg.subpackages || [])
    .map(function (s) { return String((s && s.root) || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''); })
    .filter(Boolean);

  const files = [];
  const subpackages = Object.create(null);
  subRoots.forEach(function (r) { subpackages[r] = 0; });
  let totalBytes = 0;
  let allPackagesBytes = 0;
  let configBytes = 0;

  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (let i = 0; i < entries.length; i += 1) {
      const ent = entries[i];
      const full = path.join(dir, ent.name);
      const rel = path.relative(pkgRoot, full).replace(/\\/g, '/');

      if (ent.name.startsWith('.')) continue; // .git, .agents, .gitignore
      if (ent.isDirectory()) {
        if (ignoredFolders.has(full)) continue;
        walk(full);
      } else if (ent.isFile()) {
        if (ignoredFiles.has(full)) continue;
        if (/^project(?:\.private)?\.config\.json$/i.test(rel)) {
          configBytes += fs.statSync(full).size;
          continue;
        }
        const matchedGlob = ignoredGlobs.some(function (g) {
          const rx = new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
          return rx.test(rel);
        });
        if (matchedGlob) continue;
        const size = fs.statSync(full).size;
        allPackagesBytes += size;
        const sub = subRoots.find(function (r) { return rel === r || rel.startsWith(r + '/'); });
        if (sub) {
          subpackages[sub] += size;
        } else {
          totalBytes += size;
        }
        files.push({ rel, full, size, package: sub || 'main' });
      }
    }
  }

  walk(pkgRoot);
  return {
    pkgRoot,
    fileCount: files.length,
    totalBytes,
    totalKB: Number((totalBytes / 1024).toFixed(2)),
    includingConfigBytes: totalBytes + configBytes,
    subpackages,
    allPackagesBytes,
    limitBytes: PACKAGE_LIMIT_BYTES,
    files,
  };
}

function readAllWxmlFiles() {
  const out = [];
  ['pages', 'components'].forEach(function (base) {
    const dir = path.join(ROOT, base);
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir).forEach(function (sub) {
      const p = path.join(dir, sub);
      if (!fs.statSync(p).isDirectory()) return;
      fs.readdirSync(p).forEach(function (f) {
        if (f.endsWith('.wxml')) {
          const full = path.join(p, f);
          out.push({ rel: path.relative(ROOT, full).replace(/\\/g, '/'), full, src: fs.readFileSync(full, 'utf8') });
        }
      });
    });
  });
  return out;
}

function hasPngMagic(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const b = Buffer.alloc(8);
    fs.readSync(fd, b, 0, 8, 0);
    return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47 &&
      b[4] === 0x0D && b[5] === 0x0A && b[6] === 0x1A && b[7] === 0x0A;
  } finally {
    fs.closeSync(fd);
  }
}

function snapshotFontList(fontsMod) {
  return fontsMod.FONT_LIST.map(function (f) {
    return { id: f.id, fileID: f.fileID, url: f.url };
  });
}

function restoreFontList(fontsMod, snap) {
  fontsMod.resetFontCache();
  snap.forEach(function (s) {
    const f = fontsMod.FONT_MAP[s.id];
    if (f) {
      f.fileID = s.fileID;
      f.url = s.url;
    }
  });
}

// ============================================================================
// 7. Tier 1: Feature Coverage (Happy Path, 5 per F1-F11 = 55 tests)
// ============================================================================

// --- F1: Expanded CN & EN SIL OFL fonts ---
test('T1-F1-01', 1, 'F1', function () {
  const fonts = require('../utils/fonts.js');
  assert.strictEqual(fonts.FONT_LIST.length, 14, 'FONT_LIST must have 14 slots');
  assert.deepStrictEqual(fonts.FONT_LIST.map(function (f) { return f.id; }), EXPECTED_FONT_IDS);
  const families = fonts.FONT_LIST.filter(function (f) { return f.id !== 'default'; }).map(function (f) { return f.family; });
  assert.strictEqual(new Set(families).size, 13, 'All 13 cloud fonts must have unique non-empty family names');
  families.forEach(function (fam) { assert(fam && typeof fam === 'string'); });
});

test('T1-F1-02', 1, 'F1', function () {
  const fonts = require('../utils/fonts.js');
  fonts.FONT_LIST.forEach(function (f) {
    if (f.id === 'default') {
      assert.strictEqual(f.script, 'both');
      assert.strictEqual(f.sampleText, 'Aa 见字如晤');
    } else if (EXPECTED_CN_FONT_IDS.indexOf(f.id) >= 0) {
      assert.strictEqual(f.script, 'zh', f.id + ' script must be zh');
      assert.strictEqual(f.sampleText, 'Aa 见字如晤', f.id + ' sampleText mismatch');
    } else {
      assert.strictEqual(f.script, 'en', f.id + ' script must be en');
      assert.strictEqual(f.sampleText, 'Aa Letter', f.id + ' sampleText mismatch');
    }
  });
});

test('T1-F1-03', 1, 'F1', function () {
  const fonts = require('../utils/fonts.js');
  EXPECTED_CLOUD_FONT_IDS.forEach(function (id) {
    const f = fonts.getFont(id);
    const re = new RegExp('^cloud://cloud1-d8gqi5is99e70295c\\.636c-cloud1-d8gqi5is99e70295c-1534753538/fonts/' + id.replace(/[-]/g, '\\-') + '\\.woff2$');
    assert(re.test(f.fileID), 'Unexpected fileID for ' + id + ': ' + f.fileID);
  });
});

test('T1-F1-04', 1, 'F1', function () {
  const src = fs.readFileSync(path.join(ROOT, 'utils', 'fonts.js'), 'utf8');
  const lines = src.split(/\r?\n/);
  EXPECTED_CLOUD_FONT_IDS.forEach(function (id) {
    const idx = lines.findIndex(function (l) { return l.indexOf("id: '" + id + "'") >= 0; });
    assert(idx > 0, 'Cannot find font entry for ' + id);
    const windowText = lines.slice(Math.max(0, idx - 2), idx + 1).join('\n');
    assert(/SIL OFL 1\.1/i.test(windowText), 'Missing SIL OFL 1.1 license annotation for ' + id);
  });
});

test('T1-F1-05', 1, 'F1', function () {
  const fonts = require('../utils/fonts.js');
  EXPECTED_FONT_IDS.forEach(function (id) {
    const a = fonts.getFont(id);
    const b = fonts.getFontById(id);
    assert(a && b, 'Missing descriptor for ' + id);
    assert.strictEqual(a, b, 'getFont and getFontById diverged for ' + id);
    assert.strictEqual(a.id, id);
    assert(a.name && typeof a.name === 'string');
  });
});

// --- F2: Mixed CJK/Latin fallback stacks ---
test('T1-F2-01', 1, 'F2', function () {
  const fonts = require('../utils/fonts.js');
  ['en-hand', 'en-script', 'en-doodle'].forEach(function (id) {
    const css = fonts.getFont(id).cssFallback;
    assert(css.indexOf('STKaiti') >= 0 && css.indexOf('KaiTi') >= 0, id + ' must include Kaiti fallback');
  });
  EXPECTED_EN_FONT_IDS.forEach(function (id) {
    const css = fonts.getFont(id).cssFallback;
    assert(css.indexOf('PingFang SC') >= 0 && css.indexOf('Microsoft YaHei') >= 0, id + ' missing PingFang SC / Microsoft YaHei');
  });
});

test('T1-F2-02', 1, 'F2', function () {
  const fonts = require('../utils/fonts.js');
  EXPECTED_CN_FONT_IDS.forEach(function (id) {
    const css = fonts.getFont(id).cssFallback;
    assert(css.indexOf('PingFang SC') >= 0 && css.indexOf('Microsoft YaHei') >= 0, id + ' missing system CJK fallback');
    assert(/(?:serif|sans-serif)\s*$/.test(css), id + ' must end with generic family');
  });
});

test('T1-F2-03', 1, 'F2', function () {
  const fonts = require('../utils/fonts.js');
  fonts.resetFontCache();
  EXPECTED_FONT_IDS.forEach(function (id) {
    const f = fonts.getFont(id);
    assert.strictEqual(fonts.getFontFamilyCss(id), f.cssFallback, 'Idle font ' + id + ' must use cssFallback');
    assert.strictEqual(fonts.getCanvasFontFamily(id), f.cssFallback, 'Idle canvas font ' + id + ' must use cssFallback');
    if (f.family) {
      assert.strictEqual(fonts.getFontFamilyCss(id).indexOf('"' + f.family + '"'), -1);
    }
  });
});

test('T1-F2-04', 1, 'F2', async function () {
  const wxMock = createWxMock();
  await withRuntime(wxMock, async function () {
    const fonts = require('../utils/fonts.js');
    const snap = snapshotFontList(fonts);
    try {
      assert.strictEqual(fonts.getFontStatus('en-hand'), 'idle');
      const res = await fonts.ensureFontLoaded('en-hand');
      assert.deepStrictEqual(res, { ok: true, status: 'loaded' });
      assert.strictEqual(fonts.getFontStatus('en-hand'), 'loaded');
      const css = fonts.getFontFamilyCss('en-hand');
      assert(css.startsWith('"WithMeEnHand", '), 'Loaded CSS must prepend WithMeEnHand: ' + css);
    } finally {
      restoreFontList(fonts, snap);
    }
  });
});

test('T1-F2-05', 1, 'F2', async function () {
  const wxMock = createWxMock();
  await withRuntime(wxMock, async function () {
    const fonts = require('../utils/fonts.js');
    const snap = snapshotFontList(fonts);
    try {
      const res = await fonts.preloadFonts(['xiaolai', 'en-bubble', 'xiaolai']);
      assert.strictEqual(res.length, 2, 'Duplicate fontId must be deduplicated');
      assert.strictEqual(wxMock._state.loadFontFaceCalls.length, 2, 'wx.loadFontFace must be called exactly twice');
      assert.strictEqual(fonts.getFontStatus('xiaolai'), 'loaded');
      assert.strictEqual(fonts.getFontStatus('en-bubble'), 'loaded');
    } finally {
      restoreFontList(fonts, snap);
    }
  });
});

// --- F3: Local .woff2 download, subsetting & binary verification ---
test('T1-F3-01', 1, 'F3', function () {
  assert(fs.existsSync(FONTS_DIR), 'Missing fonts dir: ' + FONTS_DIR);
  EXPECTED_CLOUD_FONT_IDS.forEach(function (id) {
    const fp = path.join(FONTS_DIR, id + '.woff2');
    assert(fs.existsSync(fp), 'Missing local woff2 file: ' + fp);
    const stat = fs.statSync(fp);
    assert(stat.size > 10240, fp + ' must be > 10 KB, got ' + stat.size);
  });
});

test('T1-F3-02', 1, 'F3', function () {
  EXPECTED_CLOUD_FONT_IDS.forEach(function (id) {
    const fp = path.join(FONTS_DIR, id + '.woff2');
    const info = parseWoff2(fp);
    assert.strictEqual(info.magic, 'wOF2');
  });
});

test('T1-F3-03', 1, 'F3', function () {
  EXPECTED_EN_FONT_IDS.forEach(function (id) {
    const info = parseWoff2(path.join(FONTS_DIR, id + '.woff2'));
    assert(info.asciiCount >= 95, id + '.woff2 expected >=95 printable ASCII, got ' + info.asciiCount);
  });
});

test('T1-F3-04', 1, 'F3', function () {
  EXPECTED_CN_FONT_IDS.forEach(function (id) {
    const info = parseWoff2(path.join(FONTS_DIR, id + '.woff2'));
    assert(info.cjkCount >= 6500, id + '.woff2 expected >=6500 CJK codepoints, got ' + info.cjkCount);
    assert(info.asciiCount >= 95, id + '.woff2 expected >=95 printable ASCII, got ' + info.asciiCount);
  });
});

test('T1-F3-05', 1, 'F3', function () {
  const pkg = calculatePackageSize(ROOT);
  const bad = pkg.files.filter(function (f) {
    return /\.(?:ttf|otf|woff2?|ttc)$/i.test(f.rel);
  });
  assert.strictEqual(bad.length, 0, 'Packaged repo tree must contain 0 font binaries, found: ' + bad.map(function (x) { return x.rel; }).join(', '));
});

// --- F4: Cloud function coupleSync & docs/字体上传指引.md ---
test('T1-F4-01', 1, 'F4', async function () {
  const fonts = require('../utils/fonts.js');
  const allFileIds = EXPECTED_CLOUD_FONT_IDS.map(function (id) { return fonts.getFont(id).fileID; });
  await withCoupleSync({}, async function (mod) {
    const res = await mod.main({ action: 'getFontUrls', fileList: allFileIds });
    assert.strictEqual(res.ok, true, 'coupleSync getFontUrls must return ok:true');
    assert(Array.isArray(res.fileList) && res.fileList.length > 0, 'fileList must be non-empty');
    res.fileList.forEach(function (entry) {
      assert(/^https:\/\//.test(entry.tempFileURL), 'Expected temp HTTPS URL, got ' + entry.tempFileURL);
    });
  });
});

test('T1-F4-02', 1, 'F4', async function () {
  const fonts = require('../utils/fonts.js');
  const enHandId = fonts.getFont('en-hand').fileID;
  await withCoupleSync({}, async function (mod, calls) {
    const res = await mod.main({ action: 'getFontUrls', fileList: [enHandId] });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(calls.getTempFileURL.length, 1);
    assert.deepStrictEqual(calls.getTempFileURL[0].fileList, [enHandId]);
    assert.strictEqual(res.fileList.length, 1);
    assert.strictEqual(res.fileList[0].fileID, enHandId);
  });
});

test('T1-F4-03', 1, 'F4', function () {
  const fonts = require('../utils/fonts.js');
  const guide = fs.readFileSync(path.join(ROOT, 'docs', '字体上传指引.md'), 'utf8');
  EXPECTED_FONT_IDS.forEach(function (id) {
    assert(guide.indexOf('`' + id + '`') >= 0 || guide.indexOf(id) >= 0, 'Guide missing slot id: ' + id);
  });
  EXPECTED_CLOUD_FONT_IDS.forEach(function (id) {
    assert(guide.indexOf(id + '.woff2') >= 0, 'Guide missing filename: ' + id + '.woff2');
    assert(guide.indexOf(fonts.getFont(id).fileID) >= 0, 'Guide missing preset fileID for ' + id);
  });
});

test('T1-F4-04', 1, 'F4', function () {
  const guide = fs.readFileSync(path.join(ROOT, 'docs', '字体上传指引.md'), 'utf8');
  assert(guide.indexOf('cloud1-d8gqi5is99e70295c') >= 0, 'Guide missing cloud env ID');
  assert(guide.indexOf('fonts/') >= 0, 'Guide missing fonts/ folder upload step');
  assert(guide.indexOf('coupleSync') >= 0, 'Guide missing coupleSync deploy condition');
  assert(guide.indexOf('https://636c-cloud1-d8gqi5is99e70295c-1534753538.tcb.qcloud.la') >= 0, 'Guide missing downloadFile domain');
});

test('T1-F4-05', 1, 'F4', function () {
  const guide = fs.readFileSync(path.join(ROOT, 'docs', '字体上传指引.md'), 'utf8');
  assert(/0.*CJK|0\s*个.*CJK|0\s*个\s*`?>=\s*0x2E80`?/i.test(guide), 'Guide must document 0 CJK codepoints in en-* woff2');
  assert(guide.indexOf('cssFallback') >= 0 && /逐字|逐一/.test(guide), 'Guide must explain per-glyph fallback to cssFallback');
});

// --- F5: 12 Stationery templates & compressed PNG stickers ---
test('T1-F5-01', 1, 'F5', function () {
  const stationery = require('../utils/stationery.js');
  assert.strictEqual(stationery.TEMPLATES.length, 24, 'TEMPLATES must contain 24 templates');
  const ids = stationery.TEMPLATES.map(function (t) { return t.id; });
  assert.deepStrictEqual(ids, EXPECTED_TEMPLATE_IDS);
  assert.strictEqual(new Set(ids).size, 24);
});

test('T1-F5-02', 1, 'F5', function () {
  const stationery = require('../utils/stationery.js');
  const requiredStr = ['id', 'name', 'defaultFont', 'deskBg', 'navBg', 'navText', 'paperBg', 'inkColor', 'accentColor', 'mutedColor', 'ruled', 'thumbType'];
  const colorFields = ['deskBg', 'navBg', 'navText', 'paperBg', 'inkColor', 'accentColor', 'mutedColor'];
  stationery.TEMPLATES.forEach(function (t) {
    requiredStr.forEach(function (k) {
      assert(typeof t[k] === 'string' && t[k].length > 0, t.id + '.' + k + ' must be non-empty string');
    });
    colorFields.forEach(function (c) {
      assert(/^#[0-9a-fA-F]{6}$/.test(t[c]), t.id + '.' + c + ' must be hex color, got ' + t[c]);
    });
    assert(['none', 'dotted', 'solid', 'grid'].indexOf(t.ruled) >= 0, t.id + ' invalid ruled: ' + t.ruled);
    assert(typeof t.linePitchPx === 'number' && t.linePitchPx > 0, t.id + ' linePitchPx must be positive number');
    assert(typeof t.isDarkPaper === 'boolean', t.id + ' isDarkPaper must be boolean');
  });
});

test('T1-F5-03', 1, 'F5', function () {
  const stationery = require('../utils/stationery.js');
  const d = stationery.formatLetterDate('2026-05-20', '2025-05-20');
  assert.strictEqual(d.daysTogether, 366);
  assert.strictEqual(d.ticketNo, 'NO.0366');
  assert.strictEqual(d.seasonEn, 'SPRING');
  assert(Array.isArray(d.ticketDays) && d.ticketDays.length === 5);
  assert.strictEqual(d.ticketDays[2].active, true);
  assert.strictEqual(d.ticketDays.filter(function (x) { return x.active; }).length, 1);
});

test('T1-F5-04', 1, 'F5', function () {
  const stationery = require('../utils/stationery.js');
  const fonts = require('../utils/fonts.js');
  fonts.resetFontCache();
  const vm = stationery.buildLetterViewModel(
    { templateId: 'night', align: 'center', date: '2026-05-20' },
    { startDate: '2026-05-01' },
    fonts.getFontFamilyCss
  );
  assert.strictEqual(vm.templateId, 'night');
  assert.strictEqual(vm.fontId, 'serif');
  assert.strictEqual(vm.align, 'center');
  assert.strictEqual(vm.paperBg, '#1E2640');
  assert.strictEqual(vm.letterDate.daysTogether, 20);
  assert(vm.fontCss.length > 0);
});

test('T1-F5-05', 1, 'F5', function () {
  const dir = path.join(ROOT, 'images', 'stationery');
  const files = fs.readdirSync(dir).filter(function (f) { return !f.startsWith('.'); });
  assert(files.length >= 25, 'Expected >=25 PNG stickers in images/stationery, got ' + files.length);
  let total = 0;
  files.forEach(function (f) {
    assert(f.endsWith('.png'), 'Unexpected non-PNG in images/stationery: ' + f);
    const full = path.join(dir, f);
    assert(hasPngMagic(full), 'Invalid PNG magic header: ' + f);
    total += fs.statSync(full).size;
  });
  assert(total <= 150 * 1024, 'images/stationery total must be <= 150 KB, got ' + total + ' B');
});

// --- F6: letter-card explicit 12-template rendering ---
test('T1-F6-01', 1, 'F6', function () {
  const wxml = fs.readFileSync(path.join(ROOT, 'components', 'letter-card', 'letter-card.wxml'), 'utf8');
  const ast = parseWxml(wxml);
  const presets = queryElements(ast, (node) => node.tag === 'template' && node.attrs.name === 'lc-preset');
  assert.strictEqual(presets.length, 1, 'Expected shared preset paper template');
  const branches = presets[0].children.filter(function (c) {
    return c.type === 'element' && (c.attrs['wx:if'] || c.attrs['wx:elif'] || c.attrs['wx:else']);
  });
  const conds = branches.map(function (b) { return b.attrs['wx:if'] || b.attrs['wx:elif'] || ''; });
  const stationery = require('../utils/stationery.js');
  EXPECTED_TEMPLATE_IDS.forEach(function (id) {
    if (stationery.getTemplate(id).slice) {
      assert(conds.some(function (c) { return c.replace(/\s/g, '') === '{{tpl.slice}}'; }), 'letter-card.wxml missing shared slice branch');
      return;
    }
    const matched = conds.some(function (c) { return c.indexOf("'" + id + "'") >= 0 || c.indexOf('"' + id + '"') >= 0; });
    assert(matched, 'letter-card.wxml missing explicit wx:if/wx:elif branch for template ' + id);
  });
  const elseBranch = branches.find(function (b) { return Boolean(b.attrs['wx:else']); });
  if (elseBranch) {
    assert(!hasClass(elseBranch, 'pc'), 'postcard must NOT rely on implicit wx:else');
  }
});

test('T1-F6-02', 1, 'F6', async function () {
  const stationery = require('../utils/stationery.js');
  const wxmlAst = parseWxml(fs.readFileSync(path.join(ROOT, 'components', 'letter-card', 'letter-card.wxml'), 'utf8'));
  const wxMock = createWxMock();
  await withRuntime(wxMock, async function (h) {
    const comp = h.loadComponent('components/letter-card/letter-card.js', {
      title: '标题',
      text: '正文测试',
      date: '2026-05-20',
      startDate: '2025-05-20',
      whoName: '测试',
      moodText: '开心',
    });
    const journal = require('../utils/journal-diy.js').toView();
    const modes = [['compact', null], ['full', null], ['full', journal]];
    EXPECTED_TEMPLATE_IDS.forEach(function (id) {
      const tpl = stationery.getTemplate(id);
      modes.forEach(function ([mode, layout]) {
        comp.setProps({ templateId: id, mode, journal: layout });
        const dom = renderWxmlAst(wxmlAst, comp.data);
        assert.strictEqual(queryByClass(dom, 'lc--' + id).length, 1, id + '/' + mode + ' missing .lc--' + id);
        assert.strictEqual(queryByClass(dom, 'lc--' + mode).length, 1, id + '/' + mode + ' missing .lc--' + mode);
        const bodies = queryByClass(dom, 'lc-body--' + tpl.ruled);
        assert.strictEqual(bodies.length, 1, id + '/' + mode + ' expected single .lc-body--' + tpl.ruled);
        assert.strictEqual(queryByClass(dom, 'diy-board__preset-card').length, layout ? 1 : 0);
      });
    });
  });
});

test('T1-F6-03', 1, 'F6', function () {
  const parsed = parseWxss(fs.readFileSync(path.join(ROOT, 'components', 'letter-card', 'letter-card.wxss'), 'utf8'));
  const allSelectors = new Set();
  parsed.rules.forEach(function (r) {
    r.selectors.forEach(function (s) { allSelectors.add(s); });
  });
  EXPECTED_TEMPLATE_IDS.forEach(function (id) {
    assert(allSelectors.has('.lc--' + id), 'letter-card.wxss missing .lc--' + id);
  });
  const gridRules = parsed.rules.filter(function (r) { return r.selectors.indexOf('.lc-body--grid') >= 0; });
  assert(gridRules.length > 0, 'letter-card.wxss missing .lc-body--grid');
  const bgImg = gridRules[0].decls['background-image'] || '';
  assert(bgImg.indexOf('to bottom') >= 0 && bgImg.indexOf('to right') >= 0, '.lc-body--grid must draw 2-axis grid lines');
});

test('T1-F6-04', 1, 'F6', async function () {
  const wxMock = createWxMock();
  await withRuntime(wxMock, async function (h) {
    const comp = h.loadComponent('components/letter-card/letter-card.js', {
      mode: 'full',
      journalEditable: true,
      photoUrl: 'wxfile://pic.jpg',
    });
    comp.onJournalTextTap();
    comp.onPhotoTap();
    comp.setProps({ journalEditable: false });
    comp.onJournalTextTap();

    assert.deepStrictEqual(comp._emitted, [
      { name: 'journalwrite', detail: {}, options: {} },
      { name: 'previewphoto', detail: { url: 'wxfile://pic.jpg' }, options: {} },
    ]);
  });
});

test('T1-F6-05', 1, 'F6', async function () {
  const wxmlAst = parseWxml(fs.readFileSync(path.join(ROOT, 'components', 'letter-card', 'letter-card.wxml'), 'utf8'));
  const wxMock = createWxMock();
  await withRuntime(wxMock, async function (h) {
    ['full', 'compact'].forEach(function (mode) {
      const comp = h.loadComponent('components/letter-card/letter-card.js', {
        mode,
        templateId: 'lined',
        photoUrl: 'wxfile://photo.jpg',
      });
      const dom = renderWxmlAst(wxmlAst, comp.data);
      const photos = queryByClass(dom, 'lc-photo');
      assert.strictEqual(photos.length, 1);
      assert(typeof photos[0].attrs['aria-label'] === 'string' && photos[0].attrs['aria-label'].trim().length > 0, mode + ' .lc-photo missing aria-label');
    });
  });
});

// --- F7: poster-canvas.js 12-template height & draw ---
test('T1-F7-01', 1, 'F7', function () {
  const src = fs.readFileSync(path.join(ROOT, 'utils', 'poster-canvas.js'), 'utf8');
  const matches = src.match(/\/images\/stationery\/[\w.-]+\.png/g) || [];
  assert(matches.length >= 25, 'Expected >=25 stationery PNG references in poster-canvas.js');
  Array.from(new Set(matches)).forEach(function (rel) {
    const full = path.join(ROOT, rel.replace(/^\//, ''));
    assert(fs.existsSync(full), 'Missing poster asset on disk: ' + rel);
  });
});

test('T1-F7-02', 1, 'F7', function () {
  const poster = require('../utils/poster-canvas.js');
  EXPECTED_TEMPLATE_IDS.forEach(function (tid) {
    const shortH = poster.measurePosterHeight({ templateId: tid, text: '你好' });
    const longH = poster.measurePosterHeight({
      templateId: tid,
      title: '标题',
      text: Array.from({ length: 16 }, function (_, i) { return '第' + (i + 1) + '段 Mixed EN/中文内容'; }).join('\n'),
      photoUrl: 'wxfile://pic.jpg',
    });
    assert(Number.isInteger(shortH) && shortH >= poster.MIN_HEIGHT, tid + ' short height invalid: ' + shortH);
    assert(Number.isInteger(longH) && longH > shortH, tid + ' long+photo height must exceed short height');
  });
});

test('T1-F7-03', 1, 'F7', async function () {
  const poster = require('../utils/poster-canvas.js');
  const fonts = require('../utils/fonts.js');
  fonts.resetFontCache();
  for (let i = 0; i < EXPECTED_TEMPLATE_IDS.length; i += 1) {
    const tid = EXPECTED_TEMPLATE_IDS[i];
    const canvas = createCanvasMock();
    const res = await poster.renderLetterToCanvas(canvas, {
      templateId: tid,
      title: 'Test Title',
      text: 'Hello 世界 2026',
      date: '2026-05-20',
      startDate: '2025-05-20',
      whoName: '小羽',
      moodText: '开心',
      pixelRatio: 2,
    });
    assert.strictEqual(canvas.width, 375 * 2, tid + ' canvas.width mismatch');
    assert.strictEqual(res.width, 375);
    assert(res.height >= poster.MIN_HEIGHT);
    assert(canvas._calls.some(function (c) { return c.op === 'fillRect'; }), tid + ' missing fillRect');
    assert(canvas._calls.some(function (c) { return c.op === 'fillText'; }), tid + ' missing fillText');
    if (tid !== 'calendar') {
      assert(canvas._calls.some(function (c) { return c.op === 'drawImage'; }), tid + ' expected drawImage for assets');
    }
  }
});

test('T1-F7-04', 1, 'F7', async function () {
  const poster = require('../utils/poster-canvas.js');
  const canvas = createCanvasMock();
  await poster.renderLetterToCanvas(canvas, {
    templateId: 'grid',
    text: '方格测试',
    date: '2026-05-20',
  });
  const horiz = canvas._lines.filter(function (l) { return Math.abs(l.y1 - l.y2) < 0.01 && Math.abs(l.x2 - l.x1) > 100; });
  const vert = canvas._lines.filter(function (l) { return Math.abs(l.x1 - l.x2) < 0.01 && Math.abs(l.y2 - l.y1) > 100; });
  assert(horiz.length >= 5, 'grid must draw horizontal lines, got ' + horiz.length);
  assert(vert.length >= 5, 'grid must draw vertical lines, got ' + vert.length);
});

test('T1-F7-05', 1, 'F7', async function () {
  const poster = require('../utils/poster-canvas.js');
  const pcCanvas = createCanvasMock();
  await poster.renderLetterToCanvas(pcCanvas, {
    templateId: 'postcard',
    text: 'Postcard body',
    date: '2026-05-20',
  });
  assert(
    pcCanvas._calls.some(function (c) { return c.op === 'drawImage' && c.src === '/images/stationery/post-stamp-left.png'; }),
    'postcard must draw post-stamp-left.png'
  );

  const nightCanvas = createCanvasMock();
  await poster.renderLetterToCanvas(nightCanvas, {
    templateId: 'night',
    text: 'Night sky letter',
    date: '2026-05-20',
  });
  assert(
    nightCanvas._calls.some(function (c) { return c.op === 'fill' && String(c.fillStyle).toUpperCase() === '#1E2640'; }),
    'night must paint #1E2640 paperBg'
  );
  assert(
    nightCanvas._calls.some(function (c) { return c.op === 'fillText' && c.text === 'Night sky letter' && String(c.fillStyle).toUpperCase() === '#EEF2FA'; }),
    'night must render body text in light #EEF2FA inkColor'
  );
});

// --- F8: Graphical Template & Font drawers (pages/letter) ---
test('T1-F8-01', 1, 'F8', function () {
  const stationery = require('../utils/stationery.js');
  const ast = parseWxml(fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'letter.wxml'), 'utf8'));
  const dom = renderWxmlAst(ast, {
    loading: false,
    notFound: false,
    mode: 'edit',
    activePanel: 'template',
    templates: [stationery.getTemplate('custom'), ...stationery.TEMPLATES],
    templateId: 'grid',
    fontList: require('../utils/fonts.js').FONT_LIST,
    fontId: 'cute',
    fontStatusMap: {},
    moods: stationery.MOODS,
    formText: '',
  });
  const strips = queryByClass(dom, 'tpl-strip');
  assert.strictEqual(strips.length, 1);
  assert.strictEqual(strips[0].tag, 'scroll-view');
  const thumbs = queryByClass(strips[0], 'tpl-thumb');
  assert.strictEqual(thumbs.length, 25, 'Expected the blank paper and 24 preset .tpl-thumb items');
  const activeThumbs = thumbs.filter(function (t) { return hasClass(t, 'is-on'); });
  assert.strictEqual(activeThumbs.length, 1, 'Expected 1 active .tpl-thumb.is-on');
  const hasCheckBadge = queryElements(activeThumbs[0], function (el) {
    const cls = (el.attrs.class || '');
    const src = (el.attrs.src || '');
    return /check|badge/.test(cls) || /check-/.test(src);
  }).length > 0;
  assert(hasCheckBadge, 'Active .tpl-thumb must render a graphical check badge');
});

test('T1-F8-02', 1, 'F8', function () {
  const stationery = require('../utils/stationery.js');
  const ast = parseWxml(fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'letter.wxml'), 'utf8'));
  const dom = renderWxmlAst(ast, {
    loading: false,
    notFound: false,
    mode: 'edit',
    activePanel: 'template',
    templates: stationery.TEMPLATES,
    templateId: 'night',
    fontList: require('../utils/fonts.js').FONT_LIST,
    fontId: 'serif',
    fontStatusMap: {},
    moods: stationery.MOODS,
    formText: '',
  });
  const thumbs = queryByClass(dom, 'tpl-thumb');
  assert.strictEqual(thumbs.length, 24);
  const signatures = new Set();
  thumbs.forEach(function (thumb, idx) {
    const tpl = stationery.TEMPLATES[idx];
    const hasTypedCue = queryElements(thumb, function (el) {
      const cls = el.attrs.class || '';
      const style = el.attrs.style || '';
      return cls.indexOf(tpl.thumbType) >= 0 || style.indexOf(tpl.paperBg) >= 0;
    }).length > 0;
    assert(hasTypedCue, 'Thumbnail for ' + tpl.id + ' must reflect thumbType/paperBg');
    const typeClasses = queryElements(thumb, function (el) {
      return (el.attrs.class || '').indexOf(tpl.thumbType) >= 0;
    });
    assert(typeClasses.length > 0, 'Thumbnail for ' + tpl.id + ' must carry structured silhouette class for thumbType "' + tpl.thumbType + '"');
    signatures.add(tpl.thumbType);
  });
  assert.strictEqual(signatures.size, 24);
});

test('T1-F8-03', 1, 'F8', function () {
  const fonts = require('../utils/fonts.js');
  const stationery = require('../utils/stationery.js');
  const ast = parseWxml(fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'letter.wxml'), 'utf8'));
  const dom = renderWxmlAst(ast, {
    loading: false,
    notFound: false,
    mode: 'edit',
    activePanel: 'font',
    templates: stationery.TEMPLATES,
    templateId: 'lined',
    fontList: fonts.FONT_LIST,
    fontId: 'en-hand',
    fontStatusMap: { 'en-hand': 'loaded' },
    moods: stationery.MOODS,
    formText: '',
  });
  const grids = queryByClass(dom, 'font-grid');
  assert.strictEqual(grids.length, 1);
  const scrollWrap = queryElements(dom, function (el) {
    return el.tag === 'scroll-view' && queryByClass(el, 'font-grid').length > 0;
  });
  assert(scrollWrap.length > 0, '.font-grid must be wrapped inside a <scroll-view>');
  const chips = queryByClass(grids[0], 'font-chip');
  assert.strictEqual(chips.length, 14, 'Expected 14 .font-chip items');
  chips.forEach(function (chip, idx) {
    const f = fonts.FONT_LIST[idx];
    const txt = getTextContent(chip);
    assert(txt.indexOf('Aa') >= 0, 'Font chip ' + f.id + ' missing live Aa specimen');
    const hasFontStyle = queryElements(chip, function (el) {
      return (el.attrs.style || '').indexOf('font-family') >= 0;
    }).length > 0;
    assert(hasFontStyle, 'Font chip ' + f.id + ' specimen missing inline font-family style');
    const hasScriptCue = txt.indexOf('中') >= 0 || txt.indexOf('EN') >= 0 || txt.indexOf('双') >= 0 ||
      queryElements(chip, function (el) { return /script|lang|badge|cue/.test(el.attrs.class || ''); }).length > 0;
    assert(hasScriptCue, 'Font chip ' + f.id + ' missing script cue');
  });
});

test('T1-F8-04', 1, 'F8', function () {
  const fonts = require('../utils/fonts.js');
  const stationery = require('../utils/stationery.js');
  const ast = parseWxml(fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'letter.wxml'), 'utf8'));
  const dom = renderWxmlAst(ast, {
    loading: false,
    notFound: false,
    mode: 'edit',
    activePanel: 'font',
    templates: stationery.TEMPLATES,
    templateId: 'lined',
    fontList: fonts.FONT_LIST,
    fontId: 'xiaolai',
    fontLoading: true,
    fontStatusMap: {
      default: 'fallback',
      handwrite: 'idle',
      cute: 'loaded',
      xiaolai: 'loading',
      'en-hand': 'failed',
    },
    moods: stationery.MOODS,
    formText: '',
  });
  const chips = queryByClass(dom, 'font-chip');
  const byId = {};
  chips.forEach(function (c) { byId[c.attrs['data-id']] = c; });
  const loadedSig = JSON.stringify(byId.cute);
  const loadingSig = JSON.stringify(byId.xiaolai);
  const failedSig = JSON.stringify(byId['en-hand']);
  const idleSig = JSON.stringify(byId.handwrite);
  assert.notStrictEqual(failedSig, idleSig, 'failed status must be visually distinct from idle');
  assert.notStrictEqual(failedSig, loadedSig, 'failed status must be visually distinct from loaded');
  assert.notStrictEqual(loadingSig, loadedSig, 'loading status must be visually distinct from loaded');
});

test('T1-F8-05', 1, 'F8', async function () {
  const stationery = require('../utils/stationery.js');
  const wxMock = createWxMock();
  await withRuntime(wxMock, async function (h) {
    const page = h.loadPage('pages/letter/letter.js');
    await page.initPage({ mode: 'compose' });
    assert.strictEqual(page.data.fontManual, false);
    const { deskBg, isDarkDesk } = page.data;
    for (let i = 0; i < stationery.TEMPLATES.length; i += 1) {
      const tpl = stationery.TEMPLATES[i];
      page.pickTemplate(h.ev({ id: tpl.id }));
      assert.strictEqual(page.data.templateId, tpl.id);
      assert.strictEqual(page.data.deskBg, deskBg);
      assert.strictEqual(page.data.isDarkDesk, isDarkDesk);
      assert.strictEqual(page.data.fontId, tpl.defaultFont, 'pickTemplate(' + tpl.id + ') should auto-switch fontId');
    }
  });
});

test('T1-F8-06', 1, 'F8', async function () {
  const canvas = createCanvasMock();
  const moves = [];
  const angles = [];
  Object.assign(canvas._ctx, {
    clip: function () {},
    translate: (x, y) => moves.push([x, y]),
    rotate: (angle) => angles.push(angle),
  });
  await withRuntime(createWxMock(), async function (h) {
    const store = require('../utils/store.js');
    const journalDiy = require('../utils/journal-diy.js');
    const page = h.loadPage('pages/letter/letter.js', canvas);
    await page.initPage({ mode: 'compose' });
    assert.strictEqual(page.data.journalStep, 'text');
    assert.strictEqual(page.data.activePanel, '');
    page.pickTemplate(h.ev({ id: 'custom' }));
    await page.submit();
    assert.deepStrictEqual(await store.fetchAll('timeline'), []);
    assert.strictEqual(page.data.journalStep, 'layout');
    page.openJournalWriting();
    assert.strictEqual(page.data.journalStep, 'text');
    assert.strictEqual(page.data.writingFocus, true);
    page.onTitleInput(h.ev({}, { value: '手账标题' }));
    page.onTextInput(h.ev({}, { value: '新正文\n'.repeat(20).trim() }));
    page.changeJournalStep(h.ev({ step: 'layout' }));
    assert.strictEqual(page.data.journalStep, 'layout');
    assert.strictEqual(page.data.writingFocus, false);
    page.togglePanel(h.ev({ panel: 'paper' }));
    assert.strictEqual(page.data.activePanel, 'paper');
    assert.strictEqual(page.data.paperTab, 'template');
    page.pickTemplate(h.ev({ id: 'custom' }));
    assert.strictEqual(page.data.templateId, 'custom');
    page.pickJournalPaper(h.ev({ id: 'sage' }));
    page.togglePanel(h.ev({ panel: 'sticker' }));
    assert.strictEqual(page.data.activePanel, 'sticker');
    page.pickSticker(h.ev({ id: 'flower-kitten' }));
    page.pickSticker(h.ev({ id: 'flower-kitten' }));
    const [first, second] = page.data.journal.layers;
    assert.notStrictEqual(first.key, second.key);
    assert.strictEqual(page.data.activePanel, '');
    page.changeJournalSticker(h.ev({ action: 'remove' }));
    assert.strictEqual(page.data.journal.layers.length, 1);
    page.stepJournalHistory(h.ev({ direction: 'undo' }));
    assert.strictEqual(page.data.journal.layers.length, 2);
    assert.strictEqual(page.data.journalCanRedo, true);
    page.stepJournalHistory(h.ev({ direction: 'redo' }));
    assert.strictEqual(page.data.journal.layers.length, 1);
    assert.strictEqual(page.data.journalCanUndo, true);
    assert.strictEqual(page.data.journalCanRedo, false);

    const card = h.loadComponent('components/letter-card/letter-card.js', { templateId: 'custom', journalEditable: true, journal: page.data.journal });
    let measureBoard;
    card.createSelectorQuery = () => ({
      select: () => ({ boundingClientRect: (cb) => ({ exec: () => { measureBoard = cb; } }) }),
    });
    const touch = (x, y) => ({ ...h.ev({ key: first.key }), touches: [{ clientX: x, clientY: y }] });
    const rect = { width: 320, height: 580 };
    card.startJournalDrag(touch(100, 100));
    measureBoard(rect);
    card.moveJournalDrag(touch(164, 350));
    card.cancelJournalDrag();
    assert.ok(!card._emitted.some((event) => event.name === 'journalmove'));
    card.startJournalDrag(touch(100, 100));
    card.finishJournalDrag({ changedTouches: touch(164, 350).touches });
    assert.ok(!card._emitted.some((event) => event.name === 'journalmove'));
    measureBoard(rect);
    page.selectJournalSticker(card._emitted.find((event) => event.name === 'journalselect'));
    page.moveJournalSticker(card._emitted.find((event) => event.name === 'journalmove'));
    page.changeJournalSticker(h.ev({ action: 'grow' }));
    page.changeJournalSticker(h.ev({ action: 'rotate' }));
    page.pickTemplate(h.ev({ id: 'lined' }));
    page.pickTemplate(h.ev({ id: 'custom' }));
    page.selectComponent = () => ({
      measureJournalBoard: (cb) => cb({ top: -400, bottom: 700, width: 320 }),
    });
    page.createSelectorQuery = () => ({
      select: () => ({ boundingClientRect: (cb) => ({ exec: () => cb({ top: 100, bottom: 420 }) }) }),
    });
    page.pickSticker(h.ev({ id: 'tiny-stars' }));
    page.togglePreview();
    assert.strictEqual(page.data.journalStep, 'layout');
    page.togglePreview();
    page.changeJournalStep(h.ev({ step: 'text' }));
    assert.strictEqual(page.data.formTitle, '手账标题');
    assert.ok(page.data.formText.startsWith('新正文'));
    page.onTextInput(h.ev({}, { value: '缩短后的正文' }));
    page.changeJournalStep(h.ev({ step: 'layout' }));
    page.stepJournalHistory(h.ev({ direction: 'undo' }));
    assert.ok(page.data.formText.startsWith('新正文'));
    page.stepJournalHistory(h.ev({ direction: 'redo' }));
    assert.ok(page.data.journal.boardHeight > 116);
    await page.submit();

    const [saved] = await store.fetchAll('timeline');
    assert.strictEqual(saved.stickerId, 'flower-kitten');
    assert.strictEqual(saved.journal.paperId, 'sage');
    assert.strictEqual(saved.journal.version, 2);
    assert.strictEqual(saved.journal.textOffset, 0);
    assert.deepStrictEqual(saved.journal.layers[0], { key: first.key, stickerId: 'flower-kitten', x: 70, y: 116.125, size: 30, rotation: 15 });
    assert.strictEqual(saved.journal.layers[1].y, 206.25, '长页滚动后应在可见区域放置新贴纸');
    const reader = h.loadPage('pages/letter/letter.js', canvas);
    await reader.initPage({ id: saved._id });
    assert.deepStrictEqual(reader.data.journal, page.data.journal);
    await reader.exportPoster();
    assert.deepStrictEqual(canvas._calls.filter((call) => call.op === 'drawImage').map((call) => call.src),
      [reader.data.journal.paper.src, ...reader.data.journal.layers.map((layer) => layer.src)]);
    const { frame } = reader.data.journal.layers[0];
    assert.deepStrictEqual(moves[0], [11 + 353 * (70 + frame.offsetX) / 100, 11 + 353 * (116.125 + frame.offsetY) / 100]);
    assert.deepStrictEqual(angles, [Math.PI / 12, 0]);
    assert.ok(canvas._calls.findIndex((call) => call.text === '缩短后的正文') <
      canvas._calls.findIndex((call) => call.src === reader.data.journal.layers[0].src), '导图中的贴纸应叠在正文上');

    const legacy = journalDiy.normalize({ paperId: 'sage', layers: [{ key: 'old', stickerId: 'flower-kitten', x: 50, y: 60 }] });
    assert.strictEqual(legacy.layers[0].y, 45);
    assert.strictEqual(legacy.textOffset, 75);
    assert.deepStrictEqual(journalDiy.normalize(legacy), legacy);

    await reader.initPage({ id: saved._id, mode: 'edit' });
    reader.pickTemplate(h.ev({ id: 'envelope' }));
    reader.stepJournalHistory(h.ev({ direction: 'undo' }));
    assert.strictEqual(reader.data.templateId, 'custom');
    reader.stepJournalHistory(h.ev({ direction: 'redo' }));
    assert.strictEqual(reader.data.templateId, 'envelope');
    reader.onTextInput(h.ev({}, { value: '改用预设' }));
    await reader.submit();
    const revised = await store.loadTimelineRecord(saved._id);
    assert.strictEqual(revised.templateId, 'envelope');
    assert.deepStrictEqual(revised.journal, saved.journal);

    const presetCanvas = createCanvasMock();
    Object.assign(presetCanvas._ctx, { clip() {}, translate() {}, rotate() {}, scale() {} });
    const spaced = journalDiy.withSpace(revised.journal, 'left', { size: 20, paperId: 'clear' });
    const journal = { ...spaced, layers: spaced.layers.map((layer, index) => ({ ...layer, underText: index === 0 })) };
    const opts = { ...revised, journal };
    const poster = require('../utils/poster-canvas.js');
    const dimensions = await poster.renderLetterToCanvas(presetCanvas, opts);
    assert.strictEqual(dimensions.height, poster.measurePosterHeight(opts));
    const calls = presetCanvas._calls;
    const body = calls.findIndex((call) => call.text === '改用预设');
    const under = calls.findIndex((call) => call.src === journal.layers[0].src);
    const above = calls.findIndex((call) => call.src === journal.layers[1].src);
    assert(body > under && under !== -1 && above > body, '预设导图应保留文字上下的贴纸图层');
    assert(calls.some((call) => call.src === '/images/stationery/env-pocket.png'), '保留信封样式');
  });
});

test('T1-F8-07', 1, 'F8', async function () {
  const canvas = createCanvasMock();
  const { renderLetterToCanvas } = require('../utils/poster-canvas.js');
  const drawn = [];
  Object.assign(canvas._ctx, {
    clip: function () {},
    translate: function (x, y) { canvas._calls.push({ op: 'translate', x, y }); },
    rotate: function () {},
    drawImage: function (img, x, y, w, h) {
      drawn.push({ src: img._src, opacity: this.globalAlpha, x, y, w, h });
      canvas._calls.push({ op: 'drawImage', src: img._src });
    },
  });
  await withRuntime(createWxMock(), async function (h) {
    const store = require('../utils/store.js');
    const journalDiy = require('../utils/journal-diy.js');
    const metrics = require('../utils/journal-sticker-metrics.js');
    const page = h.loadPage('pages/letter/letter.js', canvas);
    await page.initPage({ mode: 'compose', templateId: 'custom' });
    page.onTextInput(h.ev({}, { value: '正文仍清晰' }));
    page.changeJournalStep(h.ev({ step: 'layout' }));
    page.pickSticker(h.ev({ id: 'flower-kitten' }));
    const first = page.data.journal.layers[0];
    page.pickJournalPaper(h.ev({ id: 'clear', space: true }));
    assert.strictEqual(page.data.journal.head.size, 36);
    assert.strictEqual(page.data.journal.layers[0].y, first.y + 36, '新增页首时贴纸跟随正文位置');
    page.previewJournalSpaceSize(h.ev({ region: 'head' }, { value: 5 }));
    assert.strictEqual(page.data.journalSpacePreview.head.size, 5);
    assert.strictEqual(page.data.journal.head.size, 36);
    page.clearJournalSpacePreview();
    assert.strictEqual(page.data.journalSpacePreview, null);
    page.previewJournalSpaceSize(h.ev({ region: 'head' }, { value: 47 }));
    page.previewJournalSpaceSize(h.ev({ region: 'head' }, { value: 55 }));
    assert.strictEqual(page.data.journalSpacePreview.layers[0].y, first.y + 55);
    page.commitJournalSpaceSize(h.ev({ region: 'head' }, { value: 55 }));
    assert.strictEqual(page.data.journalSpacePreview, null);
    page.stepJournalHistory(h.ev({ direction: 'undo' }));
    assert.strictEqual(page.data.journal.head.size, 36, '一次拖动只产生一条撤销记录');
    page.stepJournalHistory(h.ev({ direction: 'redo' }));
    assert.strictEqual(page.data.journal.head.size, 55);
    page.moveJournalSticker(h.ev({}, { key: first.key, x: 38, y: 55 }));
    page.changeJournalSticker(h.ev({ action: 'under-text' }));
    page.pickJournalRegion({ detail: { region: 'tail' } });
    assert.strictEqual(page.data.activePanel, 'paper');
    assert.strictEqual(page.data.paperTab, 'space');
    assert.strictEqual(page.data.journalRegion, 'tail');
    page.pickJournalPaper(h.ev({ id: 'sage', space: true }));
    page.commitJournalSpaceSize(h.ev({ region: 'tail' }, { value: 21 }));
    page.pickJournalRegion(h.ev({}, { region: 'left' }));
    page.pickJournalPaper(h.ev({ id: 'clear', space: true }));
    page.pickJournalRegion(h.ev({ region: 'right' }));
    page.pickJournalPaper(h.ev({ id: 'blush', space: true }));
    page.commitJournalSpaceSize(h.ev({ region: 'right' }, { value: 9 }));
    page.pickSticker(h.ev({ id: 'tiny-stars' }));
    const second = page.data.journal.layers[1];
    page.moveJournalSticker(h.ev({}, { key: second.key, x: 70, y: 143 }));
    await page.submit();

    const [record] = await store.fetchAll('timeline');
    assert.deepStrictEqual(record.journal.head, { size: 55, paperId: 'clear' });
    assert.deepStrictEqual(record.journal.tail, { size: 21, paperId: 'sage' });
    assert.deepStrictEqual(record.journal.left, { size: 14, paperId: 'clear' });
    assert.deepStrictEqual(record.journal.right, { size: 9, paperId: 'blush' });
    assert.strictEqual(record.journal.layers[0].underText, true);
    const reader = h.loadPage('pages/letter/letter.js', canvas);
    await reader.initPage({ id: record._id });
    assert.strictEqual(reader.data.journal.head.clear, true);
    assert.strictEqual(reader.data.journal.tail.paper.id, 'sage');
    await renderLetterToCanvas(canvas, record);
    assert.ok(!canvas._calls.some((c) => c.op === 'fillRect' && c.y < 11 + 353 * .55), '透明页首不能填充底色');
    const [main, right, tail, behind, front] = drawn;
    assert.strictEqual(main.src, reader.data.journal.paper.src);
    assert.strictEqual(tail.src, reader.data.journal.tail.paper.src);
    assert.strictEqual(right.src, reader.data.journal.right.paper.src);
    assert.strictEqual(main.x, 11 + 353 * .14);
    assert.ok(!canvas._calls.some((c) => c.op === 'fillRect' && c.y >= main.y && c.y < tail.y && c.x < main.x), '左侧透明留白应保留 alpha');
    assert.strictEqual(behind.opacity, 0.46);
    assert.strictEqual(front.opacity, 1);
    const relativeCenter = canvas._calls.find((c) => c.op === 'translate');
    const frame = reader.data.journal.layers[0].frame;
    assert.strictEqual(relativeCenter.y, main.y + 353 * frame.offsetY / 100);
    const paintIndex = (src) => canvas._calls.findIndex((c) => c.op === 'drawImage' && c.src === src);
    const writeIndex = canvas._calls.findIndex((c) => c.text === '正文仍清晰');
    assert.ok(paintIndex(behind.src) < writeIndex && writeIndex < paintIndex(front.src));
    for (const [stickerId, rotation] of [['ribbon-dog', 0], ['book-nap-kitten', 45]]) {
      const shape = metrics.get(stickerId, 26, rotation);
      assert.ok(shape.width > shape.height, '横向素材应使用贴合的非方形选框');
      const point = journalDiy.position({ stickerId, size: 26, rotation }, -100, 300, 150);
      assert.ok(Math.abs(point.x + shape.minX) < 0.0001 && Math.abs(point.y + shape.maxY - 150) < 0.0001);
    }
  });
});

test('T1-F8-08', 1, 'F8', async function () {
  const wxmlAst = parseWxml(fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'letter.wxml'), 'utf8'));
  const composeHeadAst = parseWxml(fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'concept-compose.wxml'), 'utf8'));
  await withRuntime(createWxMock(), async function (h) {
    const page = h.loadPage('pages/letter/letter.js');
    await page.initPage({ mode: 'compose' });
    // 新建默认进入写作纸面且不自动展开底部抽屉
    assert.strictEqual(page.data.journalStep, 'text');
    assert.strictEqual(page.data.activePanel, '');

    // 切换至纸面抽屉时自动回到画布并打开统一纸面面板（仅 模板 / 留白 两项）
    page.togglePanel(h.ev({ panel: 'paper' }));
    assert.strictEqual(page.data.journalStep, 'layout');
    assert.strictEqual(page.data.activePanel, 'paper');
    assert.strictEqual(page.data.paperTab, 'template');
    assert.strictEqual(page.data.tplScrollTarget, 'tpl-' + page.data.templateId);

    // 无操作历史时隐藏撤销/重做，且旧栏位已移除
    const cleanDom = renderWxmlAst(wxmlAst, { ...page.data, activePanel: '', activePanelMounted: false, activePanelVisible: false });
    assert.strictEqual(queryByClass(cleanDom, 'journal-tray').length, 0);
    assert.strictEqual(queryByClass(cleanDom, 'journal-tools').length, 0);
    assert.strictEqual(queryByClass(cleanDom, 'history-group').length, 0);
    assert.strictEqual(queryByClass(cleanDom, 'sticker-float').length, 0);

    // 选中「自定义」后直接在下方展开底板区，无需跳转二级页或返回箭头；点选模板不触发滚动跳位
    page.pickTemplate(h.ev({ id: 'custom' }));
    assert.strictEqual(page.data.templateId, 'custom');
    assert.strictEqual(page.data.tplScrollTarget, '');
    const customPaperDom = renderWxmlAst(wxmlAst, { ...page.data, activePanel: 'paper', activePanelMounted: true, activePanelVisible: true });
    assert.strictEqual(queryByClass(customPaperDom, 'tpl-strip').length, 1);
    assert.strictEqual(queryByClass(customPaperDom, 'custom-paper-tray').filter((el) => hasClass(el, 'is-open')).length, 1);
    assert.strictEqual(queryByClass(customPaperDom, 'journal-paper-grid').length, 2);
    assert.strictEqual(queryByClass(customPaperDom, 'journal-subhead__back').length, 0);
    page.pickTemplate(h.ev({ id: 'lined' }));
    assert.strictEqual(page.data.tplScrollTarget, '');
    const presetDom = renderWxmlAst(wxmlAst, { ...page.data, activePanel: 'paper', activePanelMounted: true, activePanelVisible: true });
    assert.strictEqual(queryByClass(presetDom, 'custom-paper-tray').filter((el) => hasClass(el, 'is-open')).length, 0);
    page.pickPaperTab(h.ev({ tab: 'space' }));
    assert.strictEqual(page.data.paperTab, 'space');
    const spaceDom = renderWxmlAst(wxmlAst, { ...page.data, activePanel: 'paper', activePanelMounted: true, activePanelVisible: true });
    assert.strictEqual(queryByClass(spaceDom, 'journal-paper-viewport--space').length, 1);
    assert.strictEqual(queryByClass(spaceDom, 'journal-paper-track--space').length, 1);
    page.pickPaperTab(h.ev({ tab: 'template' }));
    assert.strictEqual(page.data.paperTab, 'template');
    const tplAgainDom = renderWxmlAst(wxmlAst, { ...page.data, activePanel: 'paper', activePanelMounted: true, activePanelVisible: true });
    assert.strictEqual(queryByClass(tplAgainDom, 'journal-paper-viewport--space').length, 0);
    assert.strictEqual(queryByClass(tplAgainDom, 'journal-paper-track--space').length, 0);
    page.closePanel();
    page.setData({ activePanel: '', activePanelMounted: false, activePanelVisible: false });

    // 有操作后出现撤销/重做；选中贴纸时底部浮出轻量调节条
    page.pickSticker(h.ev({ id: 'flower-kitten' }));
    assert.strictEqual(page.data.journalCanUndo, true);
    assert(page.data.journalSelection.length > 0);
    page.setData({ activePanel: '', activePanelMounted: false, activePanelVisible: false });
    const selectedDom = renderWxmlAst(wxmlAst, page.data);
    assert.strictEqual(queryByClass(selectedDom, 'history-group').length, 1);
    assert.strictEqual(queryByClass(selectedDom, 'sticker-float').length, 1);

    // 概念皮肤仅渲染单行合并顶栏，不再叠加 .edit-top
    const conceptDom = renderWxmlAst(wxmlAst, { ...page.data, conceptLayout: true });
    assert.strictEqual(queryByClass(conceptDom, 'edit-top').length, 0);
    const conceptHeadDom = renderWxmlAst(composeHeadAst, { ...page.data, conceptLayout: true });
    assert.strictEqual(queryByClass(conceptHeadDom, 'letter-compose-head').length, 1);
    assert.strictEqual(queryByClass(conceptHeadDom, 'history-group').length, 1);
  });
});

// --- F9: Official -white.png icons & orphan cleanup ---
test('T1-F9-01', 1, 'F9', function () {
  ['pencil-white.png', 'template-white.png', 'eye-white.png'].forEach(function (name) {
    const full = path.join(ROOT, 'images', 'ic', name);
    assert(fs.existsSync(full), 'Missing white icon: images/ic/' + name);
    assert(hasPngMagic(full), 'Invalid PNG header on images/ic/' + name);
  });
});

test('T1-F9-02', 1, 'F9', function () {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'fetch_icons.js'), 'utf8');
  assert(/out:\s*'ic\/pencil'[\s\S]*?'white'/.test(src), 'fetch_icons.js must register white variant for ic/pencil');
  assert(/out:\s*'ic\/template'[\s\S]*?'white'/.test(src), 'fetch_icons.js must register white variant for ic/template');
  assert(/out:\s*'ic\/eye'[\s\S]*?'white'/.test(src), 'fetch_icons.js must register white variant for ic/eye');
});

test('T1-F9-03', 1, 'F9', function () {
  const wxml = fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'letter.wxml'), 'utf8');
  const ast = parseWxml(wxml);

  const viewDom = renderWxmlAst(ast, {
    loading: false,
    notFound: false,
    mode: 'view',
    conceptLayout: false,
    isMine: true,
    viewItem: { whoClass: 'momo', whoName: '我', initial: '我', dateFormatted: '2026年5月20日', title: 't', text: 'b' },
    templateId: 'lined',
    fontId: 'cute',
    fontVersion: 0,
    align: 'left',
  });
  const primaryBtn = queryByClass(viewDom, 'dock-btn--primary')[0];
  assert(primaryBtn, 'Missing .dock-btn--primary');
  assert(
    queryElements(primaryBtn, function (el) { return el.tag === 'image' && el.attrs.src === '/images/ic/pencil-white.png'; }).length === 1,
    '.dock-btn--primary must render static /images/ic/pencil-white.png'
  );

  const editData = {
    loading: false,
    notFound: false,
    mode: 'edit',
    previewing: true,
    activePanel: '',
    templateId: 'lined',
    templates: require('../utils/stationery.js').TEMPLATES,
    fontList: require('../utils/fonts.js').FONT_LIST,
    fontStatusMap: {},
    moods: [],
    formText: 'hi',
  };
  const editDom = renderWxmlAst(ast, editData);
  const activeTopPill = queryElements(editDom, function (el) {
    return hasClass(el, 'top-pill') && hasClass(el, 'is-on');
  })[0];
  assert(activeTopPill, 'Missing active .top-pill.is-on when previewing=true');
  assert(
    queryElements(activeTopPill, function (el) { return el.tag === 'image' && el.attrs.src === '/images/ic/eye-white.png'; }).length === 1,
    'Active .top-pill.is-on must switch to /images/ic/eye-white.png'
  );
  const templateDom = renderWxmlAst(ast, { ...editData, previewing: false, activePanel: 'template' });
  const activeTplBtn = queryElements(templateDom, function (el) {
    return hasClass(el, 'tpl-btn') && hasClass(el, 'is-on');
  })[0];
  assert(activeTplBtn, 'Missing active .tpl-btn.is-on when activePanel=template');
  assert(
    queryElements(activeTplBtn, function (el) { return el.tag === 'image' && el.attrs.src === '/images/ic/template-white.png'; }).length === 1,
    'Active .tpl-btn.is-on must switch to /images/ic/template-white.png'
  );
});

test('T1-F9-04', 1, 'F9', function () {
  const wxss = fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'letter.wxss'), 'utf8');
  assert(!/brightness\(\s*0\s*\)\s*invert\(\s*1\s*\)/i.test(wxss), 'letter.wxss must not use filter: brightness(0) invert(1)');
});

test('T1-F9-05', 1, 'F9', function () {
  const icDir = path.join(ROOT, 'images', 'ic');
  const orphans = fs.readdirSync(icDir).filter(function (f) { return /^mood-.*\.png$/i.test(f); });
  assert.strictEqual(orphans.length, 0, 'Orphaned mood-*.png files remain: ' + orphans.join(', '));
  const out = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'check.js')], { cwd: ROOT, encoding: 'utf8' });
  assert(out.indexOf('检查通过') >= 0, 'check.js did not report pass: ' + out);
  assert.strictEqual(out.indexOf('未被引用'), -1, 'check.js still lists unused images:\n' + out);
});

// --- F10: pages/letter & tab-timeline UI/contrast/a11y polish ---
test('T1-F10-01', 1, 'F10', function () {
  const wxss = parseWxss(fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'letter.wxss'), 'utf8'));
  const tagsRules = wxss.rules.filter(function (r) { return r.selectors.indexOf('.letter-meta__tags') >= 0; });
  assert(tagsRules.length > 0, 'Missing .letter-meta__tags rule');
  assert.strictEqual(tagsRules[0].decls['flex-wrap'], 'wrap', '.letter-meta__tags must set flex-wrap: wrap');

  const pinRules = wxss.rules.filter(function (r) { return r.selectors.indexOf('.letter-pin') >= 0; });
  const ast = parseWxml(fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'letter.wxml'), 'utf8'));
  const dom = renderWxmlAst(ast, {
    loading: false,
    notFound: false,
    mode: 'view',
    viewItem: { whoClass: 'momo', whoName: '我', initial: '我', dateFormatted: '2026年5月20日', pinnedAt: 1000, title: '', text: 'hi' },
    templateId: 'lined',
    fontId: 'cute',
    align: 'left',
  });
  const pinEl = queryByClass(dom, 'letter-pin')[0];
  assert(pinEl, 'Missing .letter-pin in view mode');
  const hasBackdropCss = pinRules.some(function (r) {
    return Boolean(r.decls.background || r.decls['background-color']) && Boolean(r.decls.padding) && Boolean(r.decls['border-radius']);
  });
  const wrappedInPill = queryElements(dom, function (el) {
    return hasClass(el, 'letter-pill') && queryByClass(el, 'letter-pin').length > 0;
  }).length > 0;
  assert(hasBackdropCss || wrappedInPill, '.letter-pin must render inside a pill backdrop (background + padding + border-radius)');
});

test('T1-F10-02', 1, 'F10', function () {
  const wxss = parseWxss(fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'letter.wxss'), 'utf8'));
  const darkSaveRules = wxss.rules.filter(function (r) {
    return r.selectors.some(function (s) { return s.indexOf('.letter-page--dark') >= 0 && s.indexOf('.top-save') >= 0; });
  });
  assert(darkSaveRules.length > 0, 'Missing .letter-page--dark .top-save contrast override in letter.wxss');
  const decls = Object.assign.apply(null, [{}].concat(darkSaveRules.map(function (r) { return r.decls; })));
  const bg = decls.background || decls['background-color'];
  const fg = decls.color;
  assert(bg && fg, '.letter-page--dark .top-save must declare both background and color');
  const textContrast = contrastRatio(fg, bg);
  assert(textContrast >= 4.5, '.letter-page--dark .top-save text contrast must be >= 4.5:1, got ' + textContrast.toFixed(2));
  const deskContrast = contrastRatio(bg, '#151B2E');
  assert(deskContrast >= 3.0, '.letter-page--dark .top-save button vs night deskBg contrast must be >= 3.0:1, got ' + deskContrast.toFixed(2));
});

test('T1-F10-03', 1, 'F10', async function () {
  const wxmlAst = parseWxml(fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'letter.wxml'), 'utf8'));
  const wxMock = createWxMock();
  await withRuntime(wxMock, async function (h) {
    const page = h.loadPage('pages/letter/letter.js');
    await page.initPage({ mode: 'compose' });
    for (const id of ['custom', 'envelope']) {
      page.pickTemplate(h.ev({ id }));
      page.setJournalStep('text');
      const dom = renderWxmlAst(wxmlAst, page.data);
      for (const field of ['journal-writing__title', 'journal-writing__text']) {
        assert.strictEqual(queryByClass(dom, field)[0].attrs['adjust-position'], 'true');
      }
      assert.strictEqual(queryByClass(dom, 'letter-scroll--edit').length, 0);
      page.setJournalStep('layout');
    }
  });
});

test('T1-F10-04', 1, 'F10', async function () {
  const wxmlAst = parseWxml(fs.readFileSync(path.join(ROOT, 'pages', 'letter', 'letter.wxml'), 'utf8'));
  const canvas = createCanvasMock();
  let resolveCanvasTemp;
  const wxMock = createWxMock({
    canvasToTempFilePathImpl: function (arg) {
      resolveCanvasTemp = function () {
        if (arg && typeof arg.success === 'function') arg.success({ tempFilePath: 'wxfile://poster.png' });
      };
    },
  });
  await withRuntime(wxMock, async function (h) {
    const page = h.loadPage('pages/letter/letter.js', canvas);
    await page.initPage({ mode: 'compose' });
    page.onTextInput({ detail: { value: 'Hello poster' } });
    page.setJournalStep('layout');

    const domBefore = renderWxmlAst(wxmlAst, page.data);
    const toggleBefore = queryElements(domBefore, function (el) { return el.attrs.bindtap === 'togglePreview'; })[0];
    assert.strictEqual(toggleBefore.attrs['aria-label'], '预览');

    page.togglePreview();
    assert.strictEqual(page.data.previewing, true);
    const domAfter = renderWxmlAst(wxmlAst, page.data);
    const toggleAfter = queryElements(domAfter, function (el) { return el.attrs.bindtap === 'togglePreview'; })[0];
    assert.strictEqual(toggleAfter.attrs['aria-label'], '编辑');

    const exportPromise = page.exportPoster();
    assert.strictEqual(page.data.exporting, true, 'exporting must become true immediately');
    await tick();
    await tick();
    assert.strictEqual(typeof resolveCanvasTemp, 'function', 'canvasToTempFilePath should be pending');
    resolveCanvasTemp();
    await exportPromise;
    assert.strictEqual(page.data.exporting, false, 'exporting must reset to false after export');
  });
});

test('T1-F10-05', 1, 'F10', async function () {
  const timelineWxss = parseWxss(fs.readFileSync(path.join(ROOT, 'components', 'tab-timeline', 'tab-timeline.wxss'), 'utf8'));
  const appWxss = parseWxss(fs.readFileSync(path.join(ROOT, 'app.wxss'), 'utf8'));
  const markRule = timelineWxss.rules.find(function (r) { return r.selectors.indexOf('.wall-item__mark') >= 0; });
  const pinRule = appWxss.rules.concat(timelineWxss.rules).filter(function (r) { return r.selectors.indexOf('.pin-mark') >= 0; }).pop();
  assert(markRule && pinRule, 'Missing .wall-item__mark or .pin-mark rule');
  assert.strictEqual(markRule.decls.width, pinRule.decls.width, '.wall-item__mark and .pin-mark width must align');
  assert.strictEqual(markRule.decls.height, pinRule.decls.height, '.wall-item__mark and .pin-mark height must align');

  const futureMs = Date.now() + 86400 * 1000 * 7;
  const wxMock = createWxMock({
    storage: {
      couple_local_state: {
        profile: { momoName: '我', taName: 'Ta', startDate: '2025-05-20' },
        timeline: [
          { _id: 'p1', who: 'momo', date: '2026-05-01', text: '置顶信', templateId: 'grid', pinnedAt: 1000, visibility: 'both' },
          { _id: 'm1', who: 'momo', date: '2026-04-10', text: '四月信', templateId: 'lined', visibility: 'both' },
          { _id: 'ta_self', who: 'ta', date: '2026-05-02', text: 'Ta私密', templateId: 'lined', visibility: 'self' },
          { _id: 'ta_future', who: 'ta', date: '2026-05-03', text: 'Ta定时', templateId: 'lined', visibility: 'both', visibleAt: futureMs },
        ],
      },
    },
  });
  await withRuntime(wxMock, async function (h) {
    const comp = h.loadComponent('components/tab-timeline/tab-timeline.js');
    await comp.refresh();
    const ids = comp.data.list.map(function (x) { return x._id; });
    assert(ids.indexOf('p1') >= 0 && ids.indexOf('m1') >= 0);
    assert.strictEqual(ids.indexOf('ta_self'), -1, 'Partner self-only letter must be hidden');
    assert.strictEqual(ids.indexOf('ta_future'), -1, 'Partner future letter must be hidden');
    assert.strictEqual(comp.data.displayGroups[0].isPinned, true);
    assert.strictEqual(comp.data.groups.length, 1);

    const wxmlAst = parseWxml(fs.readFileSync(path.join(ROOT, 'components', 'tab-timeline', 'tab-timeline.wxml'), 'utf8'));
    const dom = renderWxmlAst(wxmlAst, comp.data);
    assert(queryByClass(dom, 'wall-grid').length >= 1);
    assert.strictEqual(queryByClass(dom, 'pin-mark').length, 1);
  });
});

// --- F11: AGENTS.md UI compliance & Main Package < 2048 KB ---
test('T1-F11-01', 1, 'F11', function () {
  const forbidden = /(说点什么|写点什么吧?|哪一天)/;
  const files = readAllWxmlFiles();
  const hits = [];
  files.forEach(function (f) {
    const ast = parseWxml(f.src);
    walkAst(ast, function (n) {
      if (n.type !== 'element') return;
      if (typeof n.attrs.placeholder === 'string' && forbidden.test(n.attrs.placeholder)) {
        hits.push(f.rel + ' placeholder="' + n.attrs.placeholder + '"');
      }
      if (n.tag === 'button') {
        const txt = getTextContent(n);
        if (forbidden.test(txt)) hits.push(f.rel + ' <button>' + txt + '</button>');
      }
    });
  });
  assert.strictEqual(hits.length, 0, 'Conversational UI strings violate AGENTS.md:\n' + hits.join('\n'));
});

test('T1-F11-02', 1, 'F11', function () {
  // 页面把弹层抽到了同目录的 sheets.wxml，用 <include> 引进来。
  // 这里要跟着 include 展开，否则拆分文件就会让这条护栏误报。
  function collectWithIncludes(rel, seen) {
    if (seen.indexOf(rel) >= 0) return [];
    seen.push(rel);
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) return [];
    const src = fs.readFileSync(abs, 'utf8');
    let list = [src];
    const inc = /<include\s+src="([^"]+)"\s*\/?>/g;
    let m;
    while ((m = inc.exec(src)) !== null) {
      const target = m[1].charAt(0) === '/'
        ? m[1].slice(1)
        : path.posix.join(path.posix.dirname(rel.replace(/\\/g, '/')), m[1]);
      list = list.concat(collectWithIncludes(target, seen));
    }
    return list;
  }

  ['components/tab-schedule/tab-schedule.wxml', 'pages/mine/mine.wxml'].forEach(function (rel) {
    const steppers = [];
    collectWithIncludes(rel, []).forEach(function (src) {
      queryByClass(parseWxml(src), 'sched-stepper__btn').forEach(function (el) { steppers.push(el); });
    });
    assert.strictEqual(steppers.length, 10, rel + ' expected 10 .sched-stepper__btn elements');
    steppers.forEach(function (el, idx) {
      const lbl = el.attrs['aria-label'];
      assert(typeof lbl === 'string' && lbl.trim().length > 0, rel + ' stepper #' + (idx + 1) + ' missing aria-label');
    });
  });
});

test('T1-F11-03', 1, 'F11', function () {
  const targets = [
    'pages/letter/letter.wxml',
    'components/letter-card/letter-card.wxml',
    'components/tab-timeline/tab-timeline.wxml',
  ];
  const violations = [];
  targets.forEach(function (rel) {
    const ast = parseWxml(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    walkAst(ast, function (n) {
      if (n.type !== 'element') return;
      const isClickable = Boolean(n.attrs.bindtap || n.attrs.catchtap || n.attrs['bind:tap'] || n.tag === 'button');
      if (!isClickable) return;
      const hasImage = queryElements(n, function (c) { return c.tag === 'image'; }).length > 0;
      const hasTextChild = queryElements(n, function (c) { return c.tag === 'text'; }).length > 0 || getTextContent(n).length > 0;
      if (hasImage && !hasTextChild) {
        const lbl = n.attrs['aria-label'];
        if (typeof lbl !== 'string' || !lbl.trim()) {
          violations.push(rel + ' <' + n.tag + ' class="' + (n.attrs.class || '') + '">');
        }
      }
    });
  });
  assert.strictEqual(violations.length, 0, 'Icon-only interactive controls missing aria-label:\n' + violations.join('\n'));
});

test('T1-F11-04', 1, 'F11', function () {
  const files = ['app.wxss', 'pages/letter/letter.wxss', 'components/tab-timeline/tab-timeline.wxss'];
  files.forEach(function (rel) {
    const parsed = parseWxss(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    parsed.rules.forEach(function (r) {
      if (r.decls.animation && !/none/i.test(r.decls.animation)) {
        r.selectors.forEach(function (sel) {
          assert(!/(?:^|\s)\.(?:page|card|wall-item|lc)(?:\s|$)/.test(sel), rel + ' entrance animation on container selector: ' + sel);
        });
      }
      // Check CSS border-triangle or pseudo-element icon glyphs
      if (r.selectors.some(function (s) { return /::?(?:before|after)/.test(s); })) {
        const content = r.decls.content || '';
        assert(!/^['"][+×✓✕<>▲▼◀▶]['"]$/.test(content), rel + ' pseudo-element icon glyph in ' + r.selector);
        if (r.decls.width === '0' && r.decls.height === '0' && /transparent/i.test(r.decls['border-color'] || '')) {
          assert.fail(rel + ' CSS border-triangle shape icon in ' + r.selector);
        }
      }
    });
  });
});

test('T1-F11-05', 1, 'F11', function () {
  const pkg = calculatePackageSize(ROOT);
  assert(pkg.totalBytes < PACKAGE_LIMIT_BYTES, 'Main package ' + pkg.totalBytes + ' B exceeds 2048 KB (' + PACKAGE_LIMIT_BYTES + ' B)');
  assert(pkg.includingConfigBytes < PACKAGE_LIMIT_BYTES, 'Main package including config ' + pkg.includingConfigBytes + ' B exceeds limit');
  Object.keys(pkg.subpackages || {}).forEach(function (root) {
    assert(pkg.subpackages[root] < PACKAGE_LIMIT_BYTES, 'Subpackage ' + root + ' (' + pkg.subpackages[root] + ' B) exceeds 2048 KB');
  });
  assert(pkg.allPackagesBytes < 20 * 1024 * 1024, 'Total packages ' + pkg.allPackagesBytes + ' B exceeds 20 MB');
});

// ============================================================================
// Runner
// ============================================================================

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const selected = args.tier ? TESTS.filter(function (t) { return t.tier === args.tier; }) : TESTS;
  let passed = 0;
  let failed = 0;
  const results = [];

  for (let i = 0; i < selected.length; i += 1) {
    const t = selected[i];
    const start = Date.now();
    try {
      await t.fn();
      passed += 1;
      results.push({ id: t.id, tier: t.tier, feature: t.feature, ok: true, ms: Date.now() - start });
      if (!args.json) {
        console.log('  ✓ [' + t.id + '] (' + t.feature + ')');
      }
    } catch (err) {
      failed += 1;
      const msg = err && err.stack ? err.stack : String(err);
      results.push({ id: t.id, tier: t.tier, feature: t.feature, ok: false, error: msg, ms: Date.now() - start });
      if (!args.json) {
        console.error('  ✗ [' + t.id + '] (' + t.feature + '): ' + (err && err.message ? err.message : err));
      }
    }
  }

  if (args.json) {
    console.log(JSON.stringify({ total: selected.length, passed, failed, results }, null, 2));
  } else {
    console.log('\n==================================================');
    console.log('E2E Suite: ' + passed + '/' + selected.length + ' passed, ' + failed + ' failed');
    console.log('==================================================');
  }
  if (failed > 0) process.exitCode = 1;
}

run().catch(function (err) {
  console.error(err);
  process.exitCode = 1;
});
