import {
  useEffect,
  useLayoutEffect,
  createContext,
  useContext,
  useState,
  useRef,
  type PointerEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { PropArt, ChairArt, catalog, Ink, type Kind } from './CreativeArt';
import { useBackdrop, type Scene, type Snapshot, type useRoom } from './room';
import { can, direct, directs, type DrawStroke, type Prop } from './director';
import type { Point } from './stageLayout';
import { InkTools, PenButtons } from './InkTools';
import './creative.css';
import { usePropDrop } from './CreativeProps';
import { CreativeOffer } from './CreativeOffer';
type Send = ReturnType<typeof useRoom>['command'];
type Panel = { room: Snapshot; send: Send };
type Section = 'props' | 'drawing' | 'background' | 'chair';
const colors = ['#743eb2', '#c33f76', '#ea7748', '#edb43b', '#428669', '#2974b4', '#352a4b'];
export const scenes = { studio: 'חדר ניטרלי', garden: 'פארק', classroom: 'כיתה', home: 'בית' };
const labels = {
  props: 'אביזרים ותחפושות',
  drawing: 'ציור חופשי',
  chair: 'הכיסא הריק',
  background: 'רקעים ותפאורה',
};
const display = (p: Prop) => catalog[p.kind as Kind] || 'אביזר';
const hasPart = (room: Snapshot, id: string) => room.director.cast.length
  ? room.director.cast.some(actor => actor.id === id)
  : room.people.some(actor => actor.id === id && actor.stage);
export function choices(room: Snapshot, key: 'props' | 'draw' = 'props') {
  const { director: d, isHost, selfId } = room;
  return room.people.filter(p => {
    if (!p.online) return false;
    if (p.isHost) return isHost && selfId === p.id && (d.stageHostIds ?? []).includes(p.id);
    if (!isHost && selfId !== p.id && !directs(d, selfId, p.id, key)) return false;
    return hasPart(room, p.id) ||
      (d.double?.id === p.id && d.double.approved && d.double.accepted && d.double.body);
  });
}
export function editableProp(room: Snapshot, item: Prop) {
  const { director: d, isHost, selfId } = room;
  if (isHost) return !item.target || item.target === selfId || !(d.stageHostIds ?? []).includes(item.target);
  return !d.creationPaused && !item.locked && can(d, selfId, 'props') &&
    (item.target === selfId ||
      (item.owner === selfId && (!item.target || directs(d, selfId, item.target, 'props'))));
}
export function ArtShortcuts({ room, includePartners = false }: { room: Snapshot; includePartners?: boolean }) {
  const open = useDirectArt();
  if (!open) return null;
  const actors = choices(room, 'draw');
  const body = actors.some(actor => actor.id === room.selfId);
  return (
    <>
      <button onClick={() => open({ target: '' })}>ציור על הרקע</button>
      {body && <button onClick={() => open({ target: room.selfId })}>ציור על הגוף</button>}
      {includePartners && actors.filter(actor => actor.id !== room.selfId).map(actor => (
        <button key={actor.id} onClick={() => open({ target: actor.id })}>
          ציור על הדמות של <bdi>{actor.name}</bdi>
        </button>
      ))}
    </>
  );
}
function Palette({ color, onColor }: { color: string; onColor: (value: string) => void }) {
  return (
    <div className="creation-swatches" role="group" aria-label="בחירת צבע">
      {colors.map((v, i) => (
        <button
          key={v}
          className="creation-color"
          aria-label={['סגול כהה', 'ורוד', 'כתום', 'צהוב', 'ירוק יער', 'כחול כהה', 'סגול שחור'][i]}
          aria-pressed={v === color}
          style={{ background: v }}
          onClick={() => onColor(v)}
        />
      ))}
      <input
        type="color"
        aria-label="צבע מותאם אישית"
        value={color}
        onChange={(e) => onColor(e.target.value)}
      />
    </div>
  );
}
function Target({
  id,
  change,
  room,
  label,
  scene = true,
  purpose = 'props',
  fixed = false,
}: {
  id: string;
  change: (v: string) => void;
  room: Snapshot;
  label: string;
  scene?: boolean;
  purpose?: 'props' | 'draw';
  fixed?: boolean;
}) {
  return (
    <label>
      {label}
      <select aria-label={label} disabled={fixed} value={id} onChange={(e) => change(e.target.value)}>
        {scene && <option value="">על הבמה</option>}
        {choices(room, purpose).map((q) => (
          <option key={q.id} value={q.id}>
            {q.name}
            {q.id === room.selfId && ' (אני)'}
            {q.role ? ' · ' + q.role : ''}
          </option>
        ))}
      </select>
    </label>
  );
}
// Start in a gap between actors so the therapist can grab a new item immediately.
function spaceOnStage(room: Snapshot, chair = false) {
  const actors = choices(room).length;
  if (chair) return { x: 50, y: 55 };
  const occupied = room.director.props.filter((p) => !p.target).length;
  const lanes = actors % 2 ? [30, 70, 10, 90] : [50, 18, 82, 36, 64];
  if (room.director.chair.visible)
    lanes.sort(
      (a, b) =>
        Number(Math.abs(a - room.director.chair.x) < 17) -
        Number(Math.abs(b - room.director.chair.x) < 17),
    );
  return {
    x: lanes[occupied % lanes.length],
    y: [54, 28, 79][Math.floor(occupied / lanes.length) % 3],
  };
}
export function updateXY(kind: Kind, target: string, room: Snapshot): { x: number; y: number } {
  if (!target) return spaceOnStage(room);
  if (['crown', 'hat'].includes(kind)) return { x: 50, y: 5 };
  if (kind === 'scarf') return { x: 50, y: 0 };
  if (['wand', 'balloon', 'star', 'flower', 'bag', 'book', 'umbrella'].includes(kind))
    return { x: 83, y: 40 };
  return { x: 50, y: 48 };
}

export function CostumePicker({ room, send, target, close }: Panel & { target: string; close?: () => void }) {
  const d = room.director;
  if (!target || !d.stageOpen || d.activityPaused ||
      (!room.isHost && (d.creationPaused || !can(d, room.selfId, 'props'))) ||
      !choices(room).some(actor => actor.id === target)) return null;
  async function attach(kind: Kind) {
    if (await send(direct('prop', { kind, target, ...updateXY(kind, target, room), color: '#854aba' })))
      close?.();
  }
  const kinds = Object.keys(catalog) as Kind[];
  if (!close) return (
    <select aria-label="אביזר על הדמות" value="" onChange={e => void attach(e.target.value as Kind)}>
      <option value="" disabled>אביזר על הדמות</option>
      {kinds.map(k => <option key={k} value={k}>{catalog[k]}</option>)}
    </select>
  );
  return (
    <details>
      <summary>אביזרים על הדמות</summary>
      <div className="costume-grid">
        {kinds.map(k => (
          <button key={k} onClick={() => void attach(k)}>
            <PropArt kind={k} color="#854aba" />{catalog[k]}
          </button>
        ))}
      </div>
    </details>
  );
}
function Nudge({
  item,
  send,
}: {
  item: { x: number; y: number; id?: string; rev?: number };
  send: Send;
}) {
  const name = item.id ? 'הזזת האביזר' : 'הזזת הכיסא';
  const limit = (v: number) => Math.max(0, Math.min(100, v));
  return (
    <div className="creation-move" role="group" aria-label={name}>
      {(
        [
          ['שמאלה', '←', -8, 0],
          ['למעלה', '↑', 0, -8],
          ['למטה', '↓', 0, 8],
          ['ימינה', '→', 8, 0],
        ] as const
      ).map(([direction, arrow, dx, dy]) => {
        const x = limit(item.x + dx),
          y = limit(item.y + dy);
        return (
          <button
            key={direction}
            aria-label={name + ' ' + direction}
            title={name + ' ' + direction}
            disabled={x === item.x && y === item.y}
            onClick={() =>
              void send(
                item.id
                  ? direct('editProp', { id: item.id, rev: item.rev, x, y })
                  : direct('chair', { x, y }),
              )
            }
          >
            {arrow}
          </button>
        );
      })}
    </div>
  );
}
function PropEditor({ room, send }: { room: Snapshot; send: Send }) {
  const d = room.director;
  const [kind, setKind] = useState<Kind>('cloth'),
    [color, setColor] = useState('#743eb2'),
    [to, setTo] = useState(''),
    [current, setCurrent] = useState('');
  const target = choices(room).some((p) => p.id === to) ? to : '';
  const editable = d.props.filter(item => editableProp(room, item));
  const [roleItem, setRoleItem] = useState(true);
  const [clearing, setClearing] = useState('');
  const versions = d.props.map((item) => [item.id, item.rev]);
  const snapshot = JSON.stringify(versions);
  const clearProps = () => {
    setClearing('');
    void send(direct('clearProps', { base: versions }));
  };
  const selected = editable.find((q) => q.id === current);
  const peerItem = !!selected?.target && !room.isHost && selected.target !== room.selfId;
  const targetExpired = (!!to && !target) || (!!current && !selected);
  const [size, setSize] = useState(1),
    [angle, setAngle] = useState(0),
    [label, setLabel] = useState('');
  // Reload editable fields before painting an updated object. In particular, a
  // save after a role swap must not reattach the prop to its previous target.
  useLayoutEffect(() => {
    setSize(selected?.scale ?? 1);
    setAngle(selected?.rotation ?? 0);
    setLabel(selected?.label ?? '');
    setRoleItem(selected?.scope !== 'personal');
    if (selected) {
      setKind(selected.kind as Kind);
      setColor(selected.color);
      setTo(selected.target);
    }
  }, [
    selected?.id,
    selected?.scale,
    selected?.rotation,
    selected?.label,
    selected?.scope,
    selected?.kind,
    selected?.color,
    selected?.target,
  ]);
  const drop = usePropDrop(
    room,
    choices(room).map((p) => p.id),
    (item, spot) => {
      const { target, x, y } = spot;
      const scope = roleItem && hasPart(room, target) ? 'role' : 'personal';
      void send(
        direct('prop', { kind: item, target, x, y, scale: size, rotation: angle, color, label, scope }),
      );
      setCurrent('');
    },
    color, size,
  );
  function choose(prop: Prop) {
    drop.cancel();
    setCurrent(prop.id);
  }
  const submit = async () => {
    drop.cancel();
    const payload = {
      scope: roleItem && hasPart(room, target) ? 'role' : 'personal',
      kind,
      color,
      target,
      scale: size,
      rotation: angle,
      label,
      ...(selected && selected.target === target ? {} : updateXY(kind, target, room)),
    };
    const done = await send(
      selected
        ? direct('editProp', { id: selected.id, rev: selected.rev, ...payload })
        : direct('prop', payload),
    );
    if (done) {
      setCurrent('');
      setLabel('');
      setSize(1);
      setAngle(0);
    }
  };
  return (
    <>
      {drop.preview}
      <div className="creation-catalog" role="group" aria-label="ארגז האביזרים">
        {(['cloth', 'crown', 'hat', 'wand', 'balloon', 'ball', 'star', 'scarf', 'flower'] as const).map(
          (k) => (
            <button
              key={k}
              aria-pressed={k === kind}
              {...(selected ? { onClick: () => setKind(k) } : drop.bind(k, setKind))}
            >
              <PropArt
                kind={k}
                color={
                  k === kind
                    ? color
                    : (
                        {
                          crown: '#f9b831',
                          hat: '#8358ba',
                          wand: '#3955c3',
                          balloon: '#e86087',
                          cloth: '#418b90',
                          ball: '#dc6c44',
                          star: '#ffbf52',
                          scarf: '#3f9da9',
                          flower: '#e56488',
                        } as Record<string, string>
                      )[k]
                }
              />
              {catalog[k]}
            </button>
          ),
        )}
      </div>
      <details>
        <summary>עוד אביזרים</summary>
        <div className="creation-catalog">
          {(['bag', 'book', 'umbrella', 'heart', 'cube', 'seat'] as const).map((k, i) => (
            <button
              key={k}
              aria-pressed={k === kind}
              {...(selected ? { onClick: () => setKind(k) } : drop.bind(k, setKind))}
            >
              <PropArt kind={k} color={kind === k ? color : colors[i]} />
              {catalog[k]}
            </button>
          ))}
        </div>
      </details>
      <Palette color={color} onColor={setColor} />
      <small role="status">
        {drop.placing
          ? 'לחצו על הבמה או על גוף הדמות להצבה. Escape לביטול.'
          : 'גררו לבמה או לדמות, או בחרו יעד מהרשימה.'}
      </small>
      <Target label="יעד האביזר" room={room} id={target} change={setTo} fixed={peerItem} />
      {hasPart(room, target) && (
        <label className="creation-access">
          <input type="checkbox" checked={roleItem} onChange={(e) => setRoleItem(e.target.checked)} />
          להעביר את האביזר יחד עם התפקיד
        </label>
      )}
      {targetExpired && (
        <>
          <small role="status">הבחירה כבר אינה זמינה. בחרו יעד חדש.</small>
          <button
            onClick={() => {
              setCurrent('');
              setTo('');
            }}
          >
            חזרה לבחירת אביזר
          </button>
        </>
      )}
      <details open={!!selected || undefined}>
        <summary>גודל, סיבוב ותווית</summary>
        {selected && <Nudge item={selected} send={send} />}
        <label>
          גודל · {Math.round(size * 100)}%
          <input
            aria-label="גודל האביזר"
            type="range"
            min=".5"
            max="2"
            step=".1"
            value={size}
            onChange={(e) => setSize(+e.target.value)}
          />
        </label>
        <label>
          סיבוב · {angle}°
          <input
            aria-label="זווית האביזר"
            type="range"
            min="-180"
            max="180"
            step="5"
            value={angle}
            onChange={(e) => setAngle(+e.target.value)}
          />
        </label>
        <label>
          תווית לאביזר
          <input maxLength={36} value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
      </details>
      <button className="creation-apply" disabled={targetExpired} onClick={submit}>
        {selected ? 'שמירת האביזר' : target ? 'הצמדה לגוף' : 'הוספה למרחב'}
      </button>
      {selected && (
        <button
          onClick={() => {
            setCurrent('');
            setTo('');
            setLabel('');
          }}
        >
          ביטול העריכה
        </button>
      )}
      {!!editable.length && (
        <>
          <p>לחצו על אביזר בבמה לעריכה מהירה, או בחרו אותו ברשימה.</p>
          {editable.map((prop) => (
            <div className="creation-row" key={prop.id}>
              <button
                aria-pressed={prop.id === current}
                aria-label={'עריכת ' + display(prop)}
                onClick={() => choose(prop)}
              >
                <PropArt color={prop.color} kind={prop.kind} />
                {prop.label || display(prop)} ·{' '}
                {room.people.find((p) => p.id === prop.target)?.name || 'במה'}
              </button>
              <button
                aria-label={'הסרת ' + display(prop)}
                onClick={() => void send(direct('removeProp', { id: prop.id, rev: prop.rev }))}
              >
                הסרה
              </button>
            </div>
          ))}
          {room.isHost &&
            (clearing === snapshot ? (
              <div className="creation-row">
                <button onClick={clearProps}>הסרת כל האביזרים ({versions.length})</button>
                <button onClick={() => setClearing('')}>ביטול</button>
              </div>
            ) : (
              <button onClick={() => (versions.length > 1 ? setClearing(snapshot) : clearProps())}>
                ניקוי כל האביזרים
              </button>
            ))}
        </>
      )}
    </>
  );
}
function DrawingSurface({
  roomId,
  target,
  children,
}: {
  roomId?: string;
  target?: string;
  children: ReactNode;
}) {
  const [surface, setSurface] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!roomId) return;
    const node = Array.from(document.querySelectorAll<HTMLElement>('[data-paint-room]')).find(
      (el) => el.dataset.paintRoom === roomId,
    );
    const body =
      target &&
      node
        ?.closest('.shared-studio')
        ?.querySelectorAll<HTMLElement>('.studio-person[data-id] .actor-body');
    setSurface(
      body
        ? (Array.from(body).find((el) => el.closest<HTMLElement>('[data-id]')?.dataset.id === target) ??
            null)
        : (node ?? null),
    );
  }, [roomId, target]);
  if (!roomId) return children;
  return surface ? createPortal(children, surface) : null;
}
type ArtTarget = { target: string; background?: boolean };
const DirectArt = createContext<((choice: ArtTarget) => void) | null>(null);
export const DrawingMode = createContext<'pencil' | 'direct' | null>(null);
export function useDirectArt() {
  return useContext(DirectArt);
}

