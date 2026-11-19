/** 信纸贴纸 SVG（下半）：手账、明信片。原创矢量，无第三方版权素材。 */
const RUST = '#8B3E16';

function perforated(x, y, w, h, r) {
  // 齿孔邮票外框
  const dots = [];
  for (let i = x; i <= x + w; i += r * 3) {
    dots.push('<circle cx="' + i + '" cy="' + y + '" r="' + r + '" fill="#000"/>');
    dots.push('<circle cx="' + i + '" cy="' + (y + h) + '" r="' + r + '" fill="#000"/>');
  }
  for (let j = y; j <= y + h; j += r * 3) {
    dots.push('<circle cx="' + x + '" cy="' + j + '" r="' + r + '" fill="#000"/>');
    dots.push('<circle cx="' + (x + w) + '" cy="' + j + '" r="' + r + '" fill="#000"/>');
  }
  return dots.join('');
}

function waves(x, y, n, len, color) {
  let out = '';
  for (let i = 0; i < n; i += 1) {
    const yy = y + i * 12;
    out += '<path d="M' + x + ' ' + yy + ' q' + len / 8 + ' -8 ' + len / 4 + ' 0 t' + len / 4 + ' 0 t' + len / 4 + ' 0 t' + len / 4 + ' 0" fill="none" stroke="' + color + '" stroke-width="3" stroke-linecap="round"/>';
  }
  return out;
}

