/**
 * 截图工具（playwright-core 版）。
 *
 * tools/shot.js 依赖完整 playwright，本机只装了 playwright-core，
 * 所以这里直接用 playwright-core + 缓存里的 Chromium。
 *
 * 用法：
 *   node tools/shot2.js home-village calendar-village      # 指定页面
 *   node tools/shot2.js --all                              # 全部
 *   node tools/shot2.js --sheet home-village home-press    # 额外拼一张对比图
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require('playwright-core');

const OUT = path.join(__dirname, 'preview');
const SHOT = path.join(__dirname, 'shots');

function findChrome() {
  const base = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (fs.existsSync(base)) {
    const dirs = fs.readdirSync(base).filter(function (d) { return /^chromium-\d+$/.test(d); });
    for (const d of dirs) {
      const p = path.join(base, d, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  const candidates = [
    process.env.CHROME_BIN,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return undefined;
}

async function main() {
  if (!fs.existsSync(SHOT)) fs.mkdirSync(SHOT, { recursive: true });

  const args = process.argv.slice(2);
  let list = [];
  let sheet = [];
  if (args[0] === '--all') {
    list = fs.readdirSync(OUT)
      .filter(function (f) { return f.endsWith('.html') && f !== 'index.html'; })
      .map(function (f) { return f.slice(0, -5); })
      .sort();
  } else if (args[0] === '--sheet') {
    sheet = args.slice(1);
    list = sheet;
  } else {
    list = args;
  }

  const exe = findChrome();
  const browser = await chromium.launch({ executablePath: exe });

  for (const name of list) {
    const file = path.join(OUT, name + '.html');
    if (!fs.existsSync(file)) {
      console.log('跳过（没生成）: ' + name);
      continue;
    }
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', function (e) { errors.push(String(e)); });
    await page.goto('file:///' + file.replace(/\\/g, '/'));
    await page.waitForTimeout(220);
    const out = path.join(SHOT, name + '.png');
    await page.screenshot({ path: out, fullPage: true });
    if (errors.length) console.log('  ! ' + name + ' 报错: ' + errors.slice(0, 3).join(' | '));
    await ctx.close();
    console.log('  ✔ ' + name + '.png');
  }

  // 横向拼版：同一视口宽度，横排对比
  if (sheet.length > 1) {
    const page = await browser.newPage({ viewport: { width: 390 * sheet.length, height: 844 } });
    const imgs = sheet.map(function (name) {
      return '<img src="file:///' + path.join(SHOT, name + '.png').replace(/\\/g, '/') +
        '" style="width:390px;display:block;">';
    }).join('');
    await page.setContent(
      '<body style="margin:0;display:flex;align-items:flex-start;background:#eeece6">' + imgs + '</body>'
    );
    await page.waitForTimeout(200);
    const target = path.join(SHOT, '_sheet.webp');
    await page.screenshot({ path: target, fullPage: true });
    console.log('  ✔ _sheet.webp');
  }

  await browser.close();
}

main().catch(function (e) {
  console.error(e);
  process.exit(1);
});
