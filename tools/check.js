/**
 * 静态自检：
 * 1. WXML 引用了不存在的图标（含主题皮肤动态路径）
 * 2. 绑定的事件方法没在 JS 或 Behavior 里定义
 * 3. 图片目录里躺着没人用的图标
 *
 * 用法：node tools/check.js
 */

const fs = require('fs');
const path = require('path');
const theme = require('../utils/theme.js');
const scheduleEditor = require('../utils/schedule-editor.js');
const keyboard = require('../utils/keyboard.js');
const readWxml = require('./read-wxml.js');
const parseWxml = require('./parse-wxml.js');

let problems = 0;

function fail(msg) {
  console.log('  ✘ ' + msg);
  problems += 1;
}

const ALL_TINTS = theme.THEME_LIST.map(function (t) {
  return t.tint;
});

function scanIcons(wxml) {
  const staticIcons = [];
  const dynamic = [];

  let m;
  const staticRe = /src="(\/images\/[^"{}]+)"/g;
  while ((m = staticRe.exec(wxml)) !== null) staticIcons.push(m[1]);

  const dynRe = /src="\/images\/(\w+)\/([^"]*)"/g;
  while ((m = dynRe.exec(wxml)) !== null) {
    const rest = m[2];
    if (rest.indexOf('{{') < 0) continue;
    dynamic.push({ folder: m[1], suffix: rest });
  }
  return { staticIcons, dynamic };
}

const behaviorSrc = fs.existsSync('utils/tab-behavior.js')
  ? fs.readFileSync('utils/tab-behavior.js', 'utf8')
  : '';

function hasMethod(jsSrc, fn, usesBehavior) {
  const def = new RegExp('(^|[\\s,{])' + fn + '\\s*[:(]', 'm');
  if (def.test(jsSrc)) return true;
  if (usesBehavior && def.test(behaviorSrc)) return true;
  return false;
}

const allStatic = [];
const allDynamic = [];

