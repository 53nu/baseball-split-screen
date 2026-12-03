"use strict";

window.DiamondLobby = (() => {
  const labels = { pitch: "투수", bat: "타자" };
  const roles = Object.keys(labels);
  const el = id => document.getElementById(id);

  function mount({ start, leave, pairingChanged, action }) {
    const cards = Object.fromEntries(roles.map(role => {
      const card = el("role-card").content.firstElementChild.cloneNode(true);
      card.classList.add(`role-${role}`);
      card.querySelector(".role-name").textContent = labels[role];
      card.querySelector(".input-choices").setAttribute("aria-label", `${labels[role]} 조작 방식`);
      el("role-cards").append(card);
      return [role, card];
    }));
    const choice = { pitch: "keyboard", bat: "keyboard" };
    const dialog = el("pair-dialog");
    const phoneGame = document.querySelector('meta[name="phone-game"]')?.content;
    let mode = "solo";
    let player = "bat";
    let room = null;
    let connected = {};
    let loading = false;
    let playing = false;
    let pairRole = null;
    let error = "";
    let commands;
    let published = "";
    let revision = 0;

    function publish(states) {
      if (!room) return;
      const current = room;
      const serialized = JSON.stringify(states);
      if (serialized === published) return;
      published = serialized;
      fetch(`./api/rooms/${current.token}/state`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ states, revision: ++revision }),
        signal: AbortSignal.timeout(3500),
      }).then(response => {
        if (!response.ok) throw new Error("State publication failed");
      }).catch(() => {
        if (room === current && published === serialized) published = "";
      });
    }

    function config() {
      return Object.fromEntries(roles.map(role => [role, mode === "solo" && player !== role ? "bot" : choice[role]]));
    }

    function renderDialog() {
      if (!dialog.open) return;
      if (phoneGame) {
        el("pair-title").textContent = "휴대폰 조작";
        el("pair-state").textContent = "QR 연결은 서버 버전에서 할 수 있습니다.";
        const open = el("pair-link");
        open.href = phoneGame;
        open.textContent = "휴대폰 조작 버전 열기";
        open.hidden = false;
        return;
      }
      const link = room?.links[pairRole];
      const image = el("pair-image");
      const state = connected[pairRole] ? "연결됨" : "연결 대기";
      const message = error || (loading ? "QR 만드는 중" : state);
      el("pair-title").textContent = `${labels[pairRole]} 휴대폰 연결`;
      const status = el("pair-state");
      if (status.textContent !== message) status.textContent = message;
      image.hidden = !link;
      el("pair-note").hidden = !link || Boolean(connected[pairRole]);
      el("pair-link").hidden = !link;
      el("pair-retry").hidden = !error || loading || Boolean(room);
      if (link) {
        if (image.getAttribute("src") !== link.qr) image.src = link.qr;
        image.alt = `${labels[pairRole]} 휴대폰 연결 QR`;
        el("pair-link").href = link.url;
      }
    }

    function render() {
      const assignment = config();
      el("mode-solo").setAttribute("aria-pressed", mode === "solo");
      el("mode-local").setAttribute("aria-pressed", mode === "local");
      for (const [role, card] of Object.entries(cards)) {
        const isFirst = player === role;
        const bot = assignment[role] === "bot";
        card.classList.toggle("is-selected", isFirst);
        card.classList.toggle("is-bot", bot);
        const select = card.querySelector(".role-select");
        select.setAttribute("aria-pressed", isFirst);
        select.setAttribute("aria-label", mode === "solo" ? `${labels[role]} 선택` : `플레이어 1 포지션으로 ${labels[role]} 선택`);
        card.querySelector(".role-assignment").textContent = bot ? "봇" : mode === "solo" ? "나" : isFirst ? "플레이어 1" : "플레이어 2";
        card.querySelector(".input-choices").hidden = bot;
        for (const button of card.querySelectorAll("[data-input]")) {
          button.setAttribute("aria-pressed", assignment[role] === button.dataset.input);
        }
        const status = card.querySelector(".card-connection");
        status.hidden = assignment[role] !== "phone";
        const text = connected[role] ? "휴대폰 연결됨" : "휴대폰 연결 대기";
        if (status.textContent !== text) status.textContent = text;
      }
      el("start-game").disabled = roles.some(role => assignment[role] === "phone" && !connected[role]);
      renderDialog();
      if (playing) pairingChanged(connected);
    }

    async function poll(existing) {
      try {
        const response = await fetch(`./api/rooms/${existing.token}`, { signal: AbortSignal.timeout(3500) });
        if (room !== existing) return;
        if (response.status === 404) {
          commands?.close();
          room = null;
          connected = {};
          error = "연결이 만료됐습니다. QR을 다시 만드세요.";
          render();
          return;
        }
        if (!response.ok) throw new Error("Pairing status failed");
        const status = await response.json();
        if (room !== existing) return;
        connected = status.connected;
        error = "";
      } catch {
        if (room !== existing) return;
        connected = {};
        error = "연결 서버에 다시 접속하는 중입니다.";
      }
      render();
      setTimeout(() => poll(existing), 1000);
    }

    async function ensureRoom() {
      if (room || loading) return;
      if (!["http:", "https:"].includes(location.protocol)) {
        error = "휴대폰 연결은 서버에서 실행한 경기 화면에서 사용할 수 있습니다.";
        render();
        return;
      }
      loading = true;
      error = "";
      render();
      try {
        const response = await fetch("./api/rooms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roles }),
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error("Room creation failed");
        room = await response.json();
        published = "";
        commands = new EventSource(`./api/rooms/${room.token}/events`);
        commands.addEventListener("action", event => {
          if (playing) action(JSON.parse(event.data));
        });
        void poll(room);
      } catch {
        error = "연결 서버를 시작한 뒤 다시 시도하세요.";
      } finally {
        loading = false;
        render();
      }
    }

    for (const [id, next] of [["mode-solo", "solo"], ["mode-local", "local"]]) {
      el(id).addEventListener("click", () => {
        mode = next;
        render();
      });
    }
    for (const [role, card] of Object.entries(cards)) {
      card.querySelector(".role-select").addEventListener("click", () => {
        player = role;
        render();
      });
      for (const button of card.querySelectorAll("[data-input]")) {
        button.addEventListener("click", () => {
          if (phoneGame && button.dataset.input === "phone") {
            dialog.showModal();
            renderDialog();
            return;
          }
          choice[role] = button.dataset.input;
          if (choice[role] === "phone") {
            pairRole = role;
            dialog.showModal();
            void ensureRoom();
          }
          render();
        });
      }
    }
    el("pair-retry").addEventListener("click", ensureRoom);
    el("start-game").addEventListener("click", () => {
      playing = true;
      el("lobby").hidden = true;
      el("game").hidden = false;
      start(config(), connected, player);
      el("setup-open").focus();
    });
    el("setup-open").addEventListener("click", () => {
      playing = false;
      publish({});
      leave();
      el("game").hidden = true;
      el("lobby").hidden = false;
      cards[player].querySelector(".role-select").focus();
    });
    render();
    return { publish };
  }

  return { mount };
})();
