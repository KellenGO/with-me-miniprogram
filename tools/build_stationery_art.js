/**
 * 生成信纸贴纸 PNG（images/stationery/）。
 * 素材 SVG 定义在 stationery_svgs_a.js / stationery_svgs_b.js / stationery_svgs_c.js，均为原创矢量。
 * 用法：node tools/build_stationery_art.js
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const OUT = path.resolve(__dirname, '..', 'images', 'stationery');
const ART_C = require('./stationery_svgs_c.js');
const ART = Object.assign(
  {},
  require('./stationery_svgs_a.js'),
  require('./stationery_svgs_b.js'),
  ART_C
);

(async function main() {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  let total = 0;
  let newTotal = 0;
  for (const name of Object.keys(ART)) {
    const a = ART[name];
    const file = path.join(OUT, name + '.png');
    await sharp(Buffer.from(a.svg))
      .resize(a.w, a.h, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9, palette: true, quality: 90 })
      .toFile(file);
    const size = fs.statSync(file).size;
    total += size;
    if (ART_C[name]) newTotal += size;
    console.log('  ' + name.padEnd(18) + (size / 1024).toFixed(2) + ' KB (' + size + ' B)');
  }
  console.log('新增 12 张：' + (newTotal / 1024).toFixed(2) + ' KB (' + newTotal + ' B)');
  console.log('共 ' + Object.keys(ART).length + ' 张，' + (total / 1024).toFixed(2) + ' KB (' + total + ' B)');
})();
