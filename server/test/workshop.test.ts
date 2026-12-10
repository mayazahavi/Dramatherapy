import { test } from "node:test";
import assert from "node:assert/strict";
import { Workshops } from "../src/workshop.js";
const [host, lead, cast, observer] = ["staff", "lead", "cast", "observer"].map(
  (id, i) => ({ id, isHost: i === 0, online: true, simulated: false }),
);
const members = [host, lead, cast, observer];
test("guided check-in and scene: facilitator, child and observer make their own decisions", () => {
  const w = new Workshops(),
    doIt = (p: typeof host, action: string, extra = {}) =>
      w.act("A", p, members, { action, ...extra });
  assert.throws(() => doIt(lead, "enable", { value: true }));
  doIt(host, "enable", { value: true });
  doIt(host, "turn", { id: lead.id });
  doIt(lead, "turn", { id: cast.id });
  assert.throws(() => doIt(observer, "turn", { id: lead.id }));
  doIt(host, "mode", { value: "scene" });
  doIt(lead, "volunteer");
  assert.deepEqual(w.view("A").volunteers, ["lead"]);
  doIt(host, "lead", { id: lead.id });
  doIt(lead, "cast", { id: cast.id });
  assert.throws(() => doIt(cast, "cast", { id: observer.id }));
  doIt(observer, "doubleRequest", { id: cast.id });
  assert.throws(() => doIt(lead, "doubleAccept"));
  doIt(host, "doubleApprove");
  assert.throws(() => doIt(cast, "doubleAccept"));
  doIt(lead, "doubleAccept");
  assert.equal(w.view("A").double, observer.id);
  doIt(lead, "doubleStop");
  doIt(host, "mode", { value: "chair" });
  doIt(host, "mode", { value: "sharing" });
  assert.equal(w.view("A").mode, "sharing");
  w.close("A");
  assert.equal(w.view("A").enabled, false);
});
test("movement, cloth and drawing respect enable switches, identity and room boundaries", () => {
  const w = new Workshops(),
    cmd = (p: typeof host, action: string, extra = {}) =>
      w.act("one", p, members, { action, ...extra });
  cmd(host, "enable", { value: true });
  cmd(host, "mode", { value: "scene" });
  cmd(host, "lead", { id: lead.id });
  assert.throws(() => cmd(lead, "move", { id: lead.id, value: [45, 65] }));
  cmd(host, "free", { value: true });
  cmd(lead, "move", { id: lead.id, value: [45, 65] });
  assert.throws(() => cmd(observer, "move", { id: lead.id, value: [12, 10] }));
  cmd(host, "free", { value: false });
  assert.deepEqual(w.view("one").positions, {});
  cmd(host, "decorate", { value: true });
  cmd(lead, "cloth", { id: cast.id, value: "#365e66" });
  cmd(lead, "stroke", {
    color: "#365e66",
    points: [
      [1, 2],
      [10, 50],
    ],
  });
  assert.throws(() =>
    cmd(observer, "stroke", {
      color: "#365e66",
      points: [
        [1, 2],
        [10, 50],
      ],
    }),
  );
  assert.throws(() =>
    cmd(lead, "stroke", {
      color: "#365e66",
      points: [
        [1, 200],
        [10, 50],
      ],
    }),
  );
  assert.equal(w.view("one").strokes.length, 1);
  assert.equal(w.view("other").strokes.length, 0);
  cmd(host, "clear");
  assert.equal(w.view("one").strokes.length, 0);
  cmd(host, "enable", { value: false });
  assert.equal(w.view("one").enabled, false);
});
test("drawing follows an acting child, never a spectator or a fabricated role", () => {
  const w = new Workshops();
  const roster = members.map(p => ({ ...p, stage: p === cast }));
  const act = (actor: typeof host, action: string, extra = {}) =>
    w.act("room", actor, roster, { action, ...extra });
  const line = { color: "#365e66", points: [[3, 5], [44, 21]] };
  assert.throws(() => act(observer, "stroke", { ...line, stage: true, id: cast.id }));
  assert.throws(() => act(host, "stroke", line));
  act(cast, "stroke", { ...line, author: host.id });
  assert.equal(w.view("room").enabled, false);
  assert.equal(w.view("room").strokes[0].author, cast.id);
  act(host, "enable", { value: true });
  act(host, "mode", { value: "scene" });
  act(host, "lead", { id: lead.id });
  act(lead, "stroke", { ...line, color: "#82996a" });
  act(cast, "undoStroke");
  assert.deepEqual(w.view("room").strokes.map(s => s.color), ["#82996a"]);
  assert.throws(() => act(cast, "clearDrawing"));
  roster[2].stage = false;
  assert.throws(() => act(cast, "stroke", line));
  act(host, "mode", { value: "sharing" });
  assert.throws(() => act(lead, "stroke", line));
  act(host, "clearDrawing");
  assert.equal(w.view("room").strokes.length, 0);
});
