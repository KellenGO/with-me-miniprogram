/**
 * 把参考稿和当前实现上下拼在一起，一眼看还原度。
 *
 * 用法：
 *   node tools/diff.js compose
 *   node tools/diff.js timeline
 *   node tools/diff.js mine press        # 只看某一个皮肤
 *
 * 左列是参考稿，右列是当前实现；上下两排对应同一套皮肤。
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require('playwright-core');

const REF = path.join(__dirname, 'ref');
const SHOT = path.join(__dirname, 'shots');

/** 参考稿的截图文件名和项目里的页面 slug 不完全一样，这里做个映射 */
const REF_SLUG = {
  'status-history': 'history',
  compose: 'compose',
};

function findChrome() {
  const base = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (fs.existsSync(base)) {
    const dirs = fs.readdirSync(base).filter(function (d) { return /^chromium-\d+$/.test(d); });
    for (const d of dirs) {
      const p = path.join(base, d, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
}

function dataUri(file) {
  if (!fs.existsSync(file)) return '';
  return 'data:image/png;base64,' + fs.readFileSync(file).toString('base64');
}

(async function main() {
  const args = process.argv.slice(2);
  const page = args.shift();
  if (!page) {
    console.error('用法: node tools/diff.js <页面slug> [皮肤...]');
    process.exit(1);
  }
  const skins = args.length ? args : ['village', 'press', 'comic', 'fridge'];

  const W = 330;
  let cells = '';
  for (const skin of skins) {
    const refSlug = REF_SLUG[page] || page;
    const ref = dataUri(path.join(REF, skin + '-' + refSlug + '.png'));
    const impl = dataUri(path.join(SHOT, page + '-' + skin + '.png'));
    cells +=
      '<div style="width:' + W + 'px">' +
      '<div style="font:700 13px system-ui;color:#26251f;padding-bottom:3px">' + skin + '</div>' +
      '<div style="font:11px system-ui;color:#8a8378">参考稿</div>' +
      '<img src="' + ref + '" style="width:' + W + 'px;display:block;border:1px solid #c9c3b6">' +
      '<div style="font:11px system-ui;color:#8a8378;padding-top:6px">当前实现</div>' +
      '<img src="' + impl + '" style="width:' + W + 'px;display:block;border:1px solid #c9c3b6">' +
      '</div>';
  }

  const browser = await chromium.launch({ executablePath: findChrome() });
  const p = await browser.newPage({
    viewport: { width: W * skins.length + 30, height: 900 },
    deviceScaleFactor: 1,
  });
  await p.setContent(
    '<body style="margin:0;background:#eeece6;padding:10px;display:flex;gap:8px;align-items:flex-start">' +
    cells + '</body>'
  );
  await p.waitForTimeout(400);
  const out = path.join(SHOT, '_diff-' + page + '.jpg');
  await p.screenshot({ path: out, fullPage: true, type: 'jpeg', quality: 92 });
  console.log('✔ ' + out);
  await browser.close();
})().catch(function (e) { console.error(e); process.exit(1); });
