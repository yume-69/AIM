// 実行: node web/tests/rules.test.js
const test = require('node:test');
const assert = require('node:assert');
const { AIM, RHYTHM, AimSession, RhythmSession, createNotes } = require('../js/rules.js');

const toward = p => { const l = Math.hypot(p.x, p.y, p.z); return { x: p.x / l, y: p.y / l, z: p.z / l }; };
const away = { x: 0, y: 0, z: -1 };

for (const portrait of [false, true]) {
  test(`的は範囲内に出て、マスが重ならない (縦長=${portrait})`, () => {
    for (const mode of ['gridshot', 'flick', 'tracking']) {
      const s = new AimSession(mode, portrait);
      while (!s.finished) {
        for (const t of s.targets) {
          assert.ok(Math.abs(t.x) <= (portrait ? 2.5 : 6) && Math.abs(t.y) <= (portrait ? 4.2 : 2.5));
        }
        if (mode === 'gridshot') assert.equal(new Set(s.targets.map(t => t.cell)).size, AIM.grid.targets);
        assert.ok(s.shoot(toward(s.targets[0])) || mode === 'tracking');
        s.tick(1 / 60, toward(s.targets[0]));
      }
    }
  });
}

test('命中・ミス・時間切れの得点', () => {
  const s = new AimSession('gridshot');
  s.shoot(toward(s.targets[0]));
  assert.equal(s.score, 100);
  s.shoot(away);
  assert.equal(s.score, 50);
  s.shoot(away); s.shoot(away);
  assert.equal(s.score, 0);
  assert.equal(s.accuracy, 0.25);
  s.tick(100, away);
  assert.equal(s.shoot(toward(s.targets[0])), null);
  assert.equal(s.shots, 4);

  const flick = new AimSession('flick');
  flick.tick(1.6, away);
  assert.equal(flick.expired, 1);
});

test('追いエイムは捉えた時間だけ加点し、指を離している間は加点しない', () => {
  const s = new AimSession('tracking');
  for (let i = 0; i < 60; i++) s.tick(1 / 60, null);
  assert.equal(s.score, 0);
});

function play(error, wrongHole = false) {
  const s = new RhythmSession();
  let next = 0;
  for (let t = -0.1; !s.finished; t += 1 / 240) {
    s.tick(t);
    while (next < s.notes.length && t >= s.notes[next].time + error) {
      const hole = s.notes[next++].hole;
      s.shoot(t, toward(RHYTHM.holes[wrongHole ? { L: 'R', R: 'U', U: 'L' }[hole] : hole]));
    }
  }
  return s;
}

test('音符の間隔は判定の幅より広い', () => {
  const notes = createNotes();
  for (let i = 1; i < notes.length; i++) assert.ok(notes[i].time - notes[i - 1].time > RHYTHM.goodWindow * 2);
});

test('タイミングと狙いの判定', () => {
  assert.equal(play(0).scoreRate, 1);
  assert.equal(play(0.08).count('good'), 25);
  assert.equal(play(-0.08).count('good'), 25);
  assert.ok(Math.abs(play(0.08).averageTimingError - 0.08) < 0.005);
  assert.equal(play(0, true).count('aimMiss'), 25);
  assert.equal(play(99).count('overlooked'), 25);
  assert.equal(play(0.2).timingErrorReliable, false);
});

test('お手本中の空撃ちは減点しない', () => {
  const s = new RhythmSession();
  s.tick(3);
  s.shoot(3, away);
  assert.equal(s.strays, 0);
});
