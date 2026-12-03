"use strict";

const { createServer } = require("node:http");
const { randomBytes } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const { networkInterfaces } = require("node:os");
const { join } = require("node:path");
const QRCode = require("qrcode");

const roles = ["pitch", "bat"];
const roomLifetime = 60 * 60 * 1000;
const heartbeatLifetime = 12_000;
const files = new Map([
  ["/", ["index.html", "text/html"]],
  ["/phone/", ["phone.html", "text/html"]],
  ["/style.css", ["style.css", "text/css"]],
  ["/lobby.js", ["lobby.js", "text/javascript"]],
  ["/phone.js", ["phone.js", "text/javascript"]],
  ["/field.js", ["field.js", "text/javascript"]],
  ["/game.js", ["game.js", "text/javascript"]],
]);

const randomToken = () => randomBytes(24).toString("base64url");
const tokenPattern = /^[a-zA-Z0-9_-]{32}$/;
const clientPattern = /^[a-f0-9]{32}$/;
const pitchKinds = ["fast", "curve", "change"];
const directions = [-1, 0, 1];
const validCommands = {
  pitch: {
    type: value => pitchKinds.includes(value),
    aim: value => ["up", "down", "left", "right", "center"].includes(value),
    throw: value => value === undefined,
  },
  bat: { direction: value => directions.includes(value), swing: value => value === undefined },
};

function stream(response, listeners) {
  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "X-Accel-Buffering": "no",
  });
  response.write("retry: 1500\n\n");
  listeners.add(response);
  const heartbeat = setInterval(() => response.write(": heartbeat\n\n"), 10_000);
  response.on("close", () => {
    listeners.delete(response);
    clearInterval(heartbeat);
  });
}

function broadcast(listeners, type, data) {
  const line = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const response of listeners) response.write(line);
}

function lanAddresses() {
  return Object.entries(networkInterfaces()).sort(([a], [b]) => {
    const priority = (name) => /^(en[01]$|wl|eth)/.test(name) ? 0 : 1;
    return priority(a) - priority(b);
  }).flatMap(([, addresses]) => addresses ?? [])
    .filter(({ family, internal }) => family === "IPv4" && !internal)
    .map(({ address }) => address);
}

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

async function readJson(request) {
  let data = "";
  for await (const chunk of request) {
    data += chunk;
    if (data.length > 1024) throw new Error("Payload too large");
  }
  return JSON.parse(data);
}