module.exports = {
  'autumn-stamp': {
    w: 260, h: 190,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 190">' +
      '<g transform="rotate(-12 110 90)">' +
      '<rect x="30" y="20" width="150" height="130" rx="14" fill="#FBF3E6" stroke="' + RUST + '" stroke-width="5"/>' +
      '<rect x="40" y="30" width="130" height="110" rx="10" fill="none" stroke="' + RUST + '" stroke-width="2"/>' +
      '<path d="M140 52 Q104 56 92 92 Q118 110 146 98 Q132 84 140 52 Z" fill="#C8833F" stroke="' + RUST + '" stroke-width="3"/>' +
      '<path d="M92 92 L70 118 M96 88 L140 60 M98 92 L146 96" stroke="' + RUST + '" stroke-width="2"/>' +
      '<text x="62" y="56" font-family="Georgia,serif" font-size="20" fill="' + RUST + '">A</text>' +
      '<text x="62" y="80" font-family="Georgia,serif" font-size="20" fill="' + RUST + '">U</text>' +
      '<text x="56" y="130" font-family="Georgia,serif" font-size="20" fill="' + RUST + '">T U M N</text>' +
      '</g>' + waves(6, 150, 3, 90, RUST) + '</svg>',
  },
  'autumn-strap': {
    w: 680, h: 96,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 96">' +
      '<defs><pattern id="weave" width="10" height="10" patternUnits="userSpaceOnUse">' +
      '<rect width="10" height="10" fill="#C27A3A"/><path d="M0 10 L10 0" stroke="#A35E26" stroke-width="3"/></pattern></defs>' +
      '<g transform="rotate(-3 340 48)">' +
      '<rect x="-10" y="36" width="700" height="28" fill="url(#weave)"/>' +
      '<rect x="-10" y="36" width="700" height="3" fill="#E3A469" opacity="0.8"/>' +
      '<rect x="-10" y="61" width="700" height="3" fill="#7E4419" opacity="0.6"/>' +
      '<rect x="250" y="22" width="80" height="56" rx="12" fill="#E3E5E8" stroke="#9AA0A8" stroke-width="3"/>' +
      '<rect x="262" y="32" width="56" height="36" rx="7" fill="#F4F5F7" stroke="#B5BAC1" stroke-width="2"/>' +
      '<text x="290" y="60" font-family="Georgia,serif" font-size="26" text-anchor="middle" fill="#8D939B">W</text>' +
      '</g></svg>',
  },
  'post-stamp-left': {
    w: 360, h: 260,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 260">' +
      '<defs><mask id="perf"><rect width="360" height="260" fill="#fff"/>' + perforated(20, 14, 150, 196, 5) + '</mask></defs>' +
      '<g mask="url(#perf)"><rect x="20" y="14" width="150" height="196" fill="#FFFDF8"/>' +
      '<rect x="32" y="26" width="126" height="172" fill="#8FB0D6"/>' +
      '<rect x="64" y="64" width="62" height="118" rx="6" fill="#D9372B"/>' +
      '<path d="M56 64 Q95 34 134 64 Z" fill="#D9372B"/><rect x="56" y="60" width="78" height="8" fill="#B52A20"/>' +
      '<circle cx="95" cy="104" r="18" fill="none" stroke="#fff" stroke-width="3"/>' +
      '<rect x="84" y="142" width="22" height="30" rx="3" fill="none" stroke="#fff" stroke-width="3"/>' +
      '<text x="138" y="190" font-family="Arial,sans-serif" font-weight="700" font-size="28" text-anchor="end" fill="#fff">84</text></g>' +
      waves(120, 40, 4, 200, '#5A4A40') +
      '<g transform="rotate(-14 250 110)"><ellipse cx="250" cy="110" rx="62" ry="40" fill="none" stroke="#D9533B" stroke-width="5"/>' +
      '<text x="250" y="110" font-family="Georgia,serif" font-style="italic" font-weight="700" font-size="32" text-anchor="middle" fill="#D9533B">post</text>' +
      '<text x="250" y="134" font-family="Arial,sans-serif" font-size="14" text-anchor="middle" fill="#D9533B">LOVE</text></g>' +
      '<rect x="8" y="180" width="54" height="54" fill="none" stroke="#2E8B3E" stroke-width="5"/>' +
      '<text x="35" y="222" font-family="Georgia,serif" font-weight="700" font-size="34" text-anchor="middle" fill="#2E8B3E">W</text></svg>',
  },
  'post-stamp-right': {
    w: 320, h: 270,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 270">' +
      '<g transform="rotate(8 120 70)"><path d="M120 10 L180 110 L60 110 Z" fill="none" stroke="#7E5AA8" stroke-width="5" stroke-linejoin="round"/>' +
      '<path d="M100 82 L120 52 L140 82 Z" fill="#7E5AA8"/>' +
      '<text x="120" y="102" font-family="Georgia,serif" font-style="italic" font-size="16" text-anchor="middle" fill="#7E5AA8">With GO</text></g>' +
      '<g transform="rotate(16 150 190)"><rect x="96" y="120" width="104" height="140" rx="10" fill="none" stroke="#3E73C2" stroke-width="5"/>' +
      '<path d="M140 136 L150 150 L170 146 L152 158 L156 176 L146 162 L130 168 L142 156 Z" fill="#3E73C2"/>' +
      '<text x="148" y="206" font-family="Arial,sans-serif" font-weight="700" font-size="17" text-anchor="middle" fill="#3E73C2">AIR MAIL</text>' +
      '<text x="148" y="232" font-family="Arial,sans-serif" font-weight="700" font-size="17" text-anchor="middle" fill="#3E73C2">WITH ME</text></g>' +
      '<circle cx="262" cy="96" r="50" fill="none" stroke="#C9472F" stroke-width="5"/>' +
      '<circle cx="262" cy="96" r="38" fill="none" stroke="#C9472F" stroke-width="2"/>' +
      '<text x="262" y="90" font-family="Georgia,serif" font-weight="700" font-size="18" text-anchor="middle" fill="#C9472F">LOVE</text>' +
      '<text x="262" y="112" font-family="Georgia,serif" font-style="italic" font-size="14" text-anchor="middle" fill="#C9472F">Fast</text></svg>',
  },
  'post-twine': {
    w: 680, h: 48,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 48">' +
      '<path d="M0 30 Q340 18 680 26" stroke="rgba(0,0,0,0.12)" stroke-width="10" fill="none"/>' +
      '<path d="M0 24 Q340 12 680 20" stroke="#F7F1E8" stroke-width="8" fill="none"/>' +
      '<path d="M0 24 Q340 12 680 20" stroke="#C9412E" stroke-width="8" fill="none" stroke-dasharray="7 7"/></svg>',
  },
  'post-barcode': {
    w: 220, h: 84,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 84"><g transform="rotate(-4 110 42)">' +
      '<rect x="10" y="12" width="200" height="60" rx="6" fill="#FBFAF6" stroke="#D8D2C4" stroke-width="2"/>' +
      [2, 1, 3, 1, 2, 2, 1, 3, 1, 1, 2, 3, 1, 2, 1, 1, 3, 2, 1, 2, 1, 3, 1, 2].map(function (wd, i, arr) {
        let x = 22;
        for (let k = 0; k < i; k += 1) x += arr[k] * 2 + 2;
        return '<rect x="' + x + '" y="20" width="' + wd * 2 + '" height="34" fill="#2A2A2A"/>';
      }).join('') +
      '<text x="78" y="66" font-family="Arial,sans-serif" font-size="9" text-anchor="middle" fill="#2A2A2A">20261029 · WITH ME</text>' +
      '<circle cx="172" cy="40" r="16" fill="none" stroke="#2A2A2A" stroke-width="2"/>' +
      '<text x="172" y="45" font-family="Arial,sans-serif" font-size="14" text-anchor="middle" fill="#2A2A2A">信</text></g></svg>',
  },
};
