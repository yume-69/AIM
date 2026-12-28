'use strict';
// キャラクター画像。web/characters/ に同じ名前のPNGがあればそれを使い、なければ仮の絵を使う。

const INK = '#3b1230';

function face(eyes, mouth) {
  const eyeShapes = {
    open: '<ellipse cx="68" cy="88" rx="9" ry="13"/><ellipse cx="132" cy="88" rx="9" ry="13"/><circle cx="71" cy="83" r="4" fill="#fff"/><circle cx="135" cy="83" r="4" fill="#fff"/>',
    happy: '<path d="M54 92q14-20 28 0M118 92q14-20 28 0" fill="none" stroke-width="7"/>',
    hurt: '<path d="M56 78l20 11-20 11M144 78l-20 11 20 11" fill="none" stroke-width="7"/>',
    flat: '<path d="M56 86h24M120 86h24" fill="none" stroke-width="7"/><path d="M61 88a8 9 0 0 0 16 0zM125 88a8 9 0 0 0 16 0z"/>',
    sad: '<path d="M54 74l24-9M146 74l-24-9" fill="none" stroke-width="6"/><ellipse cx="68" cy="93" rx="8" ry="11"/><ellipse cx="132" cy="93" rx="8" ry="11"/>',
  };
  const mouthShapes = {
    smile: '<path d="M80 114q20 20 40 0" fill="none" stroke-width="7"/>',
    open: '<path d="M80 112h40q-2 32-20 32t-20-32z"/><path d="M88 134q12-10 24 0-5 10-12 10t-12-10z" fill="#ff5d6c" stroke="none"/>',
    round: '<ellipse cx="100" cy="126" rx="11" ry="14"/>',
    flat: '<path d="M84 122h32" fill="none" stroke-width="7"/>',
    frown: '<path d="M82 130q18-18 36 0" fill="none" stroke-width="7"/>',
  };
  return `<g fill="${INK}" stroke="${INK}" stroke-width="0" stroke-linecap="round" stroke-linejoin="round">${eyeShapes[eyes]}${mouthShapes[mouth]}</g>`;
}

const svg = (width, height, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width * 2}" height="${height * 2}" viewBox="0 0 ${width} ${height}">${content}</svg>`;

// 的: 当たり判定の円いっぱいに体を描く
const target = (eyes, mouth) => svg(200, 200, `
  <path d="M34 62Q18 12 58 20zM166 62Q182 12 142 20z" fill="#f29a1f" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
  <circle cx="100" cy="102" r="92" fill="#ffc933" stroke="${INK}" stroke-width="6"/>
  <path d="M185 78A89 89 0 0 1 27 153Q130 172 185 78z" fill="#f29a1f"/>
  <path d="M36 62Q52 34 80 25" fill="none" stroke="#fff3b8" stroke-width="9" stroke-linecap="round"/>
  <ellipse cx="46" cy="114" rx="13" ry="8" fill="#ff7a59"/><ellipse cx="154" cy="114" rx="13" ry="8" fill="#ff7a59"/>
  ${face(eyes, mouth)}`);

// ナビ役: ヘッドホンをつけたねこ
const arms = {
  down: '<path d="M62 208q-26 20-20 48M138 208q26 20 20 48"/>',
  point: '<path d="M62 208q-26 20-20 48M138 210q34-4 44-40"/>',
  up: '<path d="M62 212q-34-10-40-48M138 212q34-10 40-48"/>',
};
const navi = (eyes, mouth, arm) => svg(200, 300, `
  <g stroke="${INK}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round">
    <path d="M62 62Q30-4 58 6q26 10 34 52zM138 62q32-66 4-56-26 10-34 52z" fill="#fff"/>
    <path d="M66 46Q50 14 60 20q14 8 18 26zM134 46q16-32 6-26-14 8-18 26z" fill="#ff9dbb" stroke="none"/>
    <path d="M76 262v26M124 262v26" stroke-width="20"/>
    <g fill="none"><g stroke-width="22">${arms[arm]}</g><g stroke="#fff" stroke-width="11">${arms[arm]}</g></g>
    <path d="M66 176h68q18 46 14 88-48 14-96 0-4-42 14-88z" fill="#23a6a0"/>
    <path d="M118 178h16q18 46 14 86l-22 6q8-50-8-92z" fill="#167c7b" stroke="none"/>
    <ellipse cx="100" cy="106" rx="82" ry="70" fill="#fff"/>
    <path d="M176 92a78 66 0 0 1-140 58q92 20 140-58z" fill="#f6dbe6" stroke="none"/>
    <path d="M18 92Q30 26 100 26t82 66" fill="none" stroke-width="13"/>
    <rect x="4" y="82" width="28" height="50" rx="13" fill="#ffc933"/><rect x="168" y="82" width="28" height="50" rx="13" fill="#ffc933"/>
  </g>
  <ellipse cx="50" cy="118" rx="12" ry="7" fill="#ff9dbb"/><ellipse cx="150" cy="118" rx="12" ry="7" fill="#ff9dbb"/>
  ${face(eyes, mouth)}`);

const PLACEHOLDERS = {
  target_normal: target('open', 'smile'),
  target_call: target('open', 'open'),
  target_hit: target('hurt', 'round'),
  target_pose: target('happy', 'open'),
  navi_normal: navi('open', 'smile', 'down'),
  navi_call: navi('open', 'open', 'point'),
  navi_combo: navi('happy', 'open', 'point'),
  navi_happy: navi('happy', 'smile', 'up'),
  navi_even: navi('flat', 'flat', 'down'),
  navi_sad: navi('sad', 'frown', 'down'),
  navi_best: navi('happy', 'open', 'up'),
};

/** 名前 → Image。まず仮の絵を入れ、PNGが見つかれば差し替える。 */
const ART = {};
for (const [name, source] of Object.entries(PLACEHOLDERS)) {
  ART[name] = new Image();
  ART[name].src = 'data:image/svg+xml,' + encodeURIComponent(source);
  const custom = new Image();
  custom.onload = () => {
    ART[name] = custom;
    for (const img of document.querySelectorAll(`img[data-art="${name}"]`)) img.src = custom.src;
  };
  custom.src = `characters/${name}.png`;
}

function showArt(img, name) {
  img.dataset.art = name;
  img.src = ART[name].src;
}
