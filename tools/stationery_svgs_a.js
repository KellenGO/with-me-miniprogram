/** 信纸贴纸 SVG（上半）：信封、信纸、作业本。原创线稿，无第三方版权素材。 */
const BROWN = '#5B4343';
const NAVY = '#48546B';
const GREEN = '#3C7A47';

function star(cx, cy, r, color, rot) {
  const pts = [];
  for (let i = 0; i < 10; i += 1) {
    const rr = i % 2 === 0 ? r : r * 0.45;
    const a = (Math.PI / 5) * i - Math.PI / 2 + (rot || 0);
    pts.push((cx + rr * Math.cos(a)).toFixed(1) + ',' + (cy + rr * Math.sin(a)).toFixed(1));
  }
  return '<polygon points="' + pts.join(' ') + '" fill="' + color + '" opacity="0.85"/>';
}

module.exports = {
  'env-emblem': {
    w: 120, h: 60,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60">' +
      '<path d="M30 46 A30 30 0 0 1 90 46 Z" fill="' + BROWN + '"/>' +
      [0, 1, 2, 3, 4, 5, 6].map(function (i) {
        const a = Math.PI + (Math.PI / 8) * (i + 1);
        const x1 = 60 + 10 * Math.cos(a), y1 = 46 + 10 * Math.sin(a);
        const x2 = 60 + 26 * Math.cos(a), y2 = 46 + 26 * Math.sin(a);
        return '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" stroke="#FFF7DC" stroke-width="2.4" stroke-linecap="round"/>';
      }).join('') +
      '<rect x="26" y="46" width="68" height="4" rx="2" fill="' + BROWN + '"/></svg>',
  },
  'env-pet': {
    w: 260, h: 180,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 180" fill="none" stroke="' + BROWN + '" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M98 70 L92 34 L114 52 Q130 46 146 52 L168 34 L162 70"/>' +
      '<path d="M98 70 Q94 104 130 106 Q166 104 162 70"/>' +
      '<path d="M112 46 Q122 30 140 40" fill="' + BROWN + '"/>' +
      '<circle cx="117" cy="76" r="2.5" fill="' + BROWN + '"/><circle cx="143" cy="76" r="2.5" fill="' + BROWN + '"/>' +
      '<path d="M124 88 Q130 93 136 88"/>' +
      '<path d="M106 104 Q96 128 104 150 L156 150 Q164 128 154 104"/>' +
      '<circle cx="130" cy="118" r="2" fill="' + BROWN + '"/><circle cx="130" cy="130" r="2" fill="' + BROWN + '"/>' +
      '<path d="M108 140 Q130 128 152 140 Q130 150 108 140"/>' +
      '<line x1="40" y1="138" x2="226" y2="160"/></svg>',
  },
  'env-pocket': {
    w: 680, h: 360,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 360">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E9E5DC"/><stop offset="1" stop-color="#D9D3C7"/></linearGradient></defs>' +
      '<path d="M0 40 L340 200 L680 40 L680 360 L0 360 Z" fill="url(#g)"/>' +
      '<path d="M0 40 L340 200 L680 40" fill="none" stroke="#C9C2B4" stroke-width="3"/>' +
      '<path d="M0 360 L300 190 M680 360 L380 190" stroke="#CFC8BA" stroke-width="2" opacity="0.7"/>' +
      [[60, 120, 14, 0.2], [130, 250, 12, 0.6], [210, 320, 13, 0.1], [300, 270, 11, 0.4], [420, 300, 14, 0.9], [500, 240, 12, 0.3], [600, 130, 13, 0.7], [620, 300, 12, 0.2], [80, 320, 11, 0.5], [380, 330, 10, 0.8]]
        .map(function (s) { return star(s[0], s[1], s[2], '#7E6A8E', s[3]); }).join('') +
      '</svg>',
  },
  'lined-pet': {
    w: 220, h: 200,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 200" fill="none" stroke="' + NAVY + '" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M86 66 L82 30 L104 48 Q120 42 136 48 L156 30 L152 66"/>' +
      '<path d="M86 66 Q82 100 119 102 Q156 100 152 66"/>' +
      '<path d="M100 44 Q112 28 132 38" fill="' + NAVY + '"/>' +
      '<circle cx="106" cy="72" r="2.5" fill="' + NAVY + '"/><circle cx="132" cy="72" r="2.5" fill="' + NAVY + '"/>' +
      '<path d="M113 84 Q119 89 125 84"/>' +
      '<path d="M94 100 Q84 130 90 170 L150 170 Q156 130 146 100"/>' +
      '<rect x="56" y="104" width="30" height="34" rx="5"/><path d="M56 112 Q44 120 56 128"/>' +
      '<path d="M66 96 Q62 90 68 84 M76 96 Q72 90 78 84"/>' +
      '<path d="M86 120 Q96 118 100 130"/>' +
      '<line x1="20" y1="170" x2="210" y2="178"/></svg>',
  },
  'note-duck': {
    w: 220, h: 220,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220">' +
      '<rect x="6" y="6" width="208" height="208" rx="6" fill="#F6FAF2"/>' +
      '<svg x="8" y="8" width="204" height="204" viewBox="8 8 204 204">' +
      Array.from({ length: 22 }).map(function (_, i) {
        return '<line x1="' + (i * 14 - 80) + '" y1="214" x2="' + (i * 14 + 40) + '" y2="6" stroke="#6FB07A" stroke-width="2" opacity="0.45"/>';
      }).join('') + '</svg>' +
      '<rect x="6" y="6" width="208" height="208" rx="6" fill="none" stroke="' + GREEN + '" stroke-width="5"/>' +
      '<ellipse cx="70" cy="58" rx="46" ry="26" fill="#fff" stroke="#2D2D2D" stroke-width="3"/>' +
      '<path d="M90 80 L100 96 L78 82" fill="#fff" stroke="#2D2D2D" stroke-width="3" stroke-linejoin="round"/>' +
      '<text x="70" y="66" font-family="Georgia,serif" font-size="24" text-anchor="middle" fill="#2D2D2D">Hi!</text>' +
      '<path d="M120 200 Q100 130 140 104 Q186 84 200 130 Q212 176 196 200 Z" fill="#fff" stroke="#2D2D2D" stroke-width="4"/>' +
      '<circle cx="150" cy="122" r="5" fill="#2D2D2D"/>' +
      '<path d="M118 132 Q96 128 98 144 Q112 150 132 142 Z" fill="#F2B04A" stroke="#2D2D2D" stroke-width="3"/>' +
      '<path d="M134 166 Q164 176 196 166" stroke="#2D2D2D" stroke-width="10" fill="none" stroke-linecap="round"/>' +
      '<path d="M166 96 Q176 80 170 70" stroke="#2D2D2D" stroke-width="3" fill="none"/></svg>',
  },
  'note-bar': {
    w: 640, h: 24,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 24">' +
      '<rect x="0" y="6" width="640" height="12" fill="' + GREEN + '"/>' +
      Array.from({ length: 80 }).map(function (_, i) {
        return '<line x1="' + (i * 8) + '" y1="6" x2="' + (i * 8 + 6) + '" y2="18" stroke="#2C5E35" stroke-width="2" opacity="0.6"/>';
      }).join('') + '</svg>',
  },
  'note-footer': {
    w: 640, h: 96,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 96">' +
      [[390, '1'], [480, '2'], [570, '3']].map(function (d) {
        const x = d[0];
        return '<g transform="translate(' + x + ',8)">' +
          '<path d="M0 50 Q-4 18 22 12 Q46 8 50 34 Q54 58 34 62 L8 62 Q0 60 0 50 Z" fill="#fff" stroke="#2D2D2D" stroke-width="3"/>' +
          '<circle cx="32" cy="24" r="3" fill="#2D2D2D"/>' +
          '<path d="M48 26 Q60 26 58 34 Q52 36 48 32 Z" fill="#F2B04A" stroke="#2D2D2D" stroke-width="2"/>' +
          '<text x="22" y="52" font-family="Georgia,serif" font-size="18" text-anchor="middle" fill="#2D2D2D">' + d[1] + '</text>' +
          '<path d="M16 62 L12 74 M30 62 L32 74" stroke="#E0533D" stroke-width="3" stroke-linecap="round"/></g>';
      }).join('') +
      '<path d="M440 50 q6 -6 12 0 t12 0 M530 50 q6 -6 12 0 t12 0" stroke="#2D2D2D" stroke-width="2" fill="none"/>' +
      '<rect x="0" y="84" width="640" height="10" fill="' + GREEN + '"/>' +
      Array.from({ length: 80 }).map(function (_, i) {
        return '<line x1="' + (i * 8) + '" y1="84" x2="' + (i * 8 + 6) + '" y2="94" stroke="#2C5E35" stroke-width="2" opacity="0.6"/>';
      }).join('') + '</svg>',
  },
};
