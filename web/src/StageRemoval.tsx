import { type KeyboardEvent as Key, type MouseEvent, useEffect, useLayoutEffect, useState } from 'react'
import { can, direct } from './director'
import { drawingKey, inkMatrices, type Mark } from './inkGeometry'
import type { Snapshot, useRoom } from './room'
import { catalog, type Kind } from './CreativeArt'
import './stage-removal.css'

type Target = { id: string; label: string; remove: () => void }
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
  const [erasing, setErasing] = useState(false)
  const active = erasing && items.length > 0
  const cancel = () => setErasing(false)
  useLayoutEffect(cancel, [pencilActive])
  useEffect(() => {
    if (!active) { cancel(); return }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [active])

  const pick = (id?: string) => {
    const item = active && items.find(t => t.id === id)
    if (!item) return
    return {
      'aria-label': 'מחיקת ' + item.label,
      onClick: () => {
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
  // Start a single removal deliberately. Keep the drawing surface clear at rest.
  const bind = items.length ? {
    tabIndex: 0,
    'aria-keyshortcuts': 'Delete',
    onKeyDown: (event: Key<HTMLDivElement>) => {
      if (event.key === 'Delete' && event.target === event.currentTarget) {
        event.preventDefault()
        setErasing(true)
      }
    },
    onContextMenu: (event: MouseEvent<HTMLDivElement>) => {
      if ((event.target as Element).closest('button, input, select, textarea, video, [role="dialog"]')) return
      event.preventDefault()
      setErasing(true)
    },
  } : undefined
  const controls = active && (
    <div className="stage-removal" role="group" aria-label="הסרה מהבמה" dir="rtl">
      <button type="button" onClick={cancel}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M3 14 14 3l7 7-11 11H7Zm5-5 7 7m-5 5h11" />
        </svg>
        ביטול מחיקה
      </button>
      <span role="status">נוגעים בפריט למחיקה</span>
    </div>
  )
  return { active, controls, pick, layer, bind }
}

export function useStageRemoval(room?: Snapshot, send?: ReturnType<typeof useRoom>['command'], pencilActive = false) {
  const items: Target[] = []
  if (room && send && (room.isHost || !room.director.creationPaused)) {
    const { director: d, selfId, isHost, workshop } = room
    const allowed = (key: 'draw' | 'background' | 'props') => isHost || can(d, selfId, key)
    const onStage = room.people.some(person => person.id === selfId && person.stage)
    if (allowed('draw') && (isHost || onStage)) {
      for (const { id, author, tool } of workshop?.strokes ?? []) {
        if (id && tool !== 'eraser' && (isHost || author === selfId))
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
      items.push({ id: 'chair', label: 'כיסא', remove: () => void send(direct('chair', { visible:false, name:'' })) })
  }
  return useRemoval(items, pencilActive)
}
