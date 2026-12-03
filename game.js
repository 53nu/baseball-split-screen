"use strict";

(() => {
  const el = (id) => document.getElementById(id);
  const clamp = (n, low, high) => Math.max(low, Math.min(n, high));
  const mix = (from, to, progress) => from + (to - from) * progress;
  const zoneCenter = { x: 0, y: 1.335 };
  const swingImpact = 100;
  const swingDuration = 620;
  const random = (min, max) => min + Math.random() * (max - min);
  const pitchTypes = {
    fast: { label: "직구", time: 780, speed: 146, curve: 0, sink: .17 },
    curve: { label: "커브", time: 1040, speed: 113, curve: 1.55, sink: 1.05 },
    change: { label: "체인지업", time: 1210, speed: 99, curve: -.38, sink: .68 },
  };
  const views = [
    DiamondField.makeView(el("pitch-canvas"), "pitch"),
    DiamondField.makeView(el("bat-canvas"), "bat"),
  ];
  const pitchButtons = [...el("pitch-types").querySelectorAll("button")];
  const directionButtons = [...el("swing-types").querySelectorAll("button")];
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const game = {
    inputs: null, connected: {}, player: "bat", turn: 0, nextPitchAt: 0, phase: "ready", pitchType: "fast", aim: { ...zoneCenter }, direction: 0,
    pitches: 0, balls: 0, strikes: 0, outs: 0, runs: 0, bases: [false,false,false],
    pitch: null, previous: null, swingAt: null, replay: null,
  };
  const keyboard = role => game.inputs?.[role] === "keyboard";
  const bot = role => game.inputs?.[role] === "bot";
  const phone = role => game.inputs?.[role] === "phone";
  const playerTag = role => bot(role) ? "BOT" : role === game.player ? "1P" : "2P";

  function publishPhoneState() {
    if (!game.inputs) return;
    const turn = game.turn;
    relay.publish({
      pitch: phone("pitch") ? {
        player: playerTag("pitch"), phase: !paused() && game.phase === "ready" ? "ready" : "wait", type: game.pitchType, turn,
      } : null,
      bat: phone("bat") ? {
        player: playerTag("bat"), phase: paused() ? "wait" : game.phase === "flight" && game.swingAt === null ? "swing" : game.phase === "ready" ? "ready" : "wait",
        cue: !paused() && timingVisible, direction: game.direction, turn,
      } : null,
    });
  }
  let audioContext;
  let sound = false;
  let dirty = true;
  let timingVisible = false;
  let pausedAt = null;
  let pausedDuration = 0;
  let lastFrame;

  const paused = () => pausedAt !== null;
  const gameTime = (now = performance.now()) => (pausedAt ?? now) - pausedDuration;

  function togglePause() {
    const now = performance.now();
    if (paused()) {
      pausedDuration += now - pausedAt;
      pausedAt = null;
    } else {
      pausedAt = now;
    }
    game.turn++;
    update();
  }

  function message(state, detail) {
    el("match-state").textContent = state;
    el("announcement").textContent = detail;
  }

  function markDots(id, count, label) {
    const dots = el(id);
    dots.setAttribute("aria-label", `${label} ${count}`);
    [...dots.children].forEach((dot, index) => dot.classList.toggle("filled", index < count));
  }

  function update() {
    const isPaused = paused();
    const pauseLabel = isPaused ? "계속 (Space)" : "일시정지 (Space)";
    el("pause").setAttribute("aria-pressed", isPaused);
    el("pause").setAttribute("aria-label", pauseLabel);
    el("pause").title = pauseLabel;
    el("pause-icon").setAttribute("d", isPaused ? "m9 5 10 7-10 7Z" : "M9 5v14m6-14v14");
    el("pause-overlay").hidden = !isPaused;
    el("hit-timing").hidden = isPaused || !timingVisible;
    el("pitch-side").textContent = bot("pitch") ? "봇 투수" : "투수";
    el("bat-side").textContent = bot("bat") ? "봇 타자" : "타자";
    el("pitch-canvas").setAttribute("aria-label", keyboard("pitch")
      ? "투수 뒤쪽 경기 화면. 클릭하거나 WASD를 눌러 조준" : "투수 뒤쪽 경기 화면");
    el("game").classList.toggle("keyboard-pitch", keyboard("pitch"));
    for (const role of ["pitch", "bat"]) {
      el(`${role}-keyboard`).hidden = !keyboard(role);
      el(`${role}-player`).textContent = playerTag(role);
      const status = el(`${role}-device`);
      status.hidden = !phone(role);
      if (phone(role)) {
        const connected = Boolean(game.connected[role]);
        status.dataset.connected = connected;
        const label = connected ? "Connected" : "Disconnected";
        if (status.textContent !== label) status.textContent = label;
      }
    }
    el("pitch-action-label").textContent = game.phase === "over" ? "새 경기" : "던지기";
    el("pitch").disabled = isPaused || ["flight", "replay", "result"].includes(game.phase);
    el("swing").disabled = isPaused || game.phase !== "flight" || game.swingAt !== null;
    el("replay").disabled = isPaused || !game.previous || ["flight", "result", "replay"].includes(game.phase);
    el("outs").value = game.outs;
    el("runs").value = game.runs;
    el("pitch-number").textContent = `${game.pitches}구`;
    markDots("balls", game.balls, "볼");
    markDots("strikes", game.strikes, "스트라이크");
    [...el("bases").children].forEach((base,index) => base.classList.toggle("filled", game.bases[index]));
    const occupied = game.bases.flatMap((base, index) => base ? [`${index + 1}루`] : []);
    el("bases").setAttribute("aria-label", occupied.length ? `주자 ${occupied.join(", ")}` : "주자 없음");
    const ready = !isPaused && game.phase === "ready";
    pitchButtons.forEach(button => {
      button.disabled = !ready || !keyboard("pitch");
      button.setAttribute("aria-pressed", button.dataset.pitch === game.pitchType);
    });
    directionButtons.forEach(button => {
      button.disabled = isPaused || ["over", "replay", "result"].includes(game.phase) || game.swingAt !== null;
      button.setAttribute("aria-pressed", Number(button.dataset.direction) === game.direction);
    });
    const column = game.aim.x < -.33 ? "좌측" : game.aim.x > .33 ? "우측" : "중앙";
    const row = game.aim.y < 1.03 ? "낮게" : game.aim.y > 1.64 ? "높게" : "조준";
    el("aim-label").textContent = bot("pitch") ? "봇 조준" : `${column} ${row}`;
    dirty = true;
    publishPhoneState();
  }

  function reset() {
    pausedAt = null;
    pausedDuration = 0;
    lastFrame = null;
    timingVisible = false;
    game.turn++;
    Object.assign(game, {
      nextPitchAt: gameTime() + 1150, phase: "ready", pitchType: "fast", direction: 0, pitches: 0, balls: 0, strikes: 0, outs: 0,
      runs: 0, bases: [false,false,false], aim: { ...zoneCenter }, pitch: null, previous: null, swingAt: null, replay: null,
    });
    el("speed").textContent = "";
    el("distance").textContent = "";
    el("bat-read").textContent = "타격 대기";
    message("투구 준비", bot("pitch") ? "봇이 투구를 준비합니다." : keyboard("pitch") ? "투수 화면을 누르거나 WASD로 조준하세요." : "");
    update();
  }

  function setAim(x, y) {
    if (paused() || game.phase !== "ready") return;
    game.aim = { x: clamp(x, -1.64, 1.64), y: clamp(y, .15, 2.56) };
    update();
  }

  function setDirection(value) {
    if (paused() || ["over", "replay", "result"].includes(game.phase) || game.swingAt !== null) return;
    game.direction = value;
    el("bat-read").textContent = `${["좌측", "중앙", "우측"][value + 1]} 타격`;
    update();
  }

  function startPitch(gesture) {
    if (!paused() && game.phase === "over") {
      reset();
      return;
    }
    if (paused() || game.phase !== "ready") return;
    const autoPitch = bot("pitch");
    if (autoPitch) {
      const kinds = Object.keys(pitchTypes);
      game.pitchType = kinds[Math.floor(Math.random() * kinds.length)];
    }
    const type = pitchTypes[game.pitchType];
    const power = gesture?.power ?? .56;
    const strength = 1 + (power - .56) * .35;
    const target = autoPitch
      ? { x: random(-1.3, 1.3), y: random(.46, 2.2) }
      : { x: clamp(game.aim.x + (gesture?.side ?? 0) * .28, -1.75, 1.75), y: game.aim.y };
    const now = gameTime(), windup = autoPitch ? random(680, 990) : 660;
    game.pitch = {
      type, target, start: now, release: now + windup, duration: type.time / strength,
      speed: Math.round(type.speed * strength), swing: null, contact: null, contactShown: false, resultAt: null,
    };
    if (bot("bat")) {
      const inZone = Math.abs(target.x) <= 1.07 && target.y >= .54 && target.y <= 2.13;
      const timingError = random(-178, 142);
      game.pitch.botSwingAt = Math.random() < (inZone ? .89 : .23)
        ? game.pitch.release + game.pitch.duration - swingImpact + timingError : null;
      game.direction = Math.floor(random(-1, 2));
    }
    game.turn++;
    game.pitches++;
    game.swingAt = null;
    game.phase = "flight";
    el("speed").textContent = `${game.pitch.speed} km/h`;
    el("distance").textContent = "";
    el("bat-read").textContent = "공을 지켜보세요";
    message(`${type.label} 투구`, "hit! 표시가 뜨면 스윙하세요.");
    beep(230, .10, "sine");
    update();
  }

  function flightAt(throwData, progress) {
    const p = clamp(progress, 0, 1.15);
    const { target, type } = throwData;
    const release = DiamondField.pitchRelease;
    const bend = Math.sin(Math.PI * p);
    return {
      x: mix(release.x, target.x, p) + type.curve * bend,
      y: mix(release.y, target.y, p) + type.sink * bend,
      z: mix(release.z, 0, p),
    };
  }

  function flightBeforeImpact(play, progress) {
    const point = flightAt(play, progress);
    if (!play.contact) return point;
    const windup = play.release - play.start;
    const contactProgress = (play.contact.time - windup) / play.duration;
    const swingProgress = (play.swing.time - windup) / play.duration;
    const correction = clamp((progress - swingProgress) / (contactProgress - swingProgress), 0, 1);
    const easing = correction * correction * (3 - 2 * correction);
    const unadjusted = flightAt(play, contactProgress);
    return {
      x: point.x + (play.contact.origin.x - unadjusted.x) * easing,
      y: point.y + (play.contact.origin.y - unadjusted.y) * easing,
      z: point.z + (play.contact.origin.z - unadjusted.z) * easing,
    };
  }

  function contactAt(contact, progress) {
    const p = clamp(progress,0,1);
    return {
      x: mix(contact.origin.x,contact.end.x,p),
      y: mix(contact.origin.y,.18,p) + contact.lift * Math.sin(Math.PI * p),
      z: mix(contact.origin.z,contact.end.z,p),
    };
  }

  function trySwing(gesture) {
    if (paused() || game.phase !== "flight" || game.swingAt !== null) return;
    const now = gameTime();
    const ball = game.pitch;
    const impactTime = now + swingImpact;
    const error = impactTime - (ball.release + ball.duration);
    const margin = Math.abs(error);
    const stretch = Math.abs(ball.target.x) <= 1.49 && ball.target.y >= .35 && ball.target.y <= 2.35;
    const strength = gesture?.power ?? .66;
    const direction = Math.abs(gesture?.side ?? 0) > .22 ? Math.sign(gesture.side) : game.direction;
    game.swingAt = now;
    ball.swing = { time: now - ball.start, point: null };
    if (error >= -155 && error <= 115 && stretch) {
      const quality = clamp(1 - margin / 175,0,1);
      const distance = Math.round((34 + quality * 78) * (.70 + strength * .43));
      const foul = margin > 110 || Math.abs(ball.target.x) > 1.26;
      const bases = distance >= 105 ? 4 : distance >= 95 ? 3 : distance >= 77 ? 2 : 1;
      const impactProgress = clamp((impactTime - ball.release) / ball.duration, .934, 1.038);
      const origin = flightAt(ball, impactProgress);
      ball.swing.point = origin;
      ball.contact = {
        time: impactTime - ball.start, duration: reduced ? 320 : foul ? 630 : 810, origin,
        distance, bases, foul, away: direction, lift: foul ? 4.7 : 5 + quality * 14, precise: margin < 48, motion: Boolean(gesture),
        end: { x: foul ? -(direction || (error < 0 ? -1 : 1)) * 30 : -direction * distance * .36, z: foul ? 12 : distance * .63 },
      };
    } else {
      el("bat-read").textContent = !stretch ? "타격 범위 밖" : error < 0 ? "빠른 스윙" : "늦은 스윙";
      beep(135, .10, "sine");
    }
    update();
  }

  function clearCount() {
    game.balls = 0;
    game.strikes = 0;
  }

  function getStrike() {
    game.strikes++;
    if (game.strikes < 3) return false;
    game.outs++;
    clearCount();
    return true;
  }

  function advance(bases) {
    const newBases = [false,false,false];
    const startingRunners = [true,...game.bases];
    startingRunners.forEach((occupied,index) => {
      if (!occupied) return;
      const next = index + bases;
      if (next > 3) game.runs++;
      else newBases[next-1] = true;
    });
    game.bases = newBases;
  }

  function walk() {
    if (game.bases[0]) {
      if (game.bases[1]) {
        if (game.bases[2]) game.runs++;
        game.bases[2] = true;
      }
      game.bases[1] = true;
    }
    game.bases[0] = true;
    clearCount();
  }

  function resolve(now) {
    const pitch = game.pitch;
    const contact = pitch.contact;
    const inside = Math.abs(pitch.target.x) <= 1.07 && pitch.target.y >= .54 && pitch.target.y <= 2.13;
    let title;
    let detail;
    if (contact?.foul) {
      game.strikes = Math.min(2,game.strikes + 1);
      title = "파울";
      detail = "타이밍을 조금 더 맞춰보세요.";
    } else if (contact) {
      advance(contact.bases);
      clearCount();
      const direction = ["좌측","중앙","우측"][contact.away + 1];
      title = ["","안타","2루타","3루타","홈런"][contact.bases];
      detail = `${direction} ${contact.distance} m 타구!`;
    } else if (inside || game.swingAt !== null) {
      const strikeout = getStrike();
      title = strikeout ? "삼진 아웃" : "스트라이크";
      detail = game.swingAt !== null ? "배트가 공을 놓쳤습니다." : "공이 스트라이크 존을 통과했습니다.";
      el("bat-read").textContent = game.swingAt !== null ? "헛스윙" : title;
      beep(strikeout ? 160 : 210, .10, "sine");
    } else {
      game.balls++;
      title = game.balls === 4 ? "볼넷" : "볼";
      detail = game.balls === 4 ? "타자가 1루로 진루합니다." : "공이 스트라이크 존을 벗어났습니다.";
      if (game.balls === 4) walk();
      el("bat-read").textContent = title;
    }
    if (game.outs === 3) {
      title = "3아웃 · 경기 종료";
      detail = `${game.runs}득점`;
    }
    pitch.resultAt = now - pitch.start;
    pitch.result = { title, detail };
    game.previous = pitch;
    game.phase = "result";
    message(title,detail);
    update();
  }

  function startReplay() {
    if (paused() || !game.previous || !["ready", "over"].includes(game.phase)) return;
    game.replay = { start: gameTime(), resume:game.phase };
    game.phase = "replay";
    message("리플레이","투구 궤적과 홈플레이트 통과 위치를 느린 화면으로 확인하세요.");
    update();
  }

  function frameFor(play, elapsed, replay) {
    const windup = play.release - play.start;
    const progress = (elapsed - windup) / play.duration;
    const contact = play.contact;
    const hit = contact && elapsed >= contact.time;
    const hitProgress = hit ? (elapsed-contact.time)/contact.duration : 0;
    const ball = elapsed < windup ? null
      : hit ? contactAt(contact, hitProgress) : flightBeforeImpact(play,progress);
    const trail = [];
    if (ball) {
      if (hit && !replay) {
        for (let i = 7; i > 0; i--) trail.push(contactAt(contact,hitProgress-i*.047));
      } else {
        const until = hit ? (contact.time - windup) / play.duration : progress;
        const from = replay ? 0 : Math.max(0,until-.20);
        for (let i = 0; i < 19; i++) trail.push(flightBeforeImpact(play,mix(from,until,i/18)));
        if (hit) {
          for (let i = 1; i <= 10; i++) trail.push(contactAt(contact,hitProgress * i/10));
        }
      }
      trail.push(ball);
    }
    const released = elapsed >= windup;
    const pitch = released ? 1 + clamp((elapsed - windup) / 530, 0, 1) : clamp(elapsed / windup, 0, 1);
    const swing = play.swing ? clamp(elapsed - play.swing.time, 0, swingDuration) : swingDuration;
    const swingPoint = play.swing?.point ?? { ...play.target, z: 0 };
    const pitchPose = reduced ? (released ? 2 : 0) : pitch;
    const swingPose = reduced ? swingDuration : swing;
    return {
      pitch: pitchPose, released, swing: swingPose, swingPoint, impact: swingImpact,
      ball, trail, aim: play.target, showAim: false, live: false, replay,
      ballSpin: elapsed / (hit ? 27 : 18),
    };
  }

  function tick(timestamp) {
    requestAnimationFrame(tick);
    if (!game.inputs) return;
    if (paused() && lastFrame) {
      if (dirty) views.forEach(view => view.draw(lastFrame));
      dirty = false;
      return;
    }
    const now = gameTime(timestamp);
    if (game.phase === "ready" && bot("pitch") && (keyboard("bat") || game.connected.bat) && now >= game.nextPitchAt) startPitch();
    let frame = {
      pitch: 0, released: false, swing: swingDuration, swingPoint: null, impact: swingImpact,
      ball: null, ballSpin: 0, trail: [], aim: game.aim,
      showAim: keyboard("pitch") && game.phase === "ready", live: false, replay: false,
    };
    let hitWindow = false;
    const animated = ["flight", "result", "replay"].includes(game.phase);
    if (game.phase === "flight") {
      const pitch = game.pitch;
      const elapsed = now - pitch.start;
      const windowOffset = now + swingImpact - pitch.release - pitch.duration;
      if (pitch.botSwingAt != null && now >= pitch.botSwingAt && game.swingAt === null) trySwing();
      frame = frameFor(pitch,elapsed,false);
      hitWindow = !bot("bat") && !pitch.contact && game.swingAt === null && windowOffset >= -100 && windowOffset <= 108;
      frame.live = hitWindow;
      if (pitch.contact && !pitch.contactShown && elapsed >= pitch.contact.time) {
        const shot = pitch.contact;
        pitch.contactShown = true;
        el("bat-read").textContent = shot.foul ? "파울 타구" : shot.precise ? "정확한 타격" : "타격 성공";
        el("distance").textContent = shot.foul ? "파울" : `${shot.distance} m`;
        beep(shot.foul ? 280 : 390, .16, "triangle");
        if (navigator.vibrate && shot.motion) navigator.vibrate(35);
      }
      const ballFinish = pitch.contact ? pitch.contact.time + pitch.contact.duration : pitch.release - pitch.start + pitch.duration + 200;
      const motionFinish = pitch.swing && !reduced ? pitch.swing.time + swingDuration : 0;
      if (elapsed >= Math.max(ballFinish, motionFinish)) resolve(now);
    } else if (game.phase === "result") {
      const pitch = game.pitch;
      frame = frameFor(pitch,pitch.resultAt,true);
      frame.replay = false;
      if (now >= pitch.start + pitch.resultAt + 470) {
        game.phase = game.outs >= 3 ? "over" : "ready";
        game.swingAt = null;
        game.nextPitchAt = now + 1250;
        update();
      }
    } else if (game.phase === "replay") {
      const old = game.previous;
      const elapsed = (now-game.replay.start)/1.75;
      frame = frameFor(old,elapsed,true);
      if (elapsed >= old.resultAt + 380) {
        game.phase = game.replay.resume;
        game.replay = null;
        game.nextPitchAt = now + 1250;
        message(old.result.title,old.result.detail);
        update();
      }
    }
    if (hitWindow !== timingVisible) {
      timingVisible = hitWindow;
      el("hit-timing").hidden = !hitWindow;
      publishPhoneState();
    }
    if (dirty || animated) {
      views.forEach(view => view.draw(frame));
      lastFrame = frame;
      dirty = false;
    }
  }

  function beep(pitch, duration, type) {
    if (!sound || !audioContext) return;
    const now = audioContext.currentTime, oscillator = audioContext.createOscillator(), volume = audioContext.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(pitch,now);
    oscillator.frequency.exponentialRampToValueAtTime(pitch * .65,now + duration);
    volume.gain.setValueAtTime(.075,now);
    volume.gain.exponentialRampToValueAtTime(.001,now + duration);
    oscillator.connect(volume).connect(audioContext.destination);
    oscillator.start(now);
    oscillator.stop(now + duration);
  }

  el("pitch-canvas").addEventListener("pointerdown",event => {
    if (!keyboard("pitch")) return;
    const target = views[0].aimAt(event.clientX,event.clientY);
    setAim(target.x,target.y);
  });
  pitchButtons.forEach(button => button.addEventListener("click", () => {
    game.pitchType = button.dataset.pitch;
    update();
  }));
  directionButtons.forEach(button => button.addEventListener("click", () => setDirection(Number(button.dataset.direction))));
  el("pause").addEventListener("click", togglePause);
  el("resume").addEventListener("click", () => {
    togglePause();
    el("pause").focus();
  });
  el("pitch").addEventListener("click", () => startPitch());
  el("swing").addEventListener("click", () => trySwing());
  el("reset").addEventListener("click", () => reset());
  el("replay").addEventListener("click", startReplay);
  el("sound").addEventListener("click", async () => {
    if (!audioContext && (window.AudioContext || window.webkitAudioContext)) audioContext = new (window.AudioContext || window.webkitAudioContext)();
    if (!audioContext) return;
    sound = !sound;
    if (sound) await audioContext.resume().catch(() => {});
    el("sound").setAttribute("aria-pressed",sound);
    el("sound").setAttribute("aria-label",sound ? "소리 끄기" : "소리 켜기");
    el("sound").title = sound ? "소리 끄기" : "소리 켜기";
    el("sound-waves").setAttribute("d",sound ? "M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" : "m16 9 5 6m0-6-5 6");
    beep(350,.11,"sine");
  });
  el("fullscreen").hidden = !document.fullscreenEnabled;
  el("fullscreen").addEventListener("click", () => {
    const action = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    action.catch(() => {});
  });
  document.addEventListener("fullscreenchange", () => {
    const name = document.fullscreenElement ? "전체 화면 닫기" : "전체 화면";
    el("fullscreen").setAttribute("aria-label",name);
    el("fullscreen").title = name;
    dirty = true;
  });
  document.addEventListener("keydown", event => {
    if (!game.inputs || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === "Space") {
      event.preventDefault();
      if (!event.repeat) togglePause();
      return;
    }
    if (paused()) return;
    if (event.code.startsWith("Arrow") && event.target.closest("button,a,select") && game.phase !== "flight") return;
    const moves = { KeyW:[0,.27], KeyA:[-.27,0], KeyS:[0,-.27], KeyD:[.27,0] };
    if (moves[event.code] && keyboard("pitch")) {
      const [x,y] = moves[event.code];
      setAim(game.aim.x+x,game.aim.y+y);
    } else if (event.code === "KeyF" && !event.repeat && keyboard("pitch")) {
      startPitch();
    } else if (event.code === "KeyJ" && !event.repeat && game.phase === "flight" && keyboard("bat")) {
      event.preventDefault();
      trySwing();
    } else if (keyboard("bat") && (event.code === "ArrowLeft" || event.code === "ArrowRight")) {
      event.preventDefault();
      setDirection(clamp(game.direction + (event.code === "ArrowLeft" ? -1 : 1),-1,1));
    }
  });
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(() => { dirty = true; });
    observer.observe(el("pitch-canvas"));
    observer.observe(el("bat-canvas"));
  }
  window.addEventListener("resize", () => { dirty = true; });
  const relay = DiamondLobby.mount({
    start(inputs, connected, player) {
      game.player = player;
      game.inputs = inputs;
      game.connected = connected;
      timingVisible = false;
      el("hit-timing").hidden = true;
      reset();
    },
    leave() {
      game.inputs = null;
    },
    pairingChanged(connected) {
      game.connected = connected;
      update();
    },
    action({ role, type, value, turn }) {
      if (paused() || !phone(role) || turn !== game.turn) return;
      if (role === "pitch" && game.phase === "ready") {
        if (type === "throw") startPitch();
        if (type === "type") {
          game.pitchType = value;
          update();
        }
        if (type === "aim") {
          const steps = { left: [-.27, 0], right: [.27, 0], up: [0, .27], down: [0, -.27] };
          if (value === "center") setAim(zoneCenter.x, zoneCenter.y);
          else {
            const [x, y] = steps[value];
            setAim(game.aim.x + x, game.aim.y + y);
          }
        }
      }
      if (role === "bat") {
        if (type === "swing") trySwing();
        if (type === "direction" && ["ready", "flight"].includes(game.phase)) setDirection(value);
      }
    },
  });
  requestAnimationFrame(tick);
})();
