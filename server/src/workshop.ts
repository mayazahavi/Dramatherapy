import { removeLine } from './ink.js';
import { randomUUID } from 'node:crypto';
type Actor = { id: string; isHost: boolean; simulated: boolean };
type Allowed = (id: string, key: "role" | "double" | "props") => boolean;
type Member = Actor & { online: boolean; stage?: boolean };
type Mode = "checkin" | "warmup" | "scene" | "chair" | "sharing";
type Stroke = {
  id: string;
  tool?: 'eraser';
  pivot?: [number, number];
  author: string; color: string; points: [number, number][];
  group: string; width: number; scale?: number; rotation?: number;
};
const palette = ["#365e66", "#b96b54", "#d5aa57", "#82996a", "#7378a4"];
const empty = () => ({
  enabled: false,
  mode: "checkin" as Mode,
  turn: "",
  lead: "",
  volunteers: [] as string[],
  cast: [] as string[],
  doubleRequest: "",
  double: "",
  doubleTarget: "",
  doubleApproved: false,
  decorate: false,
  cloth: {} as Record<string, string>,
  strokes: [] as Stroke[],
  positions: {} as Record<string, [number, number]>,
  free: false,
});
type State = ReturnType<typeof empty>;
function clearDouble(s: State) {
  s.double = s.doubleRequest = s.doubleTarget = "";
  s.doubleApproved = false;
}
const reject = (): never => {
  throw Error("הפעולה אינה זמינה במצב זה");
};
export class Workshops {
  private states = new Map<string, State>();
  view(id: string, viewer?: Actor): State {
    const s = this.states.get(id) ?? empty();
    return viewer && !viewer.isHost
      ? { ...s, volunteers: s.volunteers.filter((v) => v === viewer.id) }
      : s;
  }
  reconcile(id: string, allowed: Allowed) {
    const s = this.states.get(id);
    if (!s) return;
    s.volunteers = s.volunteers.filter((v) => allowed(v, "role"));
    if (s.lead && !allowed(s.lead, "role")) s.lead = "";
    s.cast = s.lead ? s.cast.filter((v) => allowed(v, "role")) : [];
    const requester = s.doubleRequest || s.double;
    if (
      requester &&
      (!s.lead ||
        !allowed(requester, "double") ||
        ![s.lead, ...s.cast].includes(s.doubleTarget))
    )
      clearDouble(s);
    for (const target of Object.keys(s.cloth))
      if (!allowed(target, "props")) delete s.cloth[target];
  }
  close(id: string) {
    this.states.delete(id);
  }
  act(
    id: string,
    actor: Actor,
    people: Member[],
    a: Record<string, unknown>,
    allowed: Allowed = () => true,
  ) {
    const op = a.action,
      host = () => {
        if (!actor.isHost) reject();
      },
      found = (v: unknown) => people.find((p) => p.id === v && p.online),
      child = (v: unknown) => {
        const p = found(v);
        if (!p || p.isHost) return reject();
        return p;
      };
    const s = this.states.get(id) ?? empty();
    if (op === "enable") {
      host();
      if (a.value === false) {
        this.close(id);
        return;
      }
      if (a.value !== true) reject();
      s.enabled = true;
      this.states.set(id, s);
      return;
    }
    if (op === "clearDrawing") {
      host();
      s.strokes = [];
      return;
    }
    if (op === "removeStroke") {
      const i = s.strokes.findIndex(line => line.id === a.id);
      if (i < 0 || (!actor.isHost && (!found(actor.id)?.stage || s.strokes[i].author !== actor.id)))
        return reject();
      s.strokes = removeLine(s.strokes, s.strokes[i]);
      return;
    }
    const artist = actor.isHost ? found(a.artist) : found(actor.id);
    if (op === "undoStroke" || op === "stroke" || op === "transformDrawing") {
      const ownHost = actor.isHost && artist?.id === actor.id;
      if (!artist || (!ownHost && (artist.isHost || (actor.isHost && !artist.simulated))))
        return reject();
      const inScene =
        s.enabled &&
        s.mode === "scene" &&
        (s.lead === artist.id ||
          s.cast.includes(artist.id) ||
          s.double === artist.id);
      if (!ownHost && !artist.stage && !inScene) reject();
      if (op === "transformDrawing") {
        const { group, scale, rotation } = a;
        const lines = s.strokes.filter(line => line.author === artist.id && line.group === group);
        if (!lines.length ||
            typeof scale !== 'number' || !Number.isFinite(scale) || scale < 0.25 || scale > 3 ||
            typeof rotation !== 'number' || !Number.isFinite(rotation) || Math.abs(rotation) > 180)
          return reject();
        for (const line of lines) Object.assign(line, {scale, rotation});
        return;
      }
      if (op === "undoStroke") {
        const i = s.strokes.map((line) => line.author).lastIndexOf(artist.id);
        if (i < 0) return reject();
        s.strokes.splice(i, 1);
        return;
      }
    } else if (!s.enabled) reject();
    if (op === "mode") {
      host();
      if (
        !["checkin", "warmup", "scene", "chair", "sharing"].includes(
          String(a.value),
        )
      )
        reject();
      if (a.value !== s.mode) {
        s.volunteers = [];
        s.cast = [];
        s.lead = "";
      }
      s.mode = a.value as Mode;
      s.turn = "";
      s.double = s.doubleRequest = s.doubleTarget = "";
      s.doubleApproved = false;
      return;
    }
    if (op === "volunteer") {
      if (actor.isHost || s.mode !== "scene" || !allowed(actor.id, "role"))
        reject();
      s.volunteers = s.volunteers.includes(actor.id)
        ? s.volunteers.filter((v) => v !== actor.id)
        : [...s.volunteers, actor.id];
      return;
    }
    if (op === "lead") {
      host();
      const next = child(a.id);
      if (s.mode !== "scene" || !next.simulated || !allowed(next.id, "role"))
        reject();
      s.lead = next.id;
      s.volunteers = s.volunteers.filter((v) => v !== s.lead);
      s.cast = [];
      s.double = s.doubleRequest = s.doubleTarget = "";
      s.doubleApproved = false;
      return;
    }
    if (op === "cast") {
      host();
      if (s.mode !== "scene" || !s.lead) reject();
      const p = child(a.id);
      if (
        !p.simulated ||
        !allowed(p.id, "role") ||
        p.id === s.lead ||
        p.id === s.double ||
        p.id === s.doubleRequest
      )
        reject();
      if (s.doubleTarget === p.id) clearDouble(s);
      s.cast = s.cast.includes(p.id)
        ? s.cast.filter((x) => x !== p.id)
        : [...s.cast, p.id];
      return;
    }
    if (op === "turn") {
      if (
        !actor.isHost &&
        (s.mode !== "warmup" || s.turn !== actor.id || a.id === actor.id)
      )
        reject();
      if (!["checkin", "warmup", "sharing"].includes(s.mode) || !found(a.id))
        reject();
      s.turn = String(a.id);
      return;
    }
    if (op === "doubleRequest") {
      if (s.mode !== "scene" || !s.lead || s.double || s.doubleRequest)
        reject();
      host();
      const requester = child(a.requester);
      if (!requester.simulated || !allowed(requester.id, "double")) reject();
      const target = child(a.id);
      if (
        ![s.lead, ...s.cast].includes(target.id) ||
        requester.id === s.lead ||
        s.cast.includes(requester.id) ||
        target.id === requester.id
      )
        reject();
      s.doubleRequest = requester.id;
      s.doubleTarget = target.id;
      s.doubleApproved = false;
      return;
    }
    if (op === "doubleApprove") {
      host();
      if (
        !s.doubleRequest ||
        s.doubleApproved ||
        !allowed(s.doubleRequest, "double")
      )
        reject();
      s.doubleApproved = true;
      return;
    }
    if (op === "doubleAccept") {
      host();
      if (
        !s.doubleApproved ||
        !s.doubleRequest ||
        !allowed(s.doubleRequest, "double") ||
        !found(s.lead)?.simulated
      )
        reject();
      s.double = s.doubleRequest;
      s.doubleRequest = "";
      return;
    }
    if (op === "doubleStop") {
      if (
        !actor.isHost &&
        actor.id !== s.lead &&
        actor.id !== s.doubleRequest &&
        actor.id !== s.double
      )
        reject();
      s.double = s.doubleRequest = s.doubleTarget = "";
      s.doubleApproved = false;
      return;
    }
    if (op === "decorate" || op === "free") {
      host();
      if (typeof a.value !== "boolean") reject();
      if (op === "decorate") s.decorate = a.value === true;
      else {
        s.free = a.value === true;
        if (!s.free) s.positions = {};
      }
      return;
    }
    if (op === "move") {
      if (!s.free) reject();
      const p = actor.isHost ? found(a.id) : found(actor.id);
      if (!p || (!actor.isHost && a.id !== actor.id)) return reject();
      const xy = a.value;
      if (
        !Array.isArray(xy) ||
        xy.length !== 2 ||
        !xy.every(
          (x) =>
            typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 100,
        )
      )
        return reject();
      s.positions[p.id] = [xy[0], xy[1]];
      return;
    }
    if (op === "cloth") {
      if (!s.decorate) reject();
      const p = child(a.id);
      if (
        !allowed(p.id, "props") ||
        (actor.isHost ? !p.simulated : actor.id !== p.id)
      )
        reject();
      if (!["", ...palette].includes(String(a.value))) reject();
      s.cloth[p.id] = String(a.value);
      return;
    }
    if (op === "clear") {
      host();
      s.strokes = [];
      s.cloth = {};
      return;
    }
    if (op === "stroke") {
      const group = a.group ?? 'legacy', width = a.width ?? 3;
      if (a.tool !== undefined && (a.tool !== 'eraser' ||
          !s.strokes.some(mark => mark.author === artist!.id && mark.tool !== 'eraser')))
        return reject();
      if (typeof group !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(group) ||
          typeof width !== 'number' || !Number.isFinite(width) || width < 1 || width > 12)
        return reject();
      if (s.strokes.some(line => line.author === artist!.id && line.group === group &&
          (line.rotation || (line.scale ?? 1) !== 1))) return reject();
      if (s.strokes.length >= 60 || !palette.includes(String(a.color)))
        reject();
      const pts = a.points;
      if (
        !Array.isArray(pts) ||
        pts.length < 2 ||
        pts.length > 64 ||
        !pts.every(
          (p) =>
            Array.isArray(p) &&
            p.length === 2 &&
            p.every(
              (n) =>
                typeof n === "number" &&
                Number.isFinite(n) &&
                n >= 0 &&
                n <= 100,
            ),
        )
      )
        reject();
      s.strokes.push({
        id: randomUUID(),
        author: artist!.id,
        ...(a.tool === 'eraser' ? {tool: 'eraser' as const} : {}),
        group, width,
        color: String(a.color),
        points: (pts as [number, number][]).map(([x, y]) => [x, y]),
      });
      this.states.set(id, s);
      return;
    }
    reject();
  }
}