function createPairingServer({ pairingOrigin = process.env.PAIRING_ORIGIN, now = Date.now } = {}) {
  const publicOrigin = pairingOrigin ? new URL(pairingOrigin).origin : null;
  if (publicOrigin && !/^https?:\/\//.test(publicOrigin)) throw new Error("PAIRING_ORIGIN must use HTTP or HTTPS");
  const rooms = new Map();
  const controllers = new Map();

  function closeRoom(room) {
    rooms.delete(room.token);
    for (const response of room.listeners) response.end();
    for (const slot of room.slots.values()) {
      for (const response of slot.listeners) response.end();
      controllers.delete(slot.token);
    }
  }

  function expireRooms() {
    for (const room of rooms.values()) {
      if (room.expires <= now()) closeRoom(room);
    }
  }

  function sessionOrigin(request) {
    if (publicOrigin) return publicOrigin;
    const incoming = new URL(`http://${request.headers.host}`);
    if (["localhost", "127.0.0.1", "[::1]"].includes(incoming.hostname)) {
      const [address] = lanAddresses();
      if (address) incoming.hostname = address;
    }
    return incoming.origin;
  }

  function isConnected(slot) {
    return Boolean(slot.client && slot.seen + heartbeatLifetime > now());
  }

  return createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'");
    const fail = (status, error) => sendJson(response, status, { error });
    try {
      const url = new URL(request.url, "http://local.invalid");
      const { pathname } = url;
      const method = request.method;
      if (pathname.startsWith("/api/")) {
        expireRooms();
        const directOrigin = `http://${request.headers.host}`;
        if (request.headers.origin && ![publicOrigin, directOrigin].includes(request.headers.origin)) {
          return fail(403, "origin");
        }
      }

      if (method === "POST" && pathname === "/api/rooms") {
        const input = await readJson(request).catch(() => null);
        const selected = input?.roles;
        if (!Array.isArray(selected) || selected.length < 1 || selected.length > 2
          || new Set(selected).size !== selected.length || selected.some(role => !roles.includes(role))) {
          return fail(400, "roles");
        }
        if (rooms.size >= 64) return fail(503, "capacity");
        const origin = sessionOrigin(request);
        const room = { token: randomToken(), expires: now() + roomLifetime, slots: new Map(), listeners: new Set(), revision: -1 };
        const links = {};
        for (const role of selected) {
          const token = randomToken();
          const slot = { room, role, token, client: null, seen: 0, state: null, listeners: new Set() };
          room.slots.set(role, slot);
          const url = `${origin}/phone/#${token}`;
          links[role] = { url, qr: await QRCode.toDataURL(url, { width: 224, margin: 3 }) };
        }
        rooms.set(room.token, room);
        for (const slot of room.slots.values()) controllers.set(slot.token, slot);
        return sendJson(response, 201, { token: room.token, links });
      }

      const [, , resource, token, operation] = pathname.split("/");
      if (tokenPattern.test(token) && pathname === `/api/${resource}/${token}/${operation}`) {
        if (resource === "rooms") {
          const room = rooms.get(token);
          if (!room) return fail(404, "expired");
          if (operation === "events" && method === "GET") {
            stream(response, room.listeners);
            return;
          }
          if (operation === "state" && method === "POST") {
            const body = await readJson(request).catch(() => null);
            if (!body || !Number.isSafeInteger(body.revision) || !body.states) return fail(400, "state");
            if (body.revision <= room.revision) return sendJson(response, 200, {});
            const updates = [];
            for (const slot of room.slots.values()) {
              const state = body.states[slot.role] ?? null;
              if (state !== null && (!Number.isSafeInteger(state.turn) || !["1P", "2P"].includes(state.player)
                || !["wait", "ready", "swing"].includes(state.phase)
                || (state.cue !== undefined && typeof state.cue !== "boolean"))) return fail(400, "state");
              if (state && slot.role === "pitch" && !pitchKinds.includes(state.type)) return fail(400, "state");
              if (state && slot.role === "bat" && !directions.includes(state.direction)) return fail(400, "state");
              updates.push([slot, state]);
            }
            room.revision = body.revision;
            for (const [slot, state] of updates) {
              slot.state = state;
              broadcast(slot.listeners, "state", state);
            }
            return sendJson(response, 200, {});
          }
        }
        if (resource === "controllers") {
          const slot = controllers.get(token);
          if (!slot) return fail(404, "expired");
          if (operation === "events" && method === "GET") {
            if (!isConnected(slot) || slot.client !== url.searchParams.get("client")) return fail(409, "pairing");
            stream(response, slot.listeners);
            response.write(`event: state\ndata: ${JSON.stringify(slot.state)}\n\n`);
            return;
          }
          if (operation === "action" && method === "POST") {
            const body = await readJson(request).catch(() => null);
            if (!body || !isConnected(slot) || slot.client !== body.client) return fail(409, "pairing");
            const allowed = Object.hasOwn(validCommands[slot.role], body.type) && validCommands[slot.role][body.type](body.value);
            if (!allowed) return fail(400, "command");
            const phases = slot.role === "pitch" ? ["ready"] : body.type === "direction" ? ["ready", "swing"] : ["swing"];
            if (!slot.state || slot.state.turn !== body.turn || !phases.includes(slot.state.phase)) return fail(409, "game");
            if (!slot.room.listeners.size) return fail(503, "host");
            broadcast(slot.room.listeners, "action", { role: slot.role, type: body.type, value: body.value, turn: body.turn });
            return sendJson(response, 200, {});
          }
        }
      }

      if (pathname === `/api/${resource}/${token}` && tokenPattern.test(token)) {
        if (resource === "rooms" && (method === "GET" || method === "DELETE")) {
          const room = rooms.get(token);
          if (!room) return fail(404, "expired");
          if (method === "DELETE") {
            closeRoom(room);
            return sendJson(response, 200, { closed: true });
          }
          room.expires = now() + roomLifetime;
          const connected = Object.fromEntries([...room.slots].map(([role, slot]) => [role, isConnected(slot)]));
          return sendJson(response, 200, { connected });
        }
        if (resource === "controllers" && (method === "GET" || method === "POST" || method === "DELETE")) {
          const slot = controllers.get(token);
          if (!slot) return fail(404, "expired");
          if (method === "GET") return sendJson(response, 200, { role: slot.role });
          const { client } = await readJson(request).catch(() => ({})) ?? {};
          if (typeof client !== "string" || !clientPattern.test(client)) return fail(400, "client");
          if (!controllers.has(token)) return fail(404, "expired");
          if (method === "DELETE") {
            if (slot.client === client) {
              slot.client = null;
              for (const listener of slot.listeners) listener.end();
            }
            return sendJson(response, 200, { role: slot.role, connected: false });
          }
          if (isConnected(slot) && slot.client !== client) return fail(409, "in-use");
          if (slot.client !== client) {
            for (const listener of slot.listeners) listener.end();
            slot.client = client;
          }
          slot.seen = now();
          return sendJson(response, 200, { role: slot.role, connected: true });
        }
      }

      const file = files.get(pathname);
      if (!file || method !== "GET") return fail(404, "missing");
      const [filename, contentType] = file;
      const content = await readFile(join(__dirname, "dist", filename));
      response.writeHead(200, { "Content-Type": `${contentType}; charset=utf-8` });
      response.end(content);
    } catch {
      if (!response.headersSent) fail(500, "server");
      else response.end();
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT ?? 8780);
  createPairingServer().listen(port, "0.0.0.0", () => {
    console.log(`http://localhost:${port}`);
    for (const address of lanAddresses()) console.log(`http://${address}:${port}`);
  });
}

module.exports = { createPairingServer };
