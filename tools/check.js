/**
 * 静态自检：改版时最容易犯的三类错，让脚本替我们盯着。
 *
 * 1. WXML 引用了不存在的图标
 * 2. 绑定的事件方法没在 js 里定义
 * 3. 图片目录里躺着没人用的图标（小程序包有 2MB 上限，不能堆垃圾）
 *
 * 用法：node tools/check.js
 */

const fs = require('fs');
const path = require('path');

let problems = 0;

function fail(msg) {
  console.log('  ✘ ' + msg);
  problems += 1;
}

/** 从 WXML 里把图标引用抠出来。 */
function scanIcons(wxml) {
  const staticIcons = [];
  const dynamic = []; // { folder, suffix }

  let m;
  // 静态：src="/images/xxx/yyy.png"
  const staticRe = /src="(\/images\/[^"{}]+)"/g;
  while ((m = staticRe.exec(wxml)) !== null) staticIcons.push(m[1]);

  // 动态：src="/images/st/{{icon}}-accent.png"
  // 也可能有两段变量：/images/st/{{icon}}-{{tint}}.png
  // 注意别用 [^"{}]* 去匹配固定段 —— 里面带 .png 的点会被漏掉
  const dynRe = /src="\/images\/(\w+)\/([^"]*)"/g;
  while ((m = dynRe.exec(wxml)) !== null) {
    const rest = m[2];
    if (rest.indexOf('{{') < 0) continue; // 纯静态的上面已经收过了
    dynamic.push({ folder: m[1], suffix: rest });
  }
  return { staticIcons, dynamic };
}

const pageDirs = fs.readdirSync('pages');
const allStatic = [];
const allDynamic = [];

// ---------- 1 & 2：页面级检查 ----------
pageDirs.forEach(function (dir) {
  const base = path.join('pages', dir, dir);
  if (!fs.existsSync(base + '.wxml')) return;

  const wxml = fs.readFileSync(base + '.wxml', 'utf8');
  const js = fs.readFileSync(base + '.js', 'utf8');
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

  // 事件方法必须存在
  const handlerRe = /(?:bind|catch):?[a-z]+="([A-Za-z_$][\w$]*)"/g;
  const seen = {};
  while ((m = handlerRe.exec(wxml)) !== null) seen[m[1]] = true;

  Object.keys(seen).forEach(function (fn) {
    // 方法可能写成 fn: function / fn( / async fn(
    const def = new RegExp('(^|[\\s,{])' + fn + '\\s*[:(]', 'm');
    if (!def.test(js)) fail(base + '.js 缺少方法 ' + fn + '()');
  });
});

// ---------- 3：动态图标必须有对应颜色的版本 ----------
/**
 * 动态路径里如果有「全部变量 + 固定后缀」，就能静态推断需要的颜色。
 * 但像 /images/st/{{icon}}-{{tint}}.png 这种，变量本身就是取值的，
 * 无法从模板推出需要哪些文件 —— 只能退而检查「该目录下颜色版本是否成对」，
 * 提示有缺的，不报错。
 */
const dynNames = {};
allDynamic.forEach(function (d) {
  const colorMatch = /^-(\w+)\.png$/.exec(d.suffix);
  if (!colorMatch) return;
  const key = d.folder + '|' + d.suffix;
  dynNames[key] = d;
});

