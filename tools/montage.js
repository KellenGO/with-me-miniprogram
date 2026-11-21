/**
 * 把 tools/ref 或 tools/shots 里的截图拼成对照大图，方便一次看很多页。
 *
 * 用法：
 *   node tools/montage.js ref timeline album
 *   node tools/montage.js shots home-village calendar-village
 *   node tools/montage.js ref --all
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require('playwright-core');

const ROOT = __dirname;

function findChrome() {
  const base = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (fs.existsSync(base)) {
    const dirs = fs.readdirSync(base).filter(function (d) { return /^chromium-\d+$/.test(d); });
    for (const d of dirs) {
      const p = path.join(base, d, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  const c = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  return fs.existsSync(c) ? c : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const dirName = args.shift() === 'ref' ? 'ref' : 'shots';
  const dir = path.join(ROOT, dirName);
  let names = args;

  if (names[0] === '--all') {
    names = fs.readdirSync(dir)
      .filter(function (f) { return f.endsWith('.png'); })
      .map(function (f) { return f.slice(0, -4); })
      .sort();
  }

  const browser = await chromium.launch({ executablePath: findChrome() });
  const COLS = Math.min(names.length, 4) || 1;
  const W = 400;

  const cells = names.map(function (name) {
    const p = path.join(dir, name + '.png');
    const b64 = fs.readFileSync(p).toString('base64');
    return '<figure style="margin:0;width:' + W + 'px">' +
      '<img src="data:image/png;base64,' + b64 + '" style="width:' + W + 'px;display:block;border:1px solid #cfc9ba">' +
      '<figcaption style="font:12px system-ui;color:#555;padding:3px 0">' + name + '</figcaption></figure>';
  }).join('');

  const page = await browser.newPage({
    viewport: { width: W * COLS + 24, height: 900 },
    deviceScaleFactor: 1,
  });
  await page.setContent(
    '<body style="margin:0;background:#eeece6;padding:12px;display:grid;' +
    'grid-template-columns:repeat(' + COLS + ',' + W + 'px);gap:10px 8px;align-items:start">' +
    cells + '</body>'
  );
  await page.waitForTimeout(400);

  const target = path.join(dir, '_montage-' + (names.length > 4 ? 'all' : names[0]) + '.jpg');
  await page.screenshot({ path: target, fullPage: true, type: 'jpeg', quality: 90 });
  console.log('✔ ' + target);
  await browser.close();
}

main().catch(function (e) { console.error(e); process.exit(1); });
