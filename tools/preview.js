/**
 * 把 WXML 渲染成 HTML，在浏览器里看布局。
 *
 * 这不是微信的渲染器。目的只有一个：改完 UI 之后，能立刻看到
 * 间距、字号、层级有没有出问题，而不必每次都开开发者工具。
 *
 * 做法：先把 WXML 解析成 DOM 树（WXML 是合法的 XML 子集），
 * 再按 wx:if / wx:for / {{}} 规则求值，最后输出 HTML；
 * WXSS 里的 rpx 按 375 宽的屏换算成 px。
 *
 * 用法：node tools/preview.js
 * 输出：tools/preview/*.html
 */

const fs = require('fs');
const path = require('path');
const readWxml = require('./read-wxml.js');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'preview');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

// ======================================================================
// 一、解析 WXML -> 树
// ======================================================================

const VOID_TAGS = {
  image: true, input: true, switch: true, icon: true, progress: true,
  checkbox: true, radio: true, slider: true, video: true, camera: true,
};

/**
 * @typedef {{type:'element', tag:string, attrs:object, children:any[]}
 *          |{type:'text', text:string}} Node
 */

function parseWxml(src) {
  // 去掉注释和 <template>/<import> 这种本项目没用的东西
  src = src.replace(/<!--[\s\S]*?-->/g, '');

  const root = { type: 'element', tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  let i = 0;

  while (i < src.length) {
    const lt = src.indexOf('<', i);

    if (lt < 0) {
      pushText(stack[stack.length - 1], src.slice(i));
      break;
    }

    if (lt > i) pushText(stack[stack.length - 1], src.slice(i, lt));

    const gt = findTagEnd(src, lt);
    if (gt < 0) break;

    const raw = src.slice(lt + 1, gt); // 标签内部
    i = gt + 1;

    if (raw[0] === '/') {
      // 闭合标签
      const name = raw.slice(1).trim();
      for (let k = stack.length - 1; k > 0; k -= 1) {
        if (stack[k].tag === name) {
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
      tag: tag,
      attrs: parseAttrs(body.slice(m[0].length)),
      children: [],
    };
    stack[stack.length - 1].children.push(el);

    if (!selfClose && !VOID_TAGS[tag]) stack.push(el);
  }

  return root;
}

/** 找标签结束的 >，跳过引号里的内容。 */
function findTagEnd(src, start) {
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

function parseAttrs(text) {
  const attrs = {};
  const re = /([\w:.-]+)\s*=\s*"([^"]*)"|([\w:.-]+)\s*=\s*'([^']*)'/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m[1]) attrs[m[1]] = m[2];
    else attrs[m[3]] = m[4];
  }
  // 没有值的属性，比如 wx:else
  const bare = /(^|\s)(wx:else|hidden|disabled)\b(?!\s*=)/g;
  while ((m = bare.exec(text)) !== null) attrs[m[2]] = true;
  return attrs;
}

function pushText(parent, text) {
  if (!text) return;
  if (!text.trim()) return; // 纯空白节点丢掉，不影响布局
  parent.children.push({ type: 'text', text: text });
}

// ======================================================================
// 二、求值
// ======================================================================

function evalExpr(expr, ctx) {
  try {
    const keys = Object.keys(ctx);
    const vals = keys.map(function (k) {
      return ctx[k];
    });
    // eslint-disable-next-line no-new-func
    const fn = new Function(keys.join(','), 'return (' + expr + ');');
    return fn.apply(null, vals);
  } catch (e) {
    return undefined;
  }
}

function interp(text, ctx) {
  return String(text).replace(/\{\{([\s\S]+?)\}\}/g, function (_, expr) {
    const v = evalExpr(expr.trim(), ctx);
    if (v === undefined || v === null || v === false) return '';
    return String(v);
  });
}

/**
 * 把一个节点的子节点列表渲染出来。
 * 这里集中处理 wx:if / wx:elif / wx:else 的兄弟链关系 —— 必须按顺序扫，
 * 因为 elif 和 else 的成立与否依赖于前面那个 if。
 */
function renderChildren(children, ctx, templates) {
  const tplMap = templates || {};
  let out = '';
  let chainMatched = false; // 当前 if 链是否已有分支命中
  let inChain = false;

  children.forEach(function (node) {
    if (node.type === 'text') {
      out += interp(node.text, ctx);
      return;
    }

    const a = node.attrs;
    if (node.tag === 'template' && 'name' in a) {
      tplMap[a.name] = node.children;
      return;
    }

    if ('wx:if' in a) {
      inChain = true;
      const ok = Boolean(evalExpr(a['wx:if'].replace(/^\{\{|\}\}$/g, ''), ctx));
      chainMatched = ok;
      if (ok) out += renderElement(node, ctx, tplMap);
      return;
    }
    if ('wx:elif' in a) {
      if (!inChain) return;
      if (chainMatched) return;
      const ok = Boolean(evalExpr(a['wx:elif'].replace(/^\{\{|\}\}$/g, ''), ctx));
      if (ok) {
        chainMatched = true;
        out += renderElement(node, ctx, tplMap);
      }
      return;
    }
    if ('wx:else' in a) {
      if (!inChain) return;
      if (!chainMatched) out += renderElement(node, ctx, tplMap);
      inChain = false;
      chainMatched = false;
      return;
    }

    inChain = false;
    chainMatched = false;
    out += renderElement(node, ctx, tplMap);
  });

  return out;
}

let _letterCardTree = null;
function renderLetterCard(attrs) {
  if (!_letterCardTree) {
    const lcWxml = fs.readFileSync(path.join(ROOT, 'components', 'letter-card', 'letter-card.wxml'), 'utf8');
    _letterCardTree = parseWxml(lcWxml);
  }
  const stationery = require('../utils/stationery.js');
  const fonts = require('../utils/fonts.js');
  const tid = stationery.resolveTemplateId(attrs['template-id'] || attrs.templateId);
  const tpl = stationery.getTemplate(tid);
  const fid = fonts.resolveFontId(attrs['font-id'] || attrs.fontId, tid);
  const rawDual = attrs['dual-notes'] || attrs.dualNotes;
  const resolvedDualNotes = Array.isArray(rawDual)
    ? rawDual
      .filter(function (n) { return n && typeof n.text === 'string' && n.text.trim(); })
      .map(function (n) {
        const nFid = fonts.resolveFontId(n.fontId, tid);
        return {
          name: String(n.name || ''),
          text: String(n.text || ''),
          whoClass: n.whoClass === 'ta' ? 'ta' : 'momo',
          fontStyle: 'font-family:' + fonts.getFontFamilyCss(nFid) + ';color:' + tpl.inkColor + ';',
        };
      })
    : [];
  const childCtx = {
    mode: attrs.mode || 'full',
    tid: tid,
    tpl: tpl,
    d: stationery.formatLetterDate(attrs.date, attrs['start-date'] || attrs.startDate),
    fontStyle: 'font-family:' + fonts.getFontFamilyCss(fid) + ';color:' + tpl.inkColor + ';',
    alignVal: stationery.resolveAlign(attrs.align),
    title: attrs.title || '',
    text: attrs.text || '',
    place: attrs.place || '',
    myTint: attrs['my-tint'] || attrs.myTint || 'oat',
    dualNotes: resolvedDualNotes,
    resolvedDualNotes: resolvedDualNotes,
    photoUrl: attrs['photo-url'] || attrs.photoUrl || '',
    whoName: attrs['who-name'] || attrs.whoName || '',
    moodText: attrs['mood-text'] || attrs.moodText || '',
    journal: attrs.journal || null,
    journalEditable: Boolean(attrs['journal-editable']),
    journalSelection: attrs['journal-selection'] || '',
    journalDrag: null,
  };
  return renderChildren(_letterCardTree.children, childCtx, {});
}

function renderElement(node, ctx, templates) {
  const tplMap = templates || {};
  // wx:for 优先
  if ('wx:for' in node.attrs) {
    const listExpr = node.attrs['wx:for'].replace(/^\{\{|\}\}$/g, '');
    const list = evalExpr(listExpr, ctx) || [];
    const itemName = node.attrs['wx:for-item'] || 'item';
    const idxName = node.attrs['wx:for-index'] || 'index';

    let out = '';
    for (let k = 0; k < list.length; k += 1) {
      const sub = Object.assign(Object.create(null), ctx);
      sub[itemName] = list[k];
      sub[idxName] = k;
      out += renderElement(
        { type: 'element', tag: node.tag, attrs: stripLoopAttrs(node.attrs), children: node.children },
        sub,
        tplMap
      );
    }
    return out;
  }

  const tag = node.tag;

  // block 只是语法容器，不产生标签
  if (tag === 'block') return renderChildren(node.children, ctx, tplMap);

  if (tag === 'template' && 'is' in node.attrs) {
    const tplChildren = tplMap[node.attrs.is];
    if (!tplChildren) return '';
    const rawData = String(node.attrs.data || '').replace(/^\{\{|\}\}$/g, '').trim();
    const dataObj = rawData ? evalExpr('({' + rawData + '})', ctx) : {};
    const subCtx = Object.assign(Object.create(null), ctx, dataObj || {});
    return renderChildren(tplChildren, subCtx, tplMap);
  }

  // 属性求值（class/style 里的 {{}} 要换掉）
  const attrs = {};
  Object.keys(node.attrs).forEach(function (k) {
    if (k.indexOf('wx:') === 0) return;
    if (/^(bind|catch)/.test(k)) return;
    const v = node.attrs[k];
    if (v === true) {
      attrs[k] = true;
      return;
    }
    // 整个值只有一个表达式时保留类型（布尔 / 数字 / 对象）
    const whole = /^\{\{([\s\S]+)\}\}$/.exec(String(v).trim());
    if (whole) {
      attrs[k] = evalExpr(whole[1].trim(), ctx);
      return;
    }
    attrs[k] = interp(v, ctx);
  });

  if (tag === 'letter-card') {
    return renderLetterCard(attrs);
  }

  const cls = (attrs.class || '').trim();
  const style = String(attrs.style || '')
    .replace(/([\d.]+)rpx/g, function (_, n) {
      return (parseFloat(n) * 0.52).toFixed(2) + 'px';
    })
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;');

  if (tag === 'image' || tag === 'cover-photo') {
    let src = attrs.src || '';
    // WXML 里的 /images/... 是包内绝对路径，预览时转成相对文件路径
    if (src.indexOf('/images/') === 0) {
      src = path.relative(OUT, path.join(ROOT, src)).replace(/\\/g, '/');
    }
    if (tag === 'cover-photo') {
      const x = attrs.x === undefined ? 50 : Number(attrs.x);
      const y = attrs.y === undefined ? 50 : Number(attrs.y);
      return '<div class="' + cls + '" style="' + style + '"><img src="' + src +
        '" style="width:100%;aspect-ratio:16/9;object-fit:cover;object-position:' + x + '% ' + y + '%" /></div>';
    }
    const fit = attrs.mode === 'aspectFit' || attrs.mode === 'widthFix'
      ? 'contain'
      : attrs.mode === 'scaleToFill'
        ? 'fill'
        : 'cover';
    return (
      '<img src="' + src + '" class="' + cls + '" style="' + style +
      ';object-fit:' + fit + ';object-position:center"' +
      ' onerror="this.style.visibility=\'hidden\'" />'
    );
  }
  if (tag === 'input') {
    return (
      '<div class="' + cls + ' fake-input" style="' + style + '">' +
      (attrs.value || attrs.placeholder || '') +
      '</div>'
    );
  }
  if (tag === 'textarea') {
    return (
      '<div class="' + cls + ' fake-textarea" style="' + style + '">' +
      (attrs.value || attrs.placeholder || '') +
      '</div>'
    );
  }
  if (tag === 'switch') {
    // 必须尊重 checked —— 之前不管取值都画成"打开"，
    // 结果开关状态和文字描述对不上，白白浪费时间去查一个不存在的 bug。
    const raw = attrs.checked;
    // 现在 raw 能拿到真实的布尔值了
    const on = raw === true || raw === 'true';
    return '<span class="fake-switch' + (on ? ' is-on' : '') + '"></span>';
  }
  if (tag === 'picker') {
    return '<div class="' + cls + '" style="' + style + '">' + renderChildren(node.children, ctx, tplMap) + '</div>';
  }
  if (tag === 'button') {
    // 必须用真正的 <button> —— 微信的 button 有一堆默认样式
    // （padding / 背景 / 边框 / ::after），头像变形就是被这些挤的。
    // 之前这里渲染成 div，导致这类 bug 在预览里永远看不出来。
    return (
      '<button class="' + cls + '" style="' + style + '">' +
      renderChildren(node.children, ctx, tplMap) +
      '</button>'
    );
  }
  if (tag === 'scroll-view') {
    const extra = attrs['scroll-x'] || attrs['scroll-y'] ? 'overflow:auto;' : '';
    return (
      '<div class="' + cls + '" style="' + style + ';' + extra + '">' +
      renderChildren(node.children, ctx, tplMap) +
      '</div>'
    );
  }
  if (tag === 'text') {
    return '<span class="' + cls + '" style="' + style + '">' + renderChildren(node.children, ctx, tplMap) + '</span>';
  }

  // view 及其他
  return (
    '<div class="' + cls + '" style="' + style + '">' +
    renderChildren(node.children, ctx, tplMap) +
    '</div>'
  );
}

function stripLoopAttrs(attrs) {
  const out = {};
  Object.keys(attrs).forEach(function (k) {
    if (k.indexOf('wx:for') === 0) return;
    out[k] = attrs[k];
  });
  return out;
}

// ======================================================================
// 三、样式
// ======================================================================

/**
 * rpx -> px。390px 宽的屏，750rpx 对应 390px，所以 1rpx = 0.52px。
 *
 * 把微信的 page 元素选择器替换为 body，保留 .page 等类名。
 */
function convertCss(css) {
  return css
    .replace(/([\d.]+)rpx/g, function (_, n) {
      return (parseFloat(n) * 0.52).toFixed(2) + 'px';
    })
    .replace(/(^|[\s,}])page(?=\s*[\s>{,.#:\[])/g, '$1body');
}

// ======================================================================
// 四、预览数据
// ======================================================================

const theme = require('../utils/theme.js');
const FIXTURES = require('./fixtures.js');

// ======================================================================
// 五、输出
// ======================================================================

const TAB_COMPONENTS = {
  home: true,
  calendar: true,
  timeline: true,
  album: true,
  schedule: true,
};

const PAGE_CSS = {
  home: 'components/tab-home/tab-home.wxss',
  schedule: 'components/tab-schedule/tab-schedule.wxss',
  timeline: 'components/tab-timeline/tab-timeline.wxss',
  album: 'components/tab-album/tab-album.wxss',
  'album-detail': 'pages/album-detail/album-detail.wxss',
  calendar: 'components/tab-calendar/tab-calendar.wxss',
  pair: 'pages/pair/pair.wxss',
  mine: 'pages/mine/mine.wxss',
  message: 'pages/message/message.wxss',
  'status-history': 'pages/status-history/status-history.wxss',
  letter: 'pages/letter/letter.wxss',
  footprint: 'pages/footprint/footprint.wxss',
};

const TAB_INDEX = { home: 0, calendar: 1, timeline: 2, album: 3, schedule: 4 };
const TAB_LIST = [
  { key: 'home', text: '首页' },
  { key: 'calendar', text: '日子' },
  { key: 'timeline', text: '时光' },
  { key: 'album', text: '相册' },
  { key: 'schedule', text: '课表' },
];

function build(name, fixture) {
  const page = fixture.page;
  const wxmlPath = TAB_COMPONENTS[page]
    ? path.join(ROOT, 'components', 'tab-' + page, 'tab-' + page + '.wxml')
    : path.join(ROOT, 'pages', page, page + '.wxml');
  const wxml = readWxml(wxmlPath);
  const tree = parseWxml(wxml);

  const skin = theme.applyFromProfile({ momoTheme: fixture.data.myTheme, momoSkin: fixture.data.skinKey });
  const conceptLayout = theme.hasConceptLayout(skin.skinKey);
  const ctx = Object.assign({
    conceptLayout: conceptLayout,
    coverNames: '木木 & 小弦',
    coverDate: skin.skinKey === 'press' ? '2026.11.20　周五' : '11月20日 · 周五',
  }, skin, fixture.data);

  let body = renderChildren(tree.children, ctx);

  let css = fs.readFileSync(path.join(ROOT, 'app.wxss'), 'utf8');
  css = css.replace(/@import "(\.\/styles\/[^"]+\.wxss)";/g, function (_, file) {
    return fs.readFileSync(path.join(ROOT, file), 'utf8');
  });
  const pageCss = PAGE_CSS[page];
  if (pageCss && fs.existsSync(path.join(ROOT, pageCss))) {
    css += '\n' + fs.readFileSync(path.join(ROOT, pageCss), 'utf8');
  }
  if (page === 'timeline' || page === 'letter') {
    css += '\n' + fs.readFileSync(path.join(ROOT, 'components', 'letter-card', 'letter-card.wxss'), 'utf8');
  }

  if (TAB_INDEX[page] !== undefined) {
    const d = ctx;
    const hidden = Boolean(d.statusSheet || d.editing || d.editingSchedule || d.composing || d.viewing || d.naming);
    const activeTab = TAB_INDEX[page];
    const shell = Object.assign({}, ctx, { tabs: TAB_LIST, activeTab: activeTab, tabBarHidden: hidden });
    const nav = renderChildren(parseWxml(readWxml(path.join(ROOT, 'pages', 'main', 'tabbar.wxml'))).children, shell);
    if (conceptLayout) {
      const header = renderChildren(parseWxml(readWxml(path.join(ROOT, 'pages', 'main', 'concept-header.wxml'))).children, shell);
      body = header + '<div class="main-swiper">' + body + '</div>' + nav;
    } else {
      body += nav;
    }
    css += '\n' + fs.readFileSync(path.join(ROOT, 'pages', 'main', 'main.wxss'), 'utf8');
    css += '\nhtml,body,.tab-pane,.tab-scroll{height:auto!important;overflow:visible!important;}';
    css += '\nbody.main-shell{width:390px;}.tab-pane .fab{position:fixed;}';
    css += '\nbody.main-shell.concept-phone{height:100vh!important;overflow:hidden!important;min-height:0;}' +
      '.concept-phone .main-swiper{overflow:hidden;}' +
      '.concept-phone .tab-pane{height:100%!important;overflow:hidden!important;}' +
      '.concept-phone .tab-scroll{height:100%!important;overflow:auto!important;scrollbar-width:none;}';
  }

  const html =
    '<!DOCTYPE html>\n<html><head><meta charset="utf-8">\n' +
    '<style>\n' +
    'html,body{margin:0;padding:0;width:390px;}\n' +
    'body{min-height:640px;}\n' +
    // 小程序里 view/text/button 等都吃到了全局 border-box；
    // 预览里换成 div/span 的补一条通配规则
    '*,*::before,*::after{box-sizing:border-box;}\n' +
    // ---- 模拟微信 button 的默认样式（顺序要在 app.wxss 之前）----
    // 这些默认值就是头像被压变形、按钮撑破卡片的元凶，
    // 必须复现出来，否则预览永远是"看起来没问题"。
    'button{position:relative;display:block;margin-left:auto;margin-right:auto;' +
    'padding:0 14px;box-sizing:border-box;font-size:18px;text-align:center;' +
    'text-decoration:none;line-height:2.55;border-radius:5px;overflow:hidden;' +
    'color:#000;background-color:#f8f8f8;border:1px solid #e0e0e0;}\n' +
    'button::after{content:" ";position:absolute;left:0;top:0;right:0;bottom:0;' +
    'border:1px solid rgba(0,0,0,.2);border-radius:10px;}\n' +
    'img{display:block;}\n' +
    'img[src=""]{visibility:hidden;}\n' +
    '.fake-input{display:flex;align-items:center;}\n' +
    '.fake-textarea{display:block;}\n' +
    '.fake-switch{display:inline-block;width:44px;height:26px;border-radius:13px;background:#e2e8f2;flex-shrink:0;position:relative;}\n' +
    '.fake-switch::after{content:"";position:absolute;top:2px;left:2px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2);}\n' +
    '.fake-switch.is-on{background:#5b8fd9;}\n' +
    '.fake-switch.is-on::after{left:20px;}\n' +
    convertCss(css) +
    '\n</style></head>\n<body' +
    (TAB_INDEX[page] !== undefined
      ? ' class="main-shell app-skin skin-' + ctx.skinKey + ' tone-' + ctx.myTint +
        (conceptLayout ? ' concept-phone ' + (ctx.skinKey === 'press' ? 'press-paper' : ctx.skinKey) : '') +
        '" style="' + ctx.themeStyle + '"'
      : '') +
    '>' + body + '</body></html>';

  fs.writeFileSync(path.join(OUT, name + '.html'), html);
  return html.length;
}

console.log('渲染预览：');
const previews = Object.keys(FIXTURES.LIST);
previews.forEach(function (name) {
  const size = build(name, FIXTURES.LIST[name]);
  console.log('  ' + name.padEnd(18) + ' ' + (size / 1024).toFixed(1) + ' KB');
});
const links = previews.map(function (name) {
  return '<li><a href="' + name + '.html">' + name + '</a></li>';
}).join('\n');
fs.writeFileSync(path.join(OUT, 'index.html'),
  '<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
  '<title>With ME 页面预览</title><h1>With ME 页面预览</h1><ul>' + links + '</ul></html>');
console.log('\n用浏览器打开 tools/preview/index.html 看总览');
