import { test } from "node:test";
import assert from "node:assert/strict";
import { Workshops } from "../src/workshop.js";
const [host, lead, cast, observer] = ["staff", "lead", "cast", "observer"].map(
  (id, i) => ({ id, isHost: i === 0, online: true, simulated: false }),
);
const members = [host, lead, cast, observer];
test("the shared pencil only accepts eraser marks from an active author with ink", () => {
  const w = new Workshops();
  const roster = members.map(p => ({...p, stage: p === lead || p === cast}));
  const stroke = (actor: typeof lead, extra = {}) =>
    w.act("paint", actor, roster, {action:"stroke", points:[[10,20],[10,80]], color:"#365e66", ...extra});
  stroke(lead);
  assert.throws(() => stroke(cast, {tool:'eraser', author:lead.id}));
  assert.throws(() => stroke(lead, {tool:'clear'}));
  stroke(cast);
  stroke(cast, {tool:'eraser', author:lead.id});
  const lines = () => w.view("paint").strokes;
  assert.equal(lines()[2].author, cast.id);
  assert.equal(lines()[2].tool, 'eraser');
  assert.throws(() => stroke(observer, {tool:'eraser'}));
  w.act("paint", cast, roster, {action:"undoStroke"});
  assert.deepEqual(lines().map(s => s.author), [lead.id, cast.id]);
});
test("guided check-in and scene: facilitator, child and observer make their own decisions", () => {
  const w = new Workshops(),
    doIt = (p: typeof host, action: string, extra = {}) =>
      w.act("A", p, members, { action, ...extra });
  assert.throws(() => doIt(lead, "enable", { value: true }));
  doIt(host, "enable", { value: true });
  doIt(host, "turn", { id: lead.id });
  assert.throws(() => doIt(lead, "turn", { id: cast.id }));
  doIt(host, "mode", { value: "warmup" });
  doIt(host, "turn", { id: lead.id });
  assert.throws(() => doIt(lead, "turn", { id: lead.id }));
  doIt(lead, "turn", { id: cast.id });
  assert.throws(() => doIt(observer, "turn", { id: lead.id }));
  doIt(host, "mode", { value: "scene" });
  doIt(lead, "volunteer");
  assert.deepEqual(w.view("A").volunteers, ["lead"]);
  doIt(lead, "volunteer");
  assert.deepEqual(w.view("A").volunteers, []);
  assert.throws(() => doIt(host, "lead", { id: lead.id }));
  assert.throws(() => doIt(lead, "cast", { id: cast.id }));
  assert.throws(() => doIt(cast, "cast", { id: observer.id }));
  assert.throws(() => doIt(observer, "doubleRequest", { id: cast.id }));
  assert.throws(() => doIt(lead, "doubleAccept"));
  assert.throws(() => doIt(host, "doubleApprove"));
  assert.throws(() => doIt(cast, "doubleAccept"));
  assert.equal(w.view("A").double, "");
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
  assert.throws(() => cmd(lead, "move", { id: lead.id, value: [45, 65] }));
  cmd(host, "free", { value: true });
  cmd(lead, "move", { id: lead.id, value: [45, 65] });
  assert.throws(() => cmd(observer, "move", { id: lead.id, value: [12, 10] }));
  cmd(host, "free", { value: false });
  assert.deepEqual(w.view("one").positions, {});
  cmd(host, "decorate", { value: true });
  assert.throws(() => cmd(lead, "cloth", { id: cast.id, value: "#365e66" }));
  cmd(lead, "cloth", { id: lead.id, value: "#365e66" });
  assert.equal(w.view("one").cloth[lead.id], "#365e66");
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
  assert.equal(w.view("one").strokes.length, 0);
  assert.equal(w.view("other").strokes.length, 0);
  cmd(host, "clear");
  assert.equal(w.view("one").strokes.length, 0);
  cmd(host, "enable", { value: false });
  assert.equal(w.view("one").enabled, false);
});
test("drawing follows an acting child, never a spectator or a fabricated role", () => {
  const w = new Workshops();
  const roster = members.map((p) => ({ ...p, stage: p === cast }));
  const act = (actor: typeof host, action: string, extra = {}) =>
    w.act("room", actor, roster, { action, ...extra });
  const line = {
    color: "#365e66",
    points: [
      [3, 5],
      [44, 21],
    ],
  };
  assert.throws(() =>
    act(observer, "stroke", { ...line, stage: true, id: cast.id }),
  );
  assert.throws(() => act(host, "stroke", line));
  act(cast, "stroke", { ...line, author: host.id });
  assert.equal(w.view("room").enabled, false);
  assert.equal(w.view("room").strokes[0].author, cast.id);
  act(host, "enable", { value: true });
  act(host, "mode", { value: "scene" });
  roster[1].stage = true;
  act(lead, "stroke", { ...line, color: "#82996a" });
  act(cast, "undoStroke");
  assert.deepEqual(
    w.view("room").strokes.map((s) => s.color),
    ["#82996a"],
  );
  assert.throws(() => act(cast, "clearDrawing"));
  roster[2].stage = false;
  assert.throws(() => act(cast, "stroke", line));
  act(host, "mode", { value: "sharing" });
  roster[1].stage = false;
  assert.throws(() => act(lead, "stroke", line));
  act(host, "clearDrawing");
  assert.equal(w.view("room").strokes.length, 0);
});

test("a child can resize and rotate one drawing without changing other drawings or other artists", () => {
  const w = new Workshops();
  const roster = members.map(p => ({...p, stage: p === lead || p === cast}));
  const send = (actor: typeof lead, action: string, extra = {}) =>
    w.act('scene', actor, roster, {action, ...extra});
  const first = { group: 'word', width: 2, points: [[10.12, 20], [20, 40]], color: '#365e66' };
  for (const p of [lead, cast, lead]) send(p, 'stroke', first);
  send(lead, 'stroke', {...first, group: 'other'});
  const change = { group: 'word', scale: 0.5, rotation: 30 };
  send(lead, 'transformDrawing', {...change, artist: cast.id});
  const lines = () => w.view('scene').strokes;
  assert.deepEqual(lines().map(s => s.scale ?? 1), [0.5, 1, 0.5, 1]);
  assert.deepEqual(lines().map(s => s.rotation ?? 0), [30, 0, 30, 0]);
  assert.equal(lines()[0].width, 2);
  assert.deepEqual(lines()[0].points, first.points);
  assert.throws(() => send(observer, 'transformDrawing', change));
  assert.throws(() => send(host, 'transformDrawing', {...change, artist: lead.id}));
  for (const bad of [{scale:0}, {rotation: NaN}, {scale:5}, {group:'missing'}])
    assert.throws(() => send(lead, 'transformDrawing', {...change, ...bad}));
  assert.throws(() => send(lead, 'stroke', {...first, width: 200}));
  send(lead, 'transformDrawing', {...change, scale: 1, rotation: 0});
  assert.deepEqual(lines()[0].points, first.points);
});
