import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Base } from './RoomKit';
import { names } from './RoomKit';
import { choices, CostumePicker, useDirectArt } from './CreativePanel';
import { BodySize } from './BodySize';
import { poses } from './Activities';
import { can, direct, permissionKeys } from './director';
import { childActions } from './childActions';
import type { Slot } from './stageLayout';
import type { Person } from './room';

type Point = { x: number; y: number };
type Placement = { anchor: Point; slots: Slot[]; W: number; H: number };

// Dock the popover next to its target if possible. Score visible alternatives
// after measuring the panel so opening a tool never resizes the shared stage.
export function StagePopover({
  anchor,
  slots,
  W,
  H,
  close,
  title,
  children,
}: Placement & { close: () => void; title: string; children: ReactNode }) {
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = panel.current!;
    const relocate = () => {
      const w = node.offsetWidth,
        h = node.offsetHeight;
      const candidates = [
        [anchor.x + 86, anchor.y - h / 2],
        [anchor.x - w - 86, anchor.y - h / 2],
        [anchor.x - w / 2, anchor.y + 105],
        [anchor.x - w / 2, anchor.y - h - 105],
      ].map(([left, top]) => {
        const x = Math.max(6, Math.min(W - w - 6, left));
        const y = Math.max(6, Math.min(H - h - 6, top));
        // Keep the phase menu and the selected item clear. Prefer covering
        // empty stage or the bottom of a figure over a face or name.
        let overlap = Math.hypot(x + w/2 - anchor.x, y + h/2 - anchor.y) / 160;
        if (Math.abs(anchor.x - x - w / 2) < w / 2 + 65 && Math.abs(anchor.y - y - h / 2) < h / 2 + 65)
          overlap += 5;
        for (const s of slots) {
          const dx = Math.max(0, Math.abs(s.x - x - w / 2) - w / 2);
          const dy = Math.max(0, Math.abs(s.y - y - h / 2) - h / 2);
          if (dx > s.w / 2 || dy > s.h / 2) continue;
          const head = s.stage ? s.y - s.bodyHeight / 2 : s.y;
          const clearance = Math.max(dx, Math.abs(head - y - h / 2) - h / 2);
          overlap += 1 + 15 * Math.max(0, 1 - clearance / (s.face / 2 + 10));
        }
        return { x, y, overlap };
      });
      const best = candidates.sort((a, b) => a.overlap - b.overlap)[0];
      node.style.left = best.x + 'px';
      node.style.top = best.y + 'px';
    };
    const obs = new ResizeObserver(relocate);
    obs.observe(node);
    relocate();
    return () => obs.disconnect();
  }, [anchor, slots, W, H]);
  useEffect(() => {
    const previous = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    return () => {
      if (
        previous instanceof HTMLElement &&
        previous.isConnected &&
        document.activeElement === document.body
      )
        previous.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    function outside(e: PointerEvent) {
      const t = e.target;
      if (
        !(t instanceof Element) ||
        panel.current?.contains(t) ||
        t.closest('.studio-person,.passing-item,.physical-chair')
      )
        return;
      close();
    }
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc, true);
    };
  }, [close]);
  return (
    <section ref={panel} role="dialog" aria-label={title} tabIndex={-1} className="stage-direct">
      <header>
        <strong>{title}</strong>
        <button aria-label="סגירת פעולות מהירות" onClick={close}>
          ×
        </button>
      </header>
      {children}
    </section>
  );
}

const forms = { auto: 'לפי השם', star: 'כוכב', heart: 'לב', ball: 'כדור', cube: 'קובייה' };
type Tools = Base & { close: () => void };
export function ObjectPalette({ r, send }: Base) {
  const look = r.director.objectLook;
  const style = (args: Partial<typeof look>) => send(direct('objectLook', args));
  return (
    <>
      <div className="sd-options">
        {(Object.keys(forms) as (keyof typeof forms)[]).map((shape) => (
          <button key={shape} aria-pressed={look.shape === shape} onClick={() => style({ shape })}>
            {forms[shape]}
          </button>
        ))}
      </div>
      <label>
        צבע החפץ
        <input type="color" value={look.color} onChange={(e) => style({ color: e.target.value })} />
      </label>
      <div className="sd-options">
        {([0.75, 1, 1.25] as const).map((size, i) => (
          <button key={size} aria-pressed={look.size === size} onClick={() => style({ size })}>
            {['קטן', 'רגיל', 'גדול'][i]}
          </button>
        ))}
      </div>
    </>
  );
}

