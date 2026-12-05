/**
 * 从 Tabler Icons / Lucide Icons 官方仓库取图标，渲染成小程序能用的 PNG。
 *
 * 为什么不直接把 SVG 塞进小程序：image 组件对 SVG 支持不稳定，
 * 所以统一在构建脚本中转为高分辨率透明底 PNG。
 *
 * 依赖：tools/node_modules/sharp（自带 librsvg）
 * 用法：node tools/fetch_icons.js
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const sharp = require('sharp');
const theme = require('../utils/theme.js');
const ledgerIcons = require('../utils/ledger-icons.js');

const ROOT = path.resolve(__dirname, '..');
const BASE_TABLER = 'https://raw.githubusercontent.com/tabler/tabler-icons/main/icons/outline/';
const BASE_LUCIDE = 'https://raw.githubusercontent.com/lucide-icons/lucide/main/icons/';

const GREY = '#7A6C63';
const PINK_DEEP = '#A85861';
const PINK_MAIN = '#C4757B';
const INK = '#3D312B';
const MUTED = '#A39488';
const WHITE = '#ffffff';

const THEME_SIZES_64 = theme.THEME_LIST.map(function (t) {
  return [64, t.tint, t.primary];
});

const THEME_SIZES_81 = theme.THEME_LIST.map(function (t) {
  return [81, t.tint, t.primary];
});

const TABS = [
  { key: 'home', icon: 'house-heart', svg: 'house-heart', source: 'lucide' },
  { key: 'calendar', icon: 'calendar-heart', svg: 'calendar-heart', source: 'lucide' },
  { key: 'timeline', icon: 'notebook-pen', svg: 'notebook-pen', source: 'lucide' },
  { key: 'album', icon: 'images', svg: 'images', source: 'lucide' },
  { key: 'schedule', icon: 'layout-grid', svg: 'layout-grid', source: 'lucide' },
];

const tabJobs = [];
TABS.forEach(function (t) {
  tabJobs.push({
    name: t.svg,
    source: t.source || 'tabler',
    out: 'tab/' + t.key,
    sizes: [[81, 'grey', GREY]].concat(THEME_SIZES_81),
  });
  if (t.key !== 'home') {
    tabJobs.push({
      name: t.svg,
      source: t.source || 'tabler',
      out: 'ic/tab-' + t.key,
      sizes: THEME_SIZES_64,
    });
  }
});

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
    sizes: THEME_SIZES_64,
  };
});

/** 页面内零散图标（优先 Lucide，与导航栏风格一致）。 */
const ICON_JOBS = [
  { name: 'plus', source: 'lucide', out: 'ic/plus', sizes: [[64, 'white', WHITE]] },
  { name: 'check', source: 'lucide', out: 'ic/check', sizes: [[64, 'white', WHITE]] },
  { name: 'chevron-right', source: 'lucide', out: 'ic/chevron', sizes: [[64, 'ink', INK]] },
  { name: 'chevron-left', source: 'lucide', out: 'ic/chevron-left', sizes: [[64, 'ink', INK]] },
  { name: 'x', source: 'lucide', out: 'ic/close', sizes: [[64, 'ink', INK]] },
  { name: 'calendar-days', source: 'lucide', out: 'ic/calendar', sizes: [[64, 'ink', INK]] },
  { name: 'camera', source: 'lucide', out: 'ic/camera', sizes: [[64, 'ink', INK]] },
  { name: 'image', source: 'lucide', out: 'ic/photo', sizes: [[64, 'ink', INK]] },
  { name: 'image-plus', source: 'lucide', out: 'ic/photo-plus', sizes: THEME_SIZES_64 },
  { name: 'clock', source: 'lucide', out: 'ic/clock', sizes: THEME_SIZES_64 },
  { name: 'list', source: 'lucide', out: 'ic/list', sizes: THEME_SIZES_64 },
  { name: 'users', source: 'lucide', out: 'ic/users', sizes: THEME_SIZES_64 },
  { name: 'alert-circle', out: 'ic/alert', sizes: THEME_SIZES_64 },
  { name: 'eye-off', source: 'lucide', out: 'ic/eye-off', sizes: [[64, 'ink', INK], [64, 'pink', PINK_DEEP]] },
  { name: 'pin', source: 'lucide', style: 'filled', out: 'ic/pin', sizes: [[64, 'ink', INK]].concat(THEME_SIZES_64) },
  { name: 'pin', source: 'lucide', out: 'ic/pin-line', sizes: [[64, 'white', WHITE]].concat(THEME_SIZES_64) },
  { name: 'map-pin', source: 'lucide', out: 'ic/map-pin', sizes: THEME_SIZES_64 },
  { name: 'hourglass', source: 'lucide', out: 'ic/hourglass', sizes: [[64, 'pink', PINK_DEEP]].concat(THEME_SIZES_64) },
  { name: 'heart', source: 'lucide', out: 'ic/heart', sizes: [[64, 'pink', PINK_MAIN]] },
  { name: 'repeat', source: 'lucide', out: 'ic/repeat', sizes: THEME_SIZES_64 },
  { name: 'sparkles', source: 'lucide', out: 'ic/sparkles', sizes: [[64, 'pink', PINK_MAIN]] },
  { name: 'trash', source: 'lucide', out: 'ic/trash', sizes: [[64, 'pink', PINK_DEEP]] },
  { name: 'pencil', source: 'lucide', out: 'ic/pencil', sizes: [[64, 'muted', MUTED], [64, 'white', WHITE]] },
  { name: 'eraser', source: 'lucide', out: 'ic/eraser', sizes: THEME_SIZES_64 },
  { name: 'rotate-ccw', source: 'lucide', out: 'ic/restore', sizes: THEME_SIZES_64 },
  { name: 'wand-sparkles', source: 'lucide', out: 'ic/wand', sizes: THEME_SIZES_64 },
  { name: 'cloud-check', source: 'lucide', out: 'ic/cloud-check', sizes: THEME_SIZES_64 },
  { name: 'cloud-off', source: 'lucide', out: 'ic/cloud-off', sizes: [[64, 'pink', PINK_DEEP]] },
  { name: 'message-circle-heart', source: 'lucide', out: 'ic/message', sizes: THEME_SIZES_64 },
  { name: 'send', source: 'lucide', out: 'ic/send', sizes: [[64, 'white', WHITE]] },
  { name: 'sliders-horizontal', source: 'lucide', out: 'ic/sliders', sizes: [[64, 'ink', INK]].concat(THEME_SIZES_64) },
  { name: 'palette', source: 'lucide', out: 'ic/palette', sizes: THEME_SIZES_64 },
  { name: 'mars', source: 'lucide', out: 'ic/mars', sizes: [[64, 'ink', INK], [64, 'white', WHITE]].concat(THEME_SIZES_64) },
  { name: 'venus', source: 'lucide', out: 'ic/venus', sizes: [[64, 'ink', INK], [64, 'white', WHITE]].concat(THEME_SIZES_64) },
  { name: 'download', source: 'lucide', out: 'ic/download', sizes: [[64, 'ink', INK]] },
  { name: 'type', source: 'lucide', out: 'ic/font', sizes: [[64, 'ink', INK]] },
  { name: 'text-align-start', source: 'lucide', out: 'ic/align-left', sizes: [[64, 'ink', INK]] },
  { name: 'text-align-center', source: 'lucide', out: 'ic/align-center', sizes: [[64, 'ink', INK]] },
  { name: 'layout-template', source: 'lucide', out: 'ic/template', sizes: [[64, 'ink', INK], [64, 'white', WHITE]] },
  { name: 'eye', source: 'lucide', out: 'ic/eye', sizes: [[64, 'ink', INK], [64, 'white', WHITE]] },
  { name: 'heart-handshake', source: 'lucide', out: 'ic/promise', sizes: [[64, 'white', WHITE]].concat(THEME_SIZES_64) },
  { name: 'badge-check', source: 'lucide', out: 'ic/stamp', sizes: THEME_SIZES_64 },
  { name: 'wallet', source: 'lucide', out: 'ic/ledger', sizes: THEME_SIZES_64 },
  { name: 'folder', source: 'lucide', out: 'ic/folder', sizes: THEME_SIZES_64 },
  { name: 'mic', source: 'lucide', out: 'ic/mic', sizes: [[64, 'ink', INK], [64, 'white', WHITE]].concat(THEME_SIZES_64) },
  { name: 'play', source: 'lucide', style: 'filled', out: 'ic/play', sizes: [[64, 'white', WHITE]] },
  { name: 'pause', source: 'lucide', style: 'filled', out: 'ic/pause', sizes: [[64, 'white', WHITE], [64, 'ink', INK]] },
  { name: 'square', source: 'lucide', style: 'filled', out: 'ic/stop', sizes: [[64, 'white', WHITE]] },
  { name: 'upload', source: 'lucide', out: 'ic/upload', sizes: THEME_SIZES_64 },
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

function recolor(svg, color, job) {
  let out = svg.replace(/<!--[\s\S]*?-->/g, '');
  out = out.replace(/currentColor/g, color);
  out = out.replace(/(<svg[^>]*?)\s*width="24"/, '$1');
  out = out.replace(/(<svg[^>]*?)\s*height="24"/, '$1');
  if (job && job.source === 'lucide') {
    const sw = job.out && job.out.indexOf('tab/') === 0 ? '1.45' : '1.55';
    out = out.replace(/stroke-width="[^"]*"/, 'stroke-width="' + sw + '"');
    if (job.style === 'filled') {
      out = out.replace(/fill="none"/, 'fill="' + color + '"');
    }
    return out;
  }
  out = out.replace(/(<svg[^>]*?)>/, function (m, head) {
    if (/stroke-width=/.test(head)) return m;
    return head + ' stroke-width="1.5">';
  });
  return out;
}

(async function main() {
  const cacheDir = path.join(__dirname, '_svg');
  if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir);

  const cache = {};
  const generated = Object.create(null);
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
      const relOut = (job.out + '-' + suffix + '.png').replace(/\\/g, '/');
      const outPath = path.join(ROOT, 'images', relOut);
      const dir = path.dirname(outPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      await sharp(Buffer.from(recolor(svg, color, job)))
        .resize(size, size, {
          fit: 'contain',
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .png({ compressionLevel: 9 })
        .toFile(outPath);
      generated[relOut] = true;
      ok += 1;
    }
  }

  let removed = 0;
  ['tab', 'ic', 'st'].forEach(function (sub) {
    const dir = path.join(ROOT, 'images', sub);
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir).forEach(function (f) {
      if (!f.endsWith('.png')) return;
      const rel = (sub + '/' + f).replace(/\\/g, '/');
      if (!generated[rel]) {
        fs.unlinkSync(path.join(dir, f));
        removed += 1;
      }
    });
  });

  // 记账分包图标：单色 64×64 PNG 存放在 pages/ledger/icons/，不占用主包额度
  const ledgerDir = path.join(ROOT, 'pages', 'ledger', 'icons');
  if (!fs.existsSync(ledgerDir)) fs.mkdirSync(ledgerDir, { recursive: true });
  const generatedLedger = Object.create(null);

  for (const iconId of ledgerIcons.LEDGER_ICONS) {
    const cacheKey = 'lucide-' + iconId;
    let svg = cache[cacheKey];
    if (!svg) {
      const file = path.join(cacheDir, cacheKey + '.svg');
      if (fs.existsSync(file)) {
        svg = fs.readFileSync(file, 'utf8');
      } else {
        try {
          svg = await get(BASE_LUCIDE + iconId + '.svg');
          fs.writeFileSync(file, svg);
        } catch (e) {
          console.error('下载失败 ' + iconId + ': ' + e.message);
          fail += 1;
          continue;
        }
      }
      cache[cacheKey] = svg;
    }

    const outName = iconId + '.png';
    const outPath = path.join(ledgerDir, outName);
    await sharp(Buffer.from(recolor(svg, INK, { source: 'lucide', out: 'ledger/' + iconId })))
      .resize(64, 64, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png({ compressionLevel: 9 })
      .toFile(outPath);
    generatedLedger[outName] = true;
    ok += 1;
  }

  fs.readdirSync(ledgerDir).forEach(function (f) {
    if (!f.endsWith('.png')) return;
    if (!generatedLedger[f]) {
      fs.unlinkSync(path.join(ledgerDir, f));
      removed += 1;
    }
  });

  console.log('生成 ' + ok + ' 个图标，清理旧图 ' + removed + ' 个，失败 ' + fail);
  if (fail > 0) process.exitCode = 1;
})();
