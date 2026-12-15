import { useState } from 'react';
import type { Person } from './room';
import type { Send } from './RoomKit';

const sizes = [0.75, 1, 1.25, 1.5];
const descriptions = ['קטן', 'רגיל', 'גדול', 'גדול מאוד'];

export function BodySize({ person, send, label }: { person: Person; send: Send; label?: string }) {
  const index = sizes.indexOf(person.size);
  const change = (value: number) => send({ op: 'size', id: person.id, value });
  return (
    <div className="dt-stack" role="group" aria-label={label ?? 'גודל הדמות של ' + person.name}>
      <div className="body-size" data-size={person.size} dir="ltr">
        <button aria-label="הקטנת הגוף" disabled={index <= 0} onClick={() => change(sizes[index - 1])}>
          −
        </button>
        <output dir="rtl">{descriptions[index]}</output>
        <button
          aria-label="הגדלת הגוף"
          disabled={index === sizes.length - 1}
          onClick={() => change(sizes[index + 1])}
        >
          +
        </button>
      </div>
      <button disabled={person.size === 1} onClick={() => change(1)}>
        חזרה לגודל רגיל
      </button>
    </div>
  );
}

// Local drag preview. Only the released discrete value is sent to the room.
export function BodyHandle({ person, send }: { person: Person; send: Send }) {
  const [open, toggle] = useState(false);
  const [draft, setDraft] = useState<number | null>(null);
  const index = sizes.indexOf(person.size);
  function commit(next: number) {
    setDraft(null);
    if (next !== index && sizes[next]) void send({ op: 'size', id: person.id, value: sizes[next] });
  }
  return (
    <div className="body-handle" onPointerDown={e => e.stopPropagation()}
      onKeyDown={e => {
        if (e.key === 'Escape') { toggle(false); setDraft(null); }
        e.stopPropagation();
      }}>
      <button type="button" aria-expanded={open} aria-label={open ? 'סגירת שינוי הגודל' : 'התאמת גודל הגוף'}
        onClick={() => { toggle(!open); setDraft(null); }}>{open ? '×' : '↕'}</button>
      {open && <input
        type="range" min={0} max={sizes.length - 1} step={1} value={draft ?? index}
        aria-label={'שינוי גודל גוף של ' + person.name}
        aria-orientation="vertical" aria-valuetext={descriptions[draft ?? index]}
        onPointerDown={e => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          setDraft(index);
        }}
        onPointerUp={e => commit(e.currentTarget.valueAsNumber)}
        onPointerCancel={() => setDraft(null)}
        onBlur={() => setDraft(null)}
        onChange={e => draft === null ? commit(e.target.valueAsNumber) : setDraft(e.target.valueAsNumber)}
      />}
      {draft !== null && <output>{descriptions[draft]}</output>}
    </div>
  );
}
