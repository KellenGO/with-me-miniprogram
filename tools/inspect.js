/**
 * 检查渲染后元素的盒模型/定位，用来验证「预览里看着对但真机可能不对」的问题。
 *
 * 用法：
 *   node tools/inspect.js status-history-fridge .main-shell
 *   node tools/inspect.js mine-village .ext-view
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require('playwright-core');

function findChrome() {
  const base = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (fs.existsSync(base)) {
    for (const d of fs.readdirSync(base).filter(function (x) { return /^chromium-\d+$/.test(x); })) {
      const p = path.join(base, d, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
}

(async function main() {
  const [, , name, selector] = process.argv;
  if (!name) {
    console.error('用法: node tools/inspect.js <预览名> [选择器]');
    process.exit(1);
  }
  const file = path.join(__dirname, 'preview', name + '.html');
  if (!fs.existsSync(file)) {
    console.error('没有这个预览: ' + file);
    process.exit(1);
  }

  const browser = await chromium.launch({ executablePath: findChrome() });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto('file:///' + file.replace(/\\/g, '/'));
  await page.waitForTimeout(200);

  const sel = selector || 'body > *';
  const info = await page.evaluate(function (s) {
    const nodes = Array.from(document.querySelectorAll(s)).slice(0, 6);
    return nodes.map(function (el) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const before = getComputedStyle(el, '::before');
      return {
        cls: (el.className || '').toString().slice(0, 90),
        position: cs.position,
        display: cs.display,
        overflow: cs.overflow,
        borderRadius: cs.borderRadius,
        box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        beforePosition: before.position,
        beforeTop: before.top,
        beforeContent: before.content,
      };
    });
  }, sel);

  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})().catch(function (e) { console.error(e); process.exit(1); });
