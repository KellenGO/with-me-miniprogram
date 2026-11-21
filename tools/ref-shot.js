/**
 * 从参考稿 with-me-all-pages.html 里截出每一套皮肤 × 每一个页面的真实样子。
 *
 * 参考稿是纯前端可交互的：切换 data-page-choice 就会渲染对应页面，
 * 所以这里直接用 playwright 点进去，再对每部手机元素单独截图，
 * 得到还原度对照用的「标准答案」。
 *
 * 用法：
 *   node tools/ref-shot.js                 # 全部页面 × 4 皮肤
 *   node tools/ref-shot.js timeline album  # 只截这两页
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require('playwright-core');

const REF = process.env.WITHME_REF
  || 'C:/Users/Kellen/.codex/visualizations/2026/11/20/01a1f932-ec2e-7d02-ae6a-fd119f4ccf4b/with-me-all-pages.html';
const OUT = path.join(__dirname, 'ref');

const SKINS = ['village', 'press', 'comic', 'fridge'];
// 参考稿里主页面用 data-page-choice，其余用「更多页面」下拉
const MAIN = ['home', 'dates', 'timeline', 'album', 'schedule'];
const EXTRA = ['mine', 'message', 'pair', 'album-detail', 'history', 'letter', 'compose'];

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
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return undefined;
}

async function main() {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  const args = process.argv.slice(2);
  const screens = args.length > 0 ? args : MAIN.concat(EXTRA);

  const browser = await chromium.launch({ executablePath: findChrome() });
  const page = await browser.newPage({ viewport: { width: 1560, height: 900 }, deviceScaleFactor: 2 });
  await page.goto('file:///' + REF.replace(/\\/g, '/'));
  await page.waitForTimeout(500);

  // 参考稿在窄屏下才是单列；把每个 .phone 单独挂出来截图更稳
  const phones = await page.$$('.phone');
  console.log('找到 ' + phones.length + ' 部手机');

  for (const screen of screens) {
    const isMain = MAIN.indexOf(screen) >= 0;
    if (isMain) {
      await page.click('[data-page-choice="' + screen + '"][aria-pressed]');
    } else {
      await page.selectOption('#extra-screen', screen);
    }
    await page.waitForTimeout(320);

    // 隐藏第一屏里的其它 section，让每部手机只显示当前页
    for (let i = 0; i < phones.length; i += 1) {
      const skin = SKINS[i];
      const el = phones[i];
      const box = await el.boundingBox();
      if (!box) continue;
      const file = path.join(OUT, skin + '-' + screen + '.png');
      await el.screenshot({ path: file });
      console.log('  ✔ ' + skin + '-' + screen + '.png  (' + Math.round(box.width) + 'x' + Math.round(box.height) + ')');
    }
  }

  await browser.close();
}

main().catch(function (e) {
  console.error(e);
  process.exit(1);
});