function checkUnit(base, isComponent) {
  if (!fs.existsSync(base + '.wxml')) return;

  const wxml = readWxml(base + '.wxml');
  const js = fs.readFileSync(base + '.js', 'utf8');
  const usesBehavior = isComponent && /tab-behavior\.js/.test(js);
  const usesScheduleEditor = /\.\.\.scheduleEditor\.methods\b/.test(js);
  const usesKeyboard = /\.\.\.keyboard\.methods\b/.test(js);
  const { staticIcons, dynamic } = scanIcons(wxml);

  staticIcons.forEach(function (src) {
    allStatic.push(src.replace(/^\//, ''));
    if (!fs.existsSync(src.replace(/^\//, ''))) {
      fail(base + '.wxml 引用了不存在的图 ' + src);
    }
  });

  dynamic.forEach(function (d) {
    allDynamic.push(d);
    const iconDir = path.join('images', d.folder);
    if (!fs.existsSync(iconDir)) {
      fail(base + '.wxml 用了不存在的图标目录 images/' + d.folder);
    }
  });

  const handlerRe = /(?:bind|catch):?[a-z]+="([^"]+)"/g;
  const seen = {};
  let m;
  while ((m = handlerRe.exec(wxml)) !== null) {
    const val = m[1].trim();
    if (val.indexOf('{{') >= 0) continue; // WXS 绑定
    if (/^[A-Za-z_$][\w$]*$/.test(val)) seen[val] = true;
  }

  Object.keys(seen).forEach(function (fn) {
    if (usesScheduleEditor && Object.prototype.hasOwnProperty.call(scheduleEditor.methods, fn)) return;
    if (usesKeyboard && Object.prototype.hasOwnProperty.call(keyboard.methods, fn)) return;
    if (!hasMethod(js, fn, usesBehavior)) {
      fail(base + '.js 缺少方法 ' + fn + '()');
    }
  });

  // 弹窗 / 底部弹层内的输入控件必须关闭 adjust-position 并接入统一键盘避让事件
  const ast = parseWxml(wxml);
  const modalClassRe = /(?:^|\s)(sheet|dialog|dialog-wrap|fulfill-card)(?:\s|$)/;
  let hasModalInputs = false;
  function checkModalInputs(node, inModal) {
    if (!node || node.type !== 'element') return;
    const cls = node.attrs && typeof node.attrs.class === 'string' ? node.attrs.class : '';
    const nextInModal = inModal || node.tag === 'root-portal' || modalClassRe.test(cls);
    if (nextInModal && (node.tag === 'input' || node.tag === 'textarea')) {
      hasModalInputs = true;
      const attrs = node.attrs || {};
      const label = '<' + node.tag + (cls ? ' class="' + cls + '"' : '') + '>';
      if (attrs['adjust-position'] !== '{{false}}') {
        fail(base + '.wxml 弹窗输入控件 ' + label + ' 必须设置 adjust-position="{{false}}"');
      }
      if (!attrs.bindfocus && !attrs['bind:focus']) {
        fail(base + '.wxml 弹窗输入控件 ' + label + ' 缺少 bindfocus 避让处理');
      }
      if (!attrs.bindblur && !attrs['bind:blur']) {
        fail(base + '.wxml 弹窗输入控件 ' + label + ' 缺少 bindblur 避让处理');
      }
      if (!attrs.bindkeyboardheightchange && !attrs['bind:keyboardheightchange']) {
        fail(base + '.wxml 弹窗输入控件 ' + label + ' 缺少 bindkeyboardheightchange 避让处理');
      }
    }
    (node.children || []).forEach(function (child) {
      checkModalInputs(child, nextInModal);
    });
  }
  checkModalInputs(ast, false);
  if (hasModalInputs && !usesBehavior && !/\.\.\.keyboard\.initialData\s*\(/.test(js) && !/\bkeyboardHeight\s*:/.test(js)) {
    fail(base + '.js 存在弹窗输入控件但缺少 keyboardHeight 数据字段（请引入 keyboard.initialData()）');
  }
}

if (fs.existsSync('pages')) {
  fs.readdirSync('pages').forEach(function (dir) {
    checkUnit(path.join('pages', dir, dir), false);
  });
}

if (fs.existsSync('components')) {
  fs.readdirSync('components').forEach(function (dir) {
    checkUnit(path.join('components', dir, dir), true);
  });
}

// 检查动态主题图标在 8 套配色下是否齐全
const keep = {};
allStatic.forEach(function (p) {
  keep[p.replace(/\\/g, '/')] = true;
});

function expandDynamic(d) {
  const dir = path.join('images', d.folder);
  if (!fs.existsSync(dir)) return;

  // 例: tab-{{key}}-{{myTint}}.png 或 {{item.key}}-{{myTint}}.png 或 {{icon}}-{{tint}}.png
  const prefixMatch = /^([^{}]*?)\{\{/.exec(d.suffix);
  const fixedPrefix = prefixMatch ? prefixMatch[1] : '';

  if (d.suffix.indexOf('Tint') >= 0 || d.suffix.indexOf('tint') >= 0) {
    if (d.folder === 'st') {
      fs.readdirSync(dir).forEach(function (f) {
        if (f.endsWith('.png')) keep[(dir + '/' + f).replace(/\\/g, '/')] = true;
      });
      return;
    }
    if (d.folder === 'tab') {
      ['home', 'calendar', 'timeline', 'album', 'schedule'].forEach(function (k) {
        const grey = 'images/tab/' + k + '-grey.png';
        if (!fs.existsSync(grey)) fail('缺少导航图标 ' + grey);
        keep[grey] = true;
        ALL_TINTS.forEach(function (tint) {
          const rel = 'images/tab/' + k + '-' + tint + '.png';
          if (!fs.existsSync(rel)) fail('缺少导航图标 ' + rel);
          keep[rel] = true;
        });
      });
      return;
    }
    if (d.folder === 'ic') {
      if (d.suffix.indexOf('mars') >= 0 || d.suffix.indexOf('venus') >= 0) {
        ['mars', 'venus'].forEach(function (g) {
          ['white', 'ink'].concat(ALL_TINTS).forEach(function (tint) {
            const rel = 'images/ic/' + g + '-' + tint + '.png';
            if (!fs.existsSync(rel)) fail('缺少性别图标 ' + rel);
            keep[rel] = true;
          });
        });
        return;
      }
      if (fixedPrefix) {
        ALL_TINTS.forEach(function (tint) {
          const rel = 'images/ic/' + fixedPrefix + tint + '.png';
          if (!fs.existsSync(rel)) fail('缺少主题图标 ' + rel);
          keep[rel] = true;
        });
        return;
      }
    }
  }
  if (d.folder === 'ic' && (d.suffix.indexOf('mars-') === 0 || d.suffix.indexOf('venus-') === 0)) {
    ['white', 'ink'].concat(ALL_TINTS).forEach(function (tint) {
      const rel = 'images/ic/' + fixedPrefix + tint + '.png';
      if (fs.existsSync(rel)) keep[rel] = true;
    });
  }
}

allDynamic.forEach(expandDynamic);

// ---------- app.json ----------
const app = JSON.parse(fs.readFileSync('app.json', 'utf8'));
const registeredPages = (app.pages || []).slice();
(app.subpackages || []).forEach(function (pkg) {
  const root = String((pkg && pkg.root) || '').replace(/\/+$/, '');
  (pkg && Array.isArray(pkg.pages) ? pkg.pages : []).forEach(function (p) {
    registeredPages.push(root ? root + '/' + p : p);
  });
});
registeredPages.forEach(function (p) {
  ['js', 'json', 'wxml', 'wxss'].forEach(function (ext) {
    if (!fs.existsSync(p + '.' + ext)) {
      fail('app.json 注册了 ' + p + '，但没有 ' + p + '.' + ext);
    }
  });
});

// ---------- 页头图标与底部导航一致性 ----------
['calendar', 'timeline', 'album', 'schedule'].forEach(function (tabKey) {
  const wxmlPath = path.join('components', 'tab-' + tabKey, 'tab-' + tabKey + '.wxml');
  if (!fs.existsSync(wxmlPath)) return;
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const headRe = new RegExp('class="phead__ic" src="/images/ic/tab-' + tabKey + '-\\{\\{myTint\\}\\}\\.png"');
  if (!headRe.test(wxml)) {
    fail(wxmlPath + ' 的页头没有用同源主题图标 tab-' + tabKey + '-{{myTint}}.png');
  }
});

// ---------- 状态图标必须覆盖所有皮肤色 ----------
const statusSrc = fs.readFileSync('utils/status.js', 'utf8');
const statusIcons = [];
const iconRe = /icon:\s*'([^']+)'/g;
let im;
while ((im = iconRe.exec(statusSrc)) !== null) statusIcons.push(im[1]);

statusIcons.forEach(function (name) {
  ALL_TINTS.forEach(function (tint) {
    const f = 'images/st/' + name + '-' + tint + '.png';
    if (!fs.existsSync(f)) {
      fail('utils/status.js 用了图标 ' + name + '，但缺 ' + f);
    } else {
      keep[f] = true;
    }
  });
});

// ---------- 记账分包图标必须齐全 ----------
const ledgerIcons = require('../utils/ledger-icons.js');
ledgerIcons.LEDGER_ICONS.forEach(function (id) {
  const f = 'pages/ledger/icons/' + id + '.png';
  if (!fs.existsSync(f)) {
    fail('utils/ledger-icons.js 用了图标 ' + id + '，但缺 ' + f);
  }
});

// ---------- 未被引用的图片 ----------
let unused = 0;
['images/tab', 'images/ic', 'images/st', 'images/journal'].forEach(function (dir) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir).forEach(function (f) {
    if (!f.endsWith('.png')) return;
    const rel = (dir + '/' + f).replace(/\\/g, '/');
    if (!keep[rel]) {
      console.log('  · 未被引用: ' + rel);
      unused += 1;
    }
  });
});

// ---------- 禁止微信振动 API（开发者工具会整屏抖动） ----------
if (fs.existsSync('utils/haptic.js')) {
  fail('禁止存在 utils/haptic.js（见 AGENTS.md）');
}

function collectJsFiles(dir, out) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      collectJsFiles(full, out);
    } else if (ent.isFile() && ent.name.endsWith('.js')) {
      out.push(full);
    }
  });
}

const runtimeJsFiles = [];
if (fs.existsSync('app.js')) runtimeJsFiles.push('app.js');
['pages', 'components', 'utils'].forEach(function (root) {
  collectJsFiles(root, runtimeJsFiles);
});

runtimeJsFiles.forEach(function (filePath) {
  const rel = filePath.replace(/\\/g, '/');
  const src = fs.readFileSync(filePath, 'utf8');
  if (/\b(vibrateShort|vibrateLong)\b/.test(src) || /['"][^'"]*haptic(?:\.js)?['"]/.test(src)) {
    fail(rel + ' 禁止调用微信振动 API 或引用 haptic（开发者工具会整屏抖动，见 AGENTS.md）');
  }
});

if (problems === 0) {
  console.log('✔ 引用与方法检查通过' + (unused ? '（有 ' + unused + ' 张闲置图，可删）' : ''));
} else {
  console.log('\n共 ' + problems + ' 个问题');
  process.exitCode = 1;
}