export function DirectArtProvider({ room, send, children, enabled, onOpen, pencilActive }: Panel & {
  children: ReactNode;
  enabled: boolean;
  pencilActive: boolean;
  onOpen: () => void;
}) {
  const [choice, choose] = useState<ArtTarget | null>(null);
  const d = room.director;
  const actors = choices(room, 'draw');
  const allowed = room.status === 'active' && d.stageOpen && !d.activityPaused &&
    (room.isHost || (!d.creationPaused && can(d, room.selfId, 'draw')));
  // Never fall back to the shared stage if the intended actor leaves or revokes access.
  const active = enabled && allowed && choice &&
    (!choice.background || room.isHost || can(d, room.selfId, 'background')) &&
    (!choice.target || actors.some(p => p.id === choice.target)) ? choice : null;
  useEffect(() => {
    if (!active) {
      choose(null);
      return;
    }
    const dismiss = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) choose(null);
    };
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [active, choice]);
  return (
    <DirectArt.Provider value={allowed ? choice => { onOpen(); choose(choice); } : null}>
      <DrawingMode.Provider value={active ? 'direct' : pencilActive ? 'pencil' : null}>
        {children}
      </DrawingMode.Provider>
      {active && (
        <section className="creative-panel direct-art" aria-label="ציור משותף">
          <button className="art-done" onClick={() => choose(null)}>סיימתי</button>
          <strong>{active.target ? actors.find(p => p.id === active.target)?.name : 'רקע משותף'}</strong>
          <CostumePicker room={room} send={send} target={active.target} />
          <Sketch key={active.target} live compact target={active.target} room={room} send={send}
            saved={d.drawings.find(q => q.target === active.target)?.strokes ?? []} />
        </section>
      )}
    </DirectArt.Provider>
  );
}

