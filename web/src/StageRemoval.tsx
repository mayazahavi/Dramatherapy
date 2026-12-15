import { useEffect, useLayoutEffect, useState } from 'react'
import { can, direct, type DrawStroke } from './director'
import { drawingKey, inkMatrices, type Mark } from './inkGeometry'
import type { Snapshot, useRoom } from './room'
import { catalog, type Kind } from './CreativeArt'
import './stage-removal.css'

type Target = { id: string; label: string; remove: () => void; immediate?: boolean }
const labels = { rect: 'מלבן', oval: 'אליפסה', line: 'קו', brush: 'קו', eraser: '' }

// Use the same normalized coordinates and group transforms as Ink and StrokeArt.
// A wide invisible hit area keeps hairlines selectable by touch.
function hitPath({ points, tool }: Mark) {
  const [x, y] = points[0], [u, v] = points[points.length - 1]
  if (tool === 'rect') return `M${x},${y} H${u} V${v} H${x} Z`
  if (tool === 'oval') {
    const r = Math.abs(x-u)/2 + ',' + Math.abs(y-v)/2
    return `M${x},${(y+v)/2} a${r} 0 1 0 ${u-x},0 a${r} 0 1 0 ${x-u},0 Z`
  }
  if (tool === 'line') return 'M' + [x,y] + ' L' + [u,v]
  return 'M' + points.join(' L') + ' l0.001,0.001'
}

function useRemoval(items: Target[], pencilActive = false) {
  const [selection, select] = useState<string | null>(null)
  // A pending erasure belongs to the current tool. Closing the pencil must
  // restore the stage immediately, without deleting the highlighted stroke.
  useLayoutEffect(() => { select(null) }, [pencilActive])
  const active = selection !== null && items.length > 0
  const selected = items.find(item => item.id === selection)
  const cancel = () => select(null)
  const remove = () => {
    if (!selected) return
    cancel()
    selected.remove()
  }
  useEffect(() => {
    if (!active) { select(null); return }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') select(null)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [active])

  const pick = (id?: string) => {
    const item = active && items.find(t => t.id === id)
    if (!item) return
    return {
      'aria-label': 'בחירת ' + item.label + ' להסרה',
      'aria-pressed': selected === item,
      onClick: () => {
        if (!item.immediate) return select(item.id)
        cancel()
        item.remove()
      },
    }
  }
  const layer = (lines: (Mark & { id?: string })[], pencil = false) => {
    if (!active || !lines.length) return null
    const transforms = inkMatrices(lines, 900, 490, true)
    return (
      <svg className={'removal-hits' + (pencil ? ' pencil-hits' : '')}
        viewBox="0 0 100 100" preserveAspectRatio="none">
        {lines.map((line, index) => {
          const props = pick(line.id)
          if (!props) return null
          const matrix = transforms.get(drawingKey(line))
          return (
            <path key={line.id} {...props} aria-label={props['aria-label'] + ' ' + (index + 1)}
              role="button" tabIndex={0} d={hitPath(line)}
              transform={matrix ? 'matrix(' + matrix.join(' ') + ')' : undefined}
              vectorEffect="non-scaling-stroke"
              pointerEvents={line.tool === 'oval' || line.tool === 'rect' ? 'all' : 'stroke'}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  props.onClick()
                }
              }} />
          )
        })}
      </svg>
    )
  }
  const controls = items.length > 0 && (
    <div className="stage-removal" role="group" aria-label="הסרה מהבמה" dir="rtl">
      {!active ? (
        <button type="button" onClick={() => select('')}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7" />
          </svg>
          מחיקה מהבמה
        </button>
      ) : (
        <>
          {selected ? (
            <button type="button" className="confirm-removal" onClick={remove}>
              הסרת {selected.label}
            </button>
          ) : <span role="status">בחרו פריט על הבמה</span>}
          <button type="button" onClick={cancel}>ביטול מחיקה</button>
        </>
      )}
    </div>
  )
  return { active, controls, pick, layer }
}

export function useStageRemoval(room?: Snapshot, send?: ReturnType<typeof useRoom>['command'], pencilActive = false) {
  const items: Target[] = []
  if (room && send) {
    const { director: d, selfId, isHost, workshop } = room
    const allowed = (key: 'draw' | 'background' | 'props') => isHost || can(d, selfId, key)
    const onStage = room.people.some(person => person.id === selfId && person.stage)
    if (allowed('draw') && (isHost || onStage)) {
      for (const { id, author } of workshop?.strokes ?? []) {
        if (id && (isHost || author === selfId))
          items.push({ id, label: 'קו', remove: () => void send({ op:'workshop', action:'removeStroke', id }) })
      }
    }
    if (allowed('draw')) {
      for (const { id, tool, author, independent } of d.drawings.find(q => !q.target)?.strokes ?? []) {
        if (id && tool !== 'eraser' && (independent || allowed('background')) && (isHost || author === selfId))
          items.push({ id, label: labels[tool], remove: () => void send(direct('removeMark', { id })) })
      }
    }
    for (const { id, target, kind, owner, rev, locked } of d.props) {
      if (!target && allowed('props') && (isHost || (!locked && owner === selfId)))
        items.push({ id, label: catalog[kind as Kind], remove: () => void send(direct('removeProp', { id, rev })) })
    }
    if (isHost && d.chair.visible)
      items.push({ id: 'chair', label: 'כיסא', immediate: true, remove: () => void send(direct('chair', { visible:false, name:'' })) })
  }
  return useRemoval(items, pencilActive)
}

export function DraftRemoval({ lines, room, change }: {
  lines: DrawStroke[]; room: Snapshot; change: (next: DrawStroke[]) => void
}) {
  const indexed = lines.map((line, i) => ({ ...line, id: String(i) }))
  const erase = useRemoval(indexed.flatMap(({ id, tool, author }, i) =>
    tool === 'eraser' || (author && !room.isHost && author !== room.selfId) ? [] : [{
      id, label: labels[tool], remove: () => change(lines.filter((_, j) => j !== i)),
    }]))
  return <div className="draft-removal">{erase.layer(indexed)}{erase.controls}</div>
}
