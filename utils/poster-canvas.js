/**
 * Canvas 2D 高清海报导出：把照片宫格和信纸绘制为长图并保存到相册。
 * 文本折行与高度测算为纯函数，便于 tools/test.js 单独测试。
 */
const stationery = require('./stationery.js');
const fonts = require('./fonts.js');
const journalDiy = require('./journal-diy.js');

const POSTER_WIDTH = 375;
const MIN_HEIGHT = 520;
const LINE_HEIGHT_PX = 32;
const BODY_FONT_PX = 15;
const TITLE_FONT_PX = 16;
const GALLERY_MARGIN = 16;
const GALLERY_GAP = 4;
const MOSAIC_FIRST_SLOTS = [0, 2, 3, 6, 7];
const JOURNAL_MARGIN = 11;
const JOURNAL_WIDTH = POSTER_WIDTH - 2 * JOURNAL_MARGIN;
const JOURNAL_PADDING = JOURNAL_WIDTH * journalDiy.TEXT_PADDING / 100;
const JOURNAL_FOOTER = JOURNAL_WIDTH * journalDiy.FOOTER_HEIGHT / 100;
const journalPixels = (units) => JOURNAL_WIDTH * units / 100;
const JOURNAL_LINE_HEIGHT = 28;

function photoGallery(photoUrls) {
  const urls = Array.isArray(photoUrls) ? photoUrls.filter((url) => typeof url === 'string' && url) : [];
  if (!urls.length) return { tiles: [], height: 0 };

  const mosaic = urls.length >= 5;
  const columns = urls.length >= 4 ? 4 : 3;
  const cell = (POSTER_WIDTH - GALLERY_MARGIN * 2 - GALLERY_GAP * (columns - 1)) / columns;
  const step = cell + GALLERY_GAP;
  let bottom = 0;
  const tiles = urls.map((url, index) => {
    // 五张起，首图占左上方四格，其余从右上角顺序排列。
    let slot = index;
    if (mosaic) slot = index < MOSAIC_FIRST_SLOTS.length ? MOSAIC_FIRST_SLOTS[index] : index + 3;
    const size = mosaic && index === 0 ? 2 * cell + GALLERY_GAP : cell;
    const x = GALLERY_MARGIN + slot % columns * step;
    const y = GALLERY_MARGIN + Math.floor(slot / columns) * step;
    bottom = Math.max(bottom, y + size);
    return { url, x, y, size };
  });
  return { tiles, height: Math.ceil(bottom + GALLERY_GAP) };
}

const LAYOUT = Object.assign(Object.create(null), {
  envelope:  { top: 232, bottom: 132, bodyWidth: 256, padX: 60, bodyMin: 170 },
  calendar:  { top: 158, bottom: 72,  bodyWidth: 286, padX: 45, bodyMin: 240 },
  lined:     { top: 88,  bottom: 108, bodyWidth: 288, padX: 44, bodyMin: 256 },
  notebook:  { top: 146, bottom: 92,  bodyWidth: 294, padX: 40, bodyMin: 224 },
  autumn:    { top: 184, bottom: 112, bodyWidth: 266, padX: 48, bodyMin: 200 },
  postcard:  { top: 176, bottom: 88,  bodyWidth: 274, padX: 44, bodyMin: 220 },
  grid:      { top: 112, bottom: 84,  bodyWidth: 288, padX: 44, bodyMin: 324 },
  ticket:    { top: 168, bottom: 124, bodyWidth: 288, padX: 44, bodyMin: 228 },
  polaroid:  { top: 96,  bottom: 132, bodyWidth: 271, padX: 52, bodyMin: 292 },
  botanical: { top: 134, bottom: 108, bodyWidth: 284, padX: 46, bodyMin: 278 },
  night:     { top: 142, bottom: 96,  bodyWidth: 283, padX: 46, bodyMin: 282 },
  scrapbook: { top: 138, bottom: 98,  bodyWidth: 287, padX: 44, bodyMin: 284 },
});

const TEMPLATE_ASSETS = Object.assign(Object.create(null), {
  envelope:  ['/images/stationery/env-emblem.png', '/images/stationery/env-pet.png', '/images/stationery/env-pocket.png'],
  calendar:  [],
  lined:     ['/images/stationery/lined-pet.png'],
  notebook:  ['/images/stationery/note-duck.png', '/images/stationery/note-bar.png', '/images/stationery/note-footer.png'],
  autumn:    ['/images/stationery/autumn-stamp.png', '/images/stationery/autumn-strap.png'],
  postcard:  ['/images/stationery/post-stamp-left.png', '/images/stationery/post-stamp-right.png', '/images/stationery/post-twine.png', '/images/stationery/post-barcode.png'],
  grid:      ['/images/stationery/grid-clip.png', '/images/stationery/grid-stamp.png'],
  ticket:    ['/images/stationery/ticket-seal.png', '/images/stationery/ticket-barcode.png'],
  polaroid:  ['/images/stationery/polaroid-tape.png', '/images/stationery/polaroid-cam.png'],
  botanical: ['/images/stationery/botanical-sprig.png', '/images/stationery/botanical-seal.png'],
  night:     ['/images/stationery/night-moon.png', '/images/stationery/night-stars.png'],
  scrapbook: ['/images/stationery/scrapbook-tape.png', '/images/stationery/scrapbook-heart.png'],
});

const SLICE_CARD_W = 335;
const SLICE_CARD_MARGIN = 20;

/** 便签 / 底板切片模板的几何：按切片原图宽度缩放到海报逻辑宽度。 */
function sliceGeometry(tpl) {
  const sl = tpl.slice;
  const noteW = sl.full ? POSTER_WIDTH : SLICE_CARD_W;
  const margin = sl.full ? 0 : SLICE_CARD_MARGIN;
  const scale = noteW / sl.width;
  return {
    noteW: noteW,
    margin: margin,
    topH: sl.topH * scale,
    bottomH: sl.bottomH * scale,
    padTop: noteW * sl.top / 100,
    padBottom: noteW * sl.bottom / 100,
    padLeft: noteW * sl.left / 100,
    bodyWidth: noteW * (100 - sl.left - sl.right) / 100,
  };
}

function slicePath(tpl, part) {
  return '/images/paper/' + tpl.slice.key + '-' + part + '.' + tpl.slice.ext;
}

stationery.TEMPLATES.forEach(function (tpl) {
  if (!tpl.slice) return;
  const g = sliceGeometry(tpl);
  const top = Math.round(g.margin + g.padTop + (tpl.slice.metaY ? 0 : 30));
  const bottom = Math.round(g.margin + g.padBottom);
  LAYOUT[tpl.id] = {
    top: top,
    bottom: bottom,
    bodyWidth: Math.floor(g.bodyWidth),
    padX: Math.round(g.margin + g.padLeft),
    bodyMin: Math.max(120, Math.ceil(g.topH + g.bottomH + 2 * g.margin - top - bottom)),
  };
  const assets = [slicePath(tpl, 'top'), slicePath(tpl, 'middle'), slicePath(tpl, 'bottom')];
  if (tpl.slice.tex) assets.push('/images/paper/tex-' + tpl.slice.tex + '.jpg');
  tpl.slice.decor.forEach(function (d) { assets.push('/images/paper/s-' + d.k + '.png'); });
  TEMPLATE_ASSETS[tpl.id] = assets;
});

function defaultMeasure(text) {
  let w = 0;
  const s = String(text || '');
  for (let i = 0; i < s.length; i += 1) {
    w += s.charCodeAt(i) > 127 ? BODY_FONT_PX : BODY_FONT_PX * 0.54;
  }
  return w;
}

