/** 信纸贴纸 SVG（扩展）：方格本、车票、拍立得、花笺、夜信、便利贴。原创矢量，无第三方版权素材。 */

function star5(cx, cy, r, color) {
  const pts = [];
  for (let i = 0; i < 10; i += 1) {
    const rr = i % 2 === 0 ? r : r * 0.44;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    pts.push((cx + rr * Math.cos(a)).toFixed(1) + ',' + (cy + rr * Math.sin(a)).toFixed(1));
  }
  return '<polygon points="' + pts.join(' ') + '" fill="' + color + '"/>';
}

function sparkle4(cx, cy, r, color, op) {
  const r2 = r * 0.24;
  return '<path d="M' + cx + ' ' + (cy - r) +
    ' Q' + cx + ' ' + cy + ' ' + (cx + r) + ' ' + cy +
    ' Q' + cx + ' ' + cy + ' ' + cx + ' ' + (cy + r) +
    ' Q' + cx + ' ' + cy + ' ' + (cx - r) + ' ' + cy +
    ' Q' + cx + ' ' + cy + ' ' + cx + ' ' + (cy - r) + ' Z" fill="' + color + '"' +
    (op ? ' opacity="' + op + '"' : '') + '/>' +
    '<circle cx="' + cx + '" cy="' + cy + '" r="' + r2.toFixed(1) + '" fill="' + color + '"' +
    (op ? ' opacity="' + op + '"' : '') + '/>';
}