function Sketch({
  room,
  send,
  target,
  saved,
  live = false,
  compact = false,
  suspended = false,
  close,
}: {
  room: Snapshot;
  send: Send;
  target: string;
  saved: DrawStroke[];
  live?: boolean;
  compact?: boolean;
  suspended?: boolean;
  close?: () => void;
}) {
  const [past, setPast] = useState<DrawStroke[][]>([]),
    [future, setFuture] = useState<DrawStroke[][]>([]),
    [strokes, setStrokes] = useState(saved);
  const [tool, setTool] = useState<DrawStroke['tool']>('brush'),
    [color, setColor] = useState(colors[0]),
    [brushWidth, setBrushWidth] = useState(target ? 5 : 1),
    [eraserWidth, setEraserWidth] = useState(target ? 12 : 4);
  const erasing = tool === 'eraser';
  const width = erasing ? eraserWidth : brushWidth;
  const widthLabel = erasing ? 'עובי המחק' : 'עובי מברשת';
  const group = useRef('');
  const currentGroup = () => (group.current ||= crypto.randomUUID());
  const roleTarget = hasPart(room, target);
  const [followRole, setFollowRole] = useState(true);
  const newStroke = (point: Point): DrawStroke => ({
    author: room.selfId,
    group: currentGroup(),
    tool,
    color,
    width,
    points: [point],
    ...(roleTarget ? { followsRole: followRole } : {}),
  });
  const [draft, setDraft] = useState<DrawStroke | null>(null),
    [notice, setNotice] = useState('');
  const pen = useRef<{ id: number; stroke: DrawStroke } | null>(null);
  const [cursor, moveCursor] = useState<Point>([50, 50]);
  const previous = useRef(JSON.stringify(saved));
  const [conflict, setConflict] = useState(false);
  // A published scene returns with server-assigned IDs, sometimes after the command ack.
  const artwork = (lines: DrawStroke[]) =>
    JSON.stringify(lines, ['tool', 'color', 'width', 'group', 'points', 'scale', 'rotation']);
  const incoming = JSON.stringify(saved);
  useEffect(() => {
    if (live || incoming === previous.current) return;
    const original = previous.current;
    previous.current = incoming;
    if (incoming === JSON.stringify(strokes)) return;
    if (pen.current || (original !== JSON.stringify(strokes) && artwork(saved) !== artwork(strokes))) {
      setConflict(true);
      setNotice('');
    } else {
      setStrokes(saved);
      setPast([]);
      setFuture([]);
      setConflict(false);
      setNotice('הציור עודכן במפגש.');
    }
  }, [incoming, saved, strokes, live]);
  // Redo republishes only the removed author's line. Never roll the room back
  // to a previous canvas snapshot when someone else is painting at the same time.
  const [redoLines, setRedoLines] = useState<DrawStroke[]>([]);
  const [pending, setPending] = useState(false);
  const own = saved.filter((s) => s.author === room.selfId);
  const localLines = strokes.filter((s) => !s.id);
  const personalDraft = !room.isHost && !target && !close && !live;
  const [shareGroup, setShareGroup] = useState('');
  const groups = [...new Set(localLines.map((q) => q.group))];
  const selection =
    shareGroup && groups.includes(shareGroup)
      ? localLines.filter((line) => line.group === shareGroup)
      : localLines;
  const publish = async (lines: DrawStroke[], action = 'appendInk', mayPublish = false) => {
    setPending(true);
    try {
      const ok = await send(direct(action, { target, strokes: lines, mayPublish }));
      if (ok)
        setNotice(
          action === 'offerInk'
            ? mayPublish
              ? 'הצוות יוכל להוסיף את הציור לבמה.'
              : 'רק צוות ההנחיה יכול לראות את הציור.'
            : 'הציור על הבמה.',
        );
      return ok;
    } finally {
      setPending(false);
    }
  };
  const undoLive = async () => {
    const last = own.at(-1);
    if (!last) return;
    setPending(true);
    try {
      if (await send(direct('undoInk', { target, id: last.id }))) {
        const { id, author, pivot, ...line } = last;
        setRedoLines((lines) => [...lines.slice(-31), line]);
      }
    } finally {
      setPending(false);
    }
  };
  const redoLive = async () => {
    const last = redoLines.at(-1);
    if (last && (await publish([last]))) setRedoLines((lines) => lines.slice(0, -1));
  };
  const used = live ? 0 : strokes.reduce((sum, s) => sum + s.points.length, 0);
  const full = live ? saved.length >= 128 : used >= 899 || strokes.length >= 32;
  const point = (e: PointerEvent<HTMLDivElement>): Point => {
    const box = e.currentTarget.getBoundingClientRect();
    const n = (x: number) => Math.max(0, Math.min(100, Math.round(x * 10000) / 100));
    return [n((e.clientX - box.left) / box.width), n((e.clientY - box.top) / box.height)];
  };
  const put = (next: DrawStroke[]) => {
    setPast((p) => [...p.slice(-39), strokes]);
    setStrokes(next);
    setFuture([]);
    setNotice('');
  };
  function start(e: PointerEvent<HTMLDivElement>) {
    if (live) e.stopPropagation();
    if (full || e.button !== 0 || !e.isPrimary || pen.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const stroke = newStroke(point(e));
    pen.current = { id: e.pointerId, stroke };
    setDraft(stroke);
  }
  function add(e: PointerEvent<HTMLDivElement>) {
    if (!pen.current || pen.current.id !== e.pointerId) return;
    extend(point(e));
  }
  function extend(p: Point) {
    if (!pen.current) return;
    const stroke = pen.current.stroke;
    if (stroke.tool !== 'brush' && stroke.tool !== 'eraser') stroke.points = [stroke.points[0], p];
    else if (String(stroke.points.at(-1)) !== String(p)) stroke.points.push(p);
    if (stroke.points.length > 512) stroke.points = stroke.points.filter((_, i) => i % 2 === 0);
    setDraft({ ...stroke });
  }
  const abort = () => {
    pen.current = null;
    setDraft(null);
  };
  function finish(e: PointerEvent<HTMLDivElement>) {
    if (!pen.current || pen.current.id !== e.pointerId) return;
    add(e);
    commit();
  }
  function commit() {
    if (!pen.current) return;
    const stroke = pen.current.stroke,
      n = Math.min(36, 900 - used),
      points = stroke.points;
    if (points.length > n)
      stroke.points = Array.from(
        { length: n },
        (_, i) => points[Math.round((i * (points.length - 1)) / (n - 1))],
      );
    if (live) {
      void publish([stroke]).then((ok) => {
        if (ok) setRedoLines([]);
      });
    } else put([...strokes, stroke]);
    abort();
  }
  function keyboard(e: KeyboardEvent<HTMLDivElement>) {
    if (pen.current && pen.current.id !== -1) return;
    const directions: Record<string, Point> = {
      ArrowRight: [1, 0],
      ArrowLeft: [-1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const step = directions[e.key];
    if (compact && e.key === 'Escape' && !pen.current) return;
    if (!step && !['Escape', ' ', 'Enter'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
      abort();
      return;
    }
    if (step) {
      const next = cursor.map((v, i) =>
        Math.max(0, Math.min(100, v + step[i] * (e.shiftKey ? 1 : 4))),
      ) as Point;
      moveCursor(next);
      extend(next);
    } else if (!e.repeat && !full) {
      if (pen.current) commit();
      else {
        const stroke = newStroke(cursor);
        pen.current = { id: -1, stroke };
        setDraft(stroke);
      }
    }
  }
  const undo = () => {
    if (past.length) {
      setStrokes(past[past.length - 1]);
      setPast(past.slice(0, -1));
      setFuture([...future, strokes]);
      setNotice('');
    }
  };
  const redo = () => {
    if (future.length) {
      setStrokes(future[future.length - 1]);
      setFuture(future.slice(0, -1));
      setPast([...past, strokes]);
      setNotice('');
    }
  };
  if (suspended) return null;
  return (
    <>
      {!compact && roleTarget && (
        <label className="creation-access">
          <input
            type="checkbox"
            checked={followRole}
            onChange={(e) => {
              group.current = '';
              setFollowRole(e.target.checked);
            }}
          />
          להעביר את הקווים הבאים יחד עם התפקיד
        </label>
      )}
      <div className="creation-toolbar creation-tools" role="group" aria-label="כלי ציור">
        <PenButtons tool={tool} setTool={setTool} compact={compact} />
      </div>
      <Palette color={color} onColor={v => {
        setColor(v);
        if (erasing) setTool('brush');
      }} />
      <div className="ink-options">
        <label>
          {widthLabel} · {width}
          <input
            type="range"
            aria-label={widthLabel}
            min={1}
            max={14}
            value={width}
            onChange={(e) => (erasing ? setEraserWidth : setBrushWidth)(+e.target.value)}
          />
        </label>
        {!compact && (live ? own.length > 0 : strokes.length > 0) && (
          <details className="ink-adjust">
            <summary>גודל וסיבוב</summary>
            <InkTools
              lines={live ? own : strokes}
              pending={pending}
              change={(id, values) => {
                if (live) {
                  group.current = '';
                  const base = own.filter((s) => (s.group ?? 'legacy') === id).map((s) => s.id);
                  void send(direct('transformInk', { target, base, group: id, ...values }));
                  return;
                }
                group.current = '';
                put(
                  strokes.map((line) =>
                    (line.group ?? 'legacy') === id ? { ...line, ...values } : line,
                  ),
                );
              }}
            />
            <button
              type="button"
              onClick={() => {
                group.current = '';
                setNotice('הקווים הבאים יישמרו כציור נפרד.');
              }}
            >
              ציור נפרד
            </button>
          </details>
        )}
      </div>
      <DrawingSurface
        roomId={close || live ? room.roomId : undefined}
        target={live ? target : undefined}
      >
        <div
          aria-label={live ? (target ? 'ציור ישיר על הגוף' : 'ציור ישיר על הבמה') : 'משטח יצירה'}
          aria-description="הזיזו את הסמן בחצים. לחצו על רווח להתחלה ולסיום ועל Escape לביטול."
          role="group"
          tabIndex={0}
          onKeyDown={keyboard}
          onBlur={() => {
            if (pen.current?.id === -1) abort();
          }}
          className={
            'creation-pad ' +
            (live ? 'direct-stage-pad live-pad' : target ? 'body-pad' : close ? 'direct-stage-pad' : '')
          }
          onPointerDown={start}
          onPointerMove={add}
          onPointerUp={finish}
          onPointerCancel={abort}
          onLostPointerCapture={abort}
        >
          {target && !live && (
            <svg viewBox="0 0 100 110" className="body-guide" aria-hidden="true">
              <path
                d="M50 0V58M16 42L50 16 84 42M24 104 50 58 76 104"
                stroke="#b4a2c9"
                fill="none"
                strokeWidth="5"
                strokeLinecap="round"
              />
            </svg>
          )}
          <Ink
            strokes={
              draft
                ? [...(live ? saved : strokes), { ...draft, author: room.selfId }]
                : live
                  ? saved
                  : strokes
            }
            body={!!target}
          />
          <span
            className="ink-cursor"
            style={{ left: cursor[0] + '%', top: cursor[1] + '%', background: color }}
          />
        </div>
      </DrawingSurface>
      {!compact && <small className="ink-hint">הזזה בחצים, רווח להתחלה ולסיום, Escape לביטול.</small>}
      {compact ? (
        <>
          <button aria-label="החזרת הקו האחרון שלי" disabled={!!draft || pending || !own.length}
            onClick={undoLive}>↶</button>
          {full && <small role="status">אין מקום לקו נוסף</small>}
        </>
      ) : live ? (
        <>
          <small role="status">
            {full
              ? 'המשטח מלא. אפשר לבטל קו שלך.'
              : 'כל קו מופיע אצל כולם בסיום הגרירה. המחק פועל רק על הקווים שלך.'}
          </small>
          <div className="creation-row">
            <button disabled={!!draft || pending || !own.length} onClick={undoLive}>
              ביטול קו שלי
            </button>
            <button disabled={!!draft || pending || !redoLines.length || full} onClick={redoLive}>
              ביצוע מחדש
            </button>
          </div>
        </>
      ) : (
        <>
          <small className={full ? 'pad-full' : 'pad-note'}>
            {full
              ? 'המשטח מלא. אפשר לבטל פעולה או לנקות את הציור.'
              : target
                ? 'הציור יוצמד לגוף בלבד. הפנים נשארות גלויות.'
                : close
                  ? 'מציירים ישירות על הבמה. רק בסיום הציור יופיע לכולם.'
                  : 'הציור יופיע מאחורי הדמויות באזור הבמה.'}
          </small>
          <div className="creation-row">
            <button disabled={!past.length} onClick={undo}>
              ביטול פעולה
            </button>
            <button disabled={!future.length} onClick={redo}>
              ביצוע מחדש
            </button>
            <button disabled={!strokes.length} onClick={() => put([])}>
              ניקוי
            </button>
          </div>
          {(personalDraft || conflict) && localLines.length > 0 && (
            <>
              {groups.length > 1 && (
                <label>
                  מה לשתף?
                  <select value={shareGroup} onChange={(event) => setShareGroup(event.target.value)}>
                    <option value="">כל הציורים שלי</option>
                    {groups.map((group, index) => (
                      <option value={group} key={group}>
                        ציור {index + 1}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {personalDraft && (
                <>
                  <button
                    disabled={!!draft || pending}
                    onClick={() => void publish(selection, 'offerInk')}
                  >
                    הצגה לצוות ההנחיה בלבד
                  </button>
                  <button
                    disabled={!!draft || pending}
                    onClick={() => void publish(selection, 'offerInk', true)}
                  >
                    מתן רשות למנחה לשלב בבמה
                  </button>
                  {!!room.director.artOffers?.length && (
                    <small>שליחה נוספת תחליף את הטיוטה הקודמת ששלחת.</small>
                  )}
                </>
              )}
              <button
                className="creation-apply"
                disabled={!!draft || pending}
                onClick={async () => {
                  if (await publish(selection)) {
                    setStrokes([
                      ...(personalDraft ? [] : saved),
                      ...localLines.filter((s) => !selection.includes(s)),
                    ]);
                    setShareGroup('');
                    group.current = '';
                    setPast([]);
                    setFuture([]);
                    setConflict(false);
                  }
                }}
              >
                שילוב בבמה המשותפת
              </button>
            </>
          )}
          <div className="creation-actions">
            <button
              className="creation-apply"
              hidden={personalDraft}
              disabled={!!draft || conflict || personalDraft}
              onClick={async () => {
                if (await send(direct('drawing', { target, strokes, base: saved.map((s) => s.id) }))) {
                  group.current = '';
                  setPast([]);
                  setFuture([]);
                  setNotice('הציור עודכן אצל כל המשתתפים.');
                  close?.();
                }
              }}
            >
              {target ? 'החלה על הדמות' : close ? 'התפאורה מוכנה' : 'החלה על הבמה'}
            </button>
            <button
              onClick={() => {
                abort();
                setStrokes(saved);
                setPast([]);
                setFuture([]);
                setConflict(false);
                setNotice('השינויים שלא הוחלו בוטלו.');
                close?.();
              }}
            >
              ביטול
            </button>
          </div>
          {conflict ? (
            <small role="status">הציור המשותף השתנה. לחצו על ביטול כדי לטעון את הגרסה העדכנית.</small>
          ) : (
            notice && <small role="status">{notice}</small>
          )}
        </>
      )}
    </>
  );
}
function DrawEditor({ room, send }: Panel) {
  const [chosen, setChosen] = useState(room.isHost ? '' : room.selfId);
  const [liveTarget, setLiveTarget] = useState<string | null>(null);
  const target = choices(room, 'draw').find((p) => p.id === chosen)?.id ?? '';
  const live = liveTarget === target;
  const saved = room.director.drawings.find((q) => q.target === target)?.strokes || [];
  const offers = room.director.artOffers ?? [];
  useEffect(() => {
    if (liveTarget !== target) setLiveTarget(null);
  }, [target, liveTarget]);
  return (
    <>
      <Target label="אזור הציור" room={room} id={target} change={setChosen} purpose="draw" />
      <button
        className="creation-apply"
        aria-pressed={live}
        onClick={() => setLiveTarget(live ? null : target)}
      >
        {live ? 'סיום ציור ישיר' : target ? 'ציור ישיר על הגוף' : 'ציור ישיר על הבמה'}
      </button>
      {!live && <small>טיוטה פרטית · רק מה שתבחרו לשתף יופיע במפגש.</small>}
      <Sketch
        key={target}
        room={room}
        send={send}
        target={target}
        saved={!room.isHost && !target ? [] : saved}
        suspended={live}
      />
      {live && <Sketch room={room} send={send} target={target} saved={saved} live />}
      {offers.map((offer) => (
        <CreativeOffer key={offer.id} offer={offer} host={room.isHost} send={send} />
      ))}
    </>
  );
}
// Chrome may include an APP2 colour profile even after re-encoding a blank
// canvas. Discard these optional segments so the server never keeps metadata.
function withoutColorProfiles(image: string) {
  const prefix = 'data:image/jpeg;base64,';
  let bytes = atob(image.slice(prefix.length));
  let i = 2;
  while (bytes.charCodeAt(i) === 255 && i + 4 <= bytes.length) {
    const marker = bytes.charCodeAt(i + 1);
    if (marker === 0xda) break;
    const size = 2 + (bytes.charCodeAt(i + 2) << 8) + bytes.charCodeAt(i + 3);
    if (size < 4 || i + size > bytes.length) break;
    if (marker === 0xe2 && bytes.startsWith('ICC_PROFILE', i + 4))
      bytes = bytes.slice(0, i) + bytes.slice(i + size);
    else i += size;
  }
  return prefix + btoa(bytes);
}
async function readBackground(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024)
    throw Error('יש לבחור תמונת JPG, PNG או WebP בגודל עד 15 מגה־בייט.');
  const bitmap = await createImageBitmap(file);
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 16_000_000)
      throw Error('התמונה גדולה מדי. אפשר לבחור תמונה עד 16 מיליון פיקסלים.');
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1280 / bitmap.width, 900 / bitmap.height);
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d', { alpha: false })!;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.65, 0.48, 0.3]) {
      const image = canvas.toDataURL('image/jpeg', quality);
      if (image.length <= 360_000 && image.startsWith('data:image/jpeg;base64,'))
        return withoutColorProfiles(image);
    }
    throw Error('התמונה גדולה מדי לעיבוד. כדאי לנסות תמונה קטנה יותר.');
  } finally {
    bitmap.close();
  }
}

function Background({
  room,
  send,
  paint,
  setPaint,
}: Panel & { paint: boolean; setPaint: (v: boolean) => void }) {
  const scene = room.scene;
  const [draft, setDraft] = useState('');
  const [upload, setUpload] = useState({ busy: false, error: '' });
  const generation = useRef(0);
  const base = useRef(room.director.backdropRev);
  const openArt = useDirectArt();
  const locked = !room.isHost && room.director.backdropLocked;
  const mayUpload =
    room.isHost ||
    (room.director.guestUploads && !locked && room.people.some((p) => p.id === room.selfId && p.stage));
  useEffect(() => {
    if (!mayUpload) {
      generation.current++;
      setDraft('');
      setUpload({ busy: false, error: '' });
    }
  }, [mayUpload]);
  function clearUpload() {
    generation.current++;
    base.current = room.director.backdropRev;
    setUpload({ busy: false, error: '' });
    setDraft('');
  }
  function chooseScene(next: Scene) {
    clearUpload();
    if (room.backdropId || next !== scene)
      void send({ op: 'scene', value: next, rev: room.director.backdropRev });
  }
  const current = useBackdrop(room.backdropId);
  const image = draft || current;
  const mayChoose =
    room.isHost ||
    !room.director.cast.length ||
    room.director.cast.some((p) => p.id === room.selfId) ||
    room.people.some((p) => p.id === room.selfId && p.stage);
  const mayPaint =
    room.isHost ||
    (can(room.director, room.selfId, 'draw') && can(room.director, room.selfId, 'background'));
  if (mayPaint && paint)
    return (
      <Sketch
        target=""
        room={room}
        send={send}
        close={() => setPaint(false)}
        saved={room.director.drawings.find((q) => !q.target)?.strokes || []}
      />
    );
  return (
    <>
      {locked ? (
        <small>הרקע נעול. אפשר להמשיך לצייר בהרשאה.</small>
      ) : mayChoose ? (
        <>
          <div
            className={'creation-preview scenery-' + scene}
            data-custom={image ? true : undefined}
            style={image ? { backgroundImage: `url(${image})` } : undefined}
            role="img"
            aria-label={'תצוגה מקדימה של ' + (image ? 'רקע אישי' : scenes[scene])}
          />
          <div className="creation-toolbar creation-scenes">
            {(Object.keys(scenes) as Scene[]).map((k) => (
              <button key={k} aria-pressed={!room.backdropId && scene === k} onClick={() => chooseScene(k)}>
                <span aria-hidden="true" className={'scene-sample scenery-' + k} />
                {scenes[k]}
              </button>
            ))}
          </div>
          {mayUpload && (
            <label className="creation-upload" aria-busy={upload.busy}>
              <small>להתנסות בלבד. בחרו תמונה ללא פרטים מזהים.</small>
              <span><b aria-hidden="true">+</b> {upload.busy ? 'מכינים את התמונה…' : 'העלאת תמונת רקע'}</span>
              <input
                type="file"
                aria-label="העלאת תמונת רקע"
                accept="image/jpeg,image/png,image/webp"
                disabled={upload.busy}
                onChange={async (event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (!file) return;
                  clearUpload();
                  const request = generation.current;
                  setUpload({ busy: true, error: '' });
                  try {
                    const decoded = await readBackground(file);
                    if (request !== generation.current) return;
                    setDraft(decoded);
                    setUpload({ busy: false, error: '' });
                  } catch (error) {
                    if (request !== generation.current) return;
                    setUpload({
                      busy: false,
                      error:
                        error instanceof Error && /^[א-ת]/.test(error.message)
                          ? error.message
                          : 'לא הצלחנו לפתוח את התמונה. כדאי לנסות קובץ אחר.',
                    });
                  }
                }}
              />
            </label>
          )}
          {upload.error && <p role="alert">{upload.error}</p>}
          <small role="status">
            {draft
              ? 'רק אתם רואים את התמונה עד שתשתפו אותה.'
              : 'הרקע הנוכחי הוא ' + (room.backdropId ? 'רקע אישי' : scenes[scene])}
          </small>
          {mayUpload && draft && (
            <div className="creation-row">
              <button
                className="creation-apply"
                onClick={async () => {
                  const request = generation.current;
                  if (await send({ op: 'uploadBackdrop', image: draft, rev: base.current }) &&
                      request === generation.current) clearUpload();
                }}
              >
                שיתוף התמונה עם כולם
              </button>
              <button onClick={clearUpload}>ביטול</button>
            </div>
          )}
          {(room.backdropId || scene !== 'studio') && (
            <button onClick={() => chooseScene('studio')}>איפוס רקע</button>
          )}
        </>
      ) : (
        <p>בחירת רקע מוכן זמינה לשחקנים שעל הבמה.</p>
      )}
      {room.isHost && (
        <>
          <label className="creation-access">
            <input
              type="checkbox"
              checked={!!room.director.backdropLocked}
              onChange={(e) =>
                void send(direct('backdropPolicy', { key: 'backdropLocked', value: e.target.checked }))
              }
            />
            נעילת הרקע למשתתפים
          </label>
          <label className="creation-access">
            <input
              type="checkbox"
              checked={!!room.director.guestUploads}
              onChange={(e) =>
                void send(direct('backdropPolicy', { key: 'guestUploads', value: e.target.checked }))
              }
            />
            לאפשר לשחקנים עם הרשאת רקע להעלות תמונה
          </label>
        </>
      )}
      {mayPaint && (
        <button
          className="creation-paint"
          onClick={() => {
            clearUpload();
            if (openArt) openArt({ target: '', background: true });
            else setPaint(true);
          }}
        >
          יצירת רקע
        </button>
      )}
    </>
  );
}
function ChairPanel({ room, send }: Panel) {
  const chair = room.director.chair;
  const [name, setName] = useState(chair.name);
  const [actor, setActor] = useState(chair.actor || '');
  const actors = room.people.filter(
    (p) => p.online && !p.isHost && (p.stage || room.director.cast.some((q) => q.id === p.id)),
  );
  const actorId = actors.some((p) => p.id === actor) ? actor : '';
  useEffect(() => {
    setActor(chair.actor || '');
  }, [chair.actor]);
  useEffect(() => {
    setName(chair.name);
  }, [chair.name]);
  return (
    <>
      <div className="creation-chair">
        <ChairArt />
      </div>
      {!!actors.length && (
        <label>
          מי עובד מול הכיסא?
          <select
            aria-label="מי עובד מול הכיסא?"
            value={actorId}
            onChange={(e) => setActor(e.target.value)}
          >
            <option value="">ללא משתתף נבחר</option>
            {actors.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        מי יושב בכיסא?
        <input
          value={name}
          maxLength={48}
          placeholder="שם או תפקיד (לבחירה)"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <button
        className="creation-apply"
        onClick={() =>
          void send(
            direct('chair', {
              visible: true,
              actor: actorId,
              name,
              ...(!chair.visible && spaceOnStage(room, true)),
            }),
          )
        }
      >
        {chair.visible ? 'עדכון הכיסא' : 'הוספת כיסא'}
      </button>
      {chair.visible && (
        <>
          <p>גררו את הכיסא או מקמו אותו במקשי החצים.</p>
          <Nudge item={chair} send={send} />
          <div className="creation-row">
            <button onClick={() => void send(direct('chair', { x: 50, y: 55 }))}>מרכוז</button>
            <button onClick={() => void send(direct('chair', { visible: false, name: '' }))}>
              הסרת הכיסא
            </button>
          </div>
        </>
      )}
    </>
  );
}
export function CreativePanel({
  room,
  send,
  section,
}: {
  room: Snapshot;
  send: Send;
  section: Section;
}) {
  const d = room.director;
  const [paint, setPaint] = useState(false);
  const paintingAllowed =
    section === 'background' &&
    d?.stageOpen &&
    room.status === 'active' &&
    !d.activityPaused &&
    (room.isHost || (can(d, room.selfId, 'draw') && can(d, room.selfId, 'background')));
  useEffect(() => {
    if (!paintingAllowed) setPaint(false);
  }, [paintingAllowed]);
  if (!d) return null;
  const key = section === 'drawing' ? 'draw' : section;
  const allowed = room.isHost || (key !== 'chair' && can(d, room.selfId, key));
  const access = room.isHost && key !== 'chair' && (
    <label className="creation-access">
      <input
        type="checkbox"
        checked={!!d.permissions[key]}
        onChange={(e) => void send(direct('permission', { key, value: e.target.checked }))}
      />
      {section === 'props'
        ? 'לאפשר שימוש באביזרים'
        : section === 'drawing'
          ? 'לאפשר ציור למשתתפים'
          : 'לאפשר החלפת רקע למשתתפים'}
    </label>
  );
  return (
    <section
      className={'creative-panel' + (paint && paintingAllowed ? ' is-painting' : '')}
      aria-label={labels[section]}
    >
      {!room.isHost && <h3>{labels[section]}</h3>}
      {room.isHost &&
        section !== 'chair' &&
        d.stageOpen &&
        room.status === 'active' &&
        !d.activityPaused && (
          <button
            type="button"
            aria-pressed={!!d.creationPaused}
            onClick={() =>
              void send(direct('backdropPolicy', { key: 'creationPaused', value: !d.creationPaused }))
            }
          >
            {d.creationPaused ? 'המשך יצירה למשתתפים' : 'השהיית היצירה למשתתפים'}
          </button>
        )}
      {section === 'drawing' && access}
      {room.isHost && section === 'drawing' && (
        <small>אפשר לצייר יחד על הבמה גם מהקהל. ציור על גוף של שחקן אחר דורש הסכמה והרשאה מתאימה.</small>
      )}
      {!allowed ? (
        <p>הכלי זמין באישור המנחה.</p>
      ) : !d.stageOpen ? (
        <>
          <p>הכלי זמין כשהבמה פתוחה.</p>
          {room.isHost && (
            <button
              className="creation-apply"
              onClick={() => void send(direct('stageOpen', { value: true }))}
            >
              פתיחת הבמה
            </button>
          )}
        </>
      ) : d.activityPaused || room.status !== 'active' ? (
        <p>הפעילות מושהית.</p>
      ) : section === 'props' ? (
        <PropEditor room={room} send={send} />
      ) : section === 'chair' ? (
        <ChairPanel room={room} send={send} />
      ) : section === 'background' ? (
        <Background room={room} send={send} paint={paint} setPaint={setPaint} />
      ) : (
        <DrawEditor room={room} send={send} />
      )}
      {section !== 'drawing' && access}
    </section>
  );
}
