"use strict";

const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const { createPairingServer } = require("../server.cjs");

test("phones pair to separate roles and their connection expires independently", async (context) => {
  let now = 10_000;
  const server = createPairingServer({ pairingOrigin: "http://192.168.0.10:8780", now: () => now });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const request = async (path, method = "GET", body) => {
    const response = await fetch(origin + path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return [response.status, await response.json()];
  };

  const [createStatus, room] = await request("/api/rooms", "POST", { roles: ["pitch", "bat"] });
  assert.equal(createStatus, 201);
  assert.match(room.links.pitch.qr, /^data:image\/png;base64,/);
  const pitchLink = new URL(room.links.pitch.url);
  const batLink = new URL(room.links.bat.url);
  assert.equal(pitchLink.origin, "http://192.168.0.10:8780");
  assert.notEqual(pitchLink.hash, batLink.hash);
  const pitch = "/api/controllers/" + pitchLink.hash.slice(1);
  const bat = "/api/controllers/" + batLink.hash.slice(1);
  const host = "/api/rooms/" + room.token;
  const first = { client: "a".repeat(32) };
  const second = { client: "b".repeat(32) };
  assert.deepEqual(await request(host), [200, { connected: { pitch: false, bat: false } }]);
  assert.deepEqual(await request(pitch), [200, { role: "pitch" }]);
  assert.deepEqual(await request(bat), [200, { role: "bat" }]);
  assert.deepEqual(await request(pitch, "POST", first), [200, { role: "pitch", connected: true }]);
  assert.deepEqual(await request(host), [200, { connected: { pitch: true, bat: false } }]);
  assert.equal((await request(pitch, "POST", second))[0], 409);
  now += 7000;
  assert.equal((await request(bat, "POST", second))[0], 200);
  assert.deepEqual(await request(host), [200, { connected: { pitch: true, bat: true } }]);
  now += 6000;
  assert.deepEqual(await request(host), [200, { connected: { pitch: false, bat: true } }]);
  await request(bat, "DELETE", second);
  assert.deepEqual(await request(host), [200, { connected: { pitch: false, bat: false } }]);
  await request(host, "DELETE");
  assert.equal((await request(pitch, "POST", first))[0], 404);
  assert.equal((await request(bat))[0], 404);
});

test("only the paired phone can send role commands for the current turn", async (context) => {
  const server = createPairingServer({ pairingOrigin: "http://192.168.0.10:8780" });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) => fetch(origin + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await post("/api/rooms", { roles: ["pitch"] });
  assert.equal(result.status, 201);
  const room = await result.json();
  const host = "/api/rooms/" + room.token;
  const phone = "/api/controllers/" + new URL(room.links.pitch.url).hash.slice(1);
  const client = "a".repeat(32);
  const hostStream = await fetch(origin + host + "/events");
  assert.match(hostStream.headers.get("content-type"), /event-stream/);
  assert.equal((await post(phone, { client })).status, 200);
  const phoneStream = await fetch(origin + phone + "/events?client=" + client);
  assert.equal(phoneStream.status, 200);
  const turn = 8;
  const state = { player: "1P", phase: "ready", type: "curve", turn };
  assert.equal((await post(host + "/state", { revision: 2, states: { pitch: state } })).status, 200);
  assert.equal((await post(host + "/state", { revision: 1, states: {} })).status, 200);
  const action = body => post(phone + "/action", { client, type: "throw", turn, ...body });
  assert.equal((await action({ client: "b".repeat(32) })).status, 409);
  assert.equal((await action({ type: "swing" })).status, 400);
  assert.equal((await action({ turn: turn - 1 })).status, 409);
  assert.equal((await action({})).status, 200);
  const decoder = new TextDecoder();
  async function nextMessage(response, fragment) {
    const reader = response.body.getReader();
    let received = "";
    while (!received.includes(fragment)) {
      const { value, done } = await reader.read();
      assert.equal(done, false);
      received += decoder.decode(value, { stream: true });
    }
    await reader.cancel();
    return received;
  }
  assert.match(await nextMessage(phoneStream, JSON.stringify(state)), /event: state/);
  assert.match(await nextMessage(hostStream, '"type":"throw"'), /event: action/);
});
