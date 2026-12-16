import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import type { PenTool } from './InkTools';
import { nextBallRecipient } from "./ballPass";
import "./workshop.css";
import { can } from "./director";
import { drawingKey, inkMatrices, type Mark } from "./inkGeometry";
import type { Snapshot } from "./room";
export type WorkshopState = {
  enabled: boolean;
  mode: "checkin" | "warmup" | "scene" | "chair" | "sharing";
  turn: string;
  lead: string;
  volunteers: string[];
  cast: string[];
  doubleRequest: string;
  double: string;
  doubleTarget: string;
  doubleApproved: boolean;
  decorate: boolean;
  cloth: Record<string, string>;
  strokes: (Mark & { id: string; author: string; color: string; width?: number })[];
  free: boolean;
  positions: Record<string, [number, number]>;
};
export const palette = [
  ["#365e66", "כחול"],
  ["#b96b54", "חמרה"],
  ["#d5aa57", "חרדל"],
  ["#82996a", "ירוק"],
  ["#7378a4", "סגול"],
] as const;
const names = {
  checkin: "סבב דופק",
  warmup: "מסירת כדור",
  scene: "עבודה על סצנה",
  chair: "כיסא ריק",
  sharing: "מעגל שיתוף",
};
type P = {
  id: string;
  name: string;
  isHost: boolean;
  simulated: boolean;
  online: boolean;
};
type R = Pick<
  Snapshot,
  "selfId" | "isHost" | "people" | "workshop" | "started" | "status" | "director" | "seeded"
>;
type Actions = { op: string; [key: string]: unknown };
type Send = (action: Actions) => Promise<boolean>;
const line = (points: [number, number][]) =>
  points.map((p) => p.join(",")).join(" ");
