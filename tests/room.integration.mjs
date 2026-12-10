import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import { io } from "socket.io-client";
const base = process.env.STAGE_PORT==="4313"?"http://127.0.0.1:4313":"http://127.0.0.1:4311";
const clients = [];
async function client() {
  const s = io(base, {
    transports: ["websocket"],
    forceNew: true,
    reconnection: false,
    autoConnect: false,
  });
  const record = { s, state: null, last: null };
  s.on("state", (v) => (record.state = v));
  s.on("media:ticket", (v) => (record.last = v));
  await new Promise((res, rej) => {
    s.once("connect", res);
    s.once("connect_error", rej);
    s.connect();
  });
  record.cmd = (op, extra = {}) =>
    s.timeout(5000).emitWithAck("command", { op, ...extra });
  record.ok = async (op, extra) => {
    const r = await record.cmd(op, extra);
    assert.ok(r.ok, op + " " + (r.error || ""));
    return r;
  };
  clients.push(s);
  return record;
}
async function until(fn) {
  for (let n = 0; n < 150; n++) {
    if (fn()) return;
    await delay(20);
  }
  assert.fail("Timed out waiting for synchronized state");
}
const key = (
  await readFile(new URL("../.local/staff-key", import.meta.url), "utf8")
).trim();
test("group admission, stage, role reversal, seat controls, session isolation, supervision and ending", async () => {
  try {
    const [h, a, b, c, rejected, other] = await Promise.all(
      Array.from({ length: 6 }, client),
    );
    assert.equal(
      (
        await h.cmd("create", {
          name: "test",
          seed: false,
          credential: "incorrect",
        })
      ).ok,
      false,
    );
    const room = await h.ok("create", {
      seed: false,
      credential: key,
      name: "מנחה בדיקה",
      mode: "group",
    });
    const unrelated = await other.ok("create", {
      seed: true,
      name: "הדגמה אחרת",
    });
    assert.notEqual(room.roomId, unrelated.roomId);
    assert.equal(h.state.started, false);
    await h.ok("start");
    const guests = [a, b, c, rejected];
    const ids = [];
    for (let i = 0; i < guests.length; i++) {
      ids.push(
        await guests[i].ok("join", {
          roomId: room.roomId,
          name: "דמות " + (i + 1),
        }),
      );
      assert.equal(guests[i].state.status, "waiting");
      assert.deepEqual(guests[i].state.people, []);
      assert.equal(guests[i].last, null);
    }
    assert.equal((await other.cmd("approve", { id: ids[0].selfId })).ok, false);
    assert.equal((await a.cmd("approve", { id: ids[1].selfId })).ok, false);
    for (const id of ids.slice(0, 3)) await h.ok("approve", { id: id.selfId });
    await h.ok("reject", { id: ids[3].selfId });
    await until(
      () => rejected.state.status === "removed" && c.state.people.length === 4,
    );
    assert.equal((await a.cmd("end")).ok, false);
    assert.equal((await a.cmd("stage", { id: ids[0].selfId })).ok, false);
    await h.ok("movement", { value: true });
    await a.ok("stage", { id: ids[0].selfId });
    await b.ok("stage", { id: ids[1].selfId });
    await h.ok("exercise", { value: true });
    await h.ok("role", { id: ids[0].selfId, value: "מורה" });
    await h.ok("role", { id: ids[1].selfId, value: "תלמיד" });
    await a.ok("size", { id: ids[0].selfId, value: 1.5 });
    assert.equal(
      (await b.cmd("size", { id: ids[0].selfId, value: 1.5 })).ok,
      false,
    );
    await a.ok("requestSwap");
    await h.ok("approveSwap");
    await until(
      () =>
        c.state.people.find((p) => p.id === ids[0].selfId)?.role === "תלמיד",
    );
    await h.ok("exercise", { value: false });
    await until(() => c.state.people.every((p) => p.size === 1));
    c.s.disconnect();
    await until(
      () => !a.state.people.find((p) => p.id === ids[2].selfId)?.online,
    );
    assert.equal(a.state.status, "active");
    const c2 = await client();
    await c2.ok("resume", { roomId: room.roomId, token: ids[2].token });
    h.s.disconnect();
    await until(() => a.state.status === "paused");
    assert.equal((await a.cmd("stage", { id: ids[0].selfId })).ok, false);
    const h2 = await client();
    await h2.ok("resume", { roomId: room.roomId, token: room.token });
    if (h2.state.status === "paused") await h2.ok("continue");
    // These are control-only clients. A media-enabled room must keep the children
    // paused until the returning facilitator has actually connected to the SFU.
    await until(() => h2.state.people?.some(p=>p.isHost&&p.online));
    assert.ok(["paused","active"].includes(a.state.status));
    const t = performance.now();
    await h2.ok("end");
    await until(() => [a, b, c2].every((x) => x.state.status === "ended"));
    assert.ok(performance.now() - t < 5000);
    const again = await client();
    assert.equal(
      (await again.cmd("resume", { roomId: room.roomId, token: ids[0].token }))
        .ok,
      false,
    );
    assert.equal(
      (await again.cmd("join", { roomId: room.roomId, name: "בדיקה" })).ok,
      false,
    );
    assert.equal(other.state.status, "active");
    await other.ok("end");
  } finally {
    for (const s of clients.splice(0)) s.disconnect();
  }
});
test("individual format admits one guest only", async () => {
  try {
    const [h, a, b] = await Promise.all([client(), client(), client()]);
    const room = await h.ok("create", {
      seed: false,
      credential: key,
      name: "מנחה",
      mode: "individual",
    });
    await h.ok("start");
    const one = await a.ok("join", { roomId: room.roomId, name: "א" });
    await h.ok("approve", { id: one.selfId });
    const two = await b.cmd("join", { roomId: room.roomId, name: "ב" });
    if (two.ok)
      assert.equal((await h.cmd("approve", { id: two.selfId })).ok, false);
    assert.equal(h.state.people.length, 2);
    await h.ok("end");
  } finally {
    for (const s of clients.splice(0)) s.disconnect();
  }
});