/** 按像素宽度折行，保留显式换行符；长英文单词超宽时逐字拆断。 */
function wrapTextLines(measureFn, text, maxWidth) {
  const measure = typeof measureFn === 'function' ? measureFn : defaultMeasure;
  const limit = Math.max(40, Number(maxWidth) || 260);
  const raw = String(text == null ? '' : text);
  if (!raw) return [];

  const out = [];
  raw.split(/\r?\n/).forEach(function (para) {
    if (!para) {
      out.push('');
      return;
    }
    let line = '';
    // 按连续 ASCII 词或单字切 token，兼顾英文整词和中文逐字折行
    const tokens = para.match(/[A-Za-z0-9_'-]+|\s+|[^\sA-Za-z0-9_'-]/gu) || [para];
    tokens.forEach(function (tok) {
      const next = line + tok;
      if (measure(next) <= limit) {
        line = next;
        return;
      }
      if (/^\s+$/.test(tok)) {
        if (line) out.push(line);
        line = '';
        return;
      }
      if (measure(tok) <= limit) {
        if (line) out.push(line.replace(/\s+$/, ''));
        line = tok;
        return;
      }
      // 单个超长英文单词先换行再逐字符拆分
      if (line) {
        out.push(line.replace(/\s+$/, ''));
        line = '';
      }
      const chars = Array.from(tok);
      for (let i = 0; i < chars.length; i += 1) {
        const ch = chars[i];
        if (!line || measure(line + ch) <= limit) {
          line += ch;
        } else {
          out.push(line);
          line = ch;
        }
      }
    });
    if (line) out.push(line);
  });
  return out;
}

function journalLayout(journal) {
  const padding = JOURNAL_PADDING * journal.innerRatio;
  return {
    top: JOURNAL_MARGIN + padding,
    padX: JOURNAL_MARGIN + journalPixels(journal.left.size) + padding,
    bodyWidth: JOURNAL_WIDTH * journal.innerRatio - 2 * padding,
    padding,
  };
}

function presetJournal(opts, tpl) {
  if (!opts.journal || tpl.id === journalDiy.TEMPLATE_ID) return null;
  const journal = journalDiy.toView(opts.journal, tpl.deskBg);
  return journal.layers.length || journalDiy.REGIONS.some(({ id }) => journal[id].size) ? journal : null;
}

function presetJournalLayout(journal) {
  return {
    x: JOURNAL_MARGIN + journalPixels(journal.left.size),
    y: JOURNAL_MARGIN + journalPixels(journal.head.size),
    scale: JOURNAL_WIDTH * journal.innerRatio / POSTER_WIDTH,
    extraHeight: 2 * JOURNAL_MARGIN + journalPixels(journal.head.size + journal.tail.size),
  };
}

function buildDualPosterBlocks(opts, tid, measureFn, bodyWidth) {
  const list = Array.isArray(opts && opts.dualNotes) ? opts.dualNotes : [];
  const out = [];
  list.forEach(function (entry) {
    const text = entry && typeof entry.text === 'string' ? entry.text.trim() : '';
    if (!text) return;
    const fid = fonts.resolveFontId(entry.fontId, tid);
    const family = fonts.getCanvasFontFamily(fid);
    const measure = typeof measureFn === 'function'
      ? function (s) { return measureFn(s, BODY_FONT_PX + 'px ' + family); }
      : defaultMeasure;
    out.push({
      name: String(entry.name || ''),
      whoClass: entry.whoClass === 'ta' ? 'ta' : 'momo',
      fontFamily: family,
      lines: wrapTextLines(measure, text, bodyWidth),
    });
  });
  return out;
}

/** 计算导图逻辑高度（逻辑宽 375）。 */
function measurePosterHeight(options) {
  const opts = options || {};
  const tid = stationery.resolveTemplateId(opts.templateId);
  const journal = tid === journalDiy.TEMPLATE_ID ? journalDiy.toView(opts.journal) : null;
  const m = journal ? journalLayout(journal) : LAYOUT[tid] || LAYOUT.lined;
  const measure = typeof opts.measureFn === 'function' ? opts.measureFn : defaultMeasure;
  const placeText = typeof opts.place === 'string' ? opts.place.trim() : '';
  const placeLines = Array.isArray(opts.placeLines)
    ? opts.placeLines
    : (placeText ? wrapTextLines(measure, placeText, Math.max(40, m.bodyWidth - 22)) : []);
  const dualBlocks = Array.isArray(opts.dualBlocks)
    ? opts.dualBlocks
    : buildDualPosterBlocks(opts, tid, opts.measureFn, m.bodyWidth);
  const titleLines = Array.isArray(opts.titleLines)
    ? opts.titleLines
    : wrapTextLines(measure, opts.title || '', m.bodyWidth);
  const textLines = Array.isArray(opts.textLines)
    ? opts.textLines
    : wrapTextLines(measure, opts.text || '', m.bodyWidth);

  const pitch = journal ? JOURNAL_LINE_HEIGHT : LINE_HEIGHT_PX;
  const titleGap = journal ? 7 : 6;
  let bodyH = placeLines.length ? placeLines.length * pitch + 8 : 0;
  if (dualBlocks.length) {
    dualBlocks.forEach(function (block, idx) {
      if (idx > 0) bodyH += 12;
      bodyH += pitch + Math.max(1, block.lines.length) * pitch;
    });
  } else {
    bodyH += titleLines.length ? titleLines.length * pitch + titleGap : 0;
    const skipEmptyTail = Boolean(placeLines.length && !titleLines.length && !textLines.some(Boolean));
    if (!skipEmptyTail) {
      bodyH += (journal && !textLines.some(Boolean) ? 0 : Math.max(1, textLines.length)) * pitch;
    }
  }
  if (opts.photoUrl && !Array.isArray(opts.photoUrls)) {
    const ph = Number(opts.photoHeight) > 0 ? Number(opts.photoHeight) : 210;
    bodyH += ph + 36;
  }
  const galleryHeight = photoGallery(opts.photoUrls).height;
  if (journal) {
    const bodyBottom = bodyH ? 2 * m.padding + journalPixels(journal.textOffset) + bodyH : 0;
    const board = Math.max(journalPixels(journal.boardHeight * journal.innerRatio), bodyBottom) + journalPixels(journal.head.size + journal.tail.size);
    return Math.ceil(2 * JOURNAL_MARGIN + board + JOURNAL_FOOTER) + galleryHeight;
  }
  const presetHeight = Math.max(MIN_HEIGHT, Math.ceil(m.top + Math.max(m.bodyMin, bodyH) + m.bottom));
  const collage = presetJournal(opts, stationery.getTemplate(tid));
  if (!collage) return presetHeight + galleryHeight;
  const layout = presetJournalLayout(collage);
  return Math.ceil(Math.max(presetHeight * layout.scale, journalPixels(collage.presetHeight * collage.innerRatio)) +
    layout.extraHeight) + galleryHeight;
}

async function resolveDrawableSrcMap(srcs) {
  const out = Object.create(null);
  const cloudIds = [];
  (srcs || []).forEach(function (src) {
    if (!src) return;
    if (src.indexOf('cloud://') === 0) cloudIds.push(src);
    else out[src] = src;
  });
  const uniqueCloud = Array.from(new Set(cloudIds));
  if (uniqueCloud.length > 0) {
    try {
      const store = require('./store.js');
      if (typeof store.getMediaUrls === 'function') {
        const urls = await store.getMediaUrls(uniqueCloud);
        uniqueCloud.forEach(function (id) {
          out[id] = (urls && urls.get(id)) || '';
        });
      }
    } catch (e) {
      /* 忽略云链批量解析失败 */
    }
  }
  return out;
}

async function resolveDrawableSrc(src) {
  if (!src) return '';
  if (src.indexOf('cloud://') === 0) {
    const store = require('./store.js');
    const urls = await store.getMediaUrls([src]);
    return urls.get(src) || '';
  }
  return src;
}

