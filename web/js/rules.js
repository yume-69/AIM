'use strict';
// ゲームのルールと成績。描画・入力・音には依存しない。
// 視点は原点、奥がz+。aimは視線の向き(単位ベクトル)。

const DISTANCE = 10; // 的までの距離

function isAimedAt(position, radius, aim) {
  if (!aim) return false;
  const along = position.x * aim.x + position.y * aim.y + position.z * aim.z;
  if (along <= 0) return false;
  const dx = position.x - aim.x * along, dy = position.y - aim.y * along, dz = position.z - aim.z * along;
  return dx * dx + dy * dy + dz * dz <= radius * radius;
}

// ---------------- エイム練習 ----------------

const AIM = {
  duration: 60,
  hitScore: 100,
  missPenalty: 50,
  grid: { size: 5, targets: 3, spacing: 1.2, radius: 0.42 },
  flick: { radius: 0.25, lifetime: 1.5, minJump: 2, rangeX: 6, rangeY: 2.5 },
  track: { radius: 0.5, speed: 4, rangeX: 5, rangeY: 2, scorePerSecond: 1000 },
};

class AimSession {
  /** portrait: 縦長画面では的の出る範囲も縦長にする */
  constructor(mode, portrait = false, random = Math.random) {
    this.mode = mode;
    this.portrait = portrait;
    this.random = random;
    this.timeLeft = AIM.duration;
    this.score = this.hits = this.shots = this.expired = 0;
    this.onTarget = false;
    this.hitTimeSum = this.sinceLastHit = this.onTargetTime = this.nextTurn = 0;
    this.targets = [];
    const count = mode === 'gridshot' ? AIM.grid.targets : 1;
    for (let i = 0; i < count; i++) {
      const target = { x: 0, y: 0, z: 0, vx: 0, vy: 0, radius: 0, age: 0, cell: -1 };
      this.place(target);
      this.targets.push(target);
    }
  }

  get finished() { return this.timeLeft <= 0; }

  /** クリック系は命中率、trackingは捉えていた時間の割合 (0-1) */
  get accuracy() {
    if (this.mode !== 'tracking') return this.shots ? this.hits / this.shots : 0;
    const elapsed = AIM.duration - this.timeLeft;
    return elapsed > 0 ? this.onTargetTime / elapsed : 0;
  }

  /** gridshotは撃破間隔、flickは出現から命中までの平均 (ミリ秒) */
  get averageMs() { return this.hits ? this.hitTimeSum / this.hits * 1000 : 0; }

  range(area) {
    return this.portrait ? { x: area.rangeY, y: area.rangeX * 0.7 } : { x: area.rangeX, y: area.rangeY };
  }

  tick(seconds, aim) {
    if (this.finished) return;
    const dt = Math.min(seconds, this.timeLeft);
    this.timeLeft -= dt;
    this.sinceLastHit += dt;
    for (const target of this.targets) target.age += dt;

    const [target] = this.targets;
    if (this.mode === 'flick' && target.age >= AIM.flick.lifetime) {
      this.expired++;
      this.place(target);
    } else if (this.mode === 'tracking') {
      this.move(target, dt);
      this.onTarget = isAimedAt(target, target.radius, aim);
      if (this.onTarget) this.onTargetTime += dt;
      this.score = Math.round(this.onTargetTime * AIM.track.scorePerSecond);
    }
  }

  /** 1発撃つ。slopは指で撃つときの当たり判定の余裕。命中したらその的の位置を返す。 */
  shoot(aim, slop = 0) {
    if (this.finished || this.mode === 'tracking') return null;
    this.shots++;
    const target = this.targets.find(t => isAimedAt(t, t.radius + slop, aim));
    if (!target) {
      this.score = Math.max(0, this.score - AIM.missPenalty);
      return null;
    }
    const position = { x: target.x, y: target.y, z: target.z };
    this.hits++;
    this.score += AIM.hitScore;
    if (this.mode === 'flick') {
      this.score += Math.round(AIM.hitScore * (1 - target.age / AIM.flick.lifetime)); // 速いほど加点
      this.hitTimeSum += target.age;
    } else {
      this.hitTimeSum += this.sinceLastHit;
    }
    this.sinceLastHit = 0;
    this.place(target);
    return position;
  }

