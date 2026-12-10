type Actor = { id: string; isHost: boolean; simulated: boolean };
type Member = Actor & { online: boolean; stage?: boolean };
type Mode = "checkin" | "warmup" | "scene" | "chair" | "sharing";
type Stroke = { author: string; color: string; points: [number, number][] };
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
const reject = (): never => {
  throw Error("הפעולה אינה זמינה במצב זה");
};
export class Workshops {
  private states = new Map<string, State>();
  view(id: string): State {
    return this.states.get(id) ?? empty();
  }
  close(id: string) {
    this.states.delete(id);
  }
  act(id: string, actor: Actor, people: Member[], a: Record<string, unknown>) {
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
    const artist = actor.isHost ? found(a.artist) : found(actor.id);
    if (op === "undoStroke" || op === "stroke") {
      if (!artist || artist.isHost || (actor.isHost && !artist.simulated)) return reject();
      const inScene = s.enabled && s.mode === "scene" &&
        (s.lead === artist.id || s.cast.includes(artist.id) || s.double === artist.id);
      if (!artist.stage && !inScene) reject();
      if (op === "undoStroke") {
        const i = s.strokes.map(line => line.author).lastIndexOf(artist.id);
        if (i < 0) return reject();
        s.strokes.splice(i, 1);
        return;
      }
    } else if (!s.enabled) reject();
    const lead = () => {
      if (!actor.isHost && s.lead !== actor.id) reject();
    };
    if (op === "mode") {
      host();
      if (
        !["checkin", "warmup", "scene", "chair", "sharing"].includes(
          String(a.value),
        )
      )
        reject();
      s.mode = a.value as Mode;
      s.turn = "";
      s.double = s.doubleRequest = s.doubleTarget = "";
      s.doubleApproved = false;
      return;
    }
    if (op === "volunteer") {
      if (actor.isHost || s.mode !== "scene") reject();
      s.volunteers = s.volunteers.includes(actor.id)
        ? s.volunteers.filter((v) => v !== actor.id)
        : [...s.volunteers, actor.id];
      return;
    }
    if (op === "lead") {
      host();
      const next = child(a.id).id;
      s.lead = next;
      s.volunteers = s.volunteers.filter((v) => v !== s.lead);
      s.cast = [];
      s.double = s.doubleRequest = s.doubleTarget = "";
      s.doubleApproved = false;
      return;
    }
    if (op === "cast") {
      lead();
      if (s.mode !== "scene" || !s.lead) reject();
      const p = child(a.id);
      if (p.id === s.lead) reject();
      s.cast = s.cast.includes(p.id)
        ? s.cast.filter((x) => x !== p.id)
        : [...s.cast, p.id];
      return;
    }
    if (op === "turn") {
      if (!actor.isHost && s.turn !== actor.id) reject();
      if (!["checkin", "warmup", "sharing"].includes(s.mode) || !found(a.id))
        reject();
      s.turn = String(a.id);
      return;
    }
    if (op === "doubleRequest") {
      if (s.mode !== "scene" || !s.lead || s.double || s.doubleRequest)
        reject();
      const requester = actor.isHost ? child(a.requester) : child(actor.id);
      if (actor.isHost && !requester.simulated) reject();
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
      if (!s.doubleRequest) reject();
      s.doubleApproved = true;
      return;
    }
    if (op === "doubleAccept") {
      if (!s.doubleApproved || !s.doubleRequest) reject();
      if (actor.id !== s.lead && !(actor.isHost && found(s.lead)?.simulated))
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
      if (!actor.isHost && actor.id !== p.id && actor.id !== s.lead) reject();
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
      if (
        s.strokes.length >= 60 ||
        !palette.includes(String(a.color))
      )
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
                Number.isInteger(n) &&
                n >= 0 &&
                n <= 100,
            ),
        )
      )
        reject();
      s.strokes.push({
        author: artist!.id,
        color: String(a.color),
        points: (pts as [number, number][]).map(([x, y]) => [x, y]),
      });
      this.states.set(id, s);
      return;
    }
    reject();
  }
}
