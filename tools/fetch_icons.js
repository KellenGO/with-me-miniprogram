#!/usr/bin/env node
/**
 * 从 Tabler Icons 官方仓库取图标，渲染成小程序能用的 PNG。
 *
 * 为什么不直接把 SVG 塞进小程序：image 组件对 SVG 支持不稳定，
 * tabBar 则完全不支持 SVG。所以统一转成 PNG。
 *
 * 依赖：tools/node_modules/sharp（自带 librsvg）
 * 用法：node tools/fetch_icons.js
 *
 * 维护提醒：只放**真的用得到**的图标。小程序主包有 2MB 上限。
 * 加完图后跑 node tools/check.js，它会列出没人引用的图。
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const BASE_TABLER = 'https://raw.githubusercontent.com/tabler/tabler-icons/main/icons/outline/';
const BASE_LUCIDE = 'https://raw.githubusercontent.com/lucide-icons/lucide/main/icons/';

// 配色和 app.wxss 里的变量一一对应，改配色时两处一起改
const GREY = '#181d26'; // tabBar 未选中：纯黑高对比（适配 Liquid Glass 亮面）
const ACCENT = '#5b8fd9'; // 主色：--primary
const PINK = '#ee8aa6'; // 情感色：--pink
const PINK_DEEP = '#c25e7e'; // 深粉：--pink-deep
const INK = '#242b3a'; // 深色：--ink
const MUTED = '#99a3b8'; // 弱化色：--ink-soft
const WHITE = '#ffffff';

/**
 * 每个板块只用一个图形符号（统一选用 Lucide 图标）。
 *
 * 规则：tabBar 和页面标题**共用同一个图标名**，只是尺寸和颜色不同。
 * tools/check.js 会检查两者是否一致，防止再出现「底部是照片、标题是活页夹」。
 */
const TABS = [
  { key: 'home', icon: 'house-heart', svg: 'house-heart', source: 'lucide' },
  { key: 'calendar', icon: 'calendar-heart', svg: 'calendar-heart', source: 'lucide' },
  { key: 'timeline', icon: 'notebook-pen', svg: 'notebook-pen', source: 'lucide' },
  { key: 'album', icon: 'images', svg: 'images', source: 'lucide' },
  { key: 'schedule', icon: 'layout-grid', svg: 'layout-grid', source: 'lucide' },
];

/** tabBar（81px 两态）+ 页头（64px 主题色，首页没有页头）。 */
const tabJobs = [];
TABS.forEach(function (t) {
  tabJobs.push({
    name: t.svg,
    source: t.source || 'tabler',
    out: 'tab/' + t.key,
    sizes: [
      [81, 'grey', GREY],
      [81, 'on', ACCENT],
    ],
  });
  if (t.key !== 'home') {
    tabJobs.push({
      name: t.svg,
      source: t.source || 'tabler',
      out: 'ic/tab-' + t.key,
      sizes: [[64, 'accent', ACCENT]],
    });
  }
});

/**
 * 状态图标：白天在干嘛、晚上在干嘛、什么心情。
 * 每个图标出蓝 / 粉两套 —— 自己用蓝，Ta 用粉，和头像色对应。
 */
const STATUS_ICONS = [
  'ball-basketball', 'bath', 'bed', 'bike',
  'book', 'briefcase', 'bus', 'cake',
  'camera', 'cat', 'code', 'coffee',
  'device-gamepad-2', 'device-tv', 'flame', 'headphones',
  'heart', 'message-dots', 'mood-crazy-happy', 'moon-stars',
  'movie', 'music', 'pencil', 'plant-2',
  'run', 'school', 'shopping-cart', 'soup',
  'sparkles', 'sun', 'users', 'walk',
  'zzz',
];

const statusJobs = STATUS_ICONS.map(function (name) {
  return {
    name: name,
    out: 'st/' + name,
    sizes: [
      [64, 'accent', ACCENT],
      [64, 'pink', PINK],
    ],
  };
});