  place(target) {
    target.age = 0;
    target.z = DISTANCE;
    if (this.mode === 'gridshot') {
      const { size, spacing, radius } = AIM.grid;
      let cell;
      do cell = Math.floor(this.random() * size * size);
      while (cell === target.cell || this.targets.some(t => t.cell === cell));
      target.cell = cell;
      target.radius = radius;
      target.x = (cell % size - (size - 1) / 2) * spacing;
      target.y = (Math.floor(cell / size) - (size - 1) / 2) * spacing;
    } else if (this.mode === 'flick') {
      const range = this.range(AIM.flick);
      const { x, y } = target, first = target.radius === 0;
      target.radius = AIM.flick.radius;
      do {
        target.x = this.between(-range.x, range.x);
        target.y = this.between(-range.y, range.y);
      } while (!first && Math.hypot(target.x - x, target.y - y) < AIM.flick.minJump);
    } else {
      target.radius = AIM.track.radius;
      target.x = target.y = 0;
    }
  }

  move(target, dt) {
    this.nextTurn -= dt;
    if (this.nextTurn <= 0) {
      this.nextTurn = this.between(0.4, 1.2);
      const angle = this.between(0, Math.PI * 2);
      // 短い辺の方向の動きは控えめにする
      target.vx = Math.cos(angle) * AIM.track.speed * (this.portrait ? 0.5 : 1);
      target.vy = Math.sin(angle) * AIM.track.speed * (this.portrait ? 1 : 0.5);
    }
    const range = this.range(AIM.track);
    target.x += target.vx * dt;
    target.y += target.vy * dt;
    if (Math.abs(target.x) > range.x) { target.x = Math.sign(target.x) * range.x; target.vx *= -1; }
    if (Math.abs(target.y) > range.y) { target.y = Math.sign(target.y) * range.y; target.vy *= -1; }
  }

  between(min, max) { return min + this.random() * (max - min); }
}

// ---------------- リズムゲーム ----------------

/** 譜面。1行が1回分で「場所+拍」を並べる (L=左 R=右 U=上)。拍は0以上3未満、3拍目は「ハイ！」。 */
const CHART = [
  'L0 R1 U2',
  'R0 L1 U2',
  'L0 R1 R1.5 U2.5',
  'U0 L1.5 R2.5',
  'R0 R0.5 L1.5 U2.5',
  'L0 U1 U1.5 R2.5',
  'L0 L0.5 R1.5 R2',
];

const BEAT = 60 / 120; // 120BPM
const MEASURE = BEAT * 4;

const RHYTHM = {
  perfectWindow: 0.05,
  goodWindow: 0.12, // 音符の最小間隔の半分より短くすること
  comboStep: 10,    // この数ごとにカットイン
  guideRounds: 2,   // 最初の数回は、まねっこ中も場所を表示する
  perfectScore: 100,
  goodScore: 50,
  strayPenalty: 50,
  holeRadius: 0.7,
  holes: {
    L: { x: -2.5, y: -0.7, z: DISTANCE },
    R: { x: 2.5, y: -0.7, z: DISTANCE },
    U: { x: 0, y: 1.6, z: DISTANCE },
  },
  rounds: CHART.length,
  /** 前奏1小節 + (お手本 + まねっこ) x 回数 + 後奏1小節 */
  length: MEASURE * (CHART.length * 2 + 2),
  callStart: round => MEASURE * (1 + round * 2),
};

function createNotes() {
  return CHART.flatMap((line, round) => line.split(' ').map(token => {
    const callTime = RHYTHM.callStart(round) + Number(token.slice(1)) * BEAT;
    return { round, hole: token[0], callTime, time: callTime + MEASURE, judge: null };
  }));
}

