import { useRef, useState, type PointerEvent } from "react";
import "./workshop.css";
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
  strokes: { author: string; color: string; points: [number, number][] }[];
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
type R = {
  roomId: string;
  selfId: string;
  isHost: boolean;
  people: P[];
  workshop?: WorkshopState;
  started: boolean;
  status: string;
};
type Actions = { op: string; [key: string]: unknown };
type Send = (action: Actions) => Promise<boolean>;
const line = (points: [number, number][]) =>
  points.map((p) => p.join(",")).join(" ");
function StrokeArt({ s }: { s: WorkshopState }) {
  return (
    <>
      {s.strokes.map((stroke, i) => stroke.points.every(([x,y]) =>
        x === stroke.points[0][0] && y === stroke.points[0][1]) ?
        <circle key={i} cx={stroke.points[0][0]} cy={stroke.points[0][1]} r="1" fill={stroke.color} /> : (
        <polyline
          key={i}
          points={line(stroke.points)}
          stroke={stroke.color}
          fill="none"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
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
        <StrokeArt s={s} />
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
export type Drawing = {
  color: string;
  commit: (points: [number, number][]) => void;
};
export function Paper({ drawing }: { drawing: Drawing }) {
  type XY = [number, number];
  const pen = useRef<{ id: number; points: XY[] } | null>(null);
  const [draft, setDraft] = useState<XY[]>([]);
  const xy = (e: PointerEvent<SVGSVGElement>): XY => {
    const rect = e.currentTarget.getBoundingClientRect();
    const n = (x: number) => Math.max(0, Math.min(100, Math.round(100*x)));
    return [n((e.clientX-rect.left)/rect.width), n((e.clientY-rect.top)/rect.height)];
  };
  function cancel() { pen.current = null; setDraft([]); }
  return <svg className="draw-paper" aria-label="ציור ישירות על הבמה"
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
      setDraft([...path.points]);
    }}
    onPointerUp={e => {
      const path = pen.current;
      if (!path || path.id !== e.pointerId) return;
      const pts = [...path.points, xy(e)];
      const sampled = pts.length <= 64 ? pts : Array.from({length:64},(_,i)=>pts[Math.round(i*(pts.length-1)/63)]);
      drawing.commit(sampled);
      cancel();
    }}
    onPointerCancel={cancel} onLostPointerCapture={cancel}>
    {draft.length > 0 && <polyline points={line(draft)} stroke={drawing.color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />}
  </svg>;
}
export function WorkshopPanel({ room: r, send }: { room: R; send: Send }) {
  const s = r.workshop,
    host = r.isHost,
    online = r.people.filter((p) => p.online),
    kids = online.filter((p) => !p.isHost),
    own = r.selfId;
  const [choice, setChoice] = useState(""),
    [who, setWho] = useState("");
  const id = kids.find((p) => p.id === choice)?.id || kids[0]?.id || "",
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
  if (!r.started || r.status !== "active") return null;
  if (!s?.enabled)
    return host ? (
      <section className="workshop-panel">
        <h2>כלים למפגש</h2>
        <p>
          סבב דופק, חימום, כפיל, כיסא ריק ויצירת תפאורה. אפשר לפתוח ולסגור את
          הכלים בכל שלב.
        </p>
        <button onClick={() => act("enable", { value: true })}>
          פתיחת כלי המפגש
        </button>
      </section>
    ) : null;
  const isLead = s.lead === own,
    leadSim = host && kids.some((p) => p.id === s.lead && p.simulated);
  const turnLabel = s.mode === "warmup" ? "הכדור אצל" : "רשות הדיבור אצל";
  const doubleCandidate = kids.find(
      (p) => p.simulated && p.id !== s.lead && !s.cast.includes(p.id),
    ),
    doubleTarget = s.cast.includes(id) ? id : s.lead;
  const moving = host ? target : own;
  const pos = s.positions[moving] || [50, 50];
  return (
    <section className="workshop-panel" aria-label="כלי המפגש">
      <div className="wk-head">
        <h2>{host ? "כלי המפגש" : names[s.mode]}</h2>
        {host && (
          <button onClick={() => act("enable", { value: false })}>
            סגירת הכלים
          </button>
        )}
      </div>
      {host && (
        <label>
          פעילות
          <select
            value={s.mode}
            onChange={(e) => act("mode", { value: e.target.value })}
          >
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
          {(host || s.turn === own) && (
            <div className="wk-row">
              {pick(target, setWho, online, "למי להעביר?")}
              <button onClick={() => act("turn", { id: target })}>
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
          {!host && !isLead && (
            <button onClick={() => act("volunteer")}>
              {s.volunteers?.includes(own)
                ? "ביטול ההתנדבות"
                : "אני רוצה להציע סיפור"}
            </button>
          )}
          {host && s.volunteers?.length > 0 && (
            <p>התנדבו: {s.volunteers.map(name).join(", ")}</p>
          )}
          {(host || isLead) &&
            kids.length > 0 &&
            pick(id, setChoice, kids, "משתתף בסצנה")}
          {host && id && (
            <button onClick={() => act("lead", { id })}>
              בחירת מספר הסיפור
            </button>
          )}
          {(host || isLead) && s.lead && id && id !== s.lead && (
            <button onClick={() => act("cast", { id })}>
              {s.cast.includes(id) ? "הסרה מהתפקיד המסייע" : "בחירת שחקן מסייע"}
            </button>
          )}
          {s.cast.length > 0 && (
            <p>שחקנים מסייעים: {s.cast.map(name).join(", ")}</p>
          )}
          {s.double ? (
            <div>
              <strong>
                כפיל פעיל: {name(s.double)} לצד {name(s.doubleTarget)}
              </strong>
              {(host || isLead || s.double === own) && (
                <button onClick={() => act("doubleStop")}>סיום הכפיל</button>
              )}
            </div>
          ) : s.doubleRequest ? (
            <div aria-live="polite">
              <p>
                {name(s.doubleRequest)} מבקש להצטרף ככפיל של{" "}
                {name(s.doubleTarget)}.
              </p>
              {host && !s.doubleApproved && (
                <button onClick={() => act("doubleApprove")}>
                  אישור המנחה לכפיל
                </button>
              )}
              {s.doubleApproved && (isLead || leadSim) && (
                <button onClick={() => act("doubleAccept")}>
                  הסכמה להצטרפות הכפיל
                </button>
              )}
              {(host || isLead || s.doubleRequest === own) && (
                <button onClick={() => act("doubleStop")}>
                  ביטול בקשת הכפיל
                </button>
              )}
            </div>
          ) : (
            s.lead &&
            (host ? doubleCandidate : !isLead && !s.cast.includes(own)) && (
              <button
                onClick={() =>
                  act("doubleRequest", {
                    id: doubleTarget,
                    requester: host ? doubleCandidate?.id : own,
                  })
                }
              >
                {host ? "הדגמת בקשת כפיל" : "בקשה להצטרף ככפיל"}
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
      {s.free && (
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
      {s.decorate && (
        <div className="wk-section">
          <h3>בדים ותפאורה</h3>
          {(host || isLead) &&
            kids.length > 0 &&
            pick(id, setChoice, kids, "בחירת דמות לבד")}
          {(host ? id : true) && (
            <label>
              בד לדמות
              <select
                value={s.cloth[host || isLead ? id : own] || ""}
                onChange={(e) =>
                  act("cloth", {
                    id: host || isLead ? id : own,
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
          {host && (
            <button onClick={() => act("clear")}>ניקוי התפאורה והבדים</button>
          )}
        </div>
      )}
    </section>
  );
}
