/**
 * 从 docs/素材库 生成「时光」便签/底板信纸用的压缩素材 → images/paper/
 * 切片规则与贴纸摆位来自 utils/stationery.js（slice.decor）与 tools/paper-cuts.json。
 * 用法：node tools/build_paper_assets.js
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const stationery = require('../utils/stationery.js');
const cuts = require('./paper-cuts.json');
const SRC = path.resolve(__dirname, '..', 'docs', '素材库');
const OUT = path.resolve(__dirname, '..', 'images', 'paper');
const pal = { palette: true, quality: 78, compressionLevel: 9, colours: 96 };

function findSticker(name) {
  const root = path.join(SRC, '贴纸', '简笔手账');
  for (const cat of fs.readdirSync(root)) {
    const f = path.join(root, cat, name + '.png');
    if (fs.existsSync(f)) return f;
  }
  throw new Error('找不到贴纸 ' + name);
}

// 小卡已经画在底图里。用同一行的空白纸纹补回旧位置，再把小卡移到信纸后面。
async function tuckTopCard(src, cut) {
  const card = cut.card;
  const { data: original, info } = await sharp(src)
    .extract({ left: 0, top: 0, width: cut.w, height: cut.topEnd })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels = Buffer.from(original);
  const feather = 12;
  const blankLeft = card.right + 20;
  const blankWidth = cut.w - blankLeft - 35;
  const cardWidth = card.right - card.left;
  const offset = (x, y) => (y * info.width + x) * info.channels;

  function blend(source, from, to, opacity) {
    for (let channel = 0; channel < info.channels; channel += 1) {
      const i = to + channel;
      pixels[i] = Math.round(pixels[i] * (1 - opacity) + source[from + channel] * opacity);
    }
  }

  for (let y = card.top; y < card.bottom; y += 1) {
    for (let x = card.left; x < card.right; x += 1) {
      const blankX = blankLeft + Math.floor((x - card.left) / cardWidth * blankWidth);
      const side = Math.min(x - card.left, card.right - x, y - card.top);
      const bottom = card.bottom === card.paperY ? feather : card.bottom - y;
      const opacity = Math.min(feather, side, bottom) / feather;
      blend(original, offset(blankX, y), offset(x, y), opacity);
    }
  }

  for (let y = card.top; y < Math.min(card.bottom, card.paperY - card.dy); y += 1) {
    for (let x = card.left; x < card.right; x += 1) {
      const opacity = Math.min(feather, x - card.left, card.right - x, y - card.top) / feather;
      blend(original, offset(x, y), offset(x + card.dx, y + card.dy), opacity);
    }
  }
  return sharp(pixels, { raw: { width: info.width, height: info.height, channels: info.channels } });
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  let total = 0;
  const save = async (pipe, name) => {
    const f = path.join(OUT, name);
    await pipe.toFile(f);
    total += fs.statSync(f).size;
  };
  const stickers = {};
  const texes = {};
  for (const t of stationery.TEMPLATES) {
    if (!t.slice) continue;
    const s = t.slice;
    t.slice.decor.forEach(function (d) { stickers[d.k] = true; });
    if (s.tex) texes[s.tex] = true;
    if (s.ext === 'png') {
      for (const part of ['top', 'middle', 'bottom']) {
        await save(sharp(path.join(SRC, '底纸', '便签', s.key, part + '.png')).resize({ width: 360 }).png(pal), s.key + '-' + part + '.png');
      }
    } else {
      const c = cuts[s.key];
      if (c.topEnd !== s.topH || c.h - c.botFrom !== s.bottomH || c.w !== s.width) throw new Error('切片与 stationery.js 不一致: ' + s.key);
      if (s.photo && Math.round(s.photo.clipY / 100 * c.w) !== c.card.paperY) throw new Error('相片与信纸遮挡线不一致: ' + s.key);
      const src = path.join(SRC, '底板', '手账', s.key + '.png');
      const savePart = (image, name) => save(
        image.resize({ width: 540 }).jpeg({ quality: 72, mozjpeg: true }), s.key + '-' + name + '.jpg');
      const part = (top, h, name) => savePart(sharp(src).extract({ left: 0, top: top, width: c.w, height: h }), name);
      if (c.card) await savePart(await tuckTopCard(src, c), 'top');
      else await part(0, c.topEnd, 'top');
      await part(c.midFrom, c.midTo - c.midFrom, 'middle');
      await part(c.botFrom, c.h - c.botFrom, 'bottom');
    }
  }
  for (const k of Object.keys(stickers)) {
    await save(sharp(findSticker(k)).resize({ width: 200, height: 200, fit: 'inside' }).png(pal), 's-' + k + '.png');
  }
  for (const k of Object.keys(texes)) {
    await save(sharp(path.join(SRC, '底纸', '纸纹', {
      'mist-blue': 'mist-blue-washi', blush: 'blush-tissue', ivory: 'ivory-cotton',
      'violet-gray': 'violet-gray-pulp', 'honey-kraft': 'honey-kraft', sage: 'sage-pulp',
    }[k] + '.jpg')).resize(256, 256).jpeg({ quality: 70, mozjpeg: true }), 'tex-' + k + '.jpg');
  }
  console.log('images/paper total ' + (total / 1024).toFixed(1) + ' KB, ' + fs.readdirSync(OUT).length + ' files');
})();
