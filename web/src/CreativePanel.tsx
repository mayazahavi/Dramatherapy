import {
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  type PointerEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { PropArt, ChairArt, catalog, Ink, type Kind } from './CreativeArt'
import { useBackdrop, type Scene, type Snapshot, type useRoom } from './room'
import { can, direct, directs, type DrawStroke, type Prop } from './director'
import type { Point } from './stageLayout'
import { InkTools } from './InkTools'
import './creative.css'
import { DraftRemoval } from './StageRemoval'
type Send = ReturnType<typeof useRoom>['command']
type Panel = { room: Snapshot; send: Send }
type Section = 'props' | 'drawing' | 'background' | 'chair'
const colors = ['#743eb2', '#c33f76', '#ea7748', '#edb43b', '#428669', '#2974b4', '#352a4b']
const scenes = { studio: 'חדר ניטרלי', garden: 'פארק', classroom: 'כיתה', home: 'בית' }
const labels = {
  props: 'אביזרים ותחפושות',
  drawing: 'ציור חופשי',
  chair: 'הכיסא הריק',
  background: 'רקעים ותפאורה',
}
const tools = { brush: 'מברשת', eraser: 'מחק', line: 'קו', rect: 'מלבן', oval: 'אליפסה' }
const toolPaths = {
  brush: 'M10 14 18 4q3-3 3 1L14 16M9 14c-5 0-3 5-7 6 9 2 12-4 7-6Z',
  eraser: 'M3 14 14 3l7 7-11 11H7Zm5-5 7 7m-5 5h11',
  line: 'M5 18 19 5M5 18v1m14-15v1',
  rect: 'M4 5h16v14H4Z',
  oval: 'M21 12a9 7 0 1 1-18 0 9 7 0 1 1 18 0',
}
const display = (p: Prop) => catalog[p.kind as Kind] || 'אביזר'
const choices = (room: Snapshot, key: 'props' | 'draw' = 'props') =>
  room.people.filter(
    (p) =>
      p.online &&
      !p.isHost &&
      (room.isHost || room.selfId === p.id || directs(room.director, room.selfId, p.id, key)) &&
      ((!room.director.cast.length && p.stage) ||
        room.director.cast.some((a) => a.id === p.id) ||
        (room.director.double?.id === p.id &&
          room.director.double.approved &&
          room.director.double.accepted &&
          room.director.double.body)),
  )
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
  )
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
  id: string
  change: (v: string) => void
  room: Snapshot
  label: string
  scene?: boolean
  purpose?: 'props' | 'draw'
  fixed?: boolean
}) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        disabled={fixed}
        value={id}
        onChange={(e) => change(e.target.value)}
      >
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
  )
}
// Start in a gap between actors so the therapist can grab a new item immediately.
function spaceOnStage(room: Snapshot, chair = false) {
  const actors = choices(room).length
  if (chair) return { x: actors % 2 ? 75 : 50, y: 63 }
  const occupied = room.director.props.filter((p) => !p.target).length
  const lanes = actors % 2 ? [30, 70, 10, 90] : [50, 18, 82, 36, 64]
  if (room.director.chair.visible)
    lanes.sort(
      (a, b) =>
        Number(Math.abs(a - room.director.chair.x) < 17) -
        Number(Math.abs(b - room.director.chair.x) < 17),
    )
  return {
    x: lanes[occupied % lanes.length],
    y: [54, 28, 79][Math.floor(occupied / lanes.length) % 3],
  }
}
function updateXY(kind: Kind, target: string, room: Snapshot): { x: number; y: number } {
  if (!target) return spaceOnStage(room)
  if (['crown', 'hat'].includes(kind)) return { x: 50, y: 5 }
  if (kind === 'scarf') return { x: 50, y: 0 }
  if (['wand', 'balloon', 'star', 'flower'].includes(kind)) return { x: 83, y: 40 }
  return { x: 50, y: 48 }
}
function Nudge({ item, send }: { item: { x: number; y: number; id?: string }; send: Send }) {
  const name = item.id ? 'הזזת האביזר' : 'הזזת הכיסא'
  const limit = (v: number) => Math.max(0, Math.min(100, v))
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
          y = limit(item.y + dy)
        return (
          <button
            key={direction}
            aria-label={name + ' ' + direction}
            title={name + ' ' + direction}
            disabled={x === item.x && y === item.y}
            onClick={() =>
              void send(
                item.id ? direct('editProp', { id: item.id, x, y }) : direct('chair', { x, y }),
              )
            }
          >
            {arrow}
          </button>
        )
      })}
    </div>
  )
}
function PropEditor({ room, send }: { room: Snapshot; send: Send }) {
  const d = room.director
  const [kind, setKind] = useState<Kind>('cloth'),
    [color, setColor] = useState('#743eb2'),
    [to, setTo] = useState(''),
    [current, setCurrent] = useState('')
  const target = choices(room).some((p) => p.id === to) ? to : ''
  const editable = d.props.filter(
    (item) =>
      room.isHost ||
      item.target === room.selfId ||
      (item.owner === room.selfId &&
        (!item.target || directs(d, room.selfId, item.target, 'props'))),
  )
  const selected = editable.find((q) => q.id === current)
  const peerItem = !!selected?.target && !room.isHost && selected.target !== room.selfId
  const targetExpired = (!!to && !target) || (!!current && !selected)
  const [size, setSize] = useState(1),
    [angle, setAngle] = useState(0),
    [label, setLabel] = useState('')
  useEffect(() => {
    setSize(selected?.scale ?? 1)
    setAngle(selected?.rotation ?? 0)
    setLabel(selected?.label ?? '')
  }, [selected?.id, selected?.scale, selected?.rotation, selected?.label])
  function choose(prop: Prop) {
    setCurrent(prop.id)
    setKind(prop.kind as Kind)
    setColor(prop.color)
    setTo(prop.target)
  }
  const submit = async () => {
    const payload = {
      kind,
      color,
      target,
      scale: size,
      rotation: angle,
      label,
      ...(selected && selected.target === target ? {} : updateXY(kind, target, room)),
    }
    const done = await send(
      selected ? direct('editProp', { id: selected.id, ...payload }) : direct('prop', payload),
    )
    if (done) {
      setCurrent('')
      setLabel('')
      setSize(1)
      setAngle(0)
    }
  }
  return (
    <>
      <div className="creation-catalog" role="group" aria-label="ארגז האביזרים">
        {(
          ['cloth', 'crown', 'hat', 'wand', 'balloon', 'ball', 'star', 'scarf', 'flower'] as const
        ).map((k) => (
          <button key={k} aria-pressed={k === kind} onClick={() => setKind(k)}>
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
        ))}
      </div>
      <Palette color={color} onColor={setColor} />
      <Target label="יעד האביזר" room={room} id={target} change={setTo} fixed={peerItem} />
      {targetExpired && (
        <>
          <small role="status">הבחירה כבר אינה זמינה. בחרו יעד חדש.</small>
          <button
            onClick={() => {
              setCurrent('')
              setTo('')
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
            setCurrent('')
            setTo('')
            setLabel('')
          }}
        >
          ביטול העריכה
        </button>
      )}
      {!!editable.length && (
        <>
          <p>גוררים את האביזר על הבמה בעכבר או במגע. לעריכה בוחרים אותו ברשימה.</p>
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
                onClick={() => void send(direct('removeProp', { id: prop.id }))}
              >
                הסרה
              </button>
            </div>
          ))}
          {room.isHost && (
            <button onClick={() => void send(direct('clearProps'))}>ניקוי כל האביזרים</button>
          )}
        </>
      )}
    </>
  )
}
function DrawingSurface({ roomId, children }: { roomId?: string; children: ReactNode }) {
  const [surface, setSurface] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (!roomId) return
    const node = Array.from(document.querySelectorAll<HTMLElement>('[data-paint-room]')).find(
      (el) => el.dataset.paintRoom === roomId,
    )
    setSurface(node || null)
  }, [roomId])
  if (!roomId) return children
  return surface ? createPortal(children, surface) : null
}
function Sketch({
  room,
  send,
  target,
  saved,
  close,
}: {
  room: Snapshot
  send: Send
  target: string
  saved: DrawStroke[]
  close?: () => void
}) {
  const [past, setPast] = useState<DrawStroke[][]>([]),
    [future, setFuture] = useState<DrawStroke[][]>([]),
    [strokes, setStrokes] = useState(saved)
  const [tool, setTool] = useState<DrawStroke['tool']>('brush'),
    [color, setColor] = useState(colors[0]),
    [width, setWidth] = useState(target ? 5 : 1)
  const group = useRef('')
  const currentGroup = () => group.current ||= crypto.randomUUID()
  const [draft, setDraft] = useState<DrawStroke | null>(null),
    [notice, setNotice] = useState('')
  const pen = useRef<{ id: number; stroke: DrawStroke } | null>(null)
  const [cursor, moveCursor] = useState<Point>([50, 50])
  const previous = useRef(JSON.stringify(saved))
  const [conflict, setConflict] = useState(false)
  // A published scene returns with server-assigned IDs, sometimes after the command ack.
  const artwork = (lines: DrawStroke[]) => JSON.stringify(lines, [
    'tool', 'color', 'width', 'group', 'points', 'scale', 'rotation',
  ])
  const incoming = JSON.stringify(saved)
  useEffect(() => {
    if (incoming === previous.current) return
    const original = previous.current
    previous.current = incoming
    if (incoming === JSON.stringify(strokes)) return
    if (pen.current || (original !== JSON.stringify(strokes) && artwork(saved) !== artwork(strokes))) {
      setConflict(true)
      setNotice('')
    } else {
      setStrokes(saved)
      setPast([])
      setFuture([])
      setConflict(false)
      setNotice('הציור עודכן במפגש.')
    }
  }, [incoming, saved, strokes])
  const used = strokes.reduce((sum, s) => sum + s.points.length, 0)
  const full = used >= 899 || strokes.length >= 32
  const point = (e: PointerEvent<HTMLDivElement>): Point => {
    const box = e.currentTarget.getBoundingClientRect()
    const n = (x: number) => Math.max(0, Math.min(100, Math.round(x * 10000) / 100))
    return [n((e.clientX - box.left) / box.width), n((e.clientY - box.top) / box.height)]
  }
  const put = (next: DrawStroke[]) => {
    setPast((p) => [...p.slice(-39), strokes])
    setStrokes(next)
    setFuture([])
    setNotice('')
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if (full || e.button !== 0 || !e.isPrimary || pen.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const stroke = { group: currentGroup(), tool, color, width, points: [point(e)] }
    pen.current = { id: e.pointerId, stroke }
    setDraft(stroke)
  }
  function add(e: PointerEvent<HTMLDivElement>) {
    if (!pen.current || pen.current.id !== e.pointerId) return
    extend(point(e))
  }
  function extend(p: Point) {
    if (!pen.current) return
    const stroke = pen.current.stroke
    if (stroke.tool !== 'brush' && stroke.tool !== 'eraser') stroke.points = [stroke.points[0], p]
    else if (String(stroke.points.at(-1)) !== String(p)) stroke.points.push(p)
    if (stroke.points.length > 512) stroke.points = stroke.points.filter((_, i) => i % 2 === 0)
    setDraft({ ...stroke })
  }
  const abort = () => {
    pen.current = null
    setDraft(null)
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    if (!pen.current || pen.current.id !== e.pointerId) return
    add(e)
    commit()
  }
  function commit() {
    if (!pen.current) return
    const stroke = pen.current.stroke,
      n = Math.min(36, 900 - used),
      points = stroke.points
    if (points.length > n)
      stroke.points = Array.from(
        { length: n },
        (_, i) => points[Math.round((i * (points.length - 1)) / (n - 1))],
      )
    put([...strokes, stroke])
    abort()
  }
  function keyboard(e: KeyboardEvent<HTMLDivElement>) {
    if (pen.current && pen.current.id !== -1) return
    const directions: Record<string, Point> = {
      ArrowRight: [1, 0],
      ArrowLeft: [-1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    const step = directions[e.key]
    if (!step && !['Escape', ' ', 'Enter'].includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') {
      abort()
      return
    }
    if (step) {
      const next = cursor.map((v, i) =>
        Math.max(0, Math.min(100, v + step[i] * (e.shiftKey ? 1 : 4))),
      ) as Point
      moveCursor(next)
      extend(next)
    } else if (!e.repeat && !full) {
      if (pen.current) commit()
      else {
        const stroke = { group: currentGroup(), tool, color, width, points: [cursor] }
        pen.current = { id: -1, stroke }
        setDraft(stroke)
      }
    }
  }
  const undo = () => {
    if (past.length) {
      setStrokes(past[past.length - 1])
      setPast(past.slice(0, -1))
      setFuture([...future, strokes])
      setNotice('')
    }
  }
  const redo = () => {
    if (future.length) {
      setStrokes(future[future.length - 1])
      setFuture(future.slice(0, -1))
      setPast([...past, strokes])
      setNotice('')
    }
  }
  return (
    <>
      <div className="creation-toolbar creation-tools" role="group" aria-label="כלי ציור">
        {(Object.keys(tools) as DrawStroke['tool'][]).map((k) => (
          <button key={k} aria-pressed={k === tool} onClick={() => setTool(k)}>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={toolPaths[k]} />
            </svg>
            {tools[k]}
          </button>
        ))}
      </div>
      <Palette color={color} onColor={setColor} />
      <div className="ink-options">
      <label>עובי מברשת · {width}
        <input
          type="range"
          aria-label="עובי מברשת"
          min={1}
          max={14}
          value={width}
          onChange={(e) => setWidth(+e.target.value)}
        />
      </label>
      {strokes.length > 0 && (
        <details className="ink-adjust">
          <summary>גודל וסיבוב</summary>
          <InkTools lines={strokes} change={(id, values) => {
            group.current = ''
            put(strokes.map(line => (line.group ?? 'legacy') === id ? {...line, ...values} : line))
          }} />
          <button type="button" onClick={() => {
            group.current = ''
            setNotice('הקווים הבאים יישמרו כציור נפרד.')
          }}>ציור נפרד</button>
        </details>
      )}
      </div>
      <DrawingSurface roomId={close ? room.roomId : undefined}>
        <div
          aria-label="משטח יצירה"
          aria-description="הזיזו את הסמן בחצים. לחצו על רווח להתחלה ולסיום ועל Escape לביטול."
          role="group"
          tabIndex={0}
          onKeyDown={keyboard}
          onBlur={() => {
            if (pen.current?.id === -1) abort()
          }}
          className={'creation-pad ' + (target ? 'body-pad' : close ? 'direct-stage-pad' : '')}
          onPointerDown={start}
          onPointerMove={add}
          onPointerUp={finish}
          onPointerCancel={abort}
          onLostPointerCapture={abort}
        >
          {target && (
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
          <Ink strokes={draft ? [...strokes, draft] : strokes} body={!!target} />
          <span
            className="ink-cursor"
            style={{ left: cursor[0] + '%', top: cursor[1] + '%', background: color }}
          />
        </div>
        {close && <DraftRemoval lines={strokes} room={room} change={put} />}
      </DrawingSurface>
      <small className="ink-hint">הזזה בחצים, רווח להתחלה ולסיום, Escape לביטול.</small>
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
      <div className="creation-actions">
        <button
          className="creation-apply"
          disabled={!!draft || conflict}
          onClick={async () => {
            if (await send(direct('drawing', { target, strokes, base: saved.map(s => s.id) }))) {
              group.current = ''
              setPast([])
              setFuture([])
              setNotice('הציור עודכן אצל כל המשתתפים.')
              close?.()
            }
          }}
        >
          {target ? 'החלה על הדמות' : close ? 'התפאורה מוכנה' : 'החלה על הבמה'}
        </button>
        <button
          onClick={() => {
            abort()
            setStrokes(saved)
            setPast([])
            setFuture([])
            setConflict(false)
            setNotice('השינויים שלא הוחלו בוטלו.')
            close?.()
          }}
        >
          ביטול
        </button>
      </div>
      {conflict ? <small role="status">הציור המשותף השתנה. לחצו על ביטול כדי לטעון את הגרסה העדכנית.</small>
        : notice && <small role="status">{notice}</small>}
    </>
  )
}
function DrawEditor({ room, send }: Panel) {
  const [chosen, setChosen] = useState('')
  const target =
    choices(room, 'draw').find((p) => p.id === chosen)?.id || (!room.isHost ? room.selfId : '')
  const saved = room.director.drawings.find((q) => q.target === target)?.strokes || []
  if (!room.isHost && !choices(room, 'draw').length)
    return <p>ציור על הגוף זמין לדמויות שעל הבמה.</p>
  return (
    <>
      <Target
        label="אזור הציור"
        room={room}
        id={target}
        change={setChosen}
        scene={room.isHost}
        purpose="draw"
      />
      <Sketch key={target} room={room} send={send} target={target} saved={saved} />
    </>
  )
}
async function readBackground(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024)
    throw Error('יש לבחור תמונת JPG, PNG או WebP בגודל עד 15 מגה־בייט.');
  const bitmap = await createImageBitmap(file);
  try {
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
      if (image.length <= 360_000 && image.startsWith('data:image/jpeg;')) return image;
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
  const [selected, setSelected] = useState<Scene>();
  const scene = selected ?? room.scene;
  const [draft, setDraft] = useState('');
  const [upload, setUpload] = useState({ busy: false, error: '' });
  const generation = useRef(0);
  function chooseScene(next?: Scene) {
    generation.current++;
    setUpload({ busy: false, error: '' });
    setDraft('');
    setSelected(next);
  }
  const current = useBackdrop(room.backdropId);
  const image = draft || (!selected ? current : undefined);
  const mayChoose =
    room.isHost ||
    !room.director.cast.length ||
    room.director.cast.some((p) => p.id === room.selfId) ||
    room.people.some((p) => p.id === room.selfId && p.stage)
  const mayPaint =
    room.isHost ||
    (can(room.director, room.selfId, 'draw') && can(room.director, room.selfId, 'background'))
  if (mayPaint && paint)
    return (
      <Sketch
        target=""
        room={room}
        send={send}
        close={() => setPaint(false)}
        saved={room.director.drawings.find((q) => !q.target)?.strokes || []}
      />
    )
  return (
    <>
      {mayChoose ? (
        <>
          <div
            className={'creation-preview scenery-' + scene}
            style={image ? { backgroundImage: `url(${image})` } : undefined}
            role="img"
            aria-label={'תצוגה מקדימה של ' + (image ? 'רקע אישי' : scenes[scene])}
          />
          <div className="creation-toolbar creation-scenes">
            {(Object.keys(scenes) as Scene[]).map((k) => (
              <button key={k} aria-pressed={!image && scene === k} onClick={() => chooseScene(k)}>
                <span aria-hidden="true" className={'scene-sample scenery-' + k} />
                {scenes[k]}
              </button>
            ))}
          </div>
          {room.isHost && (
            <label className="creation-upload" aria-busy={upload.busy}>
              <span>{upload.busy ? 'מכינים את התמונה…' : 'העלאת תמונת רקע'}</span>
              <input type="file" aria-label="העלאת תמונת רקע" accept="image/jpeg,image/png,image/webp" disabled={upload.busy}
                onChange={async (event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (!file) return;
                  chooseScene();
                  const request = generation.current;
                  setUpload({ busy: true, error: '' });
                  try {
                    const decoded = await readBackground(file);
                    if (request !== generation.current) return;
                    setDraft(decoded);
                    setUpload({ busy: false, error: '' });
                  } catch (error) {
                    if (request !== generation.current) return;
                    setUpload({ busy: false, error: error instanceof Error && /^[א-ת]/.test(error.message)
                      ? error.message : 'לא הצלחנו לפתוח את התמונה. כדאי לנסות קובץ אחר.' });
                  }
                }} />
            </label>
          )}
          {upload.error && <p role="alert">{upload.error}</p>}
          <small role="status">
            {!draft && !selected
              ? 'הרקע הנוכחי הוא ' + (image ? 'רקע אישי' : scenes[scene])
              : 'תצוגה מקדימה בלבד. הרקע יתחלף לאחר ההחלה.'}
          </small>
          <button
            className="creation-apply"
            disabled={upload.busy || (!draft && !selected)}
            onClick={async () => {
              if (draft) {
                if (await send({ op: 'uploadBackdrop', image: draft })) {
                  setDraft('');
                  setSelected(undefined);
                }
              } else if (!image && await send({ op: 'scene', value: scene })) setSelected(undefined);
            }}
          >
            החלת הרקע
          </button>
          <div className="creation-row">
            <button
              onClick={() => {
                setPaint(false)
                chooseScene();
              }}
            >
              ביטול
            </button>
            <button onClick={() => { chooseScene(); void send({ op: 'scene', value: 'studio' }); }}>איפוס רקע</button>
          </div>
        </>
      ) : (
        <p>בחירת רקע מוכן זמינה לשחקנים שעל הבמה.</p>
      )}
      {mayPaint && (
        <button className="creation-paint" onClick={() => { chooseScene(); setPaint(true); }}>
          יצירת רקע
        </button>
      )}
    </>
  )
}
function ChairPanel({ room, send }: Panel) {
  const chair = room.director.chair
  const [name, setName] = useState(chair.name)
  const [actor, setActor] = useState(chair.actor || '')
  const actors = room.people.filter(
    (p) => p.online && !p.isHost && (p.stage || room.director.cast.some((q) => q.id === p.id)),
  )
  const actorId = actors.some((p) => p.id === actor) ? actor : ''
  useEffect(() => {
    setActor(chair.actor || '')
  }, [chair.actor])
  useEffect(() => {
    setName(chair.name)
  }, [chair.name])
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
  )
}
export function CreativePanel({
  room,
  send,
  section,
}: {
  room: Snapshot
  send: Send
  section: Section
}) {
  const d = room.director
  const [paint, setPaint] = useState(false)
  const paintingAllowed =
    section === 'background' &&
    d?.stageOpen &&
    room.status === 'active' &&
    !d.activityPaused &&
    (room.isHost || (can(d, room.selfId, 'draw') && can(d, room.selfId, 'background')))
  useEffect(() => {
    if (!paintingAllowed) setPaint(false)
  }, [paintingAllowed])
  if (!d) return null
  const key = section === 'drawing' ? 'draw' : section
  const allowed = room.isHost || (key !== 'chair' && can(d, room.selfId, key))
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
    )
  return (
    <section
      className={'creative-panel' + (paint && paintingAllowed ? ' is-painting' : '')}
      aria-label={labels[section]}
    >
      {!room.isHost && <h3>{labels[section]}</h3>}
      {section === 'drawing' && access}
      {room.isHost && section === 'drawing' && (
        <small>העיפרון המשותף מופיע רק אצל מי שעל הבמה ויש לו אישור לצייר. אפשר לבדוק גם את ההרשאה האישית.</small>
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
  )
}
