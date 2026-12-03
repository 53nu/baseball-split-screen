"use strict";

(() => {
  const el = id => document.getElementById(id);
  const status = el("phone-status");
  const button = el("phone-link");
  const token = location.hash.slice(1);
  if (!/^[a-zA-Z0-9_-]{32}$/.test(token)) {
    status.textContent = "경기 화면의 QR을 다시 스캔하세요.";
    return;
  }

  const url = `../api/controllers/${token}`;
  const client = Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");
  const buttons = [...document.querySelectorAll("[data-command]")];
  let role;
  let state = null;
  let events;
  let linked = false;
  let stopped = false;
  let timer;
  let pending = false;

  function display(text, action) {
    if (status.textContent !== text) status.textContent = text;
    button.textContent = action || "";
    button.hidden = !action;
  }

  function render() {
    el("phone-controls").hidden = !linked;
    el("phone-player").hidden = !state;
    el("phone-player").textContent = state?.player ?? "";
    for (const control of buttons) {
      const { command, value } = control.dataset;
      const active = command === "swing" ? state?.phase === "swing"
        : command === "direction" ? ["ready", "swing"].includes(state?.phase) : state?.phase === "ready";
      control.disabled = !linked || !active || pending;
      if (command === "type") control.setAttribute("aria-pressed", state?.type === value);
      if (command === "direction") control.setAttribute("aria-pressed", state?.direction === Number(value));
    }
    const cue = state?.phase === "swing" && state.cue;
    el("phone-swing").textContent = cue ? "hit!" : "스윙";
    el("phone-swing").classList.toggle("hit-cue", cue);
    el("phone-game-status").textContent = state ? "" : "경기 화면에서 시작하세요.";
  }

  function openEvents() {
    if (events && events.readyState !== EventSource.CLOSED) return;
    events?.close();
    events = new EventSource(`${url}/events?client=${client}`);
    events.addEventListener("state", event => {
      state = JSON.parse(event.data);
      render();
    });
    events.addEventListener("error", () => {
      state = null;
      render();
    });
  }

  function disconnect() {
    linked = false;
    state = null;
    events?.close();
    events = null;
    render();
  }

  function send(method, path = "", data = {}) {
    return fetch(`${url}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client, ...data }),
      signal: AbortSignal.timeout(3500),
    });
  }

  async function heartbeat() {
    try {
      const response = await send("POST");
      if (stopped) return;
      if (response.status === 404) {
        disconnect();
        display("연결이 만료됐습니다. QR을 다시 스캔하세요.");
      } else if (response.status === 409) {
        disconnect();
        display("이 포지션에 다른 휴대폰이 연결돼 있습니다.", "다시 연결");
      } else if (response.ok) {
        linked = true;
        display("Connected", "연결 끊기");
        render();
        openEvents();
        timer = setTimeout(heartbeat, 2500);
      } else {
        throw new Error("Pairing failed");
      }
    } catch {
      if (!stopped) {
        disconnect();
        display("경기 화면과 연결이 끊겼습니다.", "다시 연결");
      }
    }
  }

  for (const control of buttons) {
    control.addEventListener("click", async () => {
      if (!linked || !state || pending) return;
      const { command, value } = control.dataset;
      pending = true;
      render();
      try {
        const response = await send("POST", "/action", {
          type: command, value: command === "direction" ? Number(value) : value, turn: state.turn,
        });
        if (!response.ok) el("phone-game-status").textContent = "다음 동작을 기다려 주세요.";
      } catch {
        el("phone-game-status").textContent = "경기 화면으로 입력을 보내지 못했습니다.";
      } finally {
        pending = false;
        const feedback = el("phone-game-status").textContent;
        render();
        if (feedback && state) el("phone-game-status").textContent = feedback;
      }
    });
  }

  button.addEventListener("click", async () => {
    if (linked) {
      clearTimeout(timer);
      stopped = true;
      disconnect();
      display("연결 끊는 중");
      await send("DELETE").catch(() => {});
      display("연결이 끊겼습니다.", "다시 연결");
    } else {
      stopped = false;
      display("연결 중");
      await heartbeat();
    }
  });

  fetch(url, { signal: AbortSignal.timeout(3500) }).then(async response => {
    if (response.status === 404) {
      display("연결이 만료됐습니다. QR을 다시 스캔하세요.");
      return;
    }
    if (!response.ok) throw new Error("Pairing failed");
    ({ role } = await response.json());
    el("phone-role").textContent = role === "pitch" ? "투수" : "타자";
    el(`phone-${role}`).hidden = false;
    display("연결 중");
    await heartbeat();
  }).catch(() => display("경기 화면과 같은 Wi-Fi에 연결하고 QR을 다시 스캔하세요."));
})();