// 变量里含颜色的情况：所有图标都要有这些颜色
const varColors = {};
allDynamic.forEach(function (d) {
  // 后缀里除 .png 之外还含 {{}}，说明颜色（或整个文件名）是变量
  const withoutExt = d.suffix.replace(/\.png$/, '');
  if (/\{\{/.test(withoutExt)) {
    varColors[d.folder] = true;
  }
});

Object.keys(dynNames).forEach(function (key) {
  const d = dynNames[key];
  const color = /^-(\w+)\.png$/.exec(d.suffix)[1];
  const iconDir = path.join('images', d.folder);
  if (!fs.existsSync(iconDir)) return;

  // 该目录下每个图标都应有这个颜色的版本
  const names = {};
  fs.readdirSync(iconDir).forEach(function (f) {
    const mm = /^(.+)-(\w+)\.png$/.exec(f);
    if (mm) names[mm[1]] = true;
  });

  Object.keys(names).forEach(function (name) {
    const want = path.join(iconDir, name + '-' + color + '.png');
    if (!fs.existsSync(want)) {
      fail(
        'images/' + d.folder + '/' + name + ' 缺 ' + color + ' 版本（被动态图标引用）'
      );
    }
  });
});

// 颜色是变量的目录：检查每个图标是否两套色都齐
Object.keys(varColors).forEach(function (folder) {
  const iconDir = path.join('images', folder);
  if (!fs.existsSync(iconDir)) return;
  const names = {};
  fs.readdirSync(iconDir).forEach(function (f) {
    const mm = /^(.+)-(\w+)\.png$/.exec(f);
    if (!mm) return;
    if (!names[mm[1]]) names[mm[1]] = {};
    names[mm[1]][mm[2]] = true;
  });
  Object.keys(names).forEach(function (name) {
    const colors = Object.keys(names[name]);
    if (colors.length < 2) {
      console.log(
        '  · images/' + folder + '/' + name + ' 只有 ' + colors.join('/') +
        ' 版本（模板里颜色是变量，可能缺一套）'
      );
    }
  });
});

// ---------- 4：app.json ----------
const app = JSON.parse(fs.readFileSync('app.json', 'utf8'));

app.pages.forEach(function (p) {
  ['js', 'json', 'wxml', 'wxss'].forEach(function (ext) {
    if (!fs.existsSync(p + '.' + ext)) {
      fail('app.json 注册了 ' + p + '，但没有 ' + p + '.' + ext);
    }
  });
});

((app.tabBar && app.tabBar.list) || []).forEach(function (item) {
  [item.iconPath, item.selectedIconPath].forEach(function (p) {
    if (p && !fs.existsSync(p)) fail('tabBar 图标不存在: ' + p);
    if (p) allStatic.push(p);
  });
  if (app.pages.indexOf(item.pagePath) < 0) {
    fail('tabBar 的 ' + item.pagePath + ' 没在 pages 里注册');
  }
});

// ---------- 5：没人用的图标 ----------
/**
 * 怎么判断「没人用」：
 *   静态引用 -> 精确匹配
 *   动态引用且后缀固定颜色（如 {{icon}}-accent.png）-> 该颜色的全部保留
 *   动态引用且颜色本身是变量（如 {{icon}}-{{tint}}.png）-> 整个目录都保留
 *      （模板里看不出会用到哪一套色，删了就是删错）
 */
const keep = {};
allStatic.forEach(function (p) {
  keep[p.replace(/\\/g, '/')] = true;
});

// 整个目录都得保留的
const keepWholeDir = {};
Object.keys(varColors).forEach(function (folder) {
  keepWholeDir['images/' + folder] = true;
});

allDynamic.forEach(function (d) {
  const colorMatch = /^-(\w+)\.png$/.exec(d.suffix);
  if (!colorMatch) return;
  const iconDir = path.join('images', d.folder);
  if (!fs.existsSync(iconDir)) return;
  fs.readdirSync(iconDir).forEach(function (f) {
    if (f.endsWith('-' + colorMatch[1] + '.png')) {
      keep[(iconDir + '/' + f).replace(/\\/g, '/')] = true;
    }
  });
});

let unused = 0;
['images/tab', 'images/ic', 'images/st'].forEach(function (dir) {
  if (!fs.existsSync(dir)) return;
  // 颜色是变量的目录，一张都不许动
  if (keepWholeDir[dir.replace(/\\/g, '/')]) return;
  fs.readdirSync(dir).forEach(function (f) {
    if (!f.endsWith('.png')) return;
    const rel = (dir + '/' + f).replace(/\\/g, '/');
    if (!keep[rel]) {
      console.log('  · 未被引用: ' + rel);
      unused += 1;
    }
  });
});

// ---------- 6：页头图标必须和 tabBar 同源 ----------
/**
 * 同一个板块在 tabBar 和页面标题里必须是同一个图形。
 * 之前出过「底部相册是照片、标题是活页夹」的混乱，
 * 这条检查就是防止再犯。
 */
const tabIconMap = {};
((app.tabBar && app.tabBar.list) || []).forEach(function (item) {
  // images/tab/album-grey.png -> album
  const m = /images\/tab\/.+-(\w+)\.png$/.exec(item.iconPath || '');
  if (m) tabIconMap[item.pagePath] = (item.iconPath.match(/tab\/(.+)-\w+\.png/) || [])[1];
});

/** 没有页头的页面：首页顶部直接是大卡片，不需要 phead。 */
const NO_HEADER = { 'pages/home/home': true };

app.pages.forEach(function (p) {
  const icon = tabIconMap[p];
  if (!icon || NO_HEADER[p]) return;

  const wxmlPath = p + '.wxml';
  if (!fs.existsSync(wxmlPath)) return;
  const wxml = fs.readFileSync(wxmlPath, 'utf8');

  const headRe = /class="phead__ic" src="\/images\/ic\/tab-(\w+?)-accent\.png"/;
  const m = headRe.exec(wxml);
  if (!m) {
    fail(p + '.wxml 的页头没有用同源图标（期望 /images/ic/tab-' + icon + '-accent.png）');
    return;
  }
  if (m[1] !== icon) {
    fail(
      p + '.wxml 页头图标是 tab-' + m[1] + '，但 tabBar 是 ' + icon + '，对不上'
    );
  }
});


// ---------- 7：状态图标必须存在 ----------
/**
 * utils/status.js 里声明的每个 icon，都必须在 images/st/ 下有
 * 蓝 / 粉两套 —— 状态面板按 kind 查图标，缺一个就是空白方块。
 */
const statusSrc = fs.readFileSync('utils/status.js', 'utf8');
const statusIcons = [];
const iconRe = /icon:\s*'([^']+)'/g;
let im;
while ((im = iconRe.exec(statusSrc)) !== null) statusIcons.push(im[1]);

statusIcons.forEach(function (name) {
  ['accent', 'pink'].forEach(function (color) {
    const f = 'images/st/' + name + '-' + color + '.png';
    if (!fs.existsSync(f)) {
      fail('utils/status.js 用了图标 ' + name + '，但缺 ' + f);
    }
  });
});

if (problems === 0) {
  console.log('✔ 引用与方法检查通过' + (unused ? '（有 ' + unused + ' 张闲置图，可删）' : ''));
} else {
  console.log('\n共 ' + problems + ' 个问题');
  process.exitCode = 1;
}
