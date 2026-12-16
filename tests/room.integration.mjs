import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import { io } from "socket.io-client";
const testPort = Number(process.env.STAGE_ISOLATED_PORT);
const isolated =
  Number.isInteger(testPort) && testPort > 1023 && testPort < 65536;
const base =
  "http://127.0.0.1:" +
  (isolated ? testPort : process.env.STAGE_PORT === "4313" ? 4313 : 4311);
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
const key = isolated
  ? process.env.STAGE_ISOLATED_KEY
  : (
      await readFile(new URL("../.local/staff-key", import.meta.url), "utf8")
    ).trim();
assert.ok(key, "An isolated run requires a synthetic staff key");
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
    assert.equal((await a.cmd("stage", { id: ids[0].selfId })).ok, false);
    await h.ok("director", { action: "stageOpen", value: true });
    await a.ok("stage", { id: ids[0].selfId });
    await b.ok("stage", { id: ids[1].selfId });
    await h.ok("exercise", { value: true });
    assert.equal((await a.cmd("requestSwap")).ok, false);
    assert.equal((await h.cmd("approveSwap")).ok, false);
    await h.ok("exercise", { value: false });
    await h.ok("director", {
      action: "launch",
      lead: ids[0].selfId,
      cast: [
        { id: ids[0].selfId, role: "מורה" },
        { id: ids[1].selfId, role: "תלמיד" },
      ],
    });
    await a.ok("size", { id: ids[0].selfId, value: 1.5 });
    await h.ok("director", { action: "position", id: ids[0].selfId, x: 20, y: 42 });
    assert.equal(
      (await b.cmd("size", { id: ids[0].selfId, value: 1.5 })).ok,
      false,
    );
    await a.ok("director", {
      action: "swap",
      from: ids[0].selfId,
      to: ids[1].selfId,
    });
    const ref = a.state.director.swap.ref;
    await h.ok("director", { action: "approveSwap", ref });
    assert.equal(h.state.director.cast[0].role, "מורה");
    await b.ok("director", { action: "acceptSwap", ref });
    await until(
      () =>
        c.state.people.find((p) => p.id === ids[0].selfId)?.role === "תלמיד",
    );
    function verifyRoleState(view, large) {
      const { director, people } = view;
      assert.deepEqual(director.positions, { [ids[large].selfId]: [20, 42] });
      assert.equal(people.find(p => p.id === ids[large].selfId).size, 1.5);
      assert.equal(people.find(p => p.id === ids[1 - large].selfId).size, 1);
      assert.equal(director.cast[large].role, "מורה");
      assert.equal(director.cast[large].slot ?? large, 0);
    }
    verifyRoleState(c.state, 1);
    c.s.disconnect();
    await until(
      () => !a.state.people.find((p) => p.id === ids[2].selfId)?.online,
    );
    assert.equal(a.state.status, "active");
    const c2 = await client();
    await c2.ok("resume", { roomId: room.roomId, token: ids[2].token });
    verifyRoleState(c2.state, 1);
    await h.ok("director", { action: "restoreRoles" });
    await until(() => c2.state.director.cast[0].role === "מורה");
    verifyRoleState(c2.state, 0);
    await h.ok("director", { action: "endActivity", value: "stage" });
    await until(() => c2.state.people.every((p) => p.size === 1));
    h.s.disconnect();
    await until(() => a.state.status === "paused");
    assert.equal((await a.cmd("stage", { id: ids[0].selfId })).ok, false);
    const h2 = await client();
    await h2.ok("resume", { roomId: room.roomId, token: room.token });
    if (h2.state.status === "paused") await h2.ok("continue");
    // These are control-only clients. A media-enabled room must keep the children
    // paused until the returning facilitator has actually connected to the SFU.
    await until(() => h2.state.people?.some((p) => p.isHost && p.online));
    assert.ok(["paused", "active"].includes(a.state.status));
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