module.exports = {
  // 7. 方格本：长尾夹 + 索引贴 / 几何印章
  'grid-clip': {
    w: 180, h: 110,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 110">' +
      '<rect x="74" y="42" width="94" height="44" rx="8" fill="#DCE6F4" stroke="#4A76B8" stroke-width="3"/>' +
      '<rect x="82" y="50" width="22" height="28" rx="4" fill="#4A76B8"/>' +
      '<line x1="114" y1="58" x2="154" y2="58" stroke="#4A76B8" stroke-width="3" stroke-linecap="round"/>' +
      '<line x1="114" y1="70" x2="142" y2="70" stroke="#8B9EB8" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M36 44 C36 16, 62 16, 62 44" fill="none" stroke="#8B9EB8" stroke-width="3.5" stroke-linecap="round"/>' +
      '<path d="M22 46 L76 46 L82 94 L16 94 Z" fill="#2B3A4E"/>' +
      '<rect x="24" y="52" width="50" height="6" rx="2" fill="#4A76B8"/>' +
      '<rect x="14" y="88" width="70" height="10" rx="5" fill="#4A76B8"/>' +
      '<circle cx="49" cy="72" r="6" fill="#DCE6F4"/></svg>',
  },
  'grid-stamp': {
    w: 160, h: 140,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 140">' +
      '<g transform="rotate(-8 80 70)">' +
      '<rect x="18" y="18" width="124" height="104" rx="8" fill="#FBFCFF" stroke="#4A76B8" stroke-width="3.5"/>' +
      '<rect x="26" y="26" width="108" height="88" rx="4" fill="none" stroke="#8B9EB8" stroke-width="1.5" stroke-dasharray="5 4"/>' +
      '<path d="M38 46 H122 M38 66 H122 M38 86 H122 M60 36 V104 M98 36 V104" stroke="#DCE6F4" stroke-width="2"/>' +
      '<rect x="50" y="52" width="60" height="24" rx="4" fill="#4A76B8"/>' +
      '<text x="80" y="69" font-family="Arial,sans-serif" font-weight="700" font-size="13" text-anchor="middle" fill="#FBFCFF">NOTE</text>' +
      '<text x="80" y="102" font-family="Georgia,serif" font-size="11" text-anchor="middle" fill="#4A76B8">GRID 32</text>' +
      '</g></svg>',
  },

  // 8. 车票：椭圆邮戳 / 打孔条码存根
  'ticket-seal': {
    w: 200, h: 160,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 160">' +
      '<g transform="rotate(-11 100 80)">' +
      '<ellipse cx="100" cy="80" rx="84" ry="52" fill="#FFF8F5" stroke="#B84D52" stroke-width="4.5"/>' +
      '<ellipse cx="100" cy="80" rx="74" ry="43" fill="none" stroke="#B84D52" stroke-width="1.8" stroke-dasharray="6 3"/>' +
      '<line x1="34" y1="62" x2="166" y2="62" stroke="#B84D52" stroke-width="1.8"/>' +
      '<line x1="34" y1="98" x2="166" y2="98" stroke="#B84D52" stroke-width="1.8"/>' +
      '<text x="100" y="54" font-family="Arial,sans-serif" font-weight="700" font-size="11" text-anchor="middle" letter-spacing="2" fill="#B84D52">EXPRESS</text>' +
      '<text x="100" y="86" font-family="Georgia,serif" font-weight="700" font-size="22" text-anchor="middle" fill="#B84D52">WITH ME</text>' +
      star5(54, 108, 5, '#B84D52') +
      '<text x="100" y="112" font-family="Arial,sans-serif" font-size="9" text-anchor="middle" fill="#B84D52">MEMORY LINE</text>' +
      star5(146, 108, 5, '#B84D52') +
      '</g></svg>',
  },
  'ticket-barcode': {
    w: 240, h: 72,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 72">' +
      '<rect x="6" y="8" width="228" height="56" rx="6" fill="#FFF8F5" stroke="#A88284" stroke-width="2"/>' +
      '<circle cx="6" cy="36" r="7" fill="#EEDAD6"/><circle cx="234" cy="36" r="7" fill="#EEDAD6"/>' +
      [2, 1, 3, 1, 2, 1, 2, 3, 1, 1, 2, 2, 1, 3, 1, 2, 1, 2, 3, 1, 2, 1, 2].map(function (wd, i, arr) {
        let x = 22;
        for (let k = 0; k < i; k += 1) x += arr[k] * 2.2 + 2.4;
        return '<rect x="' + x.toFixed(1) + '" y="16" width="' + (wd * 2.2).toFixed(1) + '" height="30" fill="#422B29"/>';
      }).join('') +
      '<text x="95" y="58" font-family="Arial,sans-serif" font-size="9" text-anchor="middle" fill="#422B29">WITH ME · TICKET STUB</text>' +
      '<line x1="184" y1="14" x2="184" y2="58" stroke="#B84D52" stroke-width="1.5" stroke-dasharray="3 3"/>' +
      star5(208, 36, 12, '#B84D52') + '</svg>',
  },

  // 9. 拍立得：斜纹纸胶带 / 线稿相机
  'polaroid-tape': {
    w: 240, h: 64,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 64">' +
      '<g transform="rotate(-2 120 32)">' +
      '<path d="M18 14 L224 12 L218 24 L226 36 L218 50 L16 52 L24 38 L14 26 Z" fill="#DFE8F2" opacity="0.92" stroke="#B6C6DA" stroke-width="1.5"/>' +
      Array.from({ length: 14 }).map(function (_, i) {
        const x = 22 + i * 15;
        return '<line x1="' + x + '" y1="14" x2="' + (x - 10) + '" y2="51" stroke="#F6F9FC" stroke-width="4" opacity="0.85"/>';
      }).join('') +
      '</g></svg>',
  },
  'polaroid-cam': {
    w: 160, h: 110,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 110">' +
      '<rect x="24" y="20" width="112" height="76" rx="14" fill="#FFFFFF" stroke="#5B6C86" stroke-width="4"/>' +
      '<path d="M24 50 H136" stroke="#5B6C86" stroke-width="3"/>' +
      '<rect x="38" y="30" width="22" height="12" rx="3" fill="#DFE3E8" stroke="#5B6C86" stroke-width="2.5"/>' +
      '<circle cx="114" cy="36" r="8" fill="#D97C8E"/>' +
      '<circle cx="80" cy="62" r="22" fill="#FFFFFF" stroke="#5B6C86" stroke-width="4"/>' +
      '<circle cx="80" cy="62" r="13" fill="#DFE3E8" stroke="#5B6C86" stroke-width="2.5"/>' +
      '<circle cx="85" cy="57" r="3.5" fill="#FFFFFF"/>' +
      '<rect x="52" y="88" width="56" height="8" rx="3" fill="#5B6C86"/>' +
      '<path d="M114 33 C112 30, 108 32, 110 35 L114 39 L118 35 C120 32, 116 30, 114 33 Z" fill="#FFFFFF"/></svg>',
  },

  // 10. 花笺：干花叶枝 / 植物压花印
  'botanical-sprig': {
    w: 220, h: 190,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 190">' +
      '<path d="M40 164 Q96 122 162 42" fill="none" stroke="#598268" stroke-width="3.5" stroke-linecap="round"/>' +
      '<path d="M88 124 Q64 110 56 88 Q82 90 92 114 Z" fill="#85AD92" stroke="#598268" stroke-width="2"/>' +
      '<path d="M108 104 Q138 108 156 90 Q134 78 112 96 Z" fill="#85AD92" stroke="#598268" stroke-width="2"/>' +
      '<path d="M126 82 Q104 62 104 38 Q128 48 132 74 Z" fill="#A5C4AE" stroke="#598268" stroke-width="2"/>' +
      '<path d="M70 140 Q94 148 112 138 Q96 124 74 134 Z" fill="#A5C4AE" stroke="#598268" stroke-width="2"/>' +
      [0, 1, 2, 3, 4].map(function (i) {
        const a = (Math.PI * 2 / 5) * i - Math.PI / 2;
        const px = 160 + 16 * Math.cos(a);
        const py = 46 + 16 * Math.sin(a);
        return '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="10" fill="#E7A8B0"/>';
      }).join('') +
      '<circle cx="160" cy="46" r="7" fill="#E8C87A"/>' +
      '<circle cx="122" cy="128" r="5" fill="#E7A8B0"/>' +
      '<circle cx="64" cy="146" r="4" fill="#E8C87A"/></svg>',
  },
  'botanical-seal': {
    w: 150, h: 110,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 110">' +
      '<ellipse cx="75" cy="55" rx="60" ry="40" fill="#FCFBF7" stroke="#598268" stroke-width="2.5"/>' +
      '<ellipse cx="75" cy="55" rx="52" ry="33" fill="none" stroke="#8CA394" stroke-width="1.2" stroke-dasharray="4 3"/>' +
      '<path d="M40 62 Q58 46 75 40 Q92 46 110 62" fill="none" stroke="#598268" stroke-width="2"/>' +
      '<path d="M54 50 Q46 36 58 32 Q66 40 60 48 Z" fill="#85AD92"/>' +
      '<path d="M96 50 Q104 36 92 32 Q84 40 90 48 Z" fill="#85AD92"/>' +
      '<circle cx="75" cy="36" r="5" fill="#E7A8B0"/>' +
      '<text x="75" y="74" font-family="Georgia,serif" font-size="13" text-anchor="middle" letter-spacing="2" fill="#598268">FLORA</text></svg>',
  },

  // 11. 夜信：新月星宿 / 星夜云线
  'night-moon': {
    w: 210, h: 170,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 170">' +
      '<path d="M116 26 A46 46 0 1 0 162 104 A36 36 0 1 1 116 26 Z" fill="#E6C47A"/>' +
      '<path d="M42 128 L76 96 L118 118 L166 136" fill="none" stroke="#98A4C6" stroke-width="1.6" stroke-dasharray="4 4"/>' +
      sparkle4(56, 46, 12, '#E6C47A', 0.95) +
      sparkle4(164, 52, 9, '#E6C47A', 0.85) +
      sparkle4(84, 136, 8, '#EEF2FA', 0.8) +
      '<circle cx="42" cy="128" r="3.5" fill="#E6C47A"/>' +
      '<circle cx="76" cy="96" r="4" fill="#EEF2FA"/>' +
      '<circle cx="118" cy="118" r="3.5" fill="#E6C47A"/>' +
      '<circle cx="166" cy="136" r="3" fill="#EEF2FA"/></svg>',
  },
  'night-stars': {
    w: 420, h: 64,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 64">' +
      '<path d="M12 48 Q84 36 144 46 Q210 56 276 42 Q346 30 408 46" fill="none" stroke="#526089" stroke-width="2.5" stroke-linecap="round"/>' +
      '<path d="M48 56 Q130 48 214 54 Q306 58 378 50" fill="none" stroke="#98A4C6" stroke-width="1.4" opacity="0.65"/>' +
      sparkle4(48, 26, 10, '#E6C47A', 0.95) +
      sparkle4(142, 20, 7, '#EEF2FA', 0.8) +
      sparkle4(228, 28, 11, '#E6C47A', 0.95) +
      sparkle4(314, 18, 8, '#EEF2FA', 0.85) +
      sparkle4(376, 28, 9, '#E6C47A', 0.9) +
      '<circle cx="96" cy="30" r="2.5" fill="#98A4C6"/>' +
      '<circle cx="186" cy="36" r="2.2" fill="#E6C47A"/>' +
      '<circle cx="272" cy="24" r="2.5" fill="#98A4C6"/></svg>',
  },

  // 12. 便利贴：粉色波点和纸胶带 / 双心贴纸
  'scrapbook-tape': {
    w: 260, h: 64,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 64">' +
      '<g transform="rotate(-1.5 130 32)">' +
      '<path d="M16 14 L244 12 L238 24 L246 38 L236 50 L18 52 L24 38 L14 26 Z" fill="#F5C6D2" stroke="#E2A4B5" stroke-width="1.5"/>' +
      '<line x1="20" y1="24" x2="240" y2="24" stroke="#FFFFFF" stroke-width="3" opacity="0.45"/>' +
      '<line x1="20" y1="40" x2="240" y2="40" stroke="#FFFFFF" stroke-width="3" opacity="0.45"/>' +
      [42, 78, 114, 150, 186, 222].map(function (cx, idx) {
        return '<circle cx="' + cx + '" cy="' + (idx % 2 === 0 ? 24 : 39) + '" r="4.5" fill="#C25E7E" opacity="0.8"/>';
      }).join('') +
      '</g></svg>',
  },
  'scrapbook-heart': {
    w: 150, h: 130,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 130">' +
      '<rect x="14" y="16" width="122" height="98" rx="14" fill="#FFFDF8" stroke="#B85C76" stroke-width="2.5"/>' +
      '<path d="M62 48 C54 36, 36 42, 40 58 C44 72, 62 84, 62 84 C62 84, 80 72, 84 58 C88 42, 70 36, 62 48 Z" fill="#F5C6D2" stroke="#B85C76" stroke-width="3" stroke-linejoin="round"/>' +
      '<path d="M92 58 C86 48, 72 52, 75 64 C78 74, 92 84, 92 84 C92 84, 106 74, 109 64 C112 52, 98 48, 92 58 Z" fill="#B85C76"/>' +
      '<path d="M32 96 Q75 104 118 96" fill="none" stroke="#E2A4B5" stroke-width="2.5" stroke-linecap="round"/></svg>',
  },
};