function loadCanvasImage(canvas, src, resolvedMap) {
  if (!src) return Promise.resolve(null);
  const resolvedPromise = resolvedMap && Object.prototype.hasOwnProperty.call(resolvedMap, src)
    ? Promise.resolve(resolvedMap[src])
    : resolveDrawableSrc(src);
  return resolvedPromise.then(function (resolved) {
    if (!resolved) return null;
    return new Promise(function (resolve) {
      const img = canvas.createImage();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = resolved;
    });
  }).catch(function () { return null; });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawMapPin(ctx, cx, cy, r, color) {
  const topY = cy - r * 0.25;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(cx, topY, r * 0.85, Math.PI * 0.82, Math.PI * 0.18, false);
  ctx.quadraticCurveTo(cx + r * 0.72, cy + r * 0.48, cx, cy + r * 1.08);
  ctx.quadraticCurveTo(cx - r * 0.72, cy + r * 0.48, cx - r * 0.85 * Math.cos(Math.PI * 0.18), topY + r * 0.85 * Math.sin(Math.PI * 0.18));
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, topY, r * 0.3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawPaperBox(ctx, x, y, w, h, bg, shadow) {
  ctx.save();
  if (shadow !== false) {
    ctx.shadowColor = 'rgba(36, 43, 58, 0.12)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
  }
  ctx.fillStyle = bg;
  drawRoundedRect(ctx, x, y, w, h, 4);
  ctx.fill();
  ctx.restore();
}

function drawRuledLines(ctx, ruled, x, yStart, width, height, color) {
  if (ruled === 'none') return;
  ctx.save();
  if (ruled === 'dotted') {
    ctx.fillStyle = color || 'rgba(125, 135, 154, 0.45)';
    for (let y = yStart + LINE_HEIGHT_PX - 2; y <= yStart + height; y += LINE_HEIGHT_PX) {
      for (let px = x; px <= x + width; px += 5) {
        ctx.fillRect(px, y, 1.3, 1.3);
      }
    }
  } else if (ruled === 'solid') {
    ctx.strokeStyle = color || 'rgba(123, 155, 126, 0.5)';
    ctx.lineWidth = 1;
    for (let y = yStart + LINE_HEIGHT_PX - 1; y <= yStart + height; y += LINE_HEIGHT_PX) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + width, y);
      ctx.stroke();
    }
  } else if (ruled === 'grid') {
    ctx.strokeStyle = color || 'rgba(74, 118, 184, 0.22)';
    ctx.lineWidth = 1;
    for (let y = yStart; y <= yStart + height; y += LINE_HEIGHT_PX) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + width, y);
      ctx.stroke();
    }
    for (let gx = x; gx <= x + width + 0.5; gx += LINE_HEIGHT_PX) {
      ctx.beginPath();
      ctx.moveTo(gx, yStart);
      ctx.lineTo(gx, yStart + height);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawDashedLine(ctx, x1, y1, x2, y2, dash, gap) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len <= 0) return;
  const ux = dx / len;
  const uy = dy / len;
  const d = dash || 6;
  const g = gap || 4;
  let pos = 0;
  while (pos < len) {
    const end = Math.min(len, pos + d);
    ctx.beginPath();
    ctx.moveTo(x1 + ux * pos, y1 + uy * pos);
    ctx.lineTo(x1 + ux * end, y1 + uy * end);
    ctx.stroke();
    pos += d + g;
  }
}

function drawDot(ctx, cx, cy, r) {
  drawRoundedRect(ctx, cx - r, cy - r, r * 2, r * 2, r);
}

function drawPolaroid(ctx, img, x, y, maxW, maxH) {
  if (!img || !img.width || !img.height) return 0;
  const innerW = Math.min(maxW, 250);
  const ratio = img.height / img.width;
  const innerH = Math.min(maxH, Math.round(innerW * ratio));
  const drawW = Math.round(innerH / ratio);
  const boxW = drawW + 14;
  const boxH = innerH + 26;
  const bx = x + Math.round((maxW - boxW) / 2);

  drawPaperBox(ctx, bx, y, boxW, boxH, '#ffffff', true);
  ctx.drawImage(img, bx + 7, y + 7, drawW, innerH);
  return boxH + 14;
}

function drawVerticalText(ctx, text, x, y, step, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = '10px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  for (let i = 0; i < text.length; i += 1) {
    ctx.fillText(text[i], x, y + i * step);
  }
  ctx.restore();
}

function drawSliceShell(ctx, tpl, d, opts, H, imgs) {
  const sl = tpl.slice;
  const g = sliceGeometry(tpl);
  const W = POSTER_WIDTH;
  const x = g.margin;
  const topY = g.margin;
  const botY = H - g.margin - g.bottomH;

  const tex = sl.tex && imgs['/images/paper/tex-' + sl.tex + '.jpg'];
  if (tex) {
    for (let ty = 0; ty < H; ty += 128) {
      for (let tx = 0; tx < W; tx += 128) ctx.drawImage(tex, tx, ty, 128, 128);
    }
  }

  ctx.save();
  if (!sl.full) {
    ctx.shadowColor = 'rgba(35, 53, 80, 0.16)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 3;
  }
  const mid = imgs[slicePath(tpl, 'middle')];
  if (mid && botY > topY + g.topH) ctx.drawImage(mid, x, topY + g.topH - 1, g.noteW, botY - topY - g.topH + 2);
  const top = imgs[slicePath(tpl, 'top')];
  if (top) ctx.drawImage(top, x, topY, g.noteW, g.topH);
  const bot = imgs[slicePath(tpl, 'bottom')];
  if (bot) ctx.drawImage(bot, x, botY, g.noteW, g.bottomH);
  ctx.restore();

  // 照片嵌进底板里的相框（倾斜裁切）
  const photo = imgs.__photo__;
  if (sl.photo && photo && photo.width && typeof ctx.rotate === 'function' && typeof ctx.clip === 'function') {
    const pw = sl.photo.w / 100 * g.noteW;
    const ph = sl.photo.h / 100 * g.noteW;
    const cx = x + sl.photo.x / 100 * g.noteW + pw / 2;
    const cy = topY + sl.photo.y / 100 * g.noteW + ph / 2;
    const r = Math.max(pw / photo.width, ph / photo.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, topY, g.noteW, sl.photo.clipY / 100 * g.noteW);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(sl.photo.r * Math.PI / 180);
    ctx.beginPath();
    ctx.rect(-pw / 2, -ph / 2, pw, ph);
    ctx.clip();
    ctx.drawImage(photo, -photo.width * r / 2, -photo.height * r / 2, photo.width * r, photo.height * r);
    ctx.restore();
  }

  // 抬头：底板自带横线时只写字；便签自己画线
  const mx = x + g.padLeft;
  const mw = g.bodyWidth;
  const metaY = sl.metaY ? topY + sl.metaY / 100 * g.noteW : topY + g.padTop + 10;
  ctx.fillStyle = tpl.accentColor;
  ctx.font = '11px Georgia, serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText('WithME' + (opts.whoName ? ' · ' + opts.whoName : ''), mx, metaY);
  ctx.textAlign = 'right';
  ctx.fillText(d.dotFullDate, mx + mw, metaY);
  if (!sl.metaY) {
    ctx.strokeStyle = 'rgba(82, 101, 131, 0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(mx, metaY + 10);
    ctx.lineTo(mx + mw, metaY + 10);
    ctx.stroke();
  }

  // 贴纸：先画在纸面上，正文随后叠上去
  sl.decor.forEach(function (dec) {
    const img = imgs['/images/paper/s-' + dec.k + '.png'];
    if (!img || !img.width) return;
    const dw = dec.w / 100 * g.noteW;
    const dh = dw * img.height / img.width;
    const dx = x + dec.x / 100 * g.noteW;
    const dy = dec.a === 'b' ? H - g.margin - dec.y / 100 * g.noteW - dh : topY + dec.y / 100 * g.noteW;
    ctx.save();
    if (typeof ctx.rotate === 'function') {
      ctx.translate(dx + dw / 2, dy + dh / 2);
      ctx.rotate(dec.r * Math.PI / 180);
      ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    } else {
      ctx.drawImage(img, dx, dy, dw, dh);
    }
    ctx.restore();
  });
}

