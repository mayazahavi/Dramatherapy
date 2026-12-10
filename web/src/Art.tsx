import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Portrait } from './Portrait';
import type { Scene, Person } from './room';
import { WorkshopScene, Paper, type Drawing, type WorkshopState } from './Workshop';

export const colorSets = [
  ['#b0cbc6', '#466c6d'],
  ['#f2c6ac', '#945340'],
  ['#c9c5e7', '#60588a'],
  ['#e6d294', '#836725'],
  ['#acc9e3', '#3e6885'],
  ['#e2b7c6', '#91556a'],
  ['#c2d4a3', '#526d3e'],
  ['#e4c391', '#906037'],
];
export function colorNumber(id: string, roster: Person[]) {
  return (
    Math.max(
      0,
      roster.findIndex((p) => p.id === id),
    ) % colorSets.length
  );
}
export function Mark() {
  return (
    <svg className="mark" aria-hidden="true" viewBox="0 0 112 88" width="48" height="38">
      <g strokeLinejoin="round" strokeLinecap="round">
        <g transform="rotate(15 75 43)">
          <path
            d="M49 10Q76 17 102 10V37Q101 64 76 73Q50 64 49 37Z"
            fill="#f3ac40"
            stroke="#fffcf0"
            strokeWidth="4"
          />
          <path d="M76 17Q88 17 99 13V37Q98 61 76 70Z" fill="#e78635" />
          <path
            d="M59 32q5 5 10 0m13 0q5 5 10 0M66 55q10-11 20 0"
            stroke="#fff9e6"
            fill="none"
            strokeWidth="4"
          />
        </g>
        <g transform="rotate(-15 36 46)">
          <path
            d="M7 14Q34 22 63 14V42Q62 70 35 80Q8 70 7 42Z"
            fill="#8861b7"
            stroke="#fffbf4"
            strokeWidth="4"
          />
          <path d="M35 20Q48 20 61 17V42Q59 69 35 77Z" fill="#603a8d" />
          <path
            d="M17 39q6-6 12 0m12 0q6-6 12 0M22 53Q35 74 48 53Q35 58 22 53Z"
            stroke="#fffaf2"
            fill="#fffaf2"
            strokeWidth="4"
          />
        </g>
      </g>
    </svg>
  );
}
const paths = {
  people:
    'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M8.5 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm8 1a4 4 0 0 1 0 7.5m1 3A5 5 0 0 1 22 20v1',
  tools: 'M3 4h18v15H3ZM3 5q8 5 0 12m18-12q-8 5 0 12M5 5q7 8 14 0M1 21h22',
  picture: 'M3 4h18v16H3ZM4 17l5-5 3 3 4-5 5 6M9 8a1 1 0 1 0 0 .01Z',
  guide: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14',
  panel: 'M3 4h18v16H3Zm11 0v16M6 9l3 3-3 3',
  pencil: 'm4 16 12-12 4 4-12 12-5 1 1-5ZM14 6l4 4M4 16l4 4',
  link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  expand: 'M14 4h6v6M20 4 10 14M11 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-6',
  left: 'M21 12H4m7-7-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  camera: 'M3 6h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm12 4 7-4v12l-7-4',
  mic: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v3m-4 0h8',
  exit: 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  pause: 'M8 5v14M16 5v14',
  play: 'M6 4v16l13-8Z',
  reset: 'M3 4v6h6M3 10a9 9 0 1 1 2 8',
  lock: 'M6 10h12a1 1 0 0 1 1 1v9H5v-9a1 1 0 0 1 1-1Zm2 0V7a4 4 0 0 1 8 0v3m-4 4v2',
  close: 'M6 6l12 12M6 18 18 6',
  swap: 'M3 8h17l-4-4M21 16H4l4 4',
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      className="icon"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export const sceneNames: Record<Scene, string> = {
  studio: 'במה פתוחה',
  classroom: 'כיתה',
  garden: 'גן',
};
function Backdrop({ scene }: { scene: Scene }) {
  if (scene === 'studio') return null;
  return <div className={'backdrop ' + scene} aria-hidden="true" />;
}
function Actor({
  person: p,
  index,
  children,
  position,
  reverse,
  preview,
  workshop: s,
  move,
}: {
  person: Person;
  index: number;
  children: ReactNode;
  position: CSSProperties;
  reverse: boolean;
  preview: boolean;
  workshop?: WorkshopState;
  move?: (xy: [number, number]) => void;
}) {
  const drag = useRef<{
    pointer: number;
    x: number;
    y: number;
    dx: number;
    dy: number;
    box: DOMRect;
  } | null>(null);
  const [offset, setOffset] = useState<[number, number] | null>(null);
  const transient = move ? offset : null;
  const bound = (n: number) => Math.max(0, Math.min(100, n));
  function relative(x: number, y: number, box: DOMRect): [number, number] {
    return [
      Math.round(bound((((x - box.left) / box.width) * 100 - 10) / 0.8)),
      Math.round(
        bound((((y - box.top) / box.height) * 100 - (p.stage ? 27 : 15)) / (p.stage ? 0.43 : 0.68)),
      ),
    ];
  }
  const cloth = s?.cloth[p.id];
  const marker =
    s?.turn === p.id
      ? s.mode === 'warmup'
        ? 'כדור'
        : 'תור'
      : s?.mode === 'scene'
        ? s.double === p.id
          ? 'כפיל'
          : s.lead === p.id
            ? 'מספר הסיפור'
            : s.cast.includes(p.id)
              ? 'שחקן מסייע'
              : ''
        : '';
  const [light, dark] = colorSets[index];
  return (
    <div
      className={[
        'studio-person',
        move ? 'movable' : '',
        transient ? 'drag-active' : '',
        preview ? 'preview-person' : 'actor',
        p.stage ? 'onstage' : 'seated',
        p.isHost ? 'facilitator' : '',
        reverse ? 'reverse' : '',
      ].join(' ')}
      style={
        {
          ...position,
          ...(transient
            ? {
                left: 10 + transient[0] * 0.8 + '%',
                top: (p.stage ? 27 : 15) + transient[1] * (p.stage ? 0.43 : 0.68) + '%',
              }
            : {}),
          '--actor-color': light,
          '--body-color': dark,
        } as CSSProperties
      }
      role={move ? 'group' : undefined}
      tabIndex={move ? 0 : undefined}
      aria-label={move ? 'הזזת ' + p.name + ' בגרירה או במקשי החצים' : undefined}
      onPointerDown={(e) => {
        if (!move || !e.isPrimary || e.button !== 0) return;
        const el = e.currentTarget,
          rect = el.getBoundingClientRect(),
          box = el.parentElement!.getBoundingClientRect();
        drag.current = {
          pointer: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          dx: rect.left + rect.width / 2 - e.clientX,
          dy: rect.top + rect.height / 2 - e.clientY,
          box,
        };
        el.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!move || !d || d.pointer !== e.pointerId || Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3)
          return;
        setOffset(relative(e.clientX + d.dx, e.clientY + d.dy, d.box));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (d && d.pointer === e.pointerId && move && Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 3)
          move(relative(e.clientX + d.dx, e.clientY + d.dy, d.box));
        drag.current = null;
        setOffset(null);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
        setOffset(null);
      }}
      onKeyDown={(e) => {
        const directions: Record<string, number[]> = {
          ArrowLeft: [-5, 0],
          ArrowRight: [5, 0],
          ArrowUp: [0, -5],
          ArrowDown: [0, 5],
        };
        const delta = directions[e.key];
        if (!move || !delta) return;
        e.preventDefault();
        const el = e.currentTarget,
          rect = el.getBoundingClientRect(),
          box = el.parentElement!.getBoundingClientRect();
        const [x, y] =
          s?.positions[p.id] || relative(rect.left + rect.width / 2, rect.top + rect.height / 2, box);
        move([bound(x + delta[0]), bound(y + delta[1])]);
      }}
    >
      <div className="figure" style={{ '--body-scale': p.size } as CSSProperties}>
        {p.stage && (
          <svg className="body" viewBox="0 0 110 122" aria-hidden="true">
            <g strokeLinecap="round" strokeLinejoin="round" fill="none">
              <path
                d="M56 62 Q42 83 33 109L22 109M56 62Q62 79 81 106L91 105"
                stroke="#333b46"
                strokeWidth="5"
              />
              <path
                d="M54 19Q34 27 18 53 M54 19Q69 29 79 34L98 19"
                stroke="var(--body-color)"
                strokeWidth="5"
              />
              <path d="M55 1Q53 33 56 62" stroke="var(--body-color)" strokeWidth="5.6" />
              {cloth && (
                <path
                  d="M38 13q17 8 35-2L63 26 74 62 60 66 50 25 38 22Z"
                  fill={cloth}
                  stroke="#fff"
                  strokeWidth="1.5"
                />
              )}
            </g>
          </svg>
        )}
        <div className="face">
          {p.simulated ? (
            <Portrait index={index} />
          ) : (
            <span aria-hidden="true">{p.name.trim().slice(0, 1)}</span>
          )}
          {children}
        </div>
        {cloth && !p.stage && <i className="ribbon" style={{ background: cloth }} />}
        {marker && <strong className="marker">{marker}</strong>}
      </div>
      <div className="actor-name" title={[p.name, p.role].filter(Boolean).join(' · ')}>
        <bdi>{p.name}</bdi>
        {(p.role || (p.isHost && p.name !== 'מנחה')) && (
          <small>
            <bdi>{p.role || (p.isCoHost ? 'מנחה נוסף' : 'מנחה')}</bdi>
          </small>
        )}
        {!preview && !p.online && <small>מנותק</small>}
      </div>
    </div>
  );
}
export function Stage({
  people,
  scene,
  video,
  preview = false,
  center,
  workshop,
  movement,
  drawing,
}: {
  people: Person[];
  scene: Scene;
  video: (id: string) => ReactNode;
  preview?: boolean;
  center?: ReactNode;
  workshop?: WorkshopState;
  drawing?: Drawing;
  movement?: { selfId: string; host: boolean; commit: (id: string, xy: [number, number]) => void };
}) {
  const s = workshop?.enabled ? workshop : undefined;
  const present = people.filter((p) => p.online),
    cast = present.filter((p) => p.stage),
    seats = present.filter((p) => !p.stage);
  const locate = (p: Person): [number, number] => {
    const i = (p.stage ? cast : seats).indexOf(p);
    const angle = (Math.PI * 2 * i) / Math.max(1, seats.length) - Math.PI / 2;
    const free = s?.positions[p.id];
    if (free) return [10 + free[0] * 0.8, (p.stage ? 27 : 15) + free[1] * (p.stage ? 0.43 : 0.68)];
    if (cast.length && !p.stage) {
      // Keep a common, upright audience arc on every device. Equal spacing on
      // the horizontal axis protects the side seats on smaller screens.
      const spread = Math.min(1, 0.5 + seats.length * 0.09);
      const u = seats.length === 1 ? 0 : (1 - (2 * i) / (seats.length - 1)) * spread;
      return [50 + 41 * u, 48 + 41 * Math.sqrt(1 - u * u)];
    }
    const x = p.stage ? (cast.length === 1 ? 50 : 36 + 28 * i) : 50 - 33 * Math.cos(angle);
    const y = p.stage ? 48 : 50 + 31 * Math.sin(angle);
    return [x, y];
  };
  return (
    <div
      data-crowded={seats.length >= 8 || undefined}
      className={'theater ' + (preview ? 'preview ' : '') + (cast.length ? 'performing' : 'circle')}
      role="group"
      aria-label={'במה משותפת בסצנת ' + sceneNames[scene]}
    >
      <div className="floor">
        <Backdrop scene={scene} />
        <WorkshopScene workshop={workshop} />
        {drawing && <Paper drawing={drawing} />}
        {!drawing && !cast.length && !workshop?.strokes.length && center}
      </div>
      {present.map((p) => {
        const i = cast.indexOf(p);
        let [x, y] = locate(p);
        const target = s?.double === p.id && present.find((q) => q.id === s.doubleTarget);
        if (target) {
          const [a, b] = locate(target);
          x = a >= 50 ? Math.max(12, a - 14) : Math.min(88, a + 14);
          y = Math.max(16, b - 13);
        }
        const faceSize = cast.length ? Math.min(9, 81 / seats.length) : Math.min(14, 87 / seats.length);
        return (
          <Actor
            workshop={s}
            move={
              !drawing && s?.free && movement && (movement.host || movement.selfId === p.id) && !target
                ? (xy) => movement.commit(p.id, xy)
                : undefined
            }
            key={p.id}
            person={p}
            index={colorNumber(p.id, people)}
            reverse={p.stage && i === 1}
            preview={preview}
            position={
              {
                left: x + '%',
                top: y + '%',
                '--avatar': (p.stage ? 15 : faceSize) + 'cqw',
                zIndex: target ? 3 : 4,
              } as CSSProperties
            }
          >
            {video(p.id)}
          </Actor>
        );
      })}
    </div>
  );
}
const guests = ['שקד', 'אור', 'גל', 'נועם', 'טל', 'יובל'];
export function Preview() {
  const [pair, setPair] = useState(true);
  const people: Person[] = guests.map((name, i) => ({
    id: String(i),
    name,
    isHost: i === 0,
    isCoHost: false,
    online: true,
    supervising: i === 0,
    mediaLost: false,
    stage: pair && (i === 1 || i === 2),
    role: pair ? (i === 1 ? 'מורה' : i === 2 ? 'תלמיד' : '') : '',
    size: 1,
    simulated: true,
  }));
  return (
    <div className="preview-area">
      <div className="preview-top">
        <span>תצוגה מקדימה</span>
        <div role="group" aria-label="סידור הבמה">
          <button aria-pressed={!pair} onClick={() => setPair(false)}>
            מעגל
          </button>
          <button aria-pressed={pair} onClick={() => setPair(true)}>
            תרגיל בזוג
          </button>
        </div>
      </div>
      <Stage
        people={people}
        scene={pair ? 'garden' : 'studio'}
        preview
        video={() => null}
        center={
          <button className="stage-add" onClick={() => setPair(true)}>
            <Icon name="plus" />
            הצגת תרגיל
          </button>
        }
      />
      <p className="preview-caption">
        {pair ? 'שתי דמויות בתרגיל, שאר הקבוצה צופה מהקהל.' : 'כל הקבוצה במעגל, עם מקום פנוי במרכז.'}
      </p>
    </div>
  );
}