export function ChairTools({ r, send, close }: Tools) {
  const chair = r.director.chair;
  const [name, rename] = useState(chair.name);
  const set = async (attrs: Partial<typeof chair>) => {
    if (await send(direct('chair', attrs))) close();
  };
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void set({ name });
        }}
      >
        <input
          maxLength={48}
          aria-label="שם על הכיסא"
          value={name}
          placeholder="שם או תפקיד"
          onChange={(e) => rename(e.target.value)}
        />
        <button type="submit" disabled={name.trim() === chair.name}>
          עדכון
        </button>
      </form>
      <button onClick={() => set({ x: 50, y: 55 })}>למרכז הבמה</button>
      {r.isHost && (
        <>
          <button aria-pressed={!!chair.figure} onClick={() => set({ figure: !chair.figure })}>
            {chair.figure ? 'הסרת הדמות' : 'הוספת דמות מופשטת'}
          </button>
          <button onClick={() => set({ visible: false, name: '' })}>הסרה מהבמה</button>
        </>
      )}
    </>
  );
}

type PeopleTools = Tools & {
  selected: Person[];
  multi: boolean;
  toggleMulti: () => void;
  more?: (id: string) => void;
};
export function PersonTools({ r, send, selected, multi, toggleMulti, close, more }: PeopleTools) {
  const d = r.director;
  const openArt = useDirectArt();
  const [person] = selected;
  const ids = selected.map((p) => p.id);
  const { id, simulated } = person;
  const [role, setRole] = useState(person.role);
  const self = id === r.selfId;
  const hostSelf = r.isHost && self;
  const stage = hostSelf ? (d.stageHostIds ?? []).includes(id) : person.stage;
  const a = childActions(r);
  const cast = d.cast.some((q) => q.id === id);
  const act = async (action: string, args: Record<string, unknown>) => {
    if (await send(direct(action, args))) close();
  };
  if (!r.isHost && person.isHost) return (
    <>
      {cast && a.swap &&
        <button onClick={() => act('swap', { from: r.selfId, to: id })}>בקשת החלפת תפקידים</button>}
      {a.hostDoubles.some(host => host.id === id) &&
        <button onClick={() => act('double', { id, target: r.selfId })}>בקשה לכפיל מהמטפלת</button>}
      {cast && a.double &&
        <button onClick={() => act('double', { id: r.selfId, target: id })}>בקשה להצטרף ככפיל</button>}
    </>
  );
  const mayPose =
    (self && a.pose) ||
    (r.isHost &&
      (simulated || hostSelf) &&
      (stage ||
        (d.phase === 'warmup' &&
          (d.warmup === 'motion' ||
            (d.warmup === 'theatre' && [d.turn, d.improvPartner].includes(id))))));
  const canOffer =
    d.cast.length > 0 &&
    (!r.isHost || can(d, id, 'role')) &&
    (r.isHost || (a.directing && !self)) &&
    !d.swapBusy &&
    d.double?.id !== id &&
    !d.roleInvites.some((i) => i.id === id);
  return (
    <>
      {!multi && (
        <>
          {hostSelf && !d.stageOpen && (
            <button onClick={() => act('center', { id: d.centerId === id ? '' : id })}>
              {d.centerId === id ? 'חזרה למקום שלי' : 'מעבר למרכז המעגל'}
            </button>
          )}
          {r.isHost && d.stageOpen && !r.workshop?.enabled && (
            <>
              {hostSelf && d.double?.id === id &&
                <button onClick={() => act('stopDouble', { ref: d.double?.ref })}>
                  {d.double.accepted && d.double.approved ? 'סיום הכפיל' : 'ביטול בקשת הכפיל'}
                </button>}
              {d.double?.id !== id && (hostSelf || (!d.swapBusy && !d.roleInvites.some(i=>i.id===id) && (stage || can(d,id,'role')))) &&
                <button onClick={() => act('stageActor', {id, value: !stage})}>
                  {stage ? 'חזרה לקהל' : 'העלאה לבמה'}
                </button>}
              {cast && !person.isHost && d.lead !== id && can(d,id,'role') && !d.swapBusy &&
                <button onClick={() => act('stageLead',{id})}>בחירה כבעל הסיפור</button>}
            </>
          )}
          {openArt && choices(r, 'draw').some(actor => actor.id === id) && (
            <button onClick={() => { close(); openArt({ target: id }); }}>ציור על הדמות</button>
          )}
          <CostumePicker room={r} send={send} target={id} close={close} />
          {stage && (hostSelf || (self && a.size) || (r.exercise && r.isHost && can(d,id,'size'))) && (
            <BodySize person={person} send={send} />
          )}
          {mayPose && (
            <label>
              תנוחה
              <select
                aria-label={'תנוחה של ' + person.name}
                value={d.poses[id] || 'neutral'}
                onChange={(e) => act('pose', { id, value: e.target.value })}
              >
                {Object.entries(poses).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {a.canInviteDouble(id) && (
            <button onClick={() => act('double', { id, target: r.selfId })}>הזמנה ככפיל</button>
          )}
          {canOffer && !r.isHost && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void act(r.isHost ? 'offerRole' : 'inviteActor', { id, role: role.trim() });
              }}
            >
              <input
                value={role}
                maxLength={48}
                aria-label="תפקיד בסצנה"
                placeholder="שם התפקיד"
                onChange={(e) => setRole(e.target.value)}
              />
              <button type="submit" disabled={!role.trim() || role.trim() === person.role}>
                הצעה
              </button>
            </form>
          )}
          {!self && cast && a.swap && (
            <button onClick={() => act('swap', { from: r.selfId, to: id })}>הצעת חילוף</button>
          )}
          {!self && cast && a.double && (
            <button onClick={() => act('double', { id: r.selfId, target: id })}>הצטרפות ככפיל</button>
          )}
          {r.isHost && !self && !simulated && (
            <button onClick={() => act('requestAV', { id, device: 'mic', on: false })}>השתקה</button>
          )}
          {r.isHost && d.hands.includes(id) && (
            <button onClick={() => act('hand', { id, value: false })}>הורדת יד</button>
          )}
          {r.isHost && !self && more && (
            <button
              onClick={() => {
                more(id);
                close();
              }}
            >
              כל הפעולות
            </button>
          )}
        </>
      )}
      {r.isHost && !self && (
        <details open={multi || undefined}>
          <summary>הרשאות לבחירה</summary>
          <button aria-pressed={multi} onClick={toggleMulti}>
            {multi ? 'חזרה לבחירה אישית' : 'בחירת כמה משתתפים'}
          </button>
          {multi && <small>לחיצה על דמות מוסיפה או מסירה אותה מהבחירה.</small>}
        <button
          onClick={async () => {
            if (
              await send({ op: 'session', action: 'speech', mode: 'selected', ids, activityOnly: true })
            )
              close();
          }}
        >
          דיבור רק לבחירה ולצוות
        </button>
          <div className="sd-permissions">
            {permissionKeys.map((key) => {
              const n = ids.filter((who) => can(d, who, key)).length;
              return (
                <label key={key}>
                  {names[key]}
                  <input
                    type="checkbox"
                    checked={n === ids.length}
                    ref={(el) => {
                      if (el) el.indeterminate = n !== 0 && n !== ids.length;
                    }}
                    onChange={(e) => act('permissionGroup', { ids, key, value: e.target.checked })}
                  />
                </label>
              );
            })}
          </div>
        </details>
      )}
    </>
  );
}