/** 页面内零散图标（优先 Lucide，与导航栏风格一致）。 */
const ICON_JOBS = [
  { name: 'plus', source: 'lucide', out: 'ic/plus', sizes: [[64, 'white', WHITE]] },
  { name: 'chevron-right', source: 'lucide', out: 'ic/chevron', sizes: [[64, 'ink', INK]] },
  { name: 'chevron-left', source: 'lucide', out: 'ic/chevron-left', sizes: [[64, 'ink', INK]] },
  { name: 'x', source: 'lucide', out: 'ic/close', sizes: [[64, 'ink', INK]] },
  { name: 'calendar-days', source: 'lucide', out: 'ic/calendar', sizes: [[64, 'ink', INK]] },
  { name: 'camera', source: 'lucide', out: 'ic/camera', sizes: [[64, 'ink', INK]] },
  { name: 'image', source: 'lucide', out: 'ic/photo', sizes: [[64, 'ink', INK]] },
  { name: 'image-plus', source: 'lucide', out: 'ic/photo-plus', sizes: [[64, 'accent', ACCENT]] },
  { name: 'clock', source: 'lucide', out: 'ic/clock', sizes: [[64, 'accent', ACCENT], [64, 'pink', PINK]] },
  { name: 'list', source: 'lucide', out: 'ic/list', sizes: [[64, 'accent', ACCENT], [64, 'pink', PINK]] },
  { name: 'users', source: 'lucide', out: 'ic/users', sizes: [[64, 'accent', ACCENT]] },
  { name: 'alert-circle', out: 'ic/alert', sizes: [[64, 'accent', ACCENT]] },
  { name: 'mood-smile', out: 'ic/mood', sizes: [[64, 'accent', ACCENT]] },
  { name: 'eye-off', source: 'lucide', out: 'ic/eye-off', sizes: [[64, 'ink', INK], [64, 'pink', PINK_DEEP]] },
  { name: 'pin', source: 'lucide', style: 'filled', out: 'ic/pin', sizes: [[64, 'accent', ACCENT], [64, 'ink', INK]] },
  { name: 'hourglass', source: 'lucide', out: 'ic/hourglass', sizes: [[64, 'accent', ACCENT], [64, 'pink', PINK_DEEP]] },
  { name: 'heart', source: 'lucide', out: 'ic/heart', sizes: [[64, 'pink', PINK]] },
  { name: 'heart', source: 'lucide', style: 'filled', out: 'ic/heart-filled', sizes: [[64, 'pink', PINK]] },
  { name: 'repeat', source: 'lucide', out: 'ic/repeat', sizes: [[64, 'accent', ACCENT]] },
  { name: 'sparkles', source: 'lucide', out: 'ic/sparkles', sizes: [[64, 'pink', PINK]] },
  { name: 'trash', source: 'lucide', out: 'ic/trash', sizes: [[64, 'pink', PINK_DEEP]] },
  { name: 'pencil', source: 'lucide', out: 'ic/pencil', sizes: [[64, 'muted', MUTED]] },
  { name: 'eraser', source: 'lucide', out: 'ic/eraser', sizes: [[64, 'accent', ACCENT]] },
  { name: 'rotate-ccw', source: 'lucide', out: 'ic/restore', sizes: [[64, 'accent', ACCENT]] },
  { name: 'wand-sparkles', source: 'lucide', out: 'ic/wand', sizes: [[64, 'accent', ACCENT]] },
  { name: 'cloud-check', source: 'lucide', out: 'ic/cloud-check', sizes: [[64, 'accent', ACCENT]] },
  { name: 'cloud-off', source: 'lucide', out: 'ic/cloud-off', sizes: [[64, 'pink', PINK_DEEP]] },
  // 留言用
  { name: 'message-circle-heart', source: 'lucide', out: 'ic/message', sizes: [[64, 'accent', ACCENT], [64, 'pink', PINK]] },
  { name: 'send', source: 'lucide', out: 'ic/send', sizes: [[64, 'white', WHITE]] },
];

const JOBS = [...tabJobs, ...ICON_JOBS, ...statusJobs];

function get(url) {
  return new Promise(function (resolve, reject) {
    https
      .get(url, { headers: { 'User-Agent': 'with-me-icon-fetch' } }, function (res) {
        if (res.statusCode === 301 || res.statusCode === 302) {
          return get(res.headers.location).then(resolve, reject);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(url + ' -> HTTP ' + res.statusCode));
        }
        let data = '';
        res.setEncoding('utf8');
        res.on('data', function (c) {
          data += c;
        });
        res.on('end', function () {
          resolve(data);
        });
      })
      .on('error', reject);
  });
}

/** 换成具体颜色；Lucide 调整为轻盈细腻描边（导航 1.35 / 界面 1.5），Tabler 设为 1.4，filled 填充主色。 */
function recolor(svg, color, job) {
  let out = svg.replace(/<!--[\s\S]*?-->/g, '');
  out = out.replace(/currentColor/g, color);
  out = out.replace(/(<svg[^>]*?)\s*width="24"/, '$1');
  out = out.replace(/(<svg[^>]*?)\s*height="24"/, '$1');
  if (job && job.source === 'lucide') {
    const sw = job.out && job.out.indexOf('tab/') === 0 ? '1.35' : '1.5';
    out = out.replace(/stroke-width="[^"]*"/, 'stroke-width="' + sw + '"');
    if (job.style === 'filled') {
      out = out.replace(/fill="none"/, 'fill="' + color + '"');
    }
    return out;
  }
  out = out.replace(/(<svg[^>]*?)>/, function (m, head) {
    if (/stroke-width=/.test(head)) return m;
    return head + ' stroke-width="1.4">';
  });
  return out;
}

(async function main() {
  const cacheDir = path.join(__dirname, '_svg');
  if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir);

  const cache = {};
  let ok = 0;
  let fail = 0;

  for (const job of JOBS) {
    const srcTag = job.source === 'lucide' ? 'lucide-' : '';
    const cacheKey = srcTag + (job.style ? job.style + '-' + job.name : job.name);
    let svg = cache[cacheKey];
    if (!svg) {
      const file = path.join(cacheDir, cacheKey + '.svg');
      if (fs.existsSync(file)) {
        svg = fs.readFileSync(file, 'utf8');
      } else {
        try {
          const base =
            job.source === 'lucide'
              ? BASE_LUCIDE
              : job.style === 'filled'
                ? BASE_TABLER.replace('/outline/', '/filled/')
                : BASE_TABLER;
          svg = await get(base + job.name + '.svg');
          fs.writeFileSync(file, svg);
        } catch (e) {
          console.error('下载失败 ' + job.name + ': ' + e.message);
          fail += 1;
          continue;
        }
      }
      cache[cacheKey] = svg;
    }

    for (const spec of job.sizes) {
      const size = spec[0];
      const suffix = spec[1];
      const color = spec[2];
      const outPath = path.join(ROOT, 'images', job.out + '-' + suffix + '.png');
      const dir = path.dirname(outPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      await sharp(Buffer.from(recolor(svg, color, job)))
        .resize(size, size, {
          fit: 'contain',
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .png({ compressionLevel: 9 })
        .toFile(outPath);
      ok += 1;
    }
  }

  console.log('生成 ' + ok + ' 个图标，失败 ' + fail);
  console.log('接着跑 node tools/check.js 看看有没有多出来的图');
})();