function drawJournalPaper(ctx, x, y, width, height, paper, imgs, rounded = false) {
  if (height <= 0 || width <= 0 || paper.id === 'clear') return;
  ctx.save();
  if (rounded) {
    drawRoundedRect(ctx, x, y, width, height, 7);
    ctx.clip();
  }
  ctx.fillStyle = paper.color;
  ctx.fillRect(x, y, width, height);
  const texture = imgs[paper.src];
  if (texture) ctx.drawImage(texture, x, y, width, height);
  ctx.restore();
}

function drawJournalShell(ctx, height, imgs, journal, drawBase = true) {
  const margin = JOURNAL_MARGIN;
  const width = JOURNAL_WIDTH;
  const headHeight = journalPixels(journal.head.size);
  const tailHeight = journalPixels(journal.tail.size);
  const left = journalPixels(journal.left.size);
  const right = journalPixels(journal.right.size);
  const y = margin + headHeight;
  const bottom = height - margin;
  const bodyHeight = bottom - tailHeight - y;
  ctx.save();
  drawRoundedRect(ctx, margin, margin, width, height - 2 * margin, 7);
  ctx.clip();
  drawJournalPaper(ctx, margin, margin, width, headHeight, journal.head.paper, imgs);
  drawJournalPaper(ctx, margin, y, left, bodyHeight, journal.left.paper, imgs);
  if (drawBase) drawJournalPaper(ctx, margin + left, y, width - left - right, bodyHeight, journal.paper, imgs, journal.hasClearSpace);
  drawJournalPaper(ctx, margin + width - right, y, right, bodyHeight, journal.right.paper, imgs);
  drawJournalPaper(ctx, margin, bottom - tailHeight, width, tailHeight, journal.tail.paper, imgs);
  ctx.restore();
}

function drawJournalDate(ctx, tpl, d, opts, height, journal) {
  const layout = journalLayout(journal);
  const left = layout.padX;
  const right = left + layout.bodyWidth;
  const footerY = height - JOURNAL_MARGIN - journalPixels(journal.tail.size) - JOURNAL_FOOTER;
  const dateY = footerY + JOURNAL_FOOTER / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(103, 71, 59, .22)';
  ctx.fillRect(left, footerY, right - left, 0.5);
  ctx.fillStyle = tpl.accentColor;
  ctx.font = '12px sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(d.dotFullDate, left, dateY);
  ctx.textAlign = 'right';
  if (opts.whoName) ctx.fillText(opts.whoName, right, dateY);
  ctx.restore();
}

