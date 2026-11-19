/**
 * Canvas 2D 高清海报导出：把信纸与字体绘制为长图并保存到相册。
 * 文本折行与高度测算为纯函数，便于 tools/test.js 单独测试。
 */
const stationery = require('./stationery.js');
const fonts = require('./fonts.js');

const POSTER_WIDTH = 375;
const MIN_HEIGHT = 520;
const LINE_HEIGHT_PX = 32;
const BODY_FONT_PX = 15;
const TITLE_FONT_PX = 16;

const LAYOUT = {
  envelope: { top: 232, bottom: 132, bodyWidth: 256, padX: 60, bodyMin: 170 },
  calendar: { top: 158, bottom: 72, bodyWidth: 286, padX: 45, bodyMin: 240 },
  lined: { top: 88, bottom: 108, bodyWidth: 288, padX: 44, bodyMin: 256 },
  notebook: { top: 146, bottom: 92, bodyWidth: 294, padX: 40, bodyMin: 224 },
  autumn: { top: 184, bottom: 112, bodyWidth: 266, padX: 48, bodyMin: 200 },
  postcard: { top: 176, bottom: 88, bodyWidth: 274, padX: 44, bodyMin: 220 },
};

const TEMPLATE_ASSETS = {
  envelope: ['/images/stationery/env-emblem.png', '/images/stationery/env-pet.png', '/images/stationery/env-pocket.png'],
  calendar: [],
  lined: ['/images/stationery/lined-pet.png'],
  notebook: ['/images/stationery/note-duck.png', '/images/stationery/note-bar.png', '/images/stationery/note-footer.png'],
  autumn: ['/images/stationery/autumn-stamp.png', '/images/stationery/autumn-strap.png'],
  postcard: ['/images/stationery/post-stamp-left.png', '/images/stationery/post-stamp-right.png', '/images/stationery/post-twine.png', '/images/stationery/post-barcode.png'],
};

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
    const tokens = para.match(/[A-Za-z0-9_'-]+|\s+|[^\sA-Za-z0-9_'-]/g) || [para];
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
      for (let i = 0; i < tok.length; i += 1) {
        const ch = tok[i];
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

/** 计算导图逻辑高度（逻辑宽 375）。 */
function measurePosterHeight(options) {
  const opts = options || {};
  const tid = stationery.resolveTemplateId(opts.templateId);
  const m = LAYOUT[tid] || LAYOUT.lined;
  const measure = typeof opts.measureFn === 'function' ? opts.measureFn : defaultMeasure;
  const titleLines = Array.isArray(opts.titleLines)
    ? opts.titleLines
    : wrapTextLines(measure, opts.title || '', m.bodyWidth);
  const textLines = Array.isArray(opts.textLines)
    ? opts.textLines
    : wrapTextLines(measure, opts.text || '', m.bodyWidth);

  let bodyH = 0;
  if (titleLines.length > 0) bodyH += titleLines.length * LINE_HEIGHT_PX + 6;
  bodyH += Math.max(1, textLines.length) * LINE_HEIGHT_PX;
  if (opts.photoUrl) {
    const ph = Number(opts.photoHeight) > 0 ? Number(opts.photoHeight) : 210;
    bodyH += ph + 36;
  }
  const total = m.top + Math.max(m.bodyMin, bodyH) + m.bottom;
  return Math.max(MIN_HEIGHT, Math.ceil(total));
}

function resolveDrawableSrc(src) {
  if (!src) return Promise.resolve('');
  if (src.indexOf('cloud://') === 0 && typeof wx !== 'undefined' && wx.cloud && typeof wx.cloud.downloadFile === 'function') {
    return wx.cloud.downloadFile({ fileID: src }).then(function (r) { return r.tempFilePath || ''; });
  }
  return Promise.resolve(src);
}

function loadCanvasImage(canvas, src) {
  if (!src) return Promise.resolve(null);
  return resolveDrawableSrc(src).then(function (resolved) {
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

function drawRuledLines(ctx, ruled, x, yStart, width, height) {
  if (ruled === 'none') return;
  ctx.save();
  if (ruled === 'dotted') {
    ctx.fillStyle = 'rgba(125, 135, 154, 0.45)';
    for (let y = yStart + LINE_HEIGHT_PX - 2; y <= yStart + height; y += LINE_HEIGHT_PX) {
      for (let px = x; px <= x + width; px += 5) {
        ctx.fillRect(px, y, 1.3, 1.3);
      }
    }
  } else if (ruled === 'solid') {
    ctx.strokeStyle = 'rgba(123, 155, 126, 0.5)';
    ctx.lineWidth = 1;
    for (let y = yStart + LINE_HEIGHT_PX - 1; y <= yStart + height; y += LINE_HEIGHT_PX) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + width, y);
      ctx.stroke();
    }
  }
  ctx.restore();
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

function drawTemplateShell(ctx, tid, tpl, d, opts, H, imgs) {
  const W = POSTER_WIDTH;
  ctx.fillStyle = tpl.deskBg;
  ctx.fillRect(0, 0, W, H);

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

  // postcard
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
}

/** 将整张信纸绘制到 Canvas 2D，返回实际逻辑尺寸 { width, height }。 */
async function renderLetterToCanvas(canvas, options) {
  const opts = options || {};
  const tid = stationery.resolveTemplateId(opts.templateId);
  const tpl = stationery.getTemplate(tid);
  const fid = fonts.resolveFontId(opts.fontId, tid);
  const fontFamily = fonts.getCanvasFontFamily(fid);
  const align = stationery.resolveAlign(opts.align);
  const d = stationery.formatLetterDate(opts.date, opts.startDate);
  const m = LAYOUT[tid] || LAYOUT.lined;

  const assetPaths = TEMPLATE_ASSETS[tid] || [];
  const loadedEntries = await Promise.all(
    assetPaths.map(function (p) { return loadCanvasImage(canvas, p).then(function (img) { return [p, img]; }); })
      .concat([loadCanvasImage(canvas, opts.photoUrl).then(function (img) { return ['__photo__', img]; })])
  );
  const imgs = {};
  loadedEntries.forEach(function (pair) { imgs[pair[0]] = pair[1]; });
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
  const titleLines = opts.title
    ? wrapTextLines(measureWithFont('bold ' + TITLE_FONT_PX + 'px ' + fontFamily), opts.title, m.bodyWidth)
    : [];
  const textLines = wrapTextLines(measureWithFont(BODY_FONT_PX + 'px ' + fontFamily), opts.text || '', m.bodyWidth);

  const W = POSTER_WIDTH;
  const H = measurePosterHeight({
    templateId: tid,
    titleLines: titleLines,
    textLines: textLines,
    photoUrl: photoImg ? opts.photoUrl : '',
    photoHeight: photoHeight,
  });

  const sysRatio = Number(opts.pixelRatio) || 2;
  const dpr = Math.min(3, Math.max(2, sysRatio));
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  drawTemplateShell(ctx, tid, tpl, d, opts, H, imgs);

  const bodyH = H - m.top - m.bottom;
  drawRuledLines(ctx, tpl.ruled, m.padX, m.top, m.bodyWidth, bodyH);

  // 绘制标题与正文
  ctx.save();
  ctx.fillStyle = tpl.inkColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align === 'center' ? 'center' : 'left';
  const textX = align === 'center' ? m.padX + m.bodyWidth / 2 : m.padX;
  let cursorY = m.top;

  if (titleLines.length > 0) {
    ctx.font = 'bold ' + TITLE_FONT_PX + 'px ' + fontFamily;
    titleLines.forEach(function (ln) {
      ctx.fillText(ln, textX, cursorY + LINE_HEIGHT_PX / 2);
      cursorY += LINE_HEIGHT_PX;
    });
    cursorY += 6;
  }

  ctx.font = BODY_FONT_PX + 'px ' + fontFamily;
  textLines.forEach(function (ln) {
    if (ln) ctx.fillText(ln, textX, cursorY + LINE_HEIGHT_PX / 2);
    cursorY += LINE_HEIGHT_PX;
  });
  ctx.restore();

  if (photoImg) {
    drawPolaroid(ctx, photoImg, m.padX, cursorY + 8, m.bodyWidth, 220);
  }

  // 信封口袋前景必须画在纸张之后，才有“插进信封里”的层次
  if (tid === 'envelope' && imgs['/images/stationery/env-pocket.png']) {
    ctx.drawImage(imgs['/images/stationery/env-pocket.png'], 14, H - 178, W - 28, 164);
  }

  return { width: W, height: H, dpr: dpr };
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
                wx.previewImage({ urls: [filePath] });
                resolve({ saved: false, previewed: true });
              }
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
