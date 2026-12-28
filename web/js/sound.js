'use strict';
// 音。試作用の仮の曲は譜面から波形を作るので、CHARTを変えればお手本の音も変わる。

const HOLE_PITCH = { L: 523.25, R: 659.25, U: 783.99 };
const SAMPLE_RATE = 44100;

function createSamples(seconds) {
  const data = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  // 立ち上がり2msでプチノイズを防ぎ、その後なめらかに消える
  const fade = (i, count) => Math.min(1, i / (0.002 * SAMPLE_RATE)) * (1 - i / count) ** 2;
  const add = (time, length, wave) => {
    const start = Math.round(time * SAMPLE_RATE), count = Math.floor(length * SAMPLE_RATE);
    for (let i = 0; i < count && start + i < data.length; i++) data[start + i] += wave(i, count) * fade(i, count);
  };
  return {
    data,
    tone(time, pitch, length, gain) {
      const step = 2 * Math.PI * pitch / SAMPLE_RATE;
      add(time, length, i => (Math.sin(step * i) + 0.3 * Math.sin(step * i * 2)) * gain);
    },
    noise(time, length, gain) { add(time, length, () => (Math.random() * 2 - 1) * gain); },
    kick(time) {
      let phase = 0;
      add(time, 0.16, (i, count) => {
        phase += 2 * Math.PI * (45 + 110 * (1 - i / count) ** 4) / SAMPLE_RATE;
        return Math.sin(phase) * 0.45;
      });
    },
  };
}

/** ドラムとお手本の音 */
function createBaseTrack() {
  const song = createSamples(RHYTHM.length);
  const beats = Math.round(RHYTHM.length / BEAT);
  for (let beat = 0; beat < beats - 3; beat++) { // 最後の小節は1拍目で終わる
    if (beat % 2 === 0) song.kick(beat * BEAT);
    else song.noise(beat * BEAT, 0.12, 0.16);
    song.noise((beat + 0.5) * BEAT, 0.03, 0.07);
  }
  for (const note of createNotes()) song.tone(note.callTime, HOLE_PITCH[note.hole], 0.18, 0.35);
  for (let round = 0; round < RHYTHM.rounds; round++) { // 「ハイ！」
    const time = RHYTHM.callStart(round) + BEAT * 3;
    song.tone(time, 1046.5, 0.25, 0.2);
    song.tone(time, 1318.5, 0.25, 0.2);
  }
  for (const pitch of [261.63, 329.63, 392, 523.25]) song.tone(RHYTHM.length - MEASURE, pitch, 1.5, 0.15);
  return song.data;
}

/** コンボが続いている間だけ重なる伴奏 */
function createComboTrack() {
  const song = createSamples(RHYTHM.length);
  const bass = [130.81, 110, 87.31, 98], arpeggio = [1, 1.5, 2, 1.5];
  const eighths = Math.round((RHYTHM.length - MEASURE) / BEAT * 2);
  for (let i = 0; i < eighths; i++) {
    const time = i * BEAT / 2, root = bass[Math.floor(i / 8) % 4];
    if (i % 2 === 0) song.tone(time, root, 0.22, 0.22);
    song.tone(time, root * 2 * arpeggio[i % 4], 0.14, 0.1);
  }
  return song.data;
}

class Sound {
  constructor() {
    this.context = null;
    this.playing = null;
  }

  /** ブラウザの制限により、必ずボタン操作の中から呼ぶ。 */
  unlock() {
    if (!this.context) {
      // iPhoneの消音スイッチが入っていても鳴らす (対応機種のみ)
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* 非対応 */ }
      this.context = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      this.master = this.context.createGain();
      this.master.connect(this.context.destination);
      this.effects = {
        hit: this.effect(s => s.tone(0, 1100, 0.07, 0.4)),
        miss: this.effect(s => s.tone(0, 180, 0.09, 0.45)),
      };
      for (const hole of Object.keys(HOLE_PITCH)) {
        this.effects[hole] = this.effect(s => { s.tone(0, HOLE_PITCH[hole], 0.18, 0.45); s.noise(0, 0.03, 0.2); });
      }
    }
    if (this.context.state !== 'running') this.context.resume().catch(() => {});
  }

  prepareSong() {
    if (!this.tracks) this.tracks = [createBaseTrack(), createComboTrack()].map(data => this.buffer(data));
  }

  effect(draw) {
    const samples = createSamples(0.2);
    draw(samples);
    return this.buffer(samples.data);
  }

  buffer(data) {
    const buffer = this.context.createBuffer(1, data.length, SAMPLE_RATE);
    buffer.getChannelData(0).set(data);
    return buffer;
  }

  start(buffer, when = 0, offset = 0) {
    const source = this.context.createBufferSource(), gain = this.context.createGain();
    source.buffer = buffer;
    source.connect(gain).connect(this.master);
    source.start(when, offset);
    return { source, gain };
  }

  set volume(value) { if (this.master) this.master.gain.value = value; }

  play(name) { this.start(this.effects[name]); }

  /** 曲を途中の位置(秒)から鳴らす。 */
  playSong(position) {
    this.stopSong();
    const when = this.context.currentTime + 0.1;
    const [base, combo] = this.tracks.map(track => this.start(track, when, position));
    combo.gain.gain.value = 0;
    // 音が実際に耳へ届くまでの遅れ。わからない機種では小さめに見積もる
    const latency = this.context.outputLatency || this.context.baseLatency || 0.02;
    this.playing = { base, combo, zero: when - position + latency };
  }

  /** いま耳に聞こえている曲の位置 (秒) */
  get songTime() { return this.context.currentTime - this.playing.zero; }

  set comboLayer(on) { this.playing.combo.gain.gain.value = on ? 1 : 0; }

  stopSong() {
    if (!this.playing) return;
    this.playing.base.source.stop();
    this.playing.combo.source.stop();
    this.playing = null;
  }
}