function drawJournalStickers(ctx, imgs, journal, underText) {
  const margin = JOURNAL_MARGIN;
  for (const layer of journal.layers) {
    if (Boolean(layer.underText) !== underText) continue;
    const image = imgs[layer.src];
    if (!image || !image.width || !image.height) {
      const error = new Error('手账贴纸加载失败');
      error.code = 'POSTER_STICKER_LOAD_FAILED';
      throw error;
    }
    const frame = layer.frame;
    const w = journalPixels(frame.width);
    const h = journalPixels(frame.height);
    ctx.save();
    ctx.translate(margin + journalPixels(layer.x + frame.offsetX), margin + journalPixels(layer.y + frame.offsetY));
    ctx.rotate(layer.rotation * Math.PI / 180);
    ctx.globalAlpha = layer.opacity;
    ctx.drawImage(image, ...frame.bounds, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
}

function drawTemplateShell(ctx, tid, tpl, d, opts, H, imgs, journal) {
  const W = POSTER_WIDTH;
  if (!journal || !journal.hasClearSpace) {
    ctx.fillStyle = tpl.deskBg;
    ctx.fillRect(0, 0, W, H);
  }

  if (journal) {
    drawJournalShell(ctx, H, imgs, journal);
    drawJournalStickers(ctx, imgs, journal, true);
    drawJournalDate(ctx, tpl, d, opts, H, journal);
    return;
  }

  if (tpl.slice) {
    drawSliceShell(ctx, tpl, d, opts, H, imgs);
    return;
  }

  if (tid === 'envelope') {
    // 顶部卡其三角信封盖
    ctx.fillStyle = '#DDD6C8';
    ctx.beginPath();
    ctx.moveTo(18, 66);
    ctx.lineTo(W / 2, 16);
    ctx.lineTo(W - 18, 66);
    ctx.closePath();
    ctx.fill();
    drawPaperBox(ctx, 36, 44, W - 72, H - 72, tpl.paperBg);
    ctx.strokeStyle = tpl.accentColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(56, 66); ctx.lineTo(156, 66);
    ctx.moveTo(219, 66); ctx.lineTo(W - 56, 66);
    ctx.stroke();
    if (imgs['/images/stationery/env-emblem.png']) ctx.drawImage(imgs['/images/stationery/env-emblem.png'], 170, 56, 35, 18);
    ctx.fillStyle = tpl.accentColor;
    ctx.textAlign = 'center';
    ctx.font = '15px Georgia, serif';
    ctx.fillText(d.envelopeDate, W / 2, 92);
    ctx.font = '13px Georgia, serif';
    ctx.fillText(d.weekdayEnShort + '.', W / 2, 110);
    drawVerticalText(ctx, 'WITH', 50, 128, 13, tpl.mutedColor);
    drawVerticalText(ctx, 'ME', W - 50, 136, 13, tpl.mutedColor);
    if (imgs['/images/stationery/env-pet.png']) ctx.drawImage(imgs['/images/stationery/env-pet.png'], 146, 120, 82, 57);
    ctx.beginPath(); ctx.moveTo(56, 194); ctx.lineTo(W - 56, 194); ctx.stroke();
    return;
  }

  if (tid === 'calendar') {
    drawPaperBox(ctx, 18, 18, W - 36, H - 36, tpl.paperBg);
    ctx.strokeStyle = tpl.accentColor;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(38, 38); ctx.lineTo(W - 38, 38);
    ctx.moveTo(38, 122); ctx.lineTo(W - 38, 122);
    ctx.stroke();
    ctx.fillStyle = tpl.accentColor;
    ctx.font = '12px Georgia, serif';
    ctx.textAlign = 'left'; ctx.fillText('with me', 42, 60);
    ctx.font = '22px Georgia, serif'; ctx.fillText(d.monthEnUpper, 42, 102);
    ctx.textAlign = 'center'; ctx.font = '56px Georgia, serif'; ctx.fillText(String(d.day), W / 2, 104);
    ctx.textAlign = 'right'; ctx.font = '12px Georgia, serif'; ctx.fillText(String(d.year), W - 42, 60);
    ctx.font = '22px Georgia, serif'; ctx.fillText(d.weekdayEnUpper, W - 42, 102);
    ctx.fillStyle = tpl.mutedColor; ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'left'; ctx.fillText('WITH ME', 42, H - 36);
    if (opts.whoName) { ctx.textAlign = 'right'; ctx.fillText('@' + opts.whoName, W - 42, H - 36); }
    return;
  }

  if (tid === 'lined') {
    drawPaperBox(ctx, 18, 18, W - 36, H - 36, tpl.paperBg);
    ctx.font = '11px Georgia, serif';
    ctx.fillStyle = tpl.accentColor;
    ctx.textAlign = 'center';
    ctx.fillText('With ME', 194, 52);
    ctx.fillText('Date  ' + d.slashDate, 294, 52);
    ctx.strokeStyle = '#B8BFC9'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(154, 58); ctx.lineTo(234, 58);
    ctx.moveTo(248, 58); ctx.lineTo(334, 58);
    ctx.stroke();
    if (imgs['/images/stationery/lined-pet.png']) ctx.drawImage(imgs['/images/stationery/lined-pet.png'], W - 110, H - 104, 68, 62);
    ctx.fillStyle = tpl.mutedColor; ctx.textAlign = 'left'; ctx.font = '10px -apple-system, sans-serif';
    ctx.fillText('With ME' + (opts.whoName ? ' · ' + opts.whoName : ''), 44, H - 40);
    return;
  }

  if (tid === 'notebook') {
    drawPaperBox(ctx, 16, 16, W - 32, H - 32, tpl.paperBg);
    ctx.strokeStyle = tpl.accentColor; ctx.lineWidth = 1.6;
    ctx.strokeRect(32, 32, W - 64, 90);
    ctx.fillStyle = '#F1F8EC'; ctx.fillRect(33, 33, W - 156, 22);
    ctx.beginPath();
    ctx.moveTo(W - 122, 32); ctx.lineTo(W - 122, 122);
    ctx.moveTo(32, 55); ctx.lineTo(W - 122, 55);
    ctx.moveTo(32, 77); ctx.lineTo(W - 122, 77);
    ctx.moveTo(32, 99); ctx.lineTo(W - 122, 99);
    ctx.stroke();
    ctx.fillStyle = tpl.accentColor; ctx.font = 'bold 10px -apple-system, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('WithME 作业本', 40, 48);
    if (d.daysTogether) { ctx.textAlign = 'right'; ctx.fillText('第 ' + d.daysTogether + ' 天', W - 128, 48); }
    ctx.font = '12px -apple-system, sans-serif'; ctx.textAlign = 'left';
    [['日期:', d.cnMonthDay, 70], ['姓名:', opts.whoName || '', 92], ['心情:', opts.moodText || '', 114]].forEach(function (r) {
      ctx.fillStyle = tpl.accentColor; ctx.fillText(r[0], 40, r[2]);
      ctx.fillStyle = tpl.inkColor; ctx.fillText(r[1], 76, r[2]);
    });
    if (imgs['/images/stationery/note-duck.png']) ctx.drawImage(imgs['/images/stationery/note-duck.png'], W - 121, 33, 88, 88);
    if (imgs['/images/stationery/note-bar.png']) ctx.drawImage(imgs['/images/stationery/note-bar.png'], 32, 128, W - 64, 9);
    if (imgs['/images/stationery/note-footer.png']) ctx.drawImage(imgs['/images/stationery/note-footer.png'], 32, H - 82, W - 64, 46);
    if (opts.whoName) { ctx.fillStyle = tpl.accentColor; ctx.font = '10px -apple-system, sans-serif'; ctx.fillText('@' + opts.whoName, 34, H - 26); }
    return;
  }

  if (tid === 'autumn') {
    ctx.fillStyle = tpl.accentColor; ctx.textAlign = 'center';
    ctx.font = '28px Georgia, serif'; ctx.fillText(d.seasonEn, W / 2, 46);
    ctx.font = '13px -apple-system, sans-serif'; ctx.fillText('- ' + d.seasonCn + ' -', W / 2, 66);
    ctx.strokeStyle = tpl.accentColor; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(24, 78); ctx.lineTo(W - 24, 78); ctx.moveTo(24, 102); ctx.lineTo(W - 24, 102); ctx.stroke();
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'left'; ctx.fillText(d.monthEnShort, 30, 94);
    ctx.textAlign = 'center'; ctx.fillText(d.seasonLabel, W / 2, 94);
    ctx.textAlign = 'right'; ctx.fillText('Memory', W - 30, 94);
    // 右侧蓝色索引标签 + 手账卡
    ctx.fillStyle = '#2D6FE0'; drawRoundedRect(ctx, W - 34, 146, 14, 160, 4); ctx.fill();
    drawPaperBox(ctx, 26, 126, W - 58, H - 186, tpl.paperBg);
    if (imgs['/images/stationery/autumn-stamp.png']) ctx.drawImage(imgs['/images/stationery/autumn-stamp.png'], 16, 108, 90, 66);
    ctx.fillStyle = tpl.mutedColor; ctx.textAlign = 'right'; ctx.font = '11px -apple-system, sans-serif';
    ctx.fillText(d.slashDate, W - 46, H - 96);
    // 蓝色星期票根
    ctx.fillStyle = '#A3C6EE'; drawRoundedRect(ctx, 40, H - 102, 64, 62, 2); ctx.fill();
    d.ticketDays.forEach(function (td, i) {
      if (td.active) { ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(40, H - 100 + i * 12, 64, 11); }
      ctx.fillStyle = td.active ? '#162233' : '#364B68';
      ctx.font = (td.active ? 'bold ' : '') + '9px -apple-system, sans-serif';
      ctx.textAlign = 'center'; ctx.fillText(td.text, 72, H - 91 + i * 12);
    });
    if (imgs['/images/stationery/autumn-strap.png']) ctx.drawImage(imgs['/images/stationery/autumn-strap.png'], 0, H - 72, W, 34);
    ctx.strokeStyle = tpl.accentColor; ctx.beginPath(); ctx.moveTo(24, H - 30); ctx.lineTo(W - 24, H - 30); ctx.stroke();
    ctx.fillStyle = tpl.accentColor; ctx.textAlign = 'left'; ctx.font = '10px -apple-system, sans-serif'; ctx.fillText('With ME', 26, H - 14);
    return;
  }

  if (tid === 'postcard') {
    drawPaperBox(ctx, 16, 16, W - 32, H - 32, tpl.paperBg);
    if (imgs['/images/stationery/post-stamp-left.png']) ctx.drawImage(imgs['/images/stationery/post-stamp-left.png'], 26, 26, 132, 95);
    if (imgs['/images/stationery/post-stamp-right.png']) ctx.drawImage(imgs['/images/stationery/post-stamp-right.png'], W - 146, 24, 118, 100);
    if (imgs['/images/stationery/post-twine.png']) ctx.drawImage(imgs['/images/stationery/post-twine.png'], 16, 124, W - 32, 18);
    drawVerticalText(ctx, 'with me', W - 30, 164, 12, '#9E6B43');
    ctx.strokeStyle = tpl.accentColor; ctx.lineWidth = 1;
    drawRoundedRect(ctx, 38, H - 56, 76, 22, 11); ctx.stroke();
    ctx.fillStyle = tpl.accentColor; ctx.textAlign = 'center'; ctx.font = '11px -apple-system, sans-serif';
    ctx.fillText(d.dotDate, 76, H - 41);
    if (opts.whoName) { ctx.fillStyle = tpl.mutedColor; ctx.textAlign = 'left'; ctx.fillText('@' + opts.whoName, 122, H - 41); }
    if (imgs['/images/stationery/post-barcode.png']) ctx.drawImage(imgs['/images/stationery/post-barcode.png'], W - 122, H - 64, 88, 34);
    return;
  }

  if (tid === 'grid') {
    drawPaperBox(ctx, 18, 18, W - 36, H - 36, tpl.paperBg);
    ctx.strokeStyle = '#C8D8EE';
    ctx.lineWidth = 1;
    drawRoundedRect(ctx, 18, 18, W - 36, H - 36, 4);
    ctx.stroke();
    if (imgs['/images/stationery/grid-clip.png']) {
      ctx.drawImage(imgs['/images/stationery/grid-clip.png'], W - 104, 8, 68, 42);
    }
    ctx.fillStyle = tpl.accentColor;
    ctx.font = 'bold 13px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText('GRID NOTE', 44, 66);
    ctx.fillStyle = tpl.mutedColor;
    ctx.font = '11px -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(d.slashDate + ' · ' + d.weekdayEnShort, W - 44, 66);
    ctx.strokeStyle = 'rgba(74, 118, 184, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(44, 84);
    ctx.lineTo(W - 44, 84);
    ctx.stroke();
    ctx.fillStyle = tpl.mutedColor;
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('With ME' + (opts.whoName ? ' · @' + opts.whoName : ''), 44, H - 36);
    if (imgs['/images/stationery/grid-stamp.png']) {
      ctx.drawImage(imgs['/images/stationery/grid-stamp.png'], W - 104, H - 78, 60, 52);
    }
    return;
  }

  if (tid === 'ticket') {
    drawPaperBox(ctx, 20, 22, W - 40, H - 44, tpl.paperBg);
    ctx.strokeStyle = '#DFC2C0';
    ctx.lineWidth = 1;
    drawRoundedRect(ctx, 20, 22, W - 40, H - 44, 4);
    ctx.stroke();
    ctx.fillStyle = tpl.accentColor;
    drawRoundedRect(ctx, 20, 22, W - 40, 30, 4);
    ctx.fill();
    ctx.fillRect(20, 40, W - 40, 12);
    ctx.fillStyle = '#FFF8F5';
    ctx.font = 'bold 10px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('WITH ME · EXPRESS', 34, 41);
    ctx.font = '11px Georgia, serif';
    ctx.textAlign = 'right';
    ctx.fillText(d.ticketNo, W - 34, 41);
    ctx.fillStyle = tpl.inkColor;
    ctx.font = 'bold 20px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText(d.monthEnUpper + ' ' + d.dayPad, 34, 86);
    ctx.fillStyle = tpl.mutedColor;
    ctx.font = '10px -apple-system, sans-serif';
    ctx.fillText(d.dotFullDate + ' · ' + d.weekdayEnUpper, 34, 108);
    if (imgs['/images/stationery/ticket-seal.png']) {
      ctx.drawImage(imgs['/images/stationery/ticket-seal.png'], W - 108, 62, 72, 58);
    }
    ctx.strokeStyle = '#D8B4B6';
    ctx.lineWidth = 1;
    drawDashedLine(ctx, 32, 148, W - 32, 148, 6, 4);
    drawDashedLine(ctx, 32, H - 104, W - 32, H - 104, 6, 4);
    ctx.fillStyle = tpl.deskBg;
    drawDot(ctx, 20, 148, 8); ctx.fill();
    drawDot(ctx, W - 20, 148, 8); ctx.fill();
    drawDot(ctx, 20, H - 104, 8); ctx.fill();
    drawDot(ctx, W - 20, H - 104, 8); ctx.fill();
    ctx.fillStyle = tpl.accentColor;
    ctx.font = 'bold 11px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(opts.whoName ? '@' + opts.whoName : 'WITH ME', 34, H - 64);
    if (opts.moodText) {
      ctx.fillStyle = tpl.mutedColor;
      ctx.font = '10px -apple-system, sans-serif';
      ctx.fillText(opts.moodText, 34, H - 46);
    }
    if (imgs['/images/stationery/ticket-barcode.png']) {
      ctx.drawImage(imgs['/images/stationery/ticket-barcode.png'], W - 146, H - 84, 112, 34);
    }
    return;
  }

  if (tid === 'polaroid') {
    drawPaperBox(ctx, 22, 22, W - 44, H - 44, tpl.paperBg);
    ctx.fillStyle = '#F6F8FB';
    ctx.fillRect(36, 44, W - 72, H - 156);
    ctx.strokeStyle = '#E2E6ED';
    ctx.lineWidth = 1;
    ctx.strokeRect(36, 44, W - 72, H - 156);
    if (imgs['/images/stationery/polaroid-tape.png']) {
      ctx.drawImage(imgs['/images/stationery/polaroid-tape.png'], 135, 10, 105, 28);
    }
    ctx.fillStyle = tpl.mutedColor;
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('INSTANT', 52, 66);
    ctx.textAlign = 'right';
    ctx.fillText(d.slashDate, W - 52, 66);
    ctx.fillStyle = tpl.accentColor;
    ctx.font = '12px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText(d.dotFullDate + ' ' + d.weekdayEnShort + '.', 38, H - 68);
    if (opts.whoName) {
      ctx.fillStyle = tpl.mutedColor;
      ctx.font = '10px -apple-system, sans-serif';
      ctx.fillText('@' + opts.whoName, 38, H - 48);
    }
    if (imgs['/images/stationery/polaroid-cam.png']) {
      ctx.drawImage(imgs['/images/stationery/polaroid-cam.png'], W - 96, H - 92, 60, 42);
    }
    return;
  }

  if (tid === 'botanical') {
    drawPaperBox(ctx, 18, 18, W - 36, H - 36, tpl.paperBg);
    ctx.strokeStyle = 'rgba(89, 130, 104, 0.42)';
    ctx.lineWidth = 1;
    drawRoundedRect(ctx, 26, 26, W - 52, H - 52, 3);
    ctx.stroke();
    ctx.fillStyle = tpl.accentColor;
    ctx.font = '13px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText(d.seasonCn + ' · ' + d.monthEnUpper, 46, 62);
    ctx.fillStyle = tpl.mutedColor;
    ctx.font = '11px -apple-system, sans-serif';
    ctx.fillText(d.slashDate, 46, 84);
    if (imgs['/images/stationery/botanical-sprig.png']) {
      ctx.drawImage(imgs['/images/stationery/botanical-sprig.png'], W - 122, 34, 78, 68);
    }
    ctx.strokeStyle = 'rgba(89, 130, 104, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(46, 116);
    ctx.lineTo(W - 46, 116);
    ctx.stroke();
    ctx.fillStyle = tpl.mutedColor;
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(d.cnFullDate + (opts.whoName ? ' · @' + opts.whoName : ''), 46, H - 44);
    if (imgs['/images/stationery/botanical-seal.png']) {
      ctx.drawImage(imgs['/images/stationery/botanical-seal.png'], W - 108, H - 86, 62, 46);
    }
    return;
  }

  if (tid === 'night') {
    drawPaperBox(ctx, 18, 18, W - 36, H - 36, tpl.paperBg);
    ctx.strokeStyle = 'rgba(230, 196, 122, 0.32)';
    ctx.lineWidth = 1;
    drawRoundedRect(ctx, 26, 26, W - 52, H - 52, 4);
    ctx.stroke();
    if (imgs['/images/stationery/night-moon.png']) {
      ctx.drawImage(imgs['/images/stationery/night-moon.png'], 42, 40, 62, 50);
    }
    ctx.fillStyle = tpl.accentColor;
    ctx.font = '11px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText('NIGHT LETTER', 116, 60);
    ctx.fillStyle = tpl.mutedColor;
    ctx.font = '11px -apple-system, sans-serif';
    ctx.fillText(d.envelopeDate + ' · ' + d.weekdayEnUpper, 116, 80);
    ctx.strokeStyle = 'rgba(230, 196, 122, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(46, 118);
    ctx.lineTo(W - 46, 118);
    ctx.stroke();
    if (imgs['/images/stationery/night-stars.png']) {
      ctx.drawImage(imgs['/images/stationery/night-stars.png'], 46, H - 84, W - 92, 28);
    }
    ctx.fillStyle = tpl.mutedColor;
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(d.dotFullDate + (opts.whoName ? ' · @' + opts.whoName : ''), 46, H - 40);
    return;
  }

  if (tid === 'scrapbook') {
    drawPaperBox(ctx, 18, 24, W - 36, H - 48, tpl.paperBg);
    ctx.strokeStyle = 'rgba(184, 92, 118, 0.24)';
    ctx.lineWidth = 1;
    drawRoundedRect(ctx, 18, 24, W - 36, H - 48, 4);
    ctx.stroke();
    if (imgs['/images/stationery/scrapbook-tape.png']) {
      ctx.drawImage(imgs['/images/stationery/scrapbook-tape.png'], 128, 10, 120, 30);
    }
    ctx.fillStyle = 'rgba(184, 92, 118, 0.14)';
    drawRoundedRect(ctx, 44, 62, 52, 22, 11);
    ctx.fill();
    ctx.fillStyle = tpl.accentColor;
    ctx.font = 'bold 10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MEMO', 70, 76);
    if (opts.moodText) {
      ctx.textAlign = 'left';
      ctx.font = '10px -apple-system, sans-serif';
      ctx.fillText(opts.moodText, 106, 76);
    }
    ctx.fillStyle = tpl.mutedColor;
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(d.cnMonthDay + ' · ' + d.weekdayEnShort, W - 44, 76);
    ctx.strokeStyle = 'rgba(184, 92, 118, 0.32)';
    ctx.lineWidth = 1;
    drawDashedLine(ctx, 44, 102, W - 44, 102, 5, 4);
    ctx.fillStyle = tpl.mutedColor;
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('With ME' + (opts.whoName ? ' · @' + opts.whoName : ''), 44, H - 42);
    if (imgs['/images/stationery/scrapbook-heart.png']) {
      ctx.drawImage(imgs['/images/stationery/scrapbook-heart.png'], W - 104, H - 86, 60, 52);
    }
    return;
  }

  // 未知模板 ID 统一回退到 lined（不再落入 postcard）
  return drawTemplateShell(ctx, 'lined', stationery.getTemplate('lined'), d, opts, H, imgs);
}

/** 将照片和信纸绘制到 Canvas 2D，返回实际逻辑尺寸 { width, height }。 */
async function renderLetterToCanvas(canvas, options) {
  const opts = options || {};
  const tid = stationery.resolveTemplateId(opts.templateId);
  const tpl = stationery.getTemplate(tid);
  const fid = fonts.resolveFontId(opts.fontId, tid);
  const fontFamily = fonts.getCanvasFontFamily(fid);
  const align = stationery.resolveAlign(opts.align);
  const d = stationery.formatLetterDate(opts.date, opts.startDate);
  const journal = tid === journalDiy.TEMPLATE_ID ? journalDiy.toView(opts.journal) : null;
  const collage = presetJournal(opts, tpl);
  const artwork = journal || collage;
  const m = journal ? journalLayout(journal) : LAYOUT[tid] || LAYOUT.lined;
  const gallery = photoGallery(opts.photoUrls);
  const inlinePhotoUrl = Array.isArray(opts.photoUrls) ? '' : opts.photoUrl;

  const templatePaths = TEMPLATE_ASSETS[tid] || [];
  const assetPaths = artwork
    ? Array.from(new Set([
      ...templatePaths, journal && journal.paper.src,
      ...journalDiy.REGIONS.map(({ id }) => artwork[id].size && artwork[id].paper.src),
      ...artwork.layers.map((layer) => layer.src),
    ].filter(Boolean)))
    : templatePaths;
  const remoteSrcs = [];
  if (inlinePhotoUrl) remoteSrcs.push(inlinePhotoUrl);
  gallery.tiles.forEach(function (tile) {
    if (tile && tile.url) remoteSrcs.push(tile.url);
  });
  const resolvedMap = await resolveDrawableSrcMap(remoteSrcs);
  const loadedEntries = await Promise.all(
    assetPaths.map(function (p) { return loadCanvasImage(canvas, p).then(function (img) { return [p, img]; }); })
      .concat([loadCanvasImage(canvas, inlinePhotoUrl, resolvedMap).then(function (img) { return ['__photo__', img]; })])
  );
  const imgs = Object.create(null);
  loadedEntries.forEach(function (pair) { imgs[pair[0]] = pair[1]; });
  if (artwork && Array.isArray(artwork.layers)) {
    for (const layer of artwork.layers) {
      const stickerImg = imgs[layer.src];
      if (!stickerImg || !stickerImg.width || !stickerImg.height) {
        const error = new Error('手账贴纸加载失败');
        error.code = 'POSTER_STICKER_LOAD_FAILED';
        throw error;
      }
    }
  }
  const galleryImages = gallery.height
    ? await Promise.all(gallery.tiles.map(function (tile) { return loadCanvasImage(canvas, tile.url, resolvedMap); }))
    : [];
  for (let gi = 0; gi < galleryImages.length; gi += 1) {
    const image = galleryImages[gi];
    if (!image || !image.width || !image.height) {
      const error = new Error('海报配图加载失败');
      error.code = 'POSTER_PHOTO_LOAD_FAILED';
      throw error;
    }
  }
  const photoImg = imgs.__photo__ || null;
  let photoHeight = 0;
  if (photoImg && photoImg.width && photoImg.height) {
    photoHeight = Math.min(220, Math.round(Math.min(m.bodyWidth, 250) * (photoImg.height / photoImg.width)));
  }

  const ctx = canvas.getContext('2d');
  const measureWithFont = function (fontSpec) {
    return function (s) {
      ctx.font = fontSpec;
      return ctx.measureText(s).width;
    };
  };
  const placeText = typeof opts.place === 'string' ? opts.place.trim() : '';
  const placeLines = placeText
    ? wrapTextLines(measureWithFont('bold ' + TITLE_FONT_PX + 'px ' + fontFamily), placeText, Math.max(40, m.bodyWidth - 22))
    : [];
  const dualBlocks = buildDualPosterBlocks(opts, tid, function (s, fontSpec) {
    ctx.font = fontSpec;
    return ctx.measureText(s).width;
  }, m.bodyWidth);
  const titleLines = !dualBlocks.length && opts.title
    ? wrapTextLines(measureWithFont('bold ' + TITLE_FONT_PX + 'px ' + fontFamily), opts.title, m.bodyWidth)
    : [];
  const textLines = !dualBlocks.length
    ? wrapTextLines(measureWithFont(BODY_FONT_PX + 'px ' + fontFamily), opts.text || '', m.bodyWidth)
    : [];

  const W = POSTER_WIDTH;
  const H = measurePosterHeight({
    templateId: tid,
    journal: artwork,
    place: placeText,
    placeLines: placeLines,
    dualBlocks: dualBlocks,
    titleLines: titleLines,
    textLines: textLines,
    photoUrl: photoImg && !(tpl.slice && tpl.slice.photo) ? inlinePhotoUrl : '',
    photoHeight: photoHeight,
  });

  const sysRatio = Number(opts.pixelRatio) || 2;
  const totalH = H + gallery.height;
  const baseDpr = Math.min(3, Math.max(2, sysRatio));
  const maxDpr = Math.min(4096 / W, 4096 / Math.max(1, totalH));
  const dpr = Math.min(baseDpr, maxDpr);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(totalH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (gallery.height) {
    ctx.fillStyle = tpl.deskBg;
    ctx.fillRect(0, 0, W, gallery.height);
    for (let gi = 0; gi < gallery.tiles.length; gi += 1) {
      const tile = gallery.tiles[gi];
      const image = galleryImages[gi];
      const size = Math.min(image.width, image.height);
      ctx.save();
      drawRoundedRect(ctx, tile.x, tile.y, tile.size, tile.size, 4);
      ctx.clip();
      ctx.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size,
        tile.x, tile.y, tile.size, tile.size);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(0, gallery.height);
  }

  let paperHeight = H;
  if (collage) {
    const { x, y, scale, extraHeight } = presetJournalLayout(collage);
    paperHeight = (H - extraHeight) / scale;
    if (!collage.hasClearSpace) {
      ctx.fillStyle = tpl.deskBg;
      ctx.fillRect(0, 0, W, H);
    }
    drawJournalShell(ctx, H, imgs, collage, false);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    drawTemplateShell(ctx, tid, tpl, d, opts, paperHeight, imgs, null);
    ctx.restore();
    drawJournalStickers(ctx, imgs, collage, true);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
  } else {
    drawTemplateShell(ctx, tid, tpl, d, opts, paperHeight, imgs, journal);
  }

  const ruledColor = tid === 'botanical'
    ? 'rgba(89, 130, 104, 0.38)'
    : tid === 'scrapbook'
      ? 'rgba(184, 92, 118, 0.28)'
      : undefined;
  if (tpl.ruled !== 'none') {
    drawRuledLines(ctx, tpl.ruled, m.padX, m.top, m.bodyWidth, paperHeight - m.top - m.bottom, ruledColor);
  }

  // 绘制地点、标题与正文
  ctx.save();
  ctx.fillStyle = tpl.inkColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align === 'center' ? 'center' : 'left';
  const textX = align === 'center' ? m.padX + m.bodyWidth / 2 : m.padX;
  const pitch = journal ? JOURNAL_LINE_HEIGHT : LINE_HEIGHT_PX;
  let cursorY = m.top + (journal ? journalPixels(journal.head.size + journal.textOffset) : 0);

  if (placeLines.length > 0) {
    ctx.font = 'bold ' + TITLE_FONT_PX + 'px ' + fontFamily;
    placeLines.forEach(function (ln, idx) {
      if (idx === 0) {
        if (align === 'center') {
          const w = ctx.measureText(ln).width;
          const totalW = 18 + w;
          const startX = m.padX + (m.bodyWidth - totalW) / 2;
          drawMapPin(ctx, startX + 7, cursorY + pitch / 2, 5.5, tpl.accentColor);
          ctx.textAlign = 'left';
          ctx.fillText(ln, startX + 18, cursorY + pitch / 2);
          ctx.textAlign = 'center';
        } else {
          drawMapPin(ctx, m.padX + 7, cursorY + pitch / 2, 5.5, tpl.accentColor);
          ctx.fillText(ln, m.padX + 20, cursorY + pitch / 2);
        }
      } else {
        ctx.fillText(ln, align === 'center' ? textX : m.padX + 20, cursorY + pitch / 2);
      }
      cursorY += pitch;
    });
    cursorY += 8;
  }

  if (dualBlocks.length > 0) {
    const sepColor = tpl.isDarkPaper ? 'rgba(230, 196, 122, 0.34)' : 'rgba(103, 71, 59, 0.24)';
    dualBlocks.forEach(function (block, idx) {
      if (idx > 0) {
        cursorY += 12;
        ctx.save();
        ctx.strokeStyle = sepColor;
        ctx.lineWidth = 1;
        drawDashedLine(ctx, m.padX, cursorY - 6, m.padX + m.bodyWidth, cursorY - 6, 4, 4);
        ctx.restore();
      }
      const dotColor = block.whoClass === 'ta' ? '#C76D7E' : tpl.accentColor;
      ctx.save();
      ctx.font = 'bold 12px -apple-system, sans-serif';
      const labelW = ctx.measureText(block.name).width;
      const authorX = align === 'center' ? m.padX + (m.bodyWidth - (12 + labelW)) / 2 : m.padX;
      ctx.fillStyle = dotColor;
      ctx.beginPath();
      ctx.arc(authorX + 4, cursorY + pitch / 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = tpl.mutedColor || tpl.inkColor;
      ctx.textAlign = 'left';
      ctx.fillText(block.name, authorX + 12, cursorY + pitch / 2);
      ctx.restore();
      cursorY += pitch;

      ctx.font = BODY_FONT_PX + 'px ' + block.fontFamily;
      ctx.fillStyle = tpl.inkColor;
      ctx.textAlign = align === 'center' ? 'center' : 'left';
      block.lines.forEach(function (ln) {
        if (ln) ctx.fillText(ln, textX, cursorY + pitch / 2);
        cursorY += pitch;
      });
    });
  } else {
    if (titleLines.length > 0) {
      ctx.font = 'bold ' + TITLE_FONT_PX + 'px ' + fontFamily;
      titleLines.forEach(function (ln) {
        ctx.fillText(ln, textX, cursorY + pitch / 2);
        cursorY += pitch;
      });
      cursorY += journal ? 7 : 6;
    }

    ctx.font = BODY_FONT_PX + 'px ' + fontFamily;
    textLines.forEach(function (ln) {
      if (ln) ctx.fillText(ln, textX, cursorY + pitch / 2);
      cursorY += pitch;
    });
  }
  ctx.restore();

  if (photoImg && !(tpl.slice && tpl.slice.photo)) {
    drawPolaroid(ctx, photoImg, m.padX, cursorY + 8, m.bodyWidth, 220);
  }

  if (journal) drawJournalStickers(ctx, imgs, journal, false);

  // 信封口袋前景必须画在纸张之后，才有“插进信封里”的层次
  if (tid === 'envelope' && imgs['/images/stationery/env-pocket.png']) {
    ctx.drawImage(imgs['/images/stationery/env-pocket.png'], 14, paperHeight - 178, W - 28, 164);
  }

  if (collage) {
    ctx.restore();
    drawJournalStickers(ctx, imgs, collage, false);
  }

  if (gallery.height) ctx.restore();
  return { width: W, height: H + gallery.height, dpr: dpr };
}

function getCanvasNode(pageInstance, selector) {
  return new Promise(function (resolve, reject) {
    const query = pageInstance && typeof pageInstance.createSelectorQuery === 'function'
      ? pageInstance.createSelectorQuery()
      : wx.createSelectorQuery().in(pageInstance);
    query.select(selector).fields({ node: true, size: true }).exec(function (res) {
      const node = res && res[0] && res[0].node;
      if (node) resolve(node);
      else reject(new Error('Canvas 未就绪'));
    });
  });
}

function exportPosterTempFile(pageInstance, selector, options) {
  const winInfo = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : null;
  const pixelRatio = (winInfo && winInfo.pixelRatio) || 2;
  return getCanvasNode(pageInstance, selector).then(function (canvas) {
    return renderLetterToCanvas(canvas, Object.assign({ pixelRatio: pixelRatio }, options)).then(function (dim) {
      return new Promise(function (resolve, reject) {
        wx.canvasToTempFilePath({
          canvas: canvas,
          destWidth: canvas.width,
          destHeight: canvas.height,
          fileType: 'png',
          success: function (res) { resolve(res.tempFilePath); },
          fail: reject,
        });
      });
    });
  });
}

function saveTempFileToAlbum(filePath) {
  return new Promise(function (resolve, reject) {
    wx.saveImageToPhotosAlbum({
      filePath: filePath,
      success: function () { resolve({ saved: true }); },
      fail: function (err) {
        const msg = String((err && err.errMsg) || '');
        if (/cancel/i.test(msg)) return resolve({ saved: false, cancelled: true });
        if (/auth deny|authorize|scope\.writePhotosAlbum/i.test(msg)) {
          wx.showModal({
            title: '需要相册权限',
            content: '请在设置中允许保存图片到相册',
            confirmText: '去设置',
            success: function (m) {
              if (m.confirm && typeof wx.openSetting === 'function') {
                wx.openSetting({
                  success: function () { resolve({ saved: false, openedSetting: true }); },
                  fail: function () { resolve({ saved: false }); },
                });
              } else {
                if (typeof wx.previewImage === 'function') {
                  wx.previewImage({ urls: [filePath] });
                }
                resolve({ saved: false, previewed: true });
              }
            },
            fail: function () {
              resolve({ saved: false });
            },
          });
          return;
        }
        if (typeof wx.previewImage === 'function') {
          wx.previewImage({ urls: [filePath] });
          return resolve({ saved: false, previewed: true });
        }
        reject(err);
      },
    });
  });
}

module.exports = {
  POSTER_WIDTH: POSTER_WIDTH,
  MIN_HEIGHT: MIN_HEIGHT,
  LINE_HEIGHT_PX: LINE_HEIGHT_PX,
  wrapTextLines: wrapTextLines,
  measurePosterHeight: measurePosterHeight,
  renderLetterToCanvas: renderLetterToCanvas,
  exportPosterTempFile: exportPosterTempFile,
  saveTempFileToAlbum: saveTempFileToAlbum,
};
