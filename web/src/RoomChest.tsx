import { useEffect, useRef, useState } from 'react';
import { active, type Panels } from './RoomKit';
import { can, direct } from './director';
import { WarmupPanel } from './Activities';
import { catalog, PropArt, type Kind } from './CreativeArt';
import { usePropDrop } from './CreativeProps';
import './roomChest.css';

const objects = { ball: 'משחק כדור', object: 'העברת חפץ דמיוני', stick: 'מקל דיבור' };
type Item = keyof typeof objects;

function ChestArt({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 180 124" aria-hidden="true" className="chest-art">
      <ellipse cx="90" cy="112" rx="81" ry="9" fill="#493322" opacity=".19" />
      {open ? (
        <>
          <path d="M18 64 29 12 Q90 2 151 12 L162 64Z" fill="#a97447" stroke="#66452f" strokeWidth="2" />
          <path d="M27 57 36 19 Q90 12 144 19 L153 57Z" fill="#e5b987" stroke="#95663e" />
          <path d="M12 70 27 49H153L168 70Z" fill="#68452e" stroke="#66452f" strokeWidth="2" />
        </>
      ) : (
        <path d="M12 70V49Q12 29 36 27H144Q168 29 168 49V70Z" fill="#e2ad74" stroke="#66452f" strokeWidth="2" />
      )}
      <path d="M12 70H168L159 108H21Z" fill="#b77e49" stroke="#66452f" strokeWidth="2" />
      <path d="M15 82H165M18 96H162" stroke="#8b5c38" />
      <path d="M31 71L34 107M149 71L146 107" stroke="#e0ad76" strokeWidth="8" />
      <rect x="79" y="74" width="22" height="15" rx="3" fill="#f4ce79" stroke="#8b5c38" />
    </svg>
  );
}

export function RoomChestView() {
  return (
    <div className="room-chest physical-chest chest-view" role="img" aria-label="ארגז אביזרים">
      <div className="chest-lid"><ChestArt open={false} /></div>
    </div>
  );
}
export function RoomChest({ r, send, go }: Panels) {
  const d = r.director;
  const stage = d.phase === 'stage',
    warm = d.phase === 'warmup',
    sharing = d.phase === 'sharing';
  const stick = sharing && r.tools?.talkingStick;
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
    r.people.filter((p) => p.stage).map((p) => p.id),
    (kind, { target, x, y }) => {
      void send(direct('prop', { kind, target, x, y, color: '#854aba', scale: 1, rotation: 0, label: '' }));
      show(false);
    },
  );
  if (r.workshop?.enabled) return null;
  const eligible = (kind: Item) => active(r).filter((p) => kind === 'stick' || can(d, p.id, 'warmup'));
  const start = (kind: Item, id?: string) => {
    const people = eligible(kind);
    const first = id ?? (people.find((p) => !p.simulated) ?? people[0])?.id;
    if (!first) return;
    configure(false);
    if (kind === 'stick') {
      void send(
        direct('phase', {
          value: 'sharing',
          first,
          stick: true,
          question: sharing ? d.question : 'מה אני לוקח מהמפגש?',
        }),
      );
    } else void send(direct('warmup', { value: kind, first, object: 'כוכב' }));
    show(false);
  };
  const playing = warm && d.warmup !== 'choose';
  return (
    <div
      className={"room-chest physical-chest" + (open ? " chest-open" : "")}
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
        <ChestArt open={open} />
      </button>
      {open && (
        <div className={'chest-items' + (stage ? ' prop-shelf' : '')}>
          {stage && (
            <>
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
              <button onClick={() => go('props')}>עיצוב אביזר</button>
            </>
          )}
          <div className="chest-activity-items">
            {(Object.keys(objects) as Item[])
              .map((k) => (
                <button
                  key={k}
                  disabled={!eligible(k).length}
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
                    if (id && !eligible(k).some((p) => p.id === id)) return;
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
              ))}
          </div>
          {warm && (
            <details>
              <summary>עוד</summary>
              {(['theatre', 'motion'] as const).map((value) => (
                <button
                  key={value}
                  onClick={() => {
                    void send(direct('warmup', { value, first: eligible('ball')[0]?.id }));
                    configure(true);
                    show(false);
                  }}
                >
                  {value === 'theatre' ? 'אלתור' : 'תנועה והבעות'}
                </button>
              ))}
            </details>
          )}
        </div>
      )}
      {stick && <button onClick={() => send({ op: 'session', action: 'releaseStick' })}>החזרת המקל</button>}
      {playing && open && <button onClick={() => send(direct('putAway'))}>החזרה לארגז</button>}
      {playing && !open && (
        <button
          aria-expanded={options}
          onClick={() => {
            configure(!options);
            show(false);
          }}
        >
          {['ball', 'object'].includes(d.warmup) ? 'אפשרויות מסירה' : 'הנחיית התרגיל'}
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
