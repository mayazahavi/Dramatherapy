import { useEffect, useState } from 'react'
import type { Adjustment, Mark } from './inkGeometry'
import type { WorkshopState, Drawing } from './Workshop'
import type { useRoom } from './room'
import './ink-tools.css'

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
  const [width, setWidth] = useState(3)
  const [group, setGroup] = useState(() => crypto.randomUUID())
  const [editing, edit] = useState(false)
  const [busy, pending] = useState(false)
  const mine = strokes.filter(s => s.author === artist)
  const adjusting = editing && !!mine.length
  useEffect(() => {
    edit(false)
    setGroup(crypto.randomUUID())
  }, [active, artist])
  const drawing: Drawing | undefined = active && !adjusting && strokes.length < 60 ? {
    color, width,
    commit: points => void send({op:'workshop', action:'stroke', artist, color, points, group, width}),
  } : undefined
  const controls = adjusting ? <>
    <InkTools lines={mine} pending={busy} change={async (key, adjustment) => {
      pending(true)
      try {
        await send({op:'workshop', action:'transformDrawing', artist, group:key, ...adjustment})
      } finally { pending(false) }
    }}/>
    <button onClick={() => { edit(false); setGroup(crypto.randomUUID()) }}>חזרה לעיפרון</button>
  </> : <>
    <label className="pencil-width">עובי
      <input type="range" aria-label="עובי העיפרון" dir="ltr" min={1} max={12} value={width}
        onChange={e => setWidth(+e.target.value)} />
      <span style={{backgroundColor: color, width, height: width}} />
    </label>
    <button disabled={!mine.length} onClick={() => edit(true)}>גודל וסיבוב</button>
  </>
  return { drawing, controls, adjusting }
}
