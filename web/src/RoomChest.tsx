import { useEffect, useRef, useState } from 'react';
import { active, type Panels } from './RoomKit';
import { can, direct } from './director';
import { WarmupPanel } from './Activities';
import { roundQuestions } from './roundQuestions';
import { catalog, PropArt, type Kind } from './CreativeArt';
import { usePropDrop } from './CreativeProps';
import { choices } from './CreativePanel';
import './roomChest.css';

const objects = { ball: 'משחק כדור', object: 'העברת חפץ דמיוני', stick: 'מקל דיבור' };
type Item = keyof typeof objects;
export function RoomChest({ r, send, go }: Panels) {
  const d = r.director;
  const stage = d.phase === 'stage',
    warm = d.phase === 'warmup';
  const stick = d.warmup === 'stick';
  const [open, show] = useState(warm);
  const [options, configure] = useState(false);
  useEffect(() => {
    if (warm && d.warmup === 'choose') {
      show(true);
      configure(false);
    }
  }, [warm, d.warmup]);
  const from = useRef<{ x: number; y: number } | null>(null);
  const drag = useRef(false);
  const drop = usePropDrop(
    r,
    choices(r).map((p) => p.id),
    (kind, { target, x, y }) => {
      void send(direct('prop', { kind, target, x, y, color: '#854aba', scale: 1, rotation: 0, label: '' }));
      show(false);
    },
  );
  if (r.workshop?.enabled) return null;
  const eligible = active(r).filter((p) => can(d, p.id, 'warmup'));
  const start = (kind: Item, id?: string) => {
    configure(false);
    void send(direct('circleItem', {
      value: kind,
      first: id ?? (kind === 'stick' ? undefined : r.selfId),
      question: kind === 'stick' && warm ? roundQuestions.stick[0] : undefined,
      object: kind === 'object' ? 'כוכב' : undefined,
    }));
    show(false);
  };
  const playing = !stage && !stick && d.warmup !== 'choose';
  return (
    <div
      className="room-chest"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          show(false);
          configure(false);
          drop.cancel();
        }
      }}
    >
      <button
        className="chest-lid"
        aria-expanded={open}
        aria-label="ארגז אביזרים"
        title="ארגז אביזרים"
        onClick={() => {
          show(!open);
          configure(false);
          drop.cancel();
        }}
      >
        <svg
          viewBox="0 0 64 50"
          aria-hidden="true"
          fill="#c87743"
          stroke="#613a30"
          strokeWidth="2.6"
          strokeLinejoin="round"
        >
          <path d="M6 20H58V41Q58 45 54 45H10Q6 45 6 41Z" />
          <path d="M4 20V14Q4 4 16 4H48Q60 4 60 14V20Z" fill="#eda967" />
          <path d="M13 5V44M51 5V44M6 24H58" stroke="#82452b" strokeWidth="4" />
          <rect x="25" y="16" width="14" height="14" rx="3" fill="#ffda78" />
          <path d="M32 21V26" />
        </svg>
      </button>
      {open && (
        <div className={'chest-items' + (stage ? ' prop-shelf' : '')} data-dragging={drop.preview ? true : undefined}>
          {stage ? (
            <>
              {drop.preview}
              {(Object.keys(catalog) as Kind[]).map((k) => (
                <button key={k} {...drop.bind(k, () => {})} aria-pressed={drop.placing === k}>
                  <PropArt kind={k} color="#854aba" />
                  {catalog[k]}
                </button>
              ))}
              <button
                onClick={() => {
                  if (d.chair.visible) go('chair');
                  else void send(direct('chair', { visible: true, x: 50, y: 55 }));
                  show(false);
                }}
              >
                הכיסא הריק
              </button>
            </>
          ) : (
            (Object.keys(objects) as Item[])
              .map((k) => (
                <button
                  key={k}
                  aria-label={objects[k]}
                  title={objects[k]}
                  onPointerDown={(e) => {
                    if (e.button !== 0 || !e.isPrimary) return;
                    drag.current = false;
                    from.current = { x: e.clientX, y: e.clientY };
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    const point = from.current;
                    if (!point) return;
                    const x = e.clientX - point.x,
                      y = e.clientY - point.y;
                    if (Math.hypot(x, y) > 6) drag.current = true;
                    if (drag.current)
                      e.currentTarget.style.setProperty(
                        '--item-position',
                        'translate(' + x + 'px,' + y + 'px)',
                      );
                  }}
                  onLostPointerCapture={(e) => {
                    from.current = null;
                    e.currentTarget.style.removeProperty('--item-position');
                  }}
                  onPointerUp={(e) => {
                    if (!from.current || !drag.current) return;
                    const scene = e.currentTarget.closest('.dt-scene');
                    const under = document.elementsFromPoint(e.clientX, e.clientY);
                    if (
                      !scene ||
                      !under.includes(scene) ||
                      under.includes(e.currentTarget.closest('.room-chest')!)
                    )
                      return;
                    const id = under
                      .find((node) => node.matches('.studio-person[data-id]'))
                      ?.getAttribute('data-id');
                    if (id && id !== r.selfId && !eligible.some((p) => p.id === id)) return;
                    start(k, id || undefined);
                  }}
                  onClick={(e) => {
                    if (!e.detail || !drag.current) start(k);
                  }}
                >
                  <PropArt
                    kind={k === 'stick' ? 'stick' : k === 'object' ? 'star' : 'ball'}
                    color={k === 'ball' ? '#dc5645' : '#d79132'}
                  />
                  {k === 'ball' ? 'כדור' : k === 'object' ? 'חפץ דמיוני' : 'מקל דיבור'}
                </button>
              ))
          )}
          {warm && (
            <>
              {(['theatre', 'motion'] as const).map((value) => (
                <button
                  key={value}
                  className="warm-exercise"
                  onClick={() => {
                    void send(direct('warmup', { value }));
                    configure(false);
                    show(false);
                  }}
                >
                  {value === 'theatre' ? 'אלתור' : 'תנועה והבעות'}
                </button>
              ))}
            </>
          )}
        </div>
      )}
      {stick && <button onClick={() => send(direct('putAway'))}>החזרת המקל</button>}
      {playing && open && <button onClick={() => send(direct('putAway'))}>החזרה לארגז</button>}
      {playing && !open && (
        <button
          aria-expanded={options}
          onClick={() => {
            configure(!options);
            show(false);
          }}
        >
          {['ball', 'object'].includes(d.warmup) ? 'אפשרויות מסירה' : d.warmup === 'motion' ? 'תנועות והבעות' : 'אפשרויות אלתור'}
        </button>
      )}
      {options && playing && (
        <div className="chest-settings dt-stack">
          <button onClick={() => configure(false)}>סגירה</button>
          <WarmupPanel key={d.warmup} r={r} send={send} />
        </div>
      )}
    </div>
  );
}