const isHit = note => note.judge === 'perfect' || note.judge === 'good';

class RhythmSession {
  constructor() {
    this.mode = 'rhythm';
    this.notes = createNotes();
    this.time = 0;
    this.score = this.combo = this.maxCombo = this.strays = 0;
    this.last = { judge: null, hole: null, time: -Infinity };
    this.timedShots = this.timingErrorSum = 0;
  }

  get finished() { return this.time >= RHYTHM.length; }
  get round() { return Math.min(RHYTHM.rounds - 1, Math.max(0, Math.floor((this.time - MEASURE) / (MEASURE * 2)))); }

  get phase() {
    const measure = Math.floor(this.time / MEASURE);
    if (measure < 1) return 'intro';
    if (measure > RHYTHM.rounds * 2) return 'outro';
    return measure % 2 === 1 ? 'call' : 'response';
  }

  /** 小節内の拍 (0以上4未満) */
  get beat() { return (this.time / BEAT % 4 + 4) % 4; }

  /** プラスなら遅い、マイナスなら早い (秒) */
  get averageTimingError() { return this.timedShots ? this.timingErrorSum / this.timedShots : 0; }

  /** 大きく遅れていると次の音符と取り違えるため、半分以上を捉えた場合だけ補正に使う */
  get timingErrorReliable() { return this.timedShots * 2 >= this.notes.length; }

  /** 満点に対する割合 (0-1) */
  get scoreRate() { return this.score / (this.notes.length * RHYTHM.perfectScore); }

  count(judge) { return this.notes.filter(n => n.judge === judge).length; }
  roundCleared(round) { return this.notes.every(n => n.round !== round || isHit(n)); }

  /** 時刻を進め、撃たれないまま過ぎた音符をミスにする。 */
  tick(time) {
    this.time = time;
    for (const note of this.notes) {
      if (note.judge || time <= note.time + RHYTHM.goodWindow) continue;
      note.judge = 'overlooked';
      this.miss('overlooked', note.hole);
    }
  }

  /** 1発撃つ。音符を撃った場合はその音符、それ以外はnullを返す。 */
  shoot(time, aim, slop = 0) {
    const nearest = this.notes.reduce((a, b) => Math.abs(time - b.time) < Math.abs(time - a.time) ? b : a);
    const error = time - nearest.time;

    if (!nearest.judge && Math.abs(error) <= RHYTHM.goodWindow) {
      this.timedShots++;
      this.timingErrorSum += error;
      if (!isAimedAt(RHYTHM.holes[nearest.hole], RHYTHM.holeRadius + slop, aim)) {
        nearest.judge = 'aimMiss';
        this.miss('aimMiss', nearest.hole);
        return nearest;
      }
      const perfect = Math.abs(error) <= RHYTHM.perfectWindow;
      nearest.judge = perfect ? 'perfect' : 'good';
      this.score += perfect ? RHYTHM.perfectScore : RHYTHM.goodScore;
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.last = { judge: nearest.judge, hole: nearest.hole, time: this.time };
      return nearest;
    }

    // お手本中などの空撃ちは見逃し、まねっこ中だけ減点する
    const start = RHYTHM.callStart(nearest.round) + MEASURE;
    if (time >= start - RHYTHM.goodWindow && time < start + MEASURE) {
      this.strays++;
      this.score = Math.max(0, this.score - RHYTHM.strayPenalty);
      this.miss(error < 0 ? 'early' : 'late', null);
    }
    return null;
  }

  miss(judge, hole) {
    this.combo = 0;
    this.last = { judge, hole, time: this.time };
  }
}

if (typeof module !== 'undefined') {
  module.exports = { AIM, RHYTHM, BEAT, MEASURE, DISTANCE, AimSession, RhythmSession, createNotes, isAimedAt };
}
