import {
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
  type PointerEvent,
  type KeyboardEvent,
} from 'react';
import { useMediaActivity } from '@stage/media/react';
import { Portrait } from './Portrait';
import { poses } from './Activities';
import { roundQuestions } from './roundQuestions';
import { Icon, colorNumber, colorSets, sceneNames } from './Art';
import { Paper, WorkshopScene, type Drawing, type WorkshopState } from './Workshop';
import { ChairArt, PropArt, catalog, Ink, type Kind } from './CreativeArt';
import { arrange, chairRegion, chairWidth, doubleTargets, handoffPoint, swapButton, unproject, type Point, type Slot } from './stageLayout';
import { can, direct, directs, faceChoices, type Prop } from './director';
import { useBackdrop, type Person, type Snapshot, type Scene, type useRoom } from './room';
import './studio-stage.css';
import './cast-actions.css';
import { StagePopover, PersonTools, ChairTools, ObjectPalette } from './StageDirect';
import { childActions } from './childActions';
import { HeadControl, allowAdultTrial } from './HeadControl';
import { headpiece, propDestination, PropPreview, PropTools, propWidth } from './CreativeProps';
import { useStageRemoval } from './StageRemoval';
import { DrawingMode, editableProp } from './CreativePanel';
type Media = Parameters<typeof useMediaActivity>[0];
type Move = (pos: Point, pointer?: Point) => void | Promise<boolean>;
type StageProps = {
  placingDouble?: boolean;
  room?: Snapshot;
  send?: ReturnType<typeof useRoom>['command'];
  mediaRoom?: Media;
  people: Person[];
  scene: Scene;
  video: (id: string) => ReactNode;
  onChooseRecipient?: (id: string) => void;
  recipientId?: string;
  preview?: boolean;
  center?: ReactNode;
  workshop?: WorkshopState;
  drawing?: Drawing;
  movement?: {
    selfId: string;
    host: boolean;
    select?: (id: string) => void;
    commit: (id: string, xy: Point) => void;
    layout?: { current: Record<string, Point> };
  };
};
const bounded = (n: number) => Math.min(100, Math.max(0, Math.round(n)));
function useMovement(enabled: boolean, start: Point, span: Point, move?: Move, select?: () => void, onStage?: boolean) {
  const held = useRef<{ id: number; x: number; y: number; startMove?: Move; pointer?: Point } | null>(null);
  const [delta, setDelta] = useState<Point>([0, 0]);
  const drop = useRef<Promise<boolean> | null>(null);
  const cancel = () => {
    held.current = null;
    drop.current = null;
    setDelta([0, 0]);
  };
  const adjust = (i: number, v: number) => bounded(start[i] + (v * 100) / Math.max(1, span[i]));
  const limit = (i: number, v: number) =>
    Math.max((-start[i] * span[i]) / 100, Math.min(v, ((100 - start[i]) * span[i]) / 100));
  const active = enabled && Boolean(move);
  useLayoutEffect(() => {
    if (drop.current || held.current) cancel();
  }, [onStage, active]);
  const attrs = active
    ? {
        tabIndex: 0,
        role: 'group',
        onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
          if (!e.isPrimary || e.button !== 0 || drop.current) return;
          e.stopPropagation();
          if (e.currentTarget.hasAttribute('data-prop')) e.currentTarget.focus({ preventScroll: true });
          held.current = { id: e.pointerId, x: e.clientX, y: e.clientY, startMove: move };
          e.currentTarget.setPointerCapture(e.pointerId);
        },
        onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
          const from = held.current;
          if (!from || from.id !== e.pointerId) return;
          e.stopPropagation();
          if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > 3)
            from.pointer = [e.clientX, e.clientY];
          setDelta([limit(0, e.clientX - from.x), limit(1, e.clientY - from.y)]);
        },
        onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
          const from = held.current;
          if (!from || from.id !== e.pointerId) return;
          e.stopPropagation();
          if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > 3) {
            const result = from.startMove?.(
              [adjust(0, e.clientX - from.x), adjust(1, e.clientY - from.y)],
              [e.clientX, e.clientY],
            );
            if (result) {
              // Hold the release position until the new seat arrives. Resetting
              // on pointer-up first would animate back to the old stage slot.
              held.current = null;
              drop.current = result;
              setDelta([limit(0, e.clientX - from.x), limit(1, e.clientY - from.y)]);
              const settle = () => { if (drop.current === result) cancel(); };
              void result.then(settle, settle);
              return;
            }
          } else select?.();
          cancel();
        },
        onPointerCancel: cancel,
        onLostPointerCapture: () => { if (held.current) cancel(); },
        onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
          if (e.key === 'Escape') {
            cancel();
            return;
          }
          if (select && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) select();
            return;
          }
          const byKey: Record<string, Point> = {
            ArrowUp: [0, -4],
            ArrowDown: [0, 4],
            ArrowLeft: [-4, 0],
            ArrowRight: [4, 0],
          };
          const d = byKey[e.key];
          if (!d) return;
          e.stopPropagation();
          e.preventDefault();
          const factor = e.shiftKey ? 0.25 : 1;
          move?.([bounded(start[0] + d[0] * factor), bounded(start[1] + d[1] * factor)]);
        },
      }
    : {};
  return {
    attrs, active, dragging: active && !!held.current, shift: active ? delta : [0, 0],
    pointer: active ? held.current?.pointer : undefined,
  };
}
function StageObject({
  prop,
  chair,
  onChair,
  onProp,
  pick,
  span,
  move,
}: {
  prop?: Prop;
  chair?: Snapshot['director']['chair'];
  onChair?: () => void;
  onProp?: () => void;
  pick?: ReturnType<ReturnType<typeof useStageRemoval>['pick']>;
  span: Point;
  move?: Move;
}) {
  const p = prop || chair!;
  const attached = !!prop?.target,
    head = attached && headpiece(prop!.kind);
  const name = prop ? prop.label || catalog[prop.kind as Kind] : chair!.name || 'הכיסא הריק';
  const [W, H] = span;
  const w = prop ? propWidth(W, H, attached, head, prop.scale) : Math.min(W * 0.98, chairWidth(span)),
    h = chair ? w * 1.21 : w;
  const range: Point = [W - w, Math.max(1, (head ? H * 0.74 : H) - h)];
  const { attrs, active, dragging, shift, pointer } = useMovement(!!move, [p.x, p.y], range, move, onProp ?? onChair);
  const left = w / 2 + (range[0] * p.x) / 100 + shift[0];
  const top = h / 2 + (range[1] * p.y) / 100 + shift[1];
  return (
    <div
      {...attrs}
      role={active || pick ? 'group' : 'img'}
      aria-label={(active ? 'הזזת ' : '') + name}
      title={name}
      data-prop={prop?.id}
      className={[
        'set-object',
        chair ? 'physical-chair' : 'stage-prop',
        attached ? 'attached-prop' : '',
        head ? 'headpiece' : '',
        active ? 'movable' : '',
        dragging ? 'drag-active' : '',
      ].join(' ')}
      style={{ width: w, height: h, left, top }}
    >
      {prop && pointer && <PropPreview kind={prop.kind} color={prop.color} x={pointer[0]} y={pointer[1]} />}
      <div style={{ opacity: prop?.opacity, transform: 'rotate(' + (prop?.rotation || 0) + 'deg)' }}>
        {prop ? <PropArt kind={prop.kind} color={prop.color} /> : <ChairArt />}
      </div>
      {chair?.figure && (
        <svg viewBox="0 0 140 170" className="chair-figure" role="img" aria-label="דמות דמיונית">
          <circle cx="70" cy="27" r="21" fill="#947ab7" stroke="white" strokeWidth="3" />
          <path d="M70 50V98M43 87L70 64 97 87M48 131V98H92V131" fill="none" stroke="#644491" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      {pick && <button type="button" className="pick-object" {...pick} />}
      {(chair || prop?.label) && <span className="set-label">{name}</span>}
    </div>
  );
}

function StickBody({ pose, cloth }: { pose: string; cloth?: string }) {
  return (
    <svg className={'body pose-' + pose} viewBox="0 0 124 130" fill="none" aria-hidden="true">
      <ellipse className="floor-shadow" cx="62" cy="121" rx="48" ry="7" fill="#733050" opacity=".22" />
      <g
        className="puppet"
        stroke="currentColor"
        strokeWidth="7.3"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <g className="upper">
          <path d="M62 0V62" />
          <g className="limb arm-left">
            {pose === 'handsUp' ? (
              <path d="M62 15Q42 29 25 15L4 3m0 0 6-3" />
            ) : (
              <path d="M62 15Q45 22 35 34L18 37m0 0 2-5" />
            )}
          </g>
          <g className="limb arm-right">
            {pose === 'handsUp' ? (
              <path d="M62 15Q82 29 100 15L120 3m0 0-6-3" />
            ) : pose === 'wave' ? (
              <>
                <path d="M62 15Q85 35 105 26" />
                <path className="wrist" d="M105 26 125 3m0 0-1-5m1 5 5-1" />
              </>
            ) : (
              <path d="M62 15Q78 22 84 37L101 46m0 0 3-6" />
            )}
          </g>
          {cloth && (
            <path
              d="M41 15Q60 23 83 13L73 27 84 62Q65 65 51 57L55 26Z"
              fill={cloth}
              stroke="#fff"
              strokeWidth="1"
            />
          )}
        </g>
        <path className="limb leg-left" d="M62 62 42 85 34 119 23 119" />
        <path className="limb leg-right" d="M62 62 81 86 90 119 102 119" />
      </g>
    </svg>
  );
}
const bodyInk = ['#6c2787', '#254d91', '#19716a', '#9a4567', '#854826'];
function useChestReturn(enabled:boolean, putAway:()=>void) {
  const from=useRef<{id:number;x:number;y:number}|null>(null);
  const moved=useRef(false);
  const handlers={
    onPointerDown(e:PointerEvent<HTMLElement>){
      if(!enabled||e.button!==0||!e.isPrimary)return;
      e.stopPropagation();
      moved.current=false;
      from.current={id:e.pointerId,x:e.clientX,y:e.clientY};
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e:PointerEvent<HTMLElement>){
      const a=from.current;
      if(!a||a.id!==e.pointerId)return;
      const x=e.clientX-a.x,y=e.clientY-a.y;
      if(Math.hypot(x,y)>6)moved.current=true;
      if(moved.current)e.currentTarget.style.translate=x+'px '+y+'px';
    },
    onLostPointerCapture(e:PointerEvent<HTMLElement>){
      from.current=null;
      e.currentTarget.style.translate='';
    },
    onPointerUp(e:PointerEvent<HTMLElement>){
      if(!enabled||from.current?.id!==e.pointerId||!moved.current)return;
      const lid=e.currentTarget.closest('.dt-scene')?.querySelector('.chest-lid');
      if(lid && document.elementsFromPoint(e.clientX,e.clientY).includes(lid))putAway();
    },
  };
  return {handlers,moved};
}

function Avatar({
  person: p,
  slot: box,
  stage,
  order,
  index,
  size,
  marker,
  quick,
  choose,
  picked,
  isDouble,
  isLead,
  doubleSource,
  move,
  view,
  activity,
  edit,
  onProp,
  children,
}: {
  person: Person;
  slot: Slot;
  stage: StageProps;
  order: number;
  index: number;
  size: Point;
  marker: string;
  quick?: () => void;
  choose?: () => void;
  picked: boolean;
  isDouble: boolean;
  isLead: boolean;
  doubleSource: boolean;
  move?: Move;
  view: boolean;
  activity: ReturnType<ReturnType<typeof useMediaActivity>>;
  edit: (item: Prop) => Move | undefined;
  onProp: (id:string) => void;
  children: ReactNode;
}) {
  const d = stage.room?.director;
  const stick = useChestReturn(!!stage.room?.isHost, () => void stage.send?.(
    d?.warmup === 'stick' ? direct('putAway') : { op: 'session', action: 'releaseStick' },
  ));
  const [W, H] = size,
    center: Point = [box.x, box.y];
  const select = choose ?? (!p.isHost && stage.movement?.select ? () => stage.movement?.select?.(p.id) : undefined);
  const { attrs, active, dragging, shift } = useMovement(
    !!move,
    unproject(center, box, W, H),
    [W - box.w - 8, H - box.h - 8],
    move,
    select,
    box.stage,
  );
  const body = (box.stage && box.body) || box.compact;
  const costume = box.stage && body && d?.drawings.find((q) => q.target === p.id);
  const items = box.stage && body ? (d?.props.filter((q) => q.target === p.id) ?? []) : [];
  const pose = d?.poses[p.id] || 'neutral';
  const turn = d?.turn === p.id || stage.workshop?.turn === p.id;
  const self = !p.isHost && stage.room?.selfId === p.id;
  const expression = d?.expressionEnabled && d.expressions?.[p.id];
  const motionFace = d?.phase === 'warmup' && d.warmup === 'motion' && faceChoices[d.motionFaces?.[p.id]];
  const suggestSpeaker = d && !stage.room?.isHost && !['ball','object'].includes(d.warmup) &&
    (d.phase === 'checkin' || d.phase === 'sharing' || d.warmup === 'stick');
  const canReceive =
    stage.onChooseRecipient &&
    stage.room?.selfId !== p.id &&
    stage.room?.status === 'active' &&
    d && !d.stageOpen &&
    (suggestSpeaker || (['ball', 'object'].includes(d.warmup) && d.pass !== 'guided')) &&
    !d.catchUntil &&
    d.turn === stage.room.selfId &&
    (stage.room.isHost || can(d, stage.room.selfId, 'warmup')) &&
    !d.activityPaused &&
    !d.warmupPaused &&
    d.passTargets?.includes(p.id);
  const side = stage.workshop?.cloth[p.id];
  const role = box.stage ? d?.cast.find((q) => q.id === p.id)?.role || p.role : '';
  const subtitle = isDouble ? 'כפיל' : role;
  const mic = activity.microphone,
    cam = activity.camera || !!(stage.room?.seeded && !stage.room.demoMedia && children);
  const w = box.face,
    h = box.bodyHeight;
  // Match the neck overlap (4px) and the seated caption overlap (2px).
  const faceOffset = box.stage ? (box.h - w) / 2 - h + (body ? 4 : 0) : 1 - box.label / 2;
  const partName = p.isCoHost ? p.name + ' · נוספת' : p.name;
  const personTitle = [
    partName,
    subtitle,
    marker,
    activity.speaking ? 'מדבר' : '',
    activity.weak ? 'חיבור חלש' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div
      {...attrs}
      {...(!active && choose && !canReceive ? {
        tabIndex: 0,
        role: 'group',
        onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
          if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault();
          e.stopPropagation();
          choose();
        },
      } : {})}
      data-id={p.id}
      data-chosen={picked || undefined}
      data-selectable={(!active && !!choose && !canReceive) || undefined}
      onClick={e => {
        if (!active && choose && !canReceive && !(e.target as Element).closest('button,input,.set-object')) choose();
      }}
      data-self={self || undefined}
      data-local={stage.room?.selfId === p.id || undefined}
      data-double-source={doubleSource || undefined}
      data-pose={pose}
      data-turn={turn || undefined}
      data-speaking={activity.speaking || undefined}
      className={[
        'studio-person',
        stage.preview ? 'preview-person' : 'actor',
        box.stage ? 'onstage' : 'seated',
        active ? 'movable' : '',
        dragging ? 'drag-active' : '',
        p.isHost ? 'facilitator' : '',
        isDouble ? 'double-player' : '',
        isLead ? 'lead-player' : '',
        view ? 'in-audience' : '',
        w < 58 ? 'tiny-avatar' : '',
      ].join(' ')}
      aria-label={
        doubleSource && stage.room?.isHost
          ? 'בחירת ' + p.name + ' ככפיל בלחיצה, בגרירה לבמה או במקש Enter'
          : active && p.isHost && stage.room?.selfId === p.id && d?.stageOpen && choose
          ? p.name + ' · ' + (box.stage ? 'חזרה לקהל' : 'עלייה לבמה') + ' בגרירה או בלחיצה על Enter'
          : active
          ? 'הזזת ' + p.name + ' בגרירה או במקשי החצים' + (select ? ' · Enter לפעולות' : '')
          : choose && !canReceive ? p.name + ' · Enter לבחירה' : undefined
      }
      style={
        {
          left: box.x + shift[0],
          top: box.y + shift[1],
          width: box.w,
          height: box.h,
          '--diam': w + 'px',
          '--actor-color': colorSets[index][0],
          '--ink-figure': bodyInk[Math.max(0, order) % bodyInk.length],
          '--caption': box.label + 'px',
          '--face-offset': faceOffset + 'px',
          '--body-h': h + 'px',
        } as CSSProperties
      }
    >
      {box.cushionWidth && (
        <div className="audience-cushion" aria-hidden="true" style={{ width: box.cushionWidth }} />
      )}
      <div className="figure" style={{ '--body-scale': p.size } as CSSProperties}>
        <div className="face">
          {p.simulated ? (
            <Portrait index={index} />
          ) : (
            <svg className="studio-placeholder" viewBox="0 0 68 68" aria-hidden="true">
              <circle cx="34" cy="21" r="13" />
              <path d="M10 59Q12 39 34 39T58 59Z" />
            </svg>
          )}
          {children}
        </div>
        {canReceive && (
          <button
            type="button"
            className="pass-target"
            aria-label={(suggestSpeaker ? 'הצעה להעביר את התור ל' : 'בחירה למסירה אל ') + p.name}
            aria-pressed={stage.recipientId === p.id}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            onClick={() => stage.onChooseRecipient?.(p.id)}
          />
        )}
        {quick && (
          <button type="button" className="sd-trigger"
            aria-label={'פעולות מהירות עבור ' + partName}
            aria-expanded={picked} aria-haspopup="dialog"
            onPointerDown={e => e.stopPropagation()}
            onKeyDown={e => e.stopPropagation()}
            onClick={quick}>•••</button>
        )}
        {expression && (
          <i
            className="experience-dot"
            role="img"
            aria-label="הצבע שנבחר"
            style={{ backgroundColor: expression }}
          />
        )}
        {turn && stage.room?.tools?.talkingStick &&
          <span {...stick.handlers} role="img" aria-label="מקל הדיבור" className="talk-stick" data-return={stage.room.isHost||undefined} onClick={e=>e.stopPropagation()}><PropArt kind="stick" color="#d79132"/></span>}
        {motionFace && <span className="studio-motion-face" role="img" aria-label={motionFace.label}>{motionFace.icon}</span>}
        {d?.hands?.includes(p.id) && (
          <i className="raised-hand" role="img" aria-label="יד מורמת">
            <svg
              viewBox="0 0 32 32"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10 19V6a2 2 0 0 1 4 0v8V4a2 2 0 0 1 4 0v10V6a2 2 0 0 1 4 0v9-5a2 2 0 0 1 4 0v10c0 10-12 13-18 5l-5-8c-1-3 2-5 4-2Z" />
            </svg>
          </i>
        )}
        {!stage.preview && (
          <div className="av-glyphs">
            <i
              role="img"
              aria-label={mic ? 'מיקרופון פעיל' : 'מיקרופון מושתק'}
              title={mic ? 'מיקרופון פעיל' : 'מיקרופון מושתק'}
              className={mic ? 'online' : 'silent'}
            >
              <Icon name="mic" />
            </i>
            <i
              role="img"
              aria-label={cam ? 'מצלמה פעילה' : 'מצלמה כבויה'}
              title={cam ? 'מצלמה פעילה' : 'מצלמה כבויה'}
              className={cam ? 'online' : 'silent'}
            >
              <Icon name="camera" />
            </i>
            {activity.weak && (
              <i role="img" aria-label="חיבור חלש" title="חיבור חלש" className="weak">
                !
              </i>
            )}
          </div>
        )}
        {body && (
          <div className="actor-body" style={{ width: (h * 124) / 130, height: h }}>
            <StickBody pose={pose} cloth={side} />
            {costume && <Ink body strokes={costume.strokes} />}
            {items
              .filter((q) => !['crown', 'hat'].includes(q.kind))
              .map((q) => (
                <StageObject key={q.id} prop={q} onProp={() => onProp(q.id)} span={[(h * 124) / 130, h]} move={edit(q)} />
              ))}
          </div>
        )}
        {items
          .filter((q) => ['crown', 'hat'].includes(q.kind))
          .map((q) => (
            <div className="hat-anchor" key={q.id}>
              <StageObject prop={q} onProp={() => onProp(q.id)} span={[w, w * 0.76]} move={edit(q)} />
            </div>
          ))}
        {side && !body && <i className="ribbon" style={{ background: side }} />}
        {marker && !isDouble && <span className="studio-marker">{marker}</span>}
      </div>
      <div className="actor-name" title={personTitle}>
        <span>
          <bdi>{partName}</bdi>
          {self && <em className="self-suffix">(אני)</em>}
        </span>
        {subtitle && (
          <small>
            <bdi>{subtitle}</bdi>
          </small>
        )}
      </div>
    </div>
  );
}

function CenterPrompt({
  title,
  subtitle,
  small = false,
}: {
  title: string;
  subtitle?: string;
  small?: boolean;
}) {
  return (
    <div role="status" className={'studio-prompt ' + (small ? 'prompt-small' : '')}>
      <strong>{title}</strong>
      {subtitle && <span>{subtitle}</span>}
    </div>
  );
}

function RoundQuestion({room,subtitle,send}:{room:Snapshot;subtitle?:string;send:NonNullable<StageProps['send']>}) {
  const d=room.director;
  const [value,edit]=useState<string|null>(null);
  const act=async (action:string,fields:Record<string,unknown>)=>{
    if(await send(direct(action,fields))) edit(null);
  };
  const exercise = d.phase === 'warmup' && (d.warmup === 'motion' || d.warmup === 'theatre') ? d.warmup : null;
  const text = exercise ? d.instruction : d.question;
  const prompts = roundQuestions[exercise ?? (d.phase === 'sharing' ? 'sharing' : d.phase === 'checkin' ? 'checkin' : 'stick')];
  const cue = exercise === 'motion' ? 'תנועה חופשית. לחצו על דמות כדי לבחור מי ידגים'
    : exercise === 'theatre' ? 'לחצו על דמות כדי לבחור מי יתחיל'
    : room.tools?.talkingStick ? 'לחצו על דמות כדי לתת לה את המקל'
    : room.tools?.speech === 'free' ? 'שיתוף חופשי' : undefined;
  if (value === null) {
    const add = exercise ? 'הוספת הנחיה' : 'הוספת שאלה';
    return (
      <div className="round-question">
        {d.questionHidden || !text ? <>
          <button type="button" className="round-add" aria-label={add} title={add}
            onClick={() => edit(text)}>
            <Icon name="plus" />
          </button>
          {(exercise || d.warmup === 'stick') && <span role="status">{subtitle ?? cue}</span>}
        </> : <>
          <CenterPrompt title={text} subtitle={subtitle ?? cue}/>
          <button type="button" aria-label={exercise ? 'עריכת הנחיה' : 'עריכת שאלת הסבב'} onClick={() => edit(text)}>
            <Icon name="pencil" />עריכה
          </button>
        </>}
        {exercise && d.turn && <button type="button" onClick={()=>act('turn',{id:''})}>
          {exercise === 'motion' ? 'חזרה לתנועה חופשית' : 'סיום התור'}
        </button>}
      </div>
    );
  }
  return (
    <form className="round-edit" onSubmit={e=>{
      e.preventDefault();
      if(value.trim())void act(exercise ? 'instruction' : 'question',{value:value.trim()});
    }} onKeyDown={e=>{if(e.key==='Escape')edit(null)}}>
      <label>
        {exercise ? 'בחירת תרגיל' : 'בחירת שאלה'}
        <select value={prompts.includes(value) ? value : ''} onChange={e=>edit(e.target.value)}>
          <option value="">{exercise ? 'הנחיה משלי' : 'שאלה משלי'}</option>
          {prompts.map(p=><option key={p}>{p}</option>)}
        </select>
      </label>
      <label>
        {exercise ? 'אפשר לערוך או לכתוב הנחיה משלך' : 'אפשר לערוך או לכתוב שאלה משלך'}
        <input aria-label={exercise ? 'הנחיה לתרגיל' : 'שאלת הסבב'} autoFocus onFocus={e=>e.target.select()} maxLength={240}
          placeholder={exercise ? 'כתבי כאן הנחיה' : 'כתבי כאן שאלה'} value={value} onChange={e=>edit(e.target.value)}/>
      </label>
      <button disabled={!value.trim()}>{exercise ? 'הצגת הנחיה' : 'הצגת השאלה לכולם'}</button>
      <button type="button" onClick={()=>edit(null)}>ביטול</button>
      <div>
        {!d.questionHidden && !!text &&
          <button type="button" onClick={()=>act('questionHidden',{value:true})}>{exercise ? 'הסתרת ההנחיה' : 'הסתרת השאלה'}</button>}
        {!exercise && !['ball','object'].includes(d.warmup) && room.tools?.speech!=='turn' && d.turn &&
          <button type="button" onClick={()=>act('turn',{id:''})}>שיתוף חופשי</button>}
      </div>
    </form>
  );
}

export function Stage(props: StageProps) {

  const { people, room, send, scene, video, workshop, movement, drawing, preview, center, mediaRoom } =
    props;
  const d = room?.director;
  const backdrop = useBackdrop(room?.backdropId);
  const theater = useRef<HTMLDivElement>(null);
  const stageHostIds = d?.stageOpen && !workshop?.enabled ? (d.stageHostIds ?? []) : [];
  const ensemble =
    new Set([...(d?.cast.map(a => a.id) ?? []), ...stageHostIds]).size +
      Number((d?.double?.approved && d?.double?.accepted) || false) >= 3 ||
    people.filter((q) => q.stage).length >= 3 ||
    !!(workshop?.enabled && workshop.mode === 'scene');
  const [[W, H, offset, theaterHeight], setSize] = useState([1000, 630, 0, 630]);
  useLayoutEffect(() => {
    const node = theater.current!;
    const shell = node.closest('.dt-stage');
    const dock = shell?.querySelector('.dt-dock');
    const step = shell?.querySelector('.dt-step');
    const update = () => {
      const w = node.clientWidth,
        h = node.clientHeight;
      if (!w || !h) return;
      const bounds = node.getBoundingClientRect();
      const controls = dock?.getBoundingClientRect();
      const badge = step?.getBoundingClientRect();
      const bottom =
        controls && controls.top < bounds.bottom
          ? Math.min(h * 0.34, bounds.bottom - controls.top + 7)
          : 0;
      const top =
        badge && (w < 830 || ensemble)
          ? Math.min((h - bottom) * 0.23, badge.bottom - bounds.top + 5)
          : 0;
      setSize([w, h - top - bottom, top, h]);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    if (dock) observer.observe(dock);
    if (step) observer.observe(step);
    return () => observer.disconnect();
  }, [ensemble]);
  const activity = useMediaActivity(mediaRoom ?? null);
  const double = d?.double?.approved && d.double.accepted ? d.double : null;
  const s = workshop?.enabled ? workshop : undefined;
  const legacyDouble =
    s?.double && s.doubleTarget ? { id: s.double, target: s.doubleTarget, body: true } : null;
  const twin = double || legacyDouble;
  const online = people.filter((p) => p.online);
  const legacyCast = s?.mode === 'scene' && !d?.cast.length ? [s.lead, ...s.cast] : [];
  const open = Boolean(d?.stageOpen || online.some((p) => p.stage) || d?.cast.length || legacyCast.length);
  const movementWarmup = !open && d?.phase === 'warmup' && d.warmup === 'motion';
  const warmup = !open && d?.phase === 'warmup' ? d.warmup : null;
  const roster = online.map((p) => ({
    id: p.id,
    size: p.size,
    stage: !!(
      open &&
      (p.stage || (p.isHost && stageHostIds.includes(p.id)) || d?.cast.some((q) => q.id === p.id) ||
        legacyCast.includes(p.id) || p.id === twin?.id)
    ),
    body: p.id !== twin?.id || !!twin.body,
    pairedWith: p.id === twin?.id ? twin.target : undefined,
    compact: !!d && (movementWarmup || (warmup === 'theatre' && (d.turn === p.id || d.improvPartner === p.id))) &&
      (p.isHost || can(d, p.id, 'warmup')),
  }));
  const middle = d?.centerId || '';
  const overlays = { ...s?.positions, ...d?.positions };
  if (middle) delete overlays[middle];
  const sceneBox: Point = [W * 0.76, H * 0.66];
  const top = offset + H * 0.045;
  const chair =
    open && d?.chair.visible ? chairRegion(sceneBox, W / 2, top - offset, d.chair) : undefined;
  const roles = d?.cast.length ? d.cast : d?.rehearsalOrder?.map(id => ({ id }));
  const slots = arrange(W, H, roster, open, middle, overlays, roles, chair, { height: theaterHeight, offset });
  useLayoutEffect(() => {
    if (movement?.layout)
      movement.layout.current = Object.fromEntries(
        slots.map((q) => [q.id, unproject([q.x, q.y], q, W, H)]),
      );
  }, [movement?.layout, slots, W, H]);
  const onStage = slots.filter((p) => p.stage);
  const cast = onStage.filter((p) => !stageHostIds.includes(p.id) || d?.cast.some(a => a.id === p.id));
  const count = slots.length - onStage.length;
  // Derive the drop zone from the first audience row, including portrait layouts.
  // Use the pointer at release: an actor's tall body cannot follow it down to a seat.
  const audienceTop = Math.min(H * 0.78, ...slots.filter(p => !p.stage).map(p => p.y - p.h / 2));
  const selected = slots.find((q) => q.id === d?.turn);
  const label = online.find((q) => q.id === d?.turn)?.name;
  const handoff = !!d && !open && ['ball', 'object'].includes(d.warmup);
  const exercise = warmup === 'motion' || warmup === 'theatre';
  const round = d?.phase === 'checkin' || d?.phase === 'sharing' || d?.warmup === 'stick';
  const q = d && !d.questionHidden ? (round ? d.question : exercise ? d.instruction : '') : '';
  const paper = d?.drawings.find((x) => !x.target);
  const pressure = !!d?.activityPaused || !!d?.warmupPaused;
  const available = !!room && !!send && room.status === 'active' && !pressure;
  const mode = useContext(DrawingMode);
  const removal = useStageRemoval(available && d?.stageOpen && mode !== 'direct' ? room : undefined, send, mode === 'pencil');
  const actionable = available && !mode && !drawing && !removal.active;
  const itemReturn=useChestReturn(!!room?.isHost&&actionable,()=>void send!(direct('putAway')));
  const edit = (item: Prop): Move | undefined =>
    actionable &&
    d &&
    editableProp(room!, item)
      ? ([x, y], pointer) => {
          const ref = { id: item.id, rev: item.rev };
          const lid = pointer && room!.isHost && theater.current?.closest('.dt-scene')?.querySelector('.chest-lid');
          if (pointer && lid && document.elementsFromPoint(...pointer).includes(lid)) {
            close();
            void send!(direct('removeProp', ref));
            return;
          }
          if (pointer) {
            const surface = theater.current?.querySelector<HTMLElement>('.scene-inset');
            const drop = propDestination(surface, item.kind, ...pointer, item.scale);
            // Release on an unapproved body (or outside the set) cancels the
            // drag. Never drop a scene prop behind a person by accident.
            if (!drop) return;
            if (drop.target !== item.target) {
              if (drop.target && !room!.isHost && drop.target !== room!.selfId &&
                (item.owner !== room!.selfId || !directs(d, room!.selfId, drop.target, 'props'))) return;
              close();
              void send!(direct('editProp', { ...ref, target: drop.target, x: drop.x, y: drop.y }));
              return;
            }
          }
          void send!(direct('editProp', { ...ref, x, y }));
        }
      : undefined;
  const look = d?.warmup === 'object' ? d.objectLook : undefined;
  const [objectId, setObjectId] = useState('');
  const focusedItem = d?.props.find(item => item.id === objectId && !!edit(item));
  function selectProp(id:string) { close(); setObjectId(id); }
  const [ids, pick] = useState<string[]>([]);
  const [multi, setMulti] = useState(false);
  const [tool, openTool] = useState<'person' | 'chair' | 'object' | null>(null);
  function close() {
    setObjectId('');
    pick([]);
    setMulti(false);
    openTool(null);
  }
  useLayoutEffect(() => {
    close();
  }, [d?.phase, d?.turnSeq, d?.lead, actionable, room?.roomId, props.placingDouble]);
  const chosen = online.filter(p => ids.includes(p.id));
  const focus = slots.find(s => s.id === chosen[0]?.id);
  const child = room && !room.isHost ? childActions(room) : null;
  const lead = cast.find(slot => slot.id === d?.lead);
  const doubleZones = props.placingDouble && actionable && lead && d?.stageOpen && !s && !d.doubleBusy && !d.swapBusy
    ? doubleTargets(lead, onStage, W, audienceTop, chair) : [];
  const swapPair = actionable && room?.isHost && d?.stageOpen && !s && !d.swapBusy && !d.double?.requestedHost &&
    d.cast.length === 2 && cast.length === 2 && cast.every(slot => can(d, slot.id, 'swap'));
  const swapControl = swapPair ? swapButton(cast, W, audienceTop, chair, onStage) : undefined;
  const canChair = actionable && d?.chair.visible && (room!.isHost ||
    d.chair.actor === room!.selfId && d.movement !== 'locked' && can(d, room!.selfId, 'move'));
  const canCatch = !!(actionable && d?.catchUntil && d.turn === room!.selfId);
  const canStyle = actionable && handoff && look && !d?.catchUntil &&
    (room!.isHost || d.turn === room!.selfId && can(d, d.turn, 'warmup'));
  const passTo = d?.passTargets.find(id => d.includeHosts || !online.find(p => p.id === id)?.isHost);
  function hasTools(p:Person) {
    if (!actionable) return false;
    if (p.isHost) return !multi && !s && (room?.isHost
      ? room.selfId === p.id
      : !!child && (child.hostDoubles.some(host => host.id === p.id) ||
          !!d?.cast.some(a => a.id === p.id) && (child.swap || child.double)));
    if (room?.isHost) return true;
    if (!child?.play) return false;
    if (p.id === room?.selfId) return child.size || child.pose ||
      ((child.draw || child.props) && child.body && !d?.creationPaused);
    return child.directing || !!d?.cast.some(a => a.id === p.id) && (child.swap || child.double);
  }
  const editableSelection = chosen.length === ids.length && chosen.length > 0 && chosen.every(hasTools);
  const itemAction = canCatch ? () => void send!(direct('catch'))
    : canStyle ? () => { close(); openTool('object'); }
    : d?.warmup === 'ball' && actionable && passTo ? () => void send!(direct('turn', {id:passTo})) : undefined;
  const trial = actionable && !open && !tool && !focusedItem && d && (room!.seeded || allowAdultTrial);
  const ballTrial = handoff && d?.warmup === 'ball' &&
    (room!.isHost || (child?.play && can(d, room!.selfId, 'warmup') && (d.pass !== 'guided' || d.catchEnabled)));
  // A facilitator can still intervene manually, but their camera should
  // never make a move on behalf of another connected player in free play.
  const ownTurn = !d?.turn || d.turn === room?.selfId || d.pass === 'guided' ||
    online.some(p => p.id === d.turn && p.simulated);
  // During a pass the direction starts at the current holder, including
  // simulated turns controlled by the facilitator. A new round has no holder.
  const suggesting = !!(child?.round && child.play && room?.selfId === d?.turn && d?.passTargets.length);
  const origin = (handoff || suggesting) && selected ? selected : { x: W / 2, y: H / 2 };
  const targets = trial ? slots.filter(s => handoff
    ? ownTurn && (room!.isHost || child?.pass) && d.passTargets.includes(s.id)
    : suggesting ? d.passTargets.includes(s.id)
    : room!.isHost && round && s.id !== d.turn && !online.some(p => p.id === s.id && p.isHost)
  ).map(s => ({id:s.id, name:online.find(p => p.id === s.id)!.name, x:s.x-origin.x, y:s.y-origin.y})) : [];
  const passing = handoffPoint(W, H, slots, selected, d?.warmup === 'object', look?.size);
  let turnText = label ? 'התור של ' + label : '';
  if (warmup === 'theatre' && d?.improvPartner && label)
    turnText = label + ' יחד עם ' + online.find(p => p.id === d.improvPartner)?.name;
  if (warmup === 'motion' && d && label)
    turnText = 'הדגמה של ' + label + ' · ' + poses[d.poses[d.turn] || 'neutral'];
  if (!room?.isHost && room?.selfId === d?.turn && round && !handoff)
    turnText = 'עכשיו תורך לשתף';
  const prompt =
    warmup === 'motion'
      ? 'אפשר להתחיל בתנועה חופשית'
      : warmup === 'theatre'
        ? 'מחכים לבחירת שחקן'
        : '';
  const question = pressure
    ? d?.warmupPaused
      ? 'החימום מושהה'
      : 'הפעילות מושהית'
    : q || (!handoff ? turnText || prompt : '');
  return (
    <div
      ref={theater}
      {...removal.bind}
      data-removing={removal.active || undefined}
      data-crowded={count >= 8 || undefined}
      data-paused={pressure || undefined}
      className={
        'theater shared-studio ' + (preview ? 'preview ' : '') + (open ? 'performing' : 'circle')
      }
      role="group"
      aria-label={open ? 'במה משותפת בסצנת ' + (backdrop ? 'רקע אישי' : sceneNames[scene]) : 'מעגל שיחה בחדר ניטרלי'}
    >
      {removal.controls}
      {trial && d && (canCatch || targets.length > 0 || ballTrial) &&
        <HeadControl key={JSON.stringify([room!.roomId,room!.selfId,d.phase,d.warmup])}
          turnKey={JSON.stringify([d.turnSeq,canCatch,W,H,targets])}
          local={() => theater.current?.querySelector<HTMLVideoElement>('.studio-person[data-local] .face video, .studio-person .face video.demo-camera') ?? null}
          targets={targets} catching={canCatch} ball={!!ballTrial} suggesting={suggesting}
          commit={id => void send!(canCatch ? direct('catch') :
            suggesting ? direct('requestSpeaker', {id, turnSeq:d.turnSeq}) : direct('turn',{id}))} />}
      {focusedItem && room && send && <PropTools item={focusedItem} room={room} send={send} done={close}/>}
      <div className="floor">
        {open && <div className="audience-rug" aria-hidden="true" />}
        {open && (backdrop || scene !== 'studio') && (
          <div className={'backdrop ' + scene} style={backdrop ? { backgroundImage: `url(${backdrop})` } : undefined} aria-hidden="true" />
        )}
        {!open && !Object.keys(overlays).length && (
          <div
            className="orbit-line"
            style={{
              width: W * (W < 570 ? 0.736 : 0.62),
              height: H * 0.69,
              left: W / 2,
              top: offset + H * 0.5,
            }}
          />
        )}
        <WorkshopScene workshop={workshop} />
        {workshop && removal.layer(workshop.strokes, true)}
        {drawing && !removal.active && <Paper drawing={drawing} />}
        {open && (
          <div
            className="scene-inset"
            data-paint-room={room?.roomId}
            style={{ width: sceneBox[0], height: sceneBox[1], top }}
          >
            {paper && <Ink strokes={paper.strokes} />}
            {paper && removal.layer(paper.strokes)}
            {d?.props
              .filter((p) => !p.target)
              .map((p) => (
                <StageObject key={p.id} prop={p} onProp={() => selectProp(p.id)} span={sceneBox} move={edit(p)} pick={removal.pick(p.id)} />
              ))}
            {d?.chair.visible && (
              <StageObject
                chair={d.chair}
                onChair={() => { close(); openTool('chair'); }}
                pick={removal.pick('chair')}
                span={sceneBox}
                move={
                  canChair
                    ? ([x, y]) => void send!(direct('chair', { x, y }))
                    : undefined
                }
              />
            )}
          </div>
        )}
      </div>
      <div className="studio-field" style={{ top: offset, height: H }}>
        {center && !open && !drawing && !middle && !s?.strokes.length && !handoff && !question && !s?.enabled && (
          <div className="circle-mid" style={{ top: H * 0.5 }}>
            {center}
          </div>
        )}
        {(question || (actionable && room?.isHost && (round || exercise))) && !drawing && (
          <div
            className={'circle-mid ' + (open || middle ? 'above-actors' : '')}
            style={{ top: open || middle ? H * 0.075 : handoff ? H * 0.37 : H * 0.5 }}
          >
            {actionable && room?.isHost && d && (round || exercise) ?
              <RoundQuestion key={d.phase+d.warmup+d.question+d.instruction} room={room} subtitle={label ? turnText : undefined} send={send!}/> :
              <CenterPrompt title={question} small={!!(open || middle || handoff)}
                subtitle={!pressure && q && label ? turnText : undefined}/>}
          </div>
        )}
        {doubleZones.map(box => (
          <div key={box.x} className="double-drop" aria-hidden="true"
            style={{left: box.x, top: box.y, width: box.w, height: box.h}}>כפיל</div>
        ))}
        {swapControl && (
          <button className="cast-swap" type="button" title="החלפת תפקידים" aria-label="החלפת תפקידים על הבמה"
            style={{left: swapControl.x, top: swapControl.y}}
            onClick={() => {
              close();
              void send!(direct('swap', { from: cast[0].id, to: cast[1].id, immediate: true }));
            }}>
            <Icon name="swap" />
          </button>
        )}
        {slots.map((slot) => {
          const p = online.find((q) => q.id === slot.id)!;
          const castIndex = d?.cast.findIndex(a => a.id === p.id) ?? -1;
          const inCast = castIndex >= 0;
          const bodyOrder = inCast ? d?.cast[castIndex].slot ?? castIndex :
            d?.rehearsalOrder?.indexOf(p.id) ?? cast.indexOf(slot);
          const hostSelf = p.isHost && room?.isHost && room.selfId === p.id;
          const directStage = actionable && d?.stageOpen && !s && !p.isHost && !slot.pairedWith;
          const hostStage = actionable && d?.stageOpen && !s && hostSelf;
          const canEnter = directStage && !props.placingDouble && !slot.stage && (room!.isHost
            ? can(d, p.id, 'role') && !d.swapBusy && !d.roleInvites.some(i => i.id === p.id) &&
              d.double?.id !== p.id && (d.cast.length > 0 || !cast.length)
            : p.id === room!.selfId && child?.joinStage);
          const canDouble = !!(directStage && !slot.stage && doubleZones.length &&
            !d.roleInvites.some(i => i.id === p.id) && (room!.isHost
              ? can(d, p.id, 'double')
              : p.id === room!.selfId && child?.double && d.movement !== 'locked' && can(d, p.id, 'move')));
          const chooseDouble = canDouble ? () => {
            close();
            void send!(direct('double', { id: p.id, target: d.lead, atLead: true, immediate: room!.isHost }));
          } : undefined;
          const returningDouble = actionable && double?.id === p.id && !s;
          const canReturn = (hostStage && slot.stage) ||
            (((directStage && inCast) || returningDouble) && (room!.isHost || p.id === room!.selfId));
          const canPosition =
            actionable &&
            d &&
            (!(directStage || (p.isHost && d.stageOpen && !s)) || slot.stage) &&
            (room!.isHost ||
              directs(d, room!.selfId, p.id, 'move') ||
              (p.id === room!.selfId &&
                (!d.cast.length || (slot.stage && slot.body)) &&
                d.movement === 'free' &&
                can(d, room!.selfId, 'move')));
          const drag: Move | undefined =
            !drawing && s?.free && movement && (movement.host || movement.selfId === p.id)
              ? (xy) => movement.commit(p.id, xy)
              : canPosition || canEnter || canReturn || canDouble || hostStage
                ? ([x, y], pointer) => {
                    const bounds = theater.current?.getBoundingClientRect();
                    if (pointer && bounds) {
                      const px = pointer[0] - bounds.left, py = pointer[1] - bounds.top - offset;
                      if (px < 0 || px > W || py < 0 || py > H) return;
                      if ((directStage || hostStage) && !slot.stage) {
                        if (chooseDouble && (room!.isHost ? py < audienceTop : doubleZones.some(box =>
                          Math.abs(px - box.x) <= box.w / 2 && Math.abs(py - box.y) <= box.h / 2))) {
                          chooseDouble();
                        } else if ((canEnter || hostStage) && py < audienceTop) {
                          close();
                          return send!(direct('stageActor', { id: p.id, value: true }));
                        }
                        return;
                      }
                      if (canReturn && py >= audienceTop) {
                        close();
                        return send!(returningDouble
                          ? direct('stopDouble', { ref: double.ref })
                          : direct('stageActor', { id: p.id, value: false }));
                      }
                      if (!open && !s && !handoff && room!.isHost &&
                          Math.hypot(px - W / 2, py - H / 2) < Math.min(W, H) * 0.13) {
                        close();
                        void send!(direct('center', { id: p.id }));
                        return;
                      }
                    }
                    if (canPosition) void send!(direct('position', { id: p.id, x, y }));
                  }
                : undefined;
          const marker =
            s?.turn === p.id
              ? s.mode === 'warmup'
                ? 'כדור'
                : 'תור'
              : s?.mode === 'scene'
                ? s.lead === p.id
                  ? 'מספר הסיפור'
                  : s.cast.includes(p.id)
                    ? 'שחקן מסייע'
                    : ''
                : '';
          const quick = hasTools(p) ? () => {
            if (!editableSelection && multi) return close();
            if (multi && ids.length === 1 && ids.includes(p.id)) return close();
            pick(multi ? ids.includes(p.id) ? ids.filter(id => id !== p.id) : [...ids, p.id] : [p.id]);
            openTool('person');
          } : undefined;
          const takeTurn = actionable && room!.isHost && d && !multi &&
            (handoff ? d.passTargets.includes(p.id) :
            d.warmup === 'stick' ? (p.isHost || can(d,p.id,'warmup')) :
            round || (exercise && !p.isHost && can(d, p.id, 'warmup')));
          const choose = chooseDouble && room?.isHost ? chooseDouble
            : takeTurn ? () => void send!(direct('turn', {id:p.id}))
            : hostStage ? () => void send!(direct('stageActor', {id:p.id, value:!slot.stage}))
            : quick;
          return (
            <Avatar
              quick={chooseDouble && room?.isHost ? undefined : quick}
              choose={choose}
              picked={!!editableSelection && ids.includes(p.id)}
              key={p.id}
              person={p}
              slot={slot}
              stage={props}
              order={p.isHost && !inCast ? cast.length : bodyOrder}
              index={colorNumber(p.id, people)}
              size={[W, H]}
              isDouble={p.id === twin?.id}
              isLead={d?.lead === p.id}
              doubleSource={canDouble}
              marker={marker}
              move={drag}
              view={open && !slot.stage}
              edit={edit}
              onProp={selectProp}
              activity={activity(p.id)}
            >
              {video(p.id)}
            </Avatar>
          );
        })}
        {room && send && actionable && tool === 'person' && focus && editableSelection && (
          <StagePopover {...{ W, H, slots, close }} anchor={focus}
            title={chosen.map(p => p.name).join(' · ')}>
            <PersonTools key={focus.id} r={room} send={send} selected={chosen} multi={multi} close={close}
              more={movement?.select} toggleMulti={() => {setMulti(!multi); pick([focus.id]);}} />
          </StagePopover>
        )}
        {room && send && tool === 'object' && canStyle && (
          <StagePopover {...{ W, H, slots, close }} anchor={passing} title="עיצוב החפץ">
            <ObjectPalette r={room} send={send} />
          </StagePopover>
        )}
        {room && send && tool === 'chair' && canChair && chair && (
          <StagePopover {...{ W, H, slots, close }} anchor={chair} title="הכיסא הריק">
            <ChairTools r={room} send={send} close={close} />
          </StagePopover>
        )}
        {handoff && (
          <div
            role={itemAction ? 'button' : 'img'}
            tabIndex={itemAction ? 0 : undefined}
            {...itemReturn.handlers}
            onClick={e=>{if(!e.detail||!itemReturn.moved.current)itemAction?.()}}
            onKeyDown={e => {
              if (itemAction && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                if (!e.repeat) itemAction();
              }
            }}
            className="passing-item"
            style={{ left: passing.x, top: passing.y, width: passing.width }}
            title={label ? 'אצל ' + label : undefined}
            aria-label={canCatch ? 'תפיסה' : canStyle ? 'עריכת החפץ המשותף' : itemAction ? 'מסירה לבא בתור' : d.warmup === 'ball' ? 'כדור משותף' : 'חפץ דמיוני'}
            data-catch={!!canCatch || undefined}
            aria-description={[d.object, label && 'אצל ' + label].filter(Boolean).join(' · ')}
          >
            <PropArt
              key={d.turn}
              kind={
                d.warmup === 'ball'
                  ? 'ball'
                  : look && look.shape !== 'auto'
                    ? look.shape
                    : d.object || 'חפץ דמיוני'
              }
              color={d.warmup === 'ball' ? '#e85c53' : look?.color || '#efae36'}
            />
            {canCatch ? <span className="set-label">תפיסה</span> :
              d.warmup === 'object' && d.object && <span className="set-label">{d.object}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