function StrokeArt({ strokes }: { strokes: WorkshopState['strokes'] }) {
  const prefix = useId()
  const transforms = inkMatrices(strokes, 900, 490, true)
  const transform = (stroke: Mark) => {
    const matrix = transforms.get(drawingKey(stroke))
    return matrix ? 'matrix(' + matrix.join(' ') + ')' : undefined
  }
  // Each line sees only subsequent eraser gestures by the same author.
  // Applying the mask around the transformed line keeps it in stage coordinates.
  const erasers = strokes.flatMap((mark, i) => mark.tool === 'eraser' ? [{ mark, i }] : [])
  return (
    <>
      {erasers.length > 0 && <defs>
        {erasers.map(({mark, i}) => (
          <mask key={mark.id} id={prefix + i} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
            <rect width="100" height="100" fill="white" />
            {erasers.filter(e => e.i >= i && e.mark.author === mark.author).map(({mark: cut}) => (
              <path key={cut.id} transform={transform(cut)} d={'M' + cut.points.join(' L') + ' l0.001,0.001'}
                fill="none" stroke="black" strokeLinecap="round" strokeLinejoin="round"
                strokeWidth={cut.width} vectorEffect="non-scaling-stroke" />
            ))}
          </mask>
        ))}
      </defs>}
      {strokes.map((stroke, i) => {
        if (stroke.tool === 'eraser') return null
        const cut = erasers.find(e => e.i > i && e.mark.author === stroke.author)
        return <g key={stroke.id} mask={cut ? 'url(#' + prefix + cut.i + ')' : undefined}>
          <polyline
            transform={transform(stroke)}
            points={line(stroke.points)}
            stroke={stroke.color}
            fill="none"
            vectorEffect="non-scaling-stroke"
            strokeWidth={stroke.width ?? 3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      })}
    </>
  );
}
export function WorkshopScene({
  workshop: s,
}: {
  workshop?: WorkshopState | null;
}) {
  if (!s || (!s.enabled && !s.strokes.length)) return null;
  return (
    <div className="workshop-scenery" aria-label={names[s.mode]}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <StrokeArt strokes={s.strokes} />
      </svg>
      {s.enabled && s.mode === "chair" && (
        <div className="empty-chair">
          <svg viewBox="0 0 96 120" aria-hidden="true">
            <g
              fill="none"
              stroke="currentColor"
              strokeWidth="3.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m25 68 -4 -43 q-1 -5 5 -6 l32 -1 q6 0 6 6l2 41 -38 4 14 11 36 -6 -12 -10m-38 4 -4 35m18 -24 -1 31m37 -37 -3 30m-10 -37 1 25" />
              <path d="M28 30l28 -1m-24 9 24 -1" opacity=".4" />
            </g>
          </svg>
          <span>הכיסא הריק</span>
        </div>
      )}
    </div>
  );
}
type XY = [number, number];
export type Drawing = {
  color: string;
  width: number;
  tool: PenTool;
  artist: string;
  strokes: WorkshopState['strokes'];
  commit: (points: XY[]) => void;
};
function outline(tool: PenTool, points: XY[]): XY[] {
  const a = points[0], b = points[points.length - 1];
  if (tool === 'line') return [a, b];
  if (tool === 'rect') return [a, [a[0], b[1]], b, [b[0], a[1]], a];
  if (tool === 'oval') {
    const rx = (b[0] - a[0]) / 2, ry = (b[1] - a[1]) / 2;
    return Array.from({ length: 49 }, (_, i) => {
      const angle = i * Math.PI / 24;
      return [a[0] + rx * (1 + Math.cos(angle)), a[1] + ry * (1 + Math.sin(angle))];
    });
  }
  return points;
}
export function Paper({ drawing }: { drawing: Drawing }) {
  const pen = useRef<{ id: number; points: XY[] } | null>(null);
  const [draft, setDraft] = useState<XY[]>([]);
  const xy = (e: PointerEvent<SVGSVGElement>): XY => {
    const rect = e.currentTarget.getBoundingClientRect();
    const n = (x: number) => Math.max(0, Math.min(100, Math.round(10000*x) / 100));
    return [n((e.clientX-rect.left)/rect.width), n((e.clientY-rect.top)/rect.height)];
  };
  function cancel() { pen.current = null; setDraft([]); }
  const erasing = drawing.tool === 'eraser' && draft.length > 0;
  return <svg className="draw-paper" aria-label="ציור ישירות על הבמה" data-erasing={erasing || undefined}
    viewBox="0 0 100 100" preserveAspectRatio="none"
    onPointerDown={e => {
      if (!e.isPrimary || e.button !== 0 || pen.current) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const point = xy(e);
      pen.current = {id:e.pointerId, points:[point]};
      setDraft([point,point]);
    }}
    onPointerMove={e => {
      const path = pen.current;
      if (!path || path.id !== e.pointerId) return;
      const point = xy(e), prev = path.points[path.points.length-1];
      if (prev[0] === point[0] && prev[1] === point[1]) return;
      if (path.points.length >= 512) path.points = path.points.filter((_,i)=>i%2===0);
      path.points.push(point);
      setDraft(outline(drawing.tool, [...path.points]));
    }}
    onPointerUp={e => {
      const path = pen.current;
      if (!path || path.id !== e.pointerId) return;
      const pts = outline(drawing.tool, [...path.points, xy(e)]);
      const sampled = pts.length <= 64 ? pts : Array.from({length:64},(_,i)=>pts[Math.round(i*(pts.length-1)/63)]);
      drawing.commit(sampled);
      cancel();
    }}
    onPointerCancel={cancel} onLostPointerCapture={cancel}>
    {erasing ? <StrokeArt strokes={[...drawing.strokes, {
      id:'preview', author:drawing.artist, tool:'eraser', points:draft, width:drawing.width, color:drawing.color,
    }]} /> : draft.length > 0 && <polyline points={line(draft)} stroke={drawing.color} vectorEffect="non-scaling-stroke" strokeWidth={drawing.width} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
  </svg>;
}
export function WorkshopPanel({ room: r, send }: { room: R; send: Send }) {
  const s = r.workshop,
    d = r.director,
    host = r.isHost,
    online = r.people.filter((p) => p.online),
    simulated = online.filter((p) => !p.isHost && p.simulated && host && r.seeded),
    kids = simulated.filter((p) => can(d, p.id, "role")),
    dressable = simulated.filter((p) => can(d, p.id, "props")),
    own = r.selfId;
  const [choice, setChoice] = useState(""),
    [costume, setCostume] = useState(""),
    [who, setWho] = useState("");
  const [ballPick, setBallPick] = useState("");
  useEffect(() => setBallPick(""), [s?.turn, s?.mode, s?.enabled]);
  const id = kids.find((p) => p.id === choice)?.id || kids[0]?.id || "",
    dressId = host ? dressable.find((p) => p.id === costume)?.id || dressable[0]?.id || "" : own,
    target = online.find((p) => p.id === who)?.id || online[0]?.id || "";
  const name = (i: string) => r.people.find((p) => p.id === i)?.name || "";
  const act = (action: string, extra: Record<string, unknown> = {}) =>
    void send({ op: "workshop", action, ...extra });
  const pick = (
    selected: string,
    change: (v: string) => void,
    pp: P[],
    label: string,
  ) => (
    <label>
      {label}
      <select value={selected} onChange={(e) => change(e.target.value)}>
        {pp.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
  if (!r.started || r.status !== "active" || d.cast.length) return null;
  const acting = host || can(d, own, "role");
  const canDress = host ? !!dressId : can(d, own, "props");
  const canMove =
    host || (can(d, own, "move") && d.movement !== "locked" && !d.warmupPaused);
  const canPass = host || (can(d, own, "warmup") && !d.warmupPaused);
  if (!s?.enabled)
    return host ? (
      <section className="workshop-panel">
        <h2>כלים למפגש</h2>
        <p>
          כאן אפשר לפתוח סבב, חימום או התנדבות לסיפור. להצעת תפקידים ולקבלת הסכמה בחרי
          במשחקי תפקידים.
        </p>
        <button onClick={() => act("enable", { value: true })}>פתיחת כלי המפגש</button>
      </section>
    ) : null;
  const ball = s.mode === "warmup";
  const receivers = ball ? online.filter(p => p.id !== s.turn && (p.isHost || can(d, p.id, "warmup"))) : online;
  const passTo = ball
    ? receivers.find(p => p.id === ballPick)?.id || nextBallRecipient(online, s.turn, id => can(d, id, "warmup")) || receivers[0]?.id
    : target;
  const leadSim = host && kids.some((p) => p.id === s.lead);
  const volunteered = s.volunteers?.includes(own);
  const turnLabel = s.mode === "warmup" ? "הכדור אצל" : "רשות הדיבור אצל";
  const doubleCandidate = simulated.find(
      (p) => can(d, p.id, "double") && p.id !== s.lead && !s.cast.includes(p.id),
    ),
    doubleTarget = s.cast.includes(id) ? id : s.lead;
  const moving = host ? target : own;
  const pos = s.positions[moving] || [50, 50];
  return (
    <section className="workshop-panel" aria-label="כלי המפגש">
      <div className="wk-head">
        <h2>{host ? "כלי המפגש" : names[s.mode]}</h2>
        {host && (
          <button onClick={() => act("enable", { value: false })}>סגירת הכלים</button>
        )}
      </div>
      {host && (
        <label>
          פעילות
          <select value={s.mode} onChange={(e) => act("mode", { value: e.target.value })}>
            {Object.entries(names).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
        </label>
      )}
      {["checkin", "warmup", "sharing"].includes(s.mode) && (
        <div className="wk-section">
          <p>
            {s.mode === "checkin"
              ? "כל אחד יכול לספר איך הגיע היום."
              : s.mode === "warmup"
                ? "מעבירים כדור דמיוני לחבר אחר במעגל."
                : "אפשר לשתף איך היה לצפות או להשתתף בסצנה."}
          </p>
          {s.turn && (
            <strong aria-live="polite">
              {turnLabel} {name(s.turn)}
            </strong>
          )}
          {(host || (s.mode === "warmup" && canPass && s.turn === own)) && (
            <div className="wk-row">
              {pick(passTo, ball ? setBallPick : setWho, receivers, "למי להעביר?")}
              <button disabled={!passTo} onClick={() => act("turn", { id: passTo })}>
                {s.mode === "warmup" ? "מסירת הכדור" : "העברת תור"}
              </button>
            </div>
          )}
        </div>
      )}
      {s.mode === "scene" && (
        <div className="wk-section">
          <strong>
            {s.lead ? "הסיפור של " + name(s.lead) : "מי רוצה לעבוד על סיפור?"}
          </strong>
          {!host && (acting || volunteered) && (
            <button aria-pressed={volunteered} onClick={() => act("volunteer")}>
              {volunteered ? "ביטול ההתנדבות" : "אני רוצה להציע סיפור"}
            </button>
          )}
          {host && s.volunteers?.length > 0 && (
            <p aria-live="polite">התנדבו: {s.volunteers.map(name).join(", ")}</p>
          )}
          {host && (
            <p>
              לחלוקת תפקידים למשתתפים, עברי למשחקי תפקידים. שם אפשר לתת לבעל הסיפור להציע
              שחקנים לסצנה.
            </p>
          )}
          {host && kids.length > 0 && (
            <>
              <strong>תרגול עם דמויות הדגמה בלבד</strong>
              {pick(id, setChoice, kids, "משתתף בסצנה")}
            </>
          )}
          {host && id && (
            <button onClick={() => act("lead", { id })}>בחירת מספר הסיפור</button>
          )}
          {host && leadSim && id && ![s.lead, s.double, s.doubleRequest].includes(id) && (
            <button onClick={() => act("cast", { id })}>
              {s.cast.includes(id) ? "הסרה מהתפקיד המסייע" : "בחירת שחקן מסייע"}
            </button>
          )}
          {s.cast.length > 0 && <p>שחקנים מסייעים: {s.cast.map(name).join(", ")}</p>}
          {s.double ? (
            <div>
              <strong>
                כפיל פעיל: {name(s.double)} לצד {name(s.doubleTarget)}
              </strong>
              {host && leadSim && (
                <button onClick={() => act("doubleStop")}>סיום הכפיל</button>
              )}
            </div>
          ) : s.doubleRequest ? (
            <div aria-live="polite">
              <p>
                {name(s.doubleRequest)} מבקש להצטרף ככפיל של {name(s.doubleTarget)}.
              </p>
              {host && leadSim && !s.doubleApproved && (
                <button onClick={() => act("doubleApprove")}>אישור המנחה לכפיל</button>
              )}
              {s.doubleApproved && leadSim && (
                <button onClick={() => act("doubleAccept")}>הסכמה להצטרפות הכפיל</button>
              )}
              {host && leadSim && (
                <button onClick={() => act("doubleStop")}>ביטול בקשת הכפיל</button>
              )}
            </div>
          ) : (
            leadSim &&
            doubleCandidate && (
              <button
                onClick={() =>
                  act("doubleRequest", {
                    id: doubleTarget,
                    requester: doubleCandidate.id,
                  })
                }
              >
                הדגמת בקשת כפיל
              </button>
            )
          )}
        </div>
      )}
      {s.mode === "chair" && (
        <p>הכיסא מונח במרכז. אפשר לפנות לדמות שמדמיינים שיושבת עליו.</p>
      )}
      {host && (
        <div className="wk-section">
          <label className="wk-check">
            <input
              type="checkbox"
              checked={s.decorate}
              onChange={(e) => act("decorate", { value: e.target.checked })}
            />
            פתיחת כלי תפאורה ובדים
          </label>
          <label className="wk-check">
            <input
              type="checkbox"
              checked={s.free}
              onChange={(e) => act("free", { value: e.target.checked })}
            />
            תנועה חופשית במרחב
          </label>
        </div>
      )}
      {s.free && canMove && (
        <div className="wk-section">
          {host && pick(target, setWho, online, "הדמות שתזוז")}
          <span>הזזה על הבמה</span>
          <div className="wk-row">
            {[
              ["ימינה", 8, 0],
              ["שמאלה", -8, 0],
              ["קדימה", 0, 8],
              ["אחורה", 0, -8],
            ].map(([n, x, y]) => (
              <button
                key={n}
                onClick={() =>
                  act("move", {
                    id: moving,
                    value: [
                      Math.min(100, Math.max(0, pos[0] + Number(x))),
                      Math.min(100, Math.max(0, pos[1] + Number(y))),
                    ],
                  })
                }
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      )}
      {s.decorate && (host || canDress) && (
        <div className="wk-section">
          <h3>בדים ותפאורה</h3>
          {host && canDress && pick(dressId, setCostume, dressable, "בחירת דמות לבד")}
          {canDress && (
            <label>
              בד לדמות
              <select
                value={s.cloth[dressId] || ""}
                onChange={(e) =>
                  act("cloth", {
                    id: dressId,
                    value: e.target.value,
                  })
                }
              >
                <option value="">ללא בד</option>
                {palette.map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
          {host && <button onClick={() => act("clear")}>ניקוי התפאורה והבדים</button>}
        </div>
      )}
    </section>
  );
}
