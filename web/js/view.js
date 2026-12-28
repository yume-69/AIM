'use strict';
// 3D空間をcanvasに描く。視点は原点に固定で、向きと拡大率だけが変わる。

const PALETTES = {
  aim: { wall: '#17777a', side: '#0f5d63', floor: '#0a474e', line: '#2b8f8f' },
  rhythm: { wall: '#ff86a9', side: '#e8608a', floor: '#b83a68', line: '#ff9dbb' },
};
const ROOM = { x: 12, bottom: -4.5, top: 6, back: 12.5, front: -6 };
const JUDGE_TEXT = { perfect: 'Perfect!', good: 'Good', aimMiss: '狙いミス', overlooked: '見逃し', early: '早い', late: '遅い' };

class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.yaw = this.pitch = 0;
    this.taps = [];
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  resize() {
    const ratio = Math.min(2, devicePixelRatio || 1);
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.width = width;
    this.height = height;
    this.g.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  get portrait() { return this.canvas.clientHeight > this.canvas.clientWidth; }

  /** 視野角で決める (照準を動かす操作用)。縦長画面では縦を基準にする。 */
  setFov(degrees) {
    this.cx = this.width / 2;
    this.cy = this.height / 2;
    this.focal = Math.max(this.width, this.height) / 2 / Math.tan(degrees * Math.PI / 360);
  }

  /** 的の出る範囲がちょうど収まるようにする (タップ操作用)。 */
  setFit({ x, y, center = 0, top, bottom }) {
    const height = this.height - top - bottom;
    this.focal = Math.min(this.width / 2 / x, height / 2 / y) * DISTANCE;
    this.cx = this.width / 2;
    this.cy = top + height / 2 + center * this.focal / DISTANCE;
  }

  look(yaw, pitch) {
    this.yaw += yaw;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + pitch));
  }

  toCamera({ x, y, z }) {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const flat = x * sy + z * cy; // 水平方向の前向き成分
    return { x: x * cy - z * sy, y: y * cp + flat * sp, z: flat * cp - y * sp };
  }

  /** 画面上の点を通る視線の向き */
  ray(px, py) {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const u = (px - this.cx) / this.focal, v = (this.cy - py) / this.focal;
    const flat = cp + v * sp, length = Math.hypot(u, v, 1);
    return { x: (u * cy + flat * sy) / length, y: (v * cp - sp) / length, z: (flat * cy - u * sy) / length };
  }

  get center() { return this.ray(this.cx, this.cy); }

  project(point) {
    const c = this.toCamera(point);
    return c.z < 0.05 ? null : { x: this.cx + c.x / c.z * this.focal, y: this.cy - c.y / c.z * this.focal, scale: this.focal / c.z };
  }

  polygon(points, color) {
    // 視点より後ろの部分を切り取ってから投影する
    const near = 0.05, cam = points.map(p => this.toCamera(p)), out = [];
    cam.forEach((a, i) => {
      const b = cam[(i + 1) % cam.length];
      if (a.z >= near) out.push(a);
      if (a.z >= near !== b.z >= near) {
        const t = (near - a.z) / (b.z - a.z);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: near });
      }
    });
    if (out.length < 3) return;
    const { g } = this;
    g.beginPath();
    for (const p of out) g.lineTo(this.cx + p.x / p.z * this.focal, this.cy - p.y / p.z * this.focal);
    g.closePath();
    g.fillStyle = color;
    g.fill();
  }

  room(palette, beat) {
    const { x, bottom: b, top: t, back, front } = ROOM, { g } = this;
    g.fillStyle = palette.side;
    g.fillRect(0, 0, this.width, this.height);
    this.polygon([{ x: -x, y: b, z: front }, { x, y: b, z: front }, { x, y: b, z: back }, { x: -x, y: b, z: back }], palette.floor);
    this.polygon([{ x: -x, y: b, z: back }, { x, y: b, z: back }, { x, y: t, z: back }, { x: -x, y: t, z: back }], palette.wall);
    if (beat === undefined) {
      // 視点の動きがわかるように格子の目印を付ける
      for (let i = -10; i <= 10; i += 2.5) this.polygon([{ x: i - 0.03, y: b, z: back }, { x: i + 0.03, y: b, z: back }, { x: i + 0.03, y: t, z: back }, { x: i - 0.03, y: t, z: back }], palette.line);
      for (let i = -2.5; i <= 5; i += 2.5) this.polygon([{ x: -x, y: i - 0.03, z: back }, { x, y: i - 0.03, z: back }, { x, y: i + 0.03, z: back }, { x: -x, y: i + 0.03, z: back }], palette.line);
      return;
    }
    // 拍に合わせて少しずつ回る放射状の模様
    const center = this.project({ x: 0, y: 0, z: back });
    if (!center) return;
    const turn = this.calm ? 0 : (Math.floor(beat) + Math.min(1, beat % 1 * 5)) * Math.PI / 48;
    const wall = [this.project({ x: -x, y: t, z: back }), this.project({ x, y: b, z: back })];
    g.save();
    if (wall[0] && wall[1]) { g.beginPath(); g.rect(wall[0].x, wall[0].y, wall[1].x - wall[0].x, wall[1].y - wall[0].y); g.clip(); }
    g.fillStyle = palette.line;
    for (let i = 0; i < 12; i++) {
      const a = turn + i * Math.PI / 6, r = this.width + this.height;
      g.beginPath();
      g.moveTo(center.x, center.y);
      g.lineTo(center.x + Math.cos(a) * r, center.y + Math.sin(a) * r);
      g.lineTo(center.x + Math.cos(a + Math.PI / 12) * r, center.y + Math.sin(a + Math.PI / 12) * r);
      g.fill();
    }
    g.restore();
  }

  circle(x, y, r, color) {
    const { g } = this;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
  }

  ball(target, locked) {
    const p = this.project(target);
    if (!p) return;
    const r = target.radius * p.scale, { g } = this;
    this.circle(p.x, p.y, r, locked ? '#d9432f' : '#f0a21c');
    g.save();
    g.clip();
    this.circle(p.x - r * 0.16, p.y - r * 0.18, r * 0.95, locked ? '#ff6a4d' : '#ffd043');
    g.restore();
    this.circle(p.x - r * 0.35, p.y - r * 0.4, r * 0.18, '#fff6d0');
  }

  /** 画像を縦横比を保って、中央下 (x, bottom) を基準に描く。 */
  character(name, x, bottom, height, { stretch = 0, alpha = 1 } = {}) {
    const image = ART[name];
    if (!image.complete || !image.naturalWidth) return;
    const h = height * (1 + stretch), w = height * image.naturalWidth / image.naturalHeight * (1 - stretch);
    this.g.globalAlpha = alpha;
    this.g.drawImage(image, x - w / 2, bottom - h, w, h);
    this.g.globalAlpha = 1;
  }

  text(text, x, y, size, color = '#fff') {
    const { g } = this;
    g.font = `800 ${size}px "M PLUS Rounded 1c", "Hiragino Maru Gothic ProN", sans-serif`;
    g.textAlign = 'center';
    const half = g.measureText(text).width / 2 + size / 4; // 画面の端で切れないようにする
    x = Math.max(half, Math.min(this.width - half, x));
    g.lineJoin = 'round';
    g.lineWidth = size / 4;
    g.strokeStyle = INK;
    g.strokeText(text, x, y);
    g.fillStyle = color;
    g.fillText(text, x, y);
  }

  // ---------------- 場面ごとの描画 ----------------

  drawAim(session) {
    this.room(PALETTES.aim);
    if (session) for (const target of session.targets) this.ball(target, session.onTarget);
  }

  drawRhythm(session, effects) {
    const time = session ? session.time : 0, beat = session ? time / BEAT : 0;
    this.room(PALETTES.rhythm, Math.max(0, beat));
    if (!session) return;

    for (const hole of ['U', 'L', 'R']) this.hole(session, hole, effects.hits[hole]);
    this.judgement(session);

    // ナビ役は拍に合わせて跳ねる
    const size = Math.min(this.height * 0.3, this.width * 0.55, 260);
    const bounce = this.calm ? 0 : 0.05 * Math.exp(-(session.beat % 1) * 5);
    this.character(session.phase === 'call' ? 'navi_call' : 'navi_normal', size * 0.42, this.height - 8, size, { stretch: bounce });

    const cutIn = (time - effects.cutInTime) / 1.2;
    if (cutIn >= 0 && cutIn < 1) {
      const slide = 1 - Math.min(1, Math.min(cutIn, 1 - cutIn) * 8); // 右端から入って最後に戻る
      const x = this.width - size * 0.42 + slide * size;
      this.character('navi_combo', x, this.height - 8, size * 1.1);
      this.text(`${effects.cutInCombo}コンボ!`, x - size * 0.1, this.height - 22, size * 0.14, '#ffd043');
    }
  }

  hole(session, hole, hitTime = -Infinity) {
    const p = this.project(RHYTHM.holes[hole]);
    if (!p) return;
    const r = RHYTHM.holeRadius * p.scale, active = session.phase === 'response';
    this.circle(p.x, p.y + r * 0.08, r * 1.14, '#8f2851');
    this.circle(p.x, p.y, r * 1.12, active ? '#23a6a0' : '#fff');
    this.circle(p.x, p.y, r, INK);

    const { pose, age, alpha } = this.pose(session, hole, hitTime);
    if (!pose) return;
    // 飛び出した直後に縦へ伸び、すぐ元に戻る
    const stretch = this.calm ? 0 : 0.35 * Math.exp(-age * 14) * Math.cos(age * 40);
    this.character(pose, p.x, p.y + r, r * 2, { stretch, alpha });
  }

  pose(session, hole, hitTime) {
    const { time, round } = session;
    if (time >= hitTime && time - hitTime < 0.3) return { pose: 'target_hit', age: time - hitTime };
    if (session.phase === 'call') {
      const call = session.notes.findLast(n => n.hole === hole && time >= n.callTime && time - n.callTime < 0.22);
      if (call) return { pose: 'target_call', age: time - call.callTime };
    } else if (session.phase === 'response') {
      if (session.beat >= 3 && session.roundCleared(round)) return { pose: 'target_pose', age: (session.beat - 3) * BEAT };
      const next = round < RHYTHM.guideRounds && session.notes.find(n => n.round === round && !n.judge);
      if (next && next.hole === hole) return { pose: 'target_normal', age: 9, alpha: 0.5 };
    }
    return {};
  }

  judgement(session) {
    const { judge, hole, time } = session.last, age = session.time - time;
    if (!judge || age > 0.5) return;
    const p = this.project(hole ? RHYTHM.holes[hole] : { x: 0, y: -0.5, z: DISTANCE });
    if (!p) return;
    const size = Math.max(20, Math.min(36, p.scale * 0.45));
    const color = judge === 'perfect' ? '#ffd043' : judge === 'good' ? '#fff' : '#ffc2d3';
    this.text(JUDGE_TEXT[judge], p.x, p.y - RHYTHM.holeRadius * p.scale * 0.9 - age * 24, size, color);
  }

  crosshair(size) {
    const { g, cx, cy } = this;
    for (const [color, w] of [['#0008', 4], ['#fff', 2]]) {
      g.fillStyle = color;
      g.fillRect(cx - size, cy - w / 2, size * 2, w);
      g.fillRect(cx - w / 2, cy - size, w, size * 2);
    }
  }

  tap(x, y) { this.taps.push({ x, y, at: performance.now() }); }

  drawTaps() {
    const now = performance.now(), { g } = this;
    this.taps = this.taps.filter(t => now - t.at < 250);
    for (const t of this.taps) {
      const age = (now - t.at) / 250;
      g.beginPath();
      g.arc(t.x, t.y, 8 + age * 22, 0, Math.PI * 2);
      g.lineWidth = 3;
      g.strokeStyle = `rgba(255,255,255,${1 - age})`;
      g.stroke();
    }
  }
}
