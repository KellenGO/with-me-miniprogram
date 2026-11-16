/**
 * 给 tools/preview/*.html 截图，输出成一张张 PNG 和一张拼版。
 *
 * 用法：node tools/shot.js [页面名...]
 * 不给参数就全部截。
 */

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, 'preview');
const SHOT = path.join(__dirname, 'shots');

const ORDER = [
  'home',
  'schedule',
  'timeline',
  'album',
  'album-detail',
  'calendar',
  'mine',
  'home-empty',
  'timeline-empty',
  'album-empty',
  'calendar-empty',
  'schedule-empty',
];

(async function main() {
  if (!fs.existsSync(SHOT)) fs.mkdirSync(SHOT, { recursive: true });

  const args = process.argv.slice(2);
  const list = args.length > 0 ? args : ORDER;

  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });

  for (const name of list) {
    const file = path.join(OUT, name + '.html');
    if (!fs.existsSync(file)) {
      console.log('跳过（没生成）: ' + name);
      continue;
    }
    await page.goto('file:///' + file.replace(/\\/g, '/'));
    await page.waitForTimeout(120);
    const out = path.join(SHOT, name + '.png');
    await page.screenshot({ path: out, fullPage: true });
    const h = await page.evaluate(() => document.body.scrollHeight);
    console.log('  ' + name.padEnd(18) + ' 高 ' + h + 'px');
  }

  await browser.close();

  // 拼成一张联系表，方便一次看完
  const sharp = require('sharp');
  const shots = list
    .map((n) => path.join(SHOT, n + '.png'))
    .filter((f) => fs.existsSync(f));

  if (shots.length > 0) {
    // 先把每张缩到统一宽度再拼。原图是 2x 截图，直接拼总宽会到 6500px，
    // 超过 sharp/libvips 的合成上限。
    const THUMB_W = 320;
    const thumbs = [];
    for (const f of shots) {
      const buf = await sharp(f)
        .resize({ width: THUMB_W, withoutEnlargement: true })
        .png()
        .toBuffer();
      const meta = await sharp(buf).metadata();
      thumbs.push({ buf, width: meta.width, height: meta.height });
    }

    const gap = 16;
    const maxH = Math.max(...thumbs.map((t) => t.height));
    const totalW = thumbs.reduce((s, t) => s + t.width + gap, gap) + 2;
    const totalH = maxH + gap * 2 + 2;

    const composite = [];
    let x = gap;
    for (const t of thumbs) {
      // 垫到统一高度，再贴到画布上
      const padded = await sharp({
        create: {
          width: t.width,
          height: maxH,
          channels: 4,
          background: { r: 240, g: 236, b: 234, alpha: 255 },
        },
      })
        .composite([{ input: t.buf, left: 0, top: 0 }])
        .png()
        .toBuffer();
      composite.push({ input: padded, left: x, top: gap });
      x += t.width + gap;
    }

    const sheet = path.join(SHOT, '_all.png');
    await sharp({
      create: {
        width: totalW,
        height: totalH,
        channels: 4,
        background: { r: 240, g: 236, b: 234, alpha: 255 },
      },
    })
      .composite(composite)
      .png()
      .toFile(sheet);

    console.log('\n拼版: tools/shots/_all.png (' + totalW + 'x' + totalH + ')');
  }
})();
