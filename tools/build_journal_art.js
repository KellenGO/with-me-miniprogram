/**
 * 从 docs/素材库/贴纸/简笔手账/ 精选 14 张手绘贴纸，压缩导出到 images/journal/。
 * 依赖：tools/node_modules/sharp
 * 用法：node tools/build_journal_art.js
 */

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'docs', '素材库', '贴纸', '简笔手账');
const OUT = path.join(ROOT, 'images', 'journal');

const ITEMS = [
  { src: 'pets/umbrella-pets.png', out: 'umbrella-pets.png', width: 260 },
  { src: 'pets/corner-kitten.png', out: 'corner-kitten.png', width: 220 },
  { src: 'pets/back-to-back.png', out: 'back-to-back.png', width: 240 },
  { src: 'pets/envelope-kitten.png', out: 'envelope-kitten.png', width: 210 },
  { src: 'pets/ribbon-dog.png', out: 'ribbon-dog.png', width: 240 },
  { src: 'pets/flower-kitten.png', out: 'flower-kitten.png', width: 210 },
  { src: 'pets/camera-dog.png', out: 'camera-dog.png', width: 210 },
  { src: 'pets/book-nap-kitten.png', out: 'book-nap-kitten.png', width: 240 },
  { src: 'daily/steamy-coffee.png', out: 'steamy-coffee.png', width: 190 },
  { src: 'paper/washi-tape.png', out: 'washi-tape.png', width: 190 },
  { src: 'paper/paperclip.png', out: 'paperclip.png', width: 120 },
  { src: 'marks/heart-wax.png', out: 'heart-wax.png', width: 120 },
  { src: 'marks/ink-paw-trail.png', out: 'ink-paw-trail.png', width: 160 },
  { src: 'paper/tiny-stars.png', out: 'tiny-stars.png', width: 130 },
];

(async function main() {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

  const keep = Object.create(null);
  let total = 0;

  for (const item of ITEMS) {
    const srcPath = path.join(SRC, item.src);
    if (!fs.existsSync(srcPath)) {
      throw new Error('缺少源文件: ' + srcPath);
    }
    const outPath = path.join(OUT, item.out);
    await sharp(srcPath)
      .resize({ width: item.width, withoutEnlargement: true })
      .png({ compressionLevel: 9, palette: true, quality: 88, dither: 0.4 })
      .toFile(outPath);

    const size = fs.statSync(outPath).size;
    total += size;
    keep[item.out] = true;
    console.log('  ' + item.out.padEnd(22) + (size / 1024).toFixed(2) + ' KB');
  }

  fs.readdirSync(OUT).forEach(function (f) {
    if (!keep[f]) {
      fs.unlinkSync(path.join(OUT, f));
      console.log('  清理旧图: ' + f);
    }
  });

  console.log('共 ' + ITEMS.length + ' 张，' + (total / 1024).toFixed(2) + ' KB');
})();
