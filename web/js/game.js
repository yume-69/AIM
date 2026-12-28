'use strict';
{
  const $ = id => document.getElementById(id);
  const COUNTDOWN = 3;
  const DEGREES_PER_COUNT = 0.07; // 感度1.0でマウス1カウントあたりの角度 (VALORANT相当)
  const TOUCH_SLOP = 10;          // 指で撃つときの当たり判定の余裕 (px)
  const AIM_FIT = { // タップ操作で画面に収める範囲
    gridshot: { x: 2.95, y: 2.95 },
    flick: { x: 6.4, y: 2.9 },
    tracking: { x: 5.6, y: 2.6 },
  };
  const MODES = {
    aim: [
      ['gridshot', 'Gridshot', '3つの的を素早く撃つ'],
      ['flick', 'Flick', '一瞬だけ出る小さい的を狙う'],
      ['tracking', 'Tracking', '動く的に照準を合わせ続ける'],
    ],
    rhythm: [['rhythm', 'お手本→まねっこ', 'お手本を覚えて、拍に合わせて撃ち返す']],
  };

  // ---------------- 保存 ----------------

  const store = {
    read(key, fallback) {
      try { return { ...fallback, ...JSON.parse(localStorage.getItem(key)) }; } catch { return { ...fallback }; }
    },
    write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 保存できない環境では何もしない */ } },
  };
  const touchDevice = matchMedia('(pointer: coarse)').matches;
  const settings = store.read('aim.settings', {
    tab: 'aim', control: touchDevice ? 'tap' : 'mouse',
    sensitivity: 0.4, swipe: 1.5, fov: 103, crosshair: 10, volume: 0.6, offset: 0,
  });
  const bests = store.read('aim.bests', {});
  const bestKey = mode => `${mode}:${settings.control}`; // 難しさが違うので操作方法ごとに記録する

  // ---------------- 状態 ----------------

  const view = new View($('stage'));
  const sound = new Sound();
  let state = 'menu'; // menu, countdown, playing, paused, result
  let session = null;
  let countdown = 0;
  let songPosition = 0;
  let effects = null;
  let pointer = null;     // 最後に触れた/カーソルのある位置
  let swipe = null;       // スワイプ中の指
  let lockWorked = false; // この画面でマウスを固定できたことがあるか
  let waitingLock = false;
  let lockReportsByEvent = false;
  let lastFrame = performance.now();

  const isRhythm = () => session?.mode === 'rhythm';
  const active = () => state === 'countdown' || state === 'playing';

  function setText(id, text) { if ($(id).textContent !== text) $(id).textContent = text; }

  function setState(next) {
    state = next;
    for (const [id, name] of [['menu', 'menu'], ['paused', 'paused'], ['result', 'result']]) $(id).hidden = name !== next;
    $('hud').hidden = !active() && next !== 'paused';
    $('count').hidden = next !== 'countdown';
    $('fire').hidden = !(active() && settings.control === 'swipe' && session.mode !== 'tracking');
    if (!active()) $('cue').hidden = true;
  }

  // ---------------- メニューと設定 ----------------

  function renderMenu() {
    document.body.dataset.themeMode = settings.tab;
    $('tab-aim').setAttribute('aria-pressed', settings.tab === 'aim');
    $('tab-rhythm').setAttribute('aria-pressed', settings.tab === 'rhythm');
    $('modes').replaceChildren(...MODES[settings.tab].map(([mode, name, help]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.mode = mode;
      for (const [tag, text] of [['strong', name], ['span', `ベスト ${bests[bestKey(mode)] || 0}`], ['small', help]]) {
        button.append(Object.assign(document.createElement(tag), { textContent: text }));
      }
      button.onclick = () => start(mode);
      return button;
    }));
    renderSettings();
  }

  function renderSettings() {
    for (const label of $('settings').children) {
      const input = label.querySelector('input, select');
      input.value = settings[input.id];
      const output = label.querySelector('output');
      if (output) output.textContent = String(settings[input.id]);
      const uses = label.dataset.for;
      label.hidden = Boolean(uses) && !uses.split(' ').some(use => use === settings.control || use === settings.tab);
    }
    $('control').disabled = state !== 'menu';
    sound.volume = settings.volume;
  }

  function saveSettings() { store.write('aim.settings', settings); }

  $('settings').addEventListener('input', ({ target }) => {
    settings[target.id] = target.id === 'control' ? target.value : Number(target.value);
    saveSettings();
    if (state === 'menu') renderMenu(); else renderSettings();
  });
  for (const tab of ['aim', 'rhythm']) {
    $(`tab-${tab}`).onclick = () => { settings.tab = tab; saveSettings(); renderMenu(); };
  }

  // ---------------- 進行 ----------------

  function start(mode) {
    if (waitingLock) return;
    session = mode === 'rhythm' ? new RhythmSession() : new AimSession(mode, view.portrait);
    songPosition = 0;
    effects = { hits: {}, cutInTime: -Infinity, cutInCombo: 0 };
    view.yaw = view.pitch = 0;
    begin();
  }

  /** 開始と再開で共通。ボタン操作の中から呼ぶ。 */
  function begin() {
    sound.unlock();
    sound.volume = settings.volume;
    $('notice').textContent = '';
    if (settings.control === 'mouse') lockMouse(); else startCountdown();
  }

  function startCountdown() {
    waitingLock = false;
    pointer = swipe = null;
    countdown = COUNTDOWN;
    setState('countdown');
    if (isRhythm()) sound.prepareSong();
  }

  async function lockMouse() {
    waitingLock = true;
    const canvas = $('stage');
    if (!canvas.requestPointerLock) return lockFailed();
    lockReportsByEvent = false;
    try {
      // OSのマウス加速を切った値を使う。対応していなければ通常の値を使う
      const request = canvas.requestPointerLock({ unadjustedMovement: true });
      if (request) await request; else lockReportsByEvent = true; // 古いブラウザは結果をイベントだけで知らせる
    } catch (error) {
      if (error.name !== 'NotSupportedError') return lockFailed();
      try { await canvas.requestPointerLock(); } catch { lockFailed(); }
    }
  }

  function lockFailed() {
    if (!waitingLock) return;
    waitingLock = false;
    if (lockWorked) { // Escの直後はブラウザが少しの間だけ固定を断る
      setState('paused');
      openSettings('paused');
      $('notice').textContent = '少し待ってから、もう一度「再開」を押してください。';
      return;
    }
    // マウスを固定できない環境では、クリックした場所を撃つ方式にする
    settings.control = 'tap';
    if (!isRhythm()) session = new AimSession(session.mode, view.portrait);
    startCountdown();
  }

  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement) {
      lockWorked = true;
      if (waitingLock) startCountdown();
    } else if (active()) {
      pause();
    }
  });
  document.addEventListener('pointerlockerror', () => { if (lockReportsByEvent) lockFailed(); });

  function releaseMouse() { if (document.pointerLockElement) document.exitPointerLock(); }

  function openSettings(screen) { document.querySelector(`#${screen} .settings-slot`).append($('settings')); renderSettings(); }

  function pause() {
    if (!active()) return;
    if (sound.playing) {
      songPosition = Math.max(0, sound.songTime);
      sound.stopSong();
    }
    setState('paused');
    openSettings('paused');
    releaseMouse();
  }

  function toMenu() {
    session = null;
    setState('menu');
    openSettings('menu');
    renderMenu();
  }

  function finish() {
    sound.stopSong();
    const key = bestKey(session.mode), previous = bests[key] || 0, isBest = session.score > previous;
    if (isBest) { bests[key] = session.score; store.write('aim.bests', bests); }
    showResult(isBest, Math.max(previous, session.score));
    setState('result');
    releaseMouse();
  }

  function showResult(isBest, best) {
    const s = session, percent = (s.accuracy * 100).toFixed(1) + '%';
    let title = `${s.score}点`, mood = 'navi_happy', stats;
    $('fix-offset').hidden = true;
    if (isRhythm()) {
      const rate = s.scoreRate, error = Math.round(s.averageTimingError * 1000);
      title = rate >= 0.85 ? 'ハイレベル' : rate >= 0.6 ? '平凡' : 'やり直し';
      mood = rate >= 0.85 ? 'navi_happy' : rate >= 0.6 ? 'navi_even' : 'navi_sad';
      stats = [
        ['スコア', s.score], ['Perfect / Good', `${s.count('perfect')} / ${s.count('good')}`], ['最大コンボ', s.maxCombo],
        ['狙いミス', s.count('aimMiss')], ['見逃し', s.count('overlooked')], ['拍外れ', s.strays],
        ['タイミング', !s.timingErrorReliable ? '測定できず' : Math.abs(error) < 5 ? 'ほぼぴったり' : `${Math.abs(error)}ms ${error > 0 ? '遅い' : '早い'}`],
      ];
      $('fix-offset').hidden = !s.timingErrorReliable || Math.abs(error) < 5;
    } else if (s.mode === 'tracking') {
      stats = [['捕捉率', percent]];
    } else {
      stats = [['命中率', `${percent}（${s.hits}/${s.shots}）`], [s.mode === 'flick' ? '平均反応時間' : '平均撃破間隔', s.hits ? `${Math.round(s.averageMs)}ms` : 'なし']];
      if (s.mode === 'flick') stats.push(['時間切れ', s.expired]);
    }
    $('result-title').textContent = title;
    $('result-best').textContent = isBest ? '自己ベスト更新！' : `ベスト ${best}点`;
    $('result-stats').replaceChildren(...stats.flatMap(([name, value]) => [
      Object.assign(document.createElement('dt'), { textContent: name }),
      Object.assign(document.createElement('dd'), { textContent: value }),
    ]));
    showArt($('result-navi'), isBest ? 'navi_best' : mood);
  }

  $('fix-offset').onclick = () => {
    const input = $('offset');
    settings.offset = Math.max(+input.min, Math.min(+input.max, Math.round(settings.offset + session.averageTimingError * 1000)));
    saveSettings();
    $('fix-offset').hidden = true;
    $('result-best').textContent = `補正しました（音の遅れ ${settings.offset}ms）`;
  };
  $('retry').onclick = () => start(session.mode);
  $('resume').onclick = () => { if (!waitingLock) begin(); };
  $('pause-button').onclick = pause;
  for (const button of document.querySelectorAll('[data-menu]')) button.onclick = toMenu;
  addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  addEventListener('keydown', event => { if (event.key === 'Escape') pause(); });

  // ---------------- 操作 ----------------

  /** いま狙っている向き。タップ操作で触れていないときはnull。 */
  function currentAim() {
    if (settings.control !== 'tap') return view.center;
    return pointer && view.ray(pointer.x, pointer.y);
  }

  function shoot(event) {
    if (state !== 'playing' || session.mode === 'tracking') return;
    const slop = settings.control === 'tap' && event.pointerType === 'touch' ? TOUCH_SLOP * DISTANCE / view.focal : 0;
    const aim = currentAim();
    if (!isRhythm()) {
      sound.play(session.shoot(aim, slop) ? 'hit' : 'miss');
      return;
    }
    // 操作が起きてから処理されるまでの遅れを差し引く
    const delay = Math.max(0, Math.min(0.1, (performance.now() - event.timeStamp) / 1000));
    const time = rhythmTime() - delay;
    const note = session.shoot(time, aim, slop);
    const hit = note && (note.judge === 'perfect' || note.judge === 'good');
    sound.play(hit ? note.hole : 'miss');
    if (!hit) return;
    effects.hits[note.hole] = session.time;
    if (session.combo % RHYTHM.comboStep === 0) {
      effects.cutInTime = session.time;
      effects.cutInCombo = session.combo;
    }
  }

  const stage = $('stage');
  stage.addEventListener('pointerdown', event => {
    if (!active() || event.button !== 0) return;
    event.preventDefault();
    if (settings.control === 'swipe') {
      if (swipe) { shoot(event); return; } // 2本目の指でも撃てる
      swipe = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0, at: event.timeStamp };
      stage.setPointerCapture(event.pointerId);
      return;
    }
    if (settings.control === 'tap') {
      pointer = { x: event.clientX, y: event.clientY, id: event.pointerId };
      if (session.mode === 'tracking') stage.setPointerCapture(event.pointerId);
      else view.tap(pointer.x, pointer.y);
    }
    shoot(event);
  });
  stage.addEventListener('pointermove', event => {
    if (!active()) return;
    if (settings.control === 'mouse') {
      if (!document.pointerLockElement) return;
      const scale = settings.sensitivity * DEGREES_PER_COUNT * Math.PI / 180;
      view.look(event.movementX * scale, event.movementY * scale);
    } else if (settings.control === 'swipe') {
      if (swipe?.id !== event.pointerId) return;
      const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y, scale = settings.swipe / view.focal;
      swipe = { ...swipe, x: event.clientX, y: event.clientY, moved: swipe.moved + Math.hypot(dx, dy) };
      view.look(dx * scale, dy * scale);
    } else if (event.pointerType === 'mouse' || pointer?.id === event.pointerId) {
      pointer = { x: event.clientX, y: event.clientY, id: event.pointerId };
    }
  });
  for (const type of ['pointerup', 'pointercancel']) {
    stage.addEventListener(type, event => {
      if (swipe?.id === event.pointerId) {
        // 動かさずにすぐ離したら1発撃つ
        const tapped = type === 'pointerup' && swipe.moved < 8 && event.timeStamp - swipe.at < 220;
        swipe = null;
        if (tapped) shoot(event);
      }
      if (event.pointerType !== 'mouse' && pointer?.id === event.pointerId) pointer = null;
    });
  }
  $('fire').addEventListener('pointerdown', event => { event.preventDefault(); shoot(event); });
  for (const type of ['contextmenu', 'dblclick']) document.addEventListener(type, event => event.preventDefault());

  // ---------------- 毎フレーム ----------------

  const rhythmTime = () => sound.songTime - settings.offset / 1000;

  function setCamera() {
    if (settings.control !== 'tap' || !session) { view.setFov(settings.fov); return; }
    if (isRhythm()) {
      const bottom = view.portrait ? view.height * 0.28 : 12;
      view.setFit({ x: 3.5, y: 2.15, center: 0.55, top: 112, bottom });
      return;
    }
    const { x, y } = AIM_FIT[session.mode];
    // 縦長で始めたときは的の範囲も縦長 (rules.jsのrangeと対応)
    const tall = session.portrait && session.mode !== 'gridshot';
    view.setFit({ x: tall ? y : x, y: tall ? x * 0.75 : y, top: 72, bottom: 12 });
  }

  function update(dt) {
    if (state === 'countdown') {
      countdown -= dt;
      setText('count', String(Math.max(1, Math.ceil(countdown))));
      if (countdown > 0) return;
      if (isRhythm()) sound.playSong(songPosition);
      setState('playing');
    } else if (state === 'playing') {
      if (isRhythm()) {
        session.tick(rhythmTime());
        sound.comboLayer = session.combo >= RHYTHM.comboStep;
      } else {
        session.tick(dt, currentAim());
      }
      if (session.finished) finish();
    }
  }

  function updateHud() {
    if (!active()) return;
    setText('hud-score', `${session.score}点`);
    if (!isRhythm()) {
      setText('hud-main', session.timeLeft.toFixed(1));
      setText('hud-side', `${Math.round(session.accuracy * 100)}%`);
      return;
    }
    setText('hud-main', '');
    setText('hud-side', `${session.combo}コンボ`);
    const { phase, beat } = session;
    const cue = { intro: 'お手本をよく見て', call: beat >= 3 ? 'ハイ！' : 'お手本', response: 'まねっこ！', outro: '' }[phase];
    $('cue').hidden = state !== 'playing' || !cue;
    $('cue').classList.toggle('go', phase === 'response' || cue === 'ハイ！');
    setText('cue', cue);
  }

  function frame(now) {
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    view.resize();
    setCamera();
    update(dt);
    updateHud();
    if (isRhythm() || (!session && settings.tab === 'rhythm')) view.drawRhythm(session, effects);
    else view.drawAim(session);
    if (active()) {
      if (settings.control !== 'tap') view.crosshair(settings.crosshair);
      view.drawTaps();
    }
    requestAnimationFrame(frame);
  }

  for (const img of document.querySelectorAll('img[data-art]')) showArt(img, img.dataset.art);
  toMenu();
  requestAnimationFrame(frame);
}
