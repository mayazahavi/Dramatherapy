import { useEffect, useState } from 'react'
import type { Adjustment, Mark } from './inkGeometry'
import type { WorkshopState, Drawing } from './Workshop'
import type { useRoom } from './room'
import './ink-tools.css'

const tools = { brush: 'מברשת', eraser: 'מחק', line: 'קו', rect: 'מלבן', oval: 'אליפסה' };
const toolPaths = {
  brush: 'M10 14 18 4q3-3 3 1L14 16M9 14c-5 0-3 5-7 6 9 2 12-4 7-6Z',
  eraser: 'M3 14 14 3l7 7-11 11H7Zm5-5 7 7m-5 5h11',
  line: 'M5 18 19 5M5 18v1m14-15v1',
  rect: 'M4 5h16v14H4Z',
  oval: 'M21 12a9 7 0 1 1-18 0 9 7 0 1 1 18 0',
};
export type PenTool = keyof typeof tools
export function PenButtons({ tool, setTool, compact = true }: {
  tool: PenTool
  setTool: (tool: PenTool) => void
  compact?: boolean
}) {
  return (
    <>
      {(Object.keys(tools) as PenTool[]).map((k) => (
        <button key={k} type="button" aria-pressed={k === tool} onClick={() => setTool(k)}>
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
          {compact && k === 'brush' ? 'טוש' : tools[k]}
        </button>
      ))}
    </>
  )
}

type Lines = WorkshopState['strokes']
type Props = {
  lines: Mark[]
  change: (group: string, values: Adjustment) => void
  pending?: boolean
}
export function InkTools({lines, change, pending}: Props) {
  const [chosen, choose] = useState('')
  const groups = [...new Set(lines.map(line => line.group ?? 'legacy'))]
  const group = groups.includes(chosen) ? chosen : groups.at(-1)
  const mark = lines.find(line => (line.group ?? 'legacy') === group)
  if (!group || !mark) return null
  const { scale = 1, rotation = 0 } = mark
  const turn = (by: number) => ((rotation + by + 540) % 360) - 180
  return (
    <div className="ink-controls" role="group" aria-label="גודל וסיבוב הציור">
      {groups.length > 1 && <select aria-label="בחירת ציור לעריכה" value={group} onChange={e => choose(e.target.value)}>
        {groups.map((g,i) => <option value={g} key={g}>ציור {i + 1}</option>)}
      </select>}
      <div className="ink-pair" dir="ltr">
        <button type="button" aria-label="הקטנת הציור" disabled={pending || scale <= 0.25}
          onClick={() => change(group, {scale: scale - 0.25, rotation})}>−</button>
        <output aria-label="גודל הציור">{Math.round(scale * 100)}%</output>
        <button type="button" aria-label="הגדלת הציור" disabled={pending || scale >= 3}
          onClick={() => change(group, {scale: scale + 0.25, rotation})}>+</button>
      </div>
      <div className="ink-pair" dir="ltr">
        <button type="button" aria-label="סיבוב הציור שמאלה" disabled={pending}
          onClick={() => change(group, {scale, rotation: turn(-15)})}>↶</button>
        <output aria-label="זווית הציור">{rotation}°</output>
        <button type="button" aria-label="סיבוב הציור ימינה" disabled={pending}
          onClick={() => change(group, {scale, rotation: turn(15)})}>↷</button>
      </div>
      <button type="button" disabled={pending || (scale === 1 && rotation === 0)}
        onClick={() => change(group, {scale: 1, rotation: 0})}>איפוס גודל וסיבוב</button>
    </div>
  )
}

export function usePencil(active: boolean, artist: string, color: string, strokes: Lines,
  send: ReturnType<typeof useRoom>['command']) {
  const [brushWidth, setBrushWidth] = useState(3)
  const [eraserWidth, setEraserWidth] = useState(10)
  const [tool, setTool] = useState<PenTool>('brush')
  const erasing = tool === 'eraser'
  const width = erasing ? eraserWidth : brushWidth
  const [group, setGroup] = useState(() => crypto.randomUUID())
  const [editing, edit] = useState(false)
  const [busy, pending] = useState(false)
  const mine = strokes.filter(s => s.author === artist)
  const marks = mine.filter(s => s.tool !== 'eraser')
  const adjusting = editing && !!marks.length
  useEffect(() => {
    edit(false)
    setTool('brush')
    setGroup(crypto.randomUUID())
  }, [active, artist])
  const drawing: Drawing | undefined = active && !adjusting && strokes.length < 60 ? {
    color, width, tool, artist, strokes,
    commit: points => {
      if (erasing && !marks.length) return
      void send({op:'workshop', action:'stroke', artist, color, points, group, width,
        ...(erasing ? { tool } : {})})
    },
  } : undefined
  const controls = adjusting ? <>
    <InkTools lines={marks} pending={busy} change={async (key, adjustment) => {
      pending(true)
      try {
        await send({op:'workshop', action:'transformDrawing', artist, group:key, ...adjustment})
      } finally { pending(false) }
    }}/>
    <button onClick={() => { edit(false); setGroup(crypto.randomUUID()) }}>חזרה לעיפרון</button>
  </> : <>
    <div className="pencil-shapes" role="group" aria-label="בחירת כלי">
      <PenButtons tool={tool} setTool={setTool} />
    </div>
    <label className="pencil-width">{erasing ? 'עובי המחק' : 'עובי'}
      <input type="range" aria-label={erasing ? 'עובי המחק' : 'עובי העיפרון'} dir="ltr" min={1} max={12} value={width}
        onChange={e => (erasing ? setEraserWidth : setBrushWidth)(+e.target.value)} />
      <span style={{backgroundColor: color, width, height: width}} />
    </label>
    <button disabled={!marks.length} onClick={() => edit(true)}>גודל וסיבוב</button>
  </>
  return { drawing, controls, adjusting }
}
