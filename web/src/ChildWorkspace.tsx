import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RoomAudio, VideoFace, useStageMedia } from '@stage/media/react';
import { Icon, RoomBrand } from './Art';
import { Glyph } from './Glyph';
import { palette } from './Workshop';
import { DirectArtProvider } from './CreativePanel';
import { ChildStageTools } from './ChildStageTools';
import { usePencil } from './InkTools';
import { ChildNotice, FeedbackBar, NetworkStatus } from './SessionPanel';
import { Stage } from './StudioStage';
import { DemoFace, useDemoCamera } from './DemoCamera';
import { getName, labels, Modal, type Base, type Session } from './RoomKit';
import { Devices } from './MeetingMenu';
import { PersonalTools, RoleTools } from './ParticipantTools';
import { childActions } from './childActions';
import { nextBallRecipient } from './ballPass';
import { can, direct } from './director';
import { readDeviceChoice, takeJoinDevices } from './devices';
import { lostMedia, notifyMedia, type Snapshot } from './room';
import './therapist.css';
import './child.css';

const shades = [
  ['#cf4267', 'ורוד'],
  ['#e77735', 'כתום'],
  ['#efbc27', 'צהוב'],
  ['#269276', 'ירוק'],
  ['#296eba', 'כחול'],
  ['#814aac', 'סגול'],
];
const titles = {
  role: 'השתתפות',
  move: 'תנועה',
  tools: 'הכלים שלי',
  settings: 'הגדרות',
  help: 'עזרה',
  color: 'בחירת צבע',
  object: 'החפץ שלי',
};
type Panel = keyof typeof titles;
function Colors({ value, choose }: { value: string; choose: (v: string) => void }) {
  return (
    <div className="child-colors">
      {shades.map(([hex, n]) => (
        <button
          key={hex}
          aria-pressed={hex === value}
          aria-label={n}
          style={{ backgroundColor: hex }}
          onClick={() => choose(hex)}
        />
      ))}
    </div>
  );
}
function ObjectTools({ r, send }: Base) {
  const look = r.director.objectLook;
  const change = (v: Partial<typeof look>) => send(direct('objectLook', v));
  return (
    <>
      <h3>איזו צורה תהיה לחפץ?</h3>
      <div className="child-toolgrid">
        {Object.entries({ ball: 'כדור', heart: 'לב', star: 'כוכב', cube: 'קובייה' }).map(
          ([shape, title]) => (
            <button
              key={shape}
              aria-pressed={shape === look.shape}
              onClick={() => change({ shape: shape as typeof look.shape })}
            >
              {title}
            </button>
          ),
        )}
      </div>
      <h3>צבע</h3>
      <Colors value={look.color} choose={(color) => change({ color })} />
      <h3>גודל</h3>
      <div className="dt-row">
        {([0.75, 1, 1.25] as const).map((size, i) => (
          <button key={size} aria-pressed={look.size === size} onClick={() => change({ size })}>
            {['קטן', 'רגיל', 'גדול'][i]}
          </button>
        ))}
      </div>
    </>
  );
}
function Movement({
  r,
  send,
  layout,
}: Base & { layout: { current: Record<string, [number, number]> } }) {
  const d = r.director,
    id = r.selfId;
  function nudge(dx: number, dy: number) {
    const [x, y] = layout.current[id] || d.positions[id] || [50, 50];
    const within = (v: number) => Math.max(0, Math.min(100, v));
    void send(direct('position', { id, x: within(x + dx), y: within(y + dy) }));
  }
  return (
    <>
      {!d.stageOpen && (!d.centerId || d.centerId === id) && (
        <button
          className="primary"
          onClick={() => send(direct('center', { id: d.centerId === id ? '' : id }))}
        >
          {d.centerId === id ? 'חזרה למקום שלי' : 'מעבר למרכז המעגל'}
        </button>
      )}
      {d.movement === 'free' && (
        <>
          <p>אפשר לגרור את הדמות שלך או להזיז אותה בעזרת החצים.</p>
          <div className="child-arrows" dir="ltr">
            {(
              [
                ['שמאלה', '←', -5, 0],
                ['למעלה', '↑', 0, -5],
                ['למטה', '↓', 0, 5],
                ['ימינה', '→', 5, 0],
              ] as const
            ).map(([name, symbol, x, y]) => (
              <button key={name} aria-label={name} onClick={() => nudge(x, y)}>
                {symbol}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
const warmupNames = {
  choose: 'חימום',
  stick: 'מקל דיבור',
  ball: 'משחק כדור',
  object: 'חפץ דמיוני',
  theatre: 'תרגיל תיאטרון',
  motion: 'תנועה והבעות',
};
function cue(r: Snapshot) {
  const { director: d, selfId: id } = r,
    a = childActions(r);
  if (!a.play) return 'עושים הפסקה';
  if (a.round)
    return d.turn
      ? d.turn === id
        ? 'עכשיו תורך לשתף'
        : 'עכשיו התור של ' + getName(r, d.turn)
      : r.tools?.talkingStick ? 'מחכים לבחירת מי שיקבל את המקל'
      : r.tools?.speech === 'free' ? 'אפשר לשתף כשרוצים' : 'מקשיבים יחד';
  if (a.passing) {
    const what = d.warmup === 'ball' ? 'הכדור' : 'החפץ';
    if (!d.turn) return 'עוד רגע מתחילים';
    if (d.turn !== id) return what + ' אצל ' + getName(r, d.turn);
    if (d.catchUntil) return 'לתפיסה אפשר ללחוץ או לחכות רגע';
    if (!a.pass) return what + ' אצלך. המטפלת בוחרת למי להעביר';
    if (d.pass === 'clockwise') return what + ' אצלך. אפשר להעביר לבא בתור';
    if (d.warmup === 'ball') return 'הכדור אצלך! אפשר למסור לפי הסדר או לבחור דמות במעגל';
    return what + ' אצלך! למי למסור? לחצו על דמות במעגל';
  }
  if (d.phase === 'warmup' && d.warmup === 'choose') return 'בוחרים חפץ מהארגז';
  if (d.phase === 'warmup' && d.warmup === 'theatre') {
    if (d.improvPartner === id) return 'מאלתרים יחד עם ' + getName(r,d.turn);
    if (d.turn === id) return a.pose ? 'עכשיו תורך להציג. אפשר לבחור תנוחה ב״הכלים שלי״' : 'עכשיו תורך להציג';
    return d.turn ? 'עכשיו התור של ' + getName(r, d.turn) : 'מחכים לבחירת שחקן';
  }
  if (d.phase === 'warmup')
    return a.motion ? 'אפשר לבחור תנועה או הבעה דרך ״הכלים שלי״' : 'אפשר לצפות ולחקות יחד';
  if (d.chair.visible && d.chair.actor === id) return 'אפשר לדבר אל מי שיושב בכיסא בדמיון';
  if (a.shadow) return 'בתפקיד הכפיל לצד ' + getName(r, d.double!.target);
  if (a.actor) return a.actor.role ? 'בתפקיד ' + a.actor.role : 'בלי תפקיד קבוע';
  if (d.stageOpen) return 'צופים יחד בסצנה';
  return d.centerId === id ? 'עכשיו במרכז המעגל' : 'כולנו במעגל';
}
function useNotice(r: Snapshot) {
  const prev = useRef(r),
    [note, set] = useState('');
  useEffect(() => {
    const last = prev.current,
      before = last.director,
      d = r.director,
      a = childActions(r),
      b = childActions(last);
    prev.current = r;
    if (
      d.lead !== before.lead ||
      !a.play ||
      d.chair.actor !== before.chair.actor ||
      d.warmup !== before.warmup ||
      a.shadow !== b.shadow
    ) {
      set('');
      return;
    }
    if (d.phase !== before.phase) {
      set(d.phase === 'open' ? 'חוזרים למעגל' : '');
      return;
    }
    if (
      before.swap &&
      !d.swap &&
      [before.swap.from, before.swap.to].includes(r.selfId) &&
      a.actor &&
      b.actor
    ) {
      const oldSlot = b.actor.slot ?? before.cast.indexOf(b.actor);
      const newSlot = a.actor.slot ?? d.cast.indexOf(a.actor);
      set(oldSlot === newSlot ? 'הבקשה נסגרה. התפקיד נשאר כמו שהיה' : 'התפקידים התחלפו');
    } else if (a.actor?.role !== b.actor?.role) {
      set(a.actor?.role ? 'התפקיד שלך הוא ' + a.actor.role : '');
    } else if (a.draw !== b.draw) {
      set(a.draw ? 'אפשר להתחיל לצייר' : '');
    } else if (b.play && a.move !== b.move) {
      set(a.move ? 'עכשיו אפשר לזוז במרחב' : 'כרגע נשארים במקום');
    }
  }, [r]);
  useEffect(() => {
    if (note) {
      const t = setTimeout(() => set(''), 3200);
      return () => clearTimeout(t);
    }
  }, [note]);
  return note;
}
export function ChildWorkspace({ s, r }: { s: Session; r: Snapshot }) {
  const d = r.director,
    id = r.selfId,
    send = s.command,
    a = childActions(r);
  const frozen = r.status !== 'active' || !s.online;
  const media = useStageMedia(
    s.ticket,
    !frozen && r.started,
    notifyMedia,
    lostMedia,
    readDeviceChoice(),
  );
  const connected = media.status === 'connected',
    me = r.people.find((p) => p.id === id);
  // The quiet demo uses a private preview. It never publishes a media track.
  const quiet = r.seeded && !r.demoMedia;
  const preview = useDemoCamera(quiet && !frozen && r.started);
  const camera = quiet ? !!preview.stream : media.camera;
  const openingCamera = quiet ? preview.waiting : media.openingCamera;
  const joined = useRef(false);
  const stopped = useRef({ camera: 0, mic: 0 });
  const [deviceNote, setDeviceNote] = useState('');
  const stops = d.avStops;
  useEffect(() => {
    if (quiet) {
      if (stops?.camera && stops.camera !== stopped.current.camera) {
        stopped.current.camera = stops.camera;
        preview.stop();
        setDeviceNote('צוות ההנחיה כיבה את המצלמה המקומית');
      }
      return;
    }
    if (frozen || media.status === 'failed') {
      takeJoinDevices();
      joined.current = true;
      return;
    }
    if (!connected) return;
    const first = !joined.current;
    const prefs = first ? takeJoinDevices() : null;
    joined.current = true;
    const stopCamera = !!stops?.camera && stops.camera !== stopped.current.camera;
    const stopMic = !!stops?.mic && stops.mic !== stopped.current.mic;
    if (stops) stopped.current = stops;
    if (stopCamera) void media.setCamera(false);
    else if (prefs?.cameraOn) void media.setCamera(true);
    if (stopMic || r.tools?.canSpeak === false) void media.setMicrophone(false);
    else if (prefs?.microphoneOn) void media.setMicrophone(true);
    if (stopCamera || stopMic)
      setDeviceNote(stopCamera && stopMic ? 'צוות ההנחיה כיבה את המצלמה והמיקרופון' :
        stopCamera ? 'צוות ההנחיה כיבה את המצלמה' : 'צוות ההנחיה השתיק את המיקרופון');
  }, [quiet, connected, frozen, media.status, stops?.camera, stops?.mic, r.tools?.canSpeak]);
  useEffect(() => {
    if (!deviceNote) return;
    const t = setTimeout(() => setDeviceNote(''), 3500);
    return () => clearTimeout(t);
  }, [deviceNote]);
  const [panel, setPanel] = useState<Panel | null>(null),
    [leave, ask] = useState(false),
    [large, scale] = useState(false),
    [still, reduce] = useState(false);
  const layout = useRef<Record<string, [number, number]>>({}),
    side = useRef<HTMLElement>(null);
  const note = useNotice(r);
  const pending = !!(
    d.avRequest ||
    d.roleInvites.some((q) => q.id === id && !q.accepted) ||
    d.swap?.pendingIds.includes(id) ||
    (d.double?.approved && d.double.pendingIds.includes(id))
  );
  const chair = a.play && d.chair.visible && d.chair.actor === id;
  const focusChair = panel === 'role' && chair && !pending;
  const roleLabel = pending
    ? 'בקשה שממתינה לאישור שלך'
    : chair
      ? 'הכיסא שלי'
      : a.directing
        ? 'הסצנה שלי'
        : a.actor
          ? 'התפקיד שלי'
          : a.double
            ? 'הצטרפות ככפיל'
            : a.shadow
              ? 'כפיל פעיל'
              : 'השתתפות';
  const available: Record<Panel, boolean> = {
    settings: true,
    help: true,
    move: a.move,
    tools: a.pose || a.size || a.props || a.draw || a.background,
    object: !d.catchUntil && a.play && a.passing && d.turn === id && d.warmup === 'object' && can(d, id, 'warmup'),
    color: a.round && a.play && d.expressionEnabled,
    role:
      a.active &&
      !!(
        pending ||
        chair ||
        a.actor ||
        a.double ||
        d.double?.id === id ||
        d.double?.target === id ||
        d.roleInvites.some((q) => q.id === id) ||
        r.workshop?.enabled ||
        me?.stage
      ),
  };
  const current = panel && available[panel] && !frozen ? panel : null;
  const [pen, setPen] = useState(false),
    [ink, setInk] = useState<string>(palette[0][0]);
  const quick = a.draw && me?.stage && !frozen;
  const drawing = quick && pen && !current;
  const full = r.workshop.strokes.length >= 60;
  const pencil = usePencil(!!drawing, id, ink, r.workshop.strokes, send);
  useEffect(() => {
    if (!quick || current) setPen(false);
  }, [quick, current]);
  const passTo = !a.pass ? '' : d.pass === 'clockwise' || d.includeHosts ? d.passTargets[0] :
    d.warmup === 'ball' ? nextBallRecipient(r.people, d.turn, who => d.passTargets.includes(who)) : '';
  useEffect(() => {
    if (!current) setPanel(null);
    else {
      side.current?.scrollTo(0, 0);
      side.current?.focus({ preventScroll: true });
    }
  }, [current, focusChair]);
  const hand = d.hands.includes(id);
  function tab(key: Panel, icon: ReactNode, label = titles[key]) {
    return (
      available[key] && (
        <button
          aria-expanded={current === key}
          aria-controls={current === key ? 'child-panel' : undefined}
          onClick={() => setPanel(current === key ? null : key)}
        >
          {icon}
          <span>{label}</span>
        </button>
      )
    );
  }
  const exit = (
    <button className="child-exit" aria-label="יציאה מהמפגש" onClick={() => ask(true)}>
      <Icon name="exit" />
      <span>יציאה</span>
    </button>
  );
  return (
    <main
      className="dt-workspace child-room"
      dir="rtl"
      data-still={still}
      data-large={large}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !leave && !e.defaultPrevented) {
          setPanel(null);
          setPen(false);
        }
      }}
    >
      <DirectArtProvider room={r} send={send} enabled={!frozen && !current && !pen && !leave} pencilActive={!!drawing}
        onOpen={() => { setPanel(null); setPen(false); }}>
      <header className="dt-top child-header">
        <span className="dt-signal" data-on={!frozen}>
          <i />
          {!s.online
            ? 'מתחברים מחדש'
            : frozen
              ? 'בהפסקה'
              : r.seeded && !r.demoMedia
                ? 'בהדגמה'
                : connected
                  ? 'מחוברים לשיחה'
                  : media.status === 'connecting'
                    ? 'מתחברים לשיחה'
                    : 'בחדר ללא וידאו'}
        </span>
        <h1 title={d.title}>
          <bdi>{d.title}</bdi>
        </h1>
        <RoomBrand />
      </header>
      {frozen ? (
        <section className="dt-frozen child-pause">
          <div role="status">
            <Icon name="pause" />
            <h2>{s.online ? 'המפגש בהפסקה קצרה' : 'מנסים להתחבר מחדש'}</h2>
            <p>
              {!s.online
                ? 'נחזור לחדר כשהחיבור יתחדש.'
                : r.people.some((p) => p.supervising)
                  ? 'השיחה והפעילות נעצרו לרגע. נמשיך יחד כשהמטפלת תחדש את המפגש.'
                  : 'החיבור למטפלת נותק כרגע. השיחה והפעילות נעצרו עד שנוכל להמשיך יחד.'}
            </p>
            {!s.online && <button onClick={s.retry}>ניסיון חוזר</button>}
            {s.online && r.tools && r.tools.summary !== 'off' &&
                  <button onClick={() => send({op:'session', action:'stopSummary'})}>הפסקת הסיכום</button>}
            {exit}
          </div>
        </section>
      ) : (
        <>
          <section className="child-cue" data-pencil={drawing || undefined} aria-label="הנחיה לפעילות">
            {drawing ? (
              <>
                {!pencil.adjusting && <strong className={full ? 'pad-full' : ''} role="status">
                  {full ? 'אין מקום לקו נוסף. אפשר לבטל קו.' : 'בסוף כל קו כולם יראו אותו'}
                </strong>}
                {!pencil.adjusting && <div className="child-colors">
                  {palette.map(([hex, name]) => (
                    <button
                      key={hex}
                      aria-label={name}
                      aria-pressed={ink === hex}
                      style={{ backgroundColor: hex }}
                      onClick={() => setInk(hex)}
                    />
                  ))}
                </div>}
                {pencil.controls}
                {!pencil.adjusting && <button
                  disabled={!r.workshop.strokes.some((x) => x.author === id)}
                  onClick={() => send({ op: 'workshop', action: 'undoStroke', artist: id })}
                >
                  ביטול הקו שלי
                </button>}
                <button className="primary" onClick={() => setPen(false)}>
                  סיימתי
                </button>
              </>
            ) : (
              <>
                <span className="child-phase">
                  {d.phase === 'warmup'
                    ? warmupNames[d.warmup]
                    : d.phase === 'sharing'
                      ? 'מעגל שיתוף'
                      : d.phase === 'stage'
                        ? 'על הבמה'
                        : labels[d.phase]}
                </span>
                <strong role="status" dir="auto">
                  {d.speakerRequest ? 'הצעת להעביר ל' + getName(r, d.speakerRequest.id) + '. מחכים לאישור המטפלת'
                    : a.passing ? cue(r) : note || cue(r)}
                </strong>
                {a.round && a.play && d.turn === id && (d.speakerRequest ?
                  <button onClick={() => send(direct('decideSpeaker', { value: false, ref: d.speakerRequest?.ref }))}>
                    ביטול ההצעה
                  </button> : d.passTargets.length > 0 &&
                  <span>אפשר ללחוץ על דמות כדי להציע למטפלת למי להעביר את התור</span>)}
                {(a.joinStage || (a.active && a.actor)) && (
                  <button
                    className={a.joinStage ? 'primary' : ''}
                    onClick={() => send(direct('stageActor', { id, value: !a.actor }))}
                  >
                    {a.actor ? 'חזרה לקהל' : 'עלייה לבמה'}
                  </button>
                )}
                {available.role && (
                  <button
                    className="child-invite"
                    data-pending={pending}
                    title={!pending && a.actor ? [
                      a.swap && 'בקשת החלפת תפקידים',
                      a.hostDoubles.length > 0 && 'בקשה לכפיל מהמטפלת',
                    ].filter(Boolean).join(' · ') || undefined : undefined}
                    onClick={() => setPanel('role')}
                  >
                    <Glyph name={pending ? 'bell' : 'masks'} />
                    {roleLabel}
                  </button>
                )}
                {a.play && d.improvInvite?.id === id && <>
                  <span>רוצה לאלתר יחד עם {getName(r,d.turn)}?</span>
                  <button onClick={() => send(direct('improvReply',{ref:d.improvInvite?.ref,value:true}))}>כן, נאלתר יחד</button>
                  <button onClick={() => send(direct('improvReply',{ref:d.improvInvite?.ref,value:false}))}>לא הפעם</button>
                </>}
                {d.improvPartner === id && <button onClick={() => send(direct('improvStop'))}>סיום ההשתתפות באלתור</button>}
                {(a.round || (d.phase === 'warmup' && !a.passing)) && a.play && d.turn === id && (
                  <button onClick={() => send(direct('skip', { value: d.skipId !== id }))}>
                    {d.skipId === id ? 'ביטול הדילוג' : 'אני רוצה לדלג'}
                  </button>
                )}
                {available.color && <button onClick={() => setPanel('color')}>בחירת צבע</button>}
                {available.object && <button onClick={() => setPanel('object')}>עיצוב החפץ</button>}
                {passTo && (
                  <>
                    <button className="primary" onClick={() => send(direct('turn', { id: passTo }))}>
                      {d.warmup === 'ball' ? 'מסירת הכדור' : 'העברת החפץ'} ל{getName(r, passTo)}
                    </button>
                  </>
                )}
              </>
            )}
          </section>
          <div className="child-space">
            <section className="dt-stage" aria-label="מרחב המפגש">
              <FeedbackBar r={r} send={send} />
              <Stage
                placingDouble={current === 'role' && a.double && !pending}
                room={r}
                send={send}
                mediaRoom={media.room}
                people={r.people}
                scene={r.scene}
                workshop={r.workshop}
                drawing={pencil.drawing}
                movement={{
                  layout,
                  host: false,
                  selfId: id,
                  commit: (who, [x, y]) => void send(direct('position', { id: who, x, y })),
                }}
                onChooseRecipient={a.round && a.play && d.turn === id && d.passTargets.length ? who => {
                  setPanel(null);
                  void send(direct('requestSpeaker', { id: who, turnSeq: d.turnSeq }));
                } : a.pass && d.pass !== 'clockwise' ? (who) => {
                  setPanel(null);
                  void send(direct('turn', { id: who }));
                } : undefined}
                video={(who) =>
                  quiet ? (
                    who === id && preview.stream ? <DemoFace stream={preview.stream} /> : null
                  ) : media.room ? <VideoFace room={media.room} identity={who} /> : null
                }
              />
              {media.room && <RoomAudio room={media.room} playback={media.playback} />}
            </section>
            {current && (
              <aside
                id="child-panel"
                ref={side}
                tabIndex={-1}
                className="dt-side"
                aria-label={titles[current]}
              >
                <div className="child-heading">
                  <h2>
                    {focusChair
                      ? 'הכיסא שלי'
                      : current === 'role' && a.directing
                        ? 'הסצנה שלי'
                        : titles[current]}
                  </h2>
                  <button aria-label="סגירת החלונית" onClick={() => setPanel(null)}>
                    <Icon name="close" />
                  </button>
                </div>
                <div className="dt-stack dt-detail" key={current}>
                  {current === 'settings' && <NetworkStatus quality={media.quality} />}
                  {current === 'role' && (
                    <>
                      {me?.stage && !a.actor && (
                        <button onClick={() => send(direct('declineRole'))}>חזרה לקהל</button>
                      )}
                      <RoleTools
                        r={r}
                        send={send}
                        connected={connected}
                        camera={media.camera}
                        microphone={media.microphone}
                        toggleCamera={media.toggleCamera}
                        toggleMicrophone={media.toggleMicrophone}
                      />
                    </>
                  )}
                  {current === 'move' && <Movement r={r} send={send} layout={layout} />}
                  {current === 'tools' && <PersonalTools r={r} send={send} />}
                  {current === 'object' && <ObjectTools r={r} send={send} />}
                  {current === 'color' && (
                    <>
                      <p>איזה צבע מתאים לך עכשיו? רק צוות ההנחיה יראה מה בחרת.</p>
                      <Colors
                        value={d.expressions[id]}
                        choose={(value) => send(direct('expression', { value }))}
                      />
                      {d.expressions[id] && (
                        <button onClick={() => send(direct('expression', { value: '' }))}>
                          הסרת הצבע
                        </button>
                      )}
                    </>
                  )}
                  {current === 'settings' && (
                    <>
                      <label className="dt-check">
                        טקסט גדול
                        <input
                          type="checkbox"
                          checked={large}
                          onChange={(e) => scale(e.target.checked)}
                        />
                      </label>
                      <label className="dt-check">
                        פחות תנועה
                        <input
                          type="checkbox"
                          checked={still}
                          onChange={(e) => reduce(e.target.checked)}
                        />
                      </label>
                      <button
                        onClick={async () => {
                          try {
                            if (document.fullscreenElement) await document.exitFullscreen();
                            else await document.documentElement.requestFullscreen();
                          } catch {
                            s.setError('אי אפשר לעבור למסך מלא בדפדפן הזה.');
                          }
                        }}
                      >
                        מסך מלא
                      </button>
                      {connected ? (
                        <Devices media={media} />
                      ) : (
                        <p>
                          {r.seeded && !r.demoMedia
                            ? 'בחדר ההדגמה אין שידור של קול או וידאו.'
                            : 'בחירת ציוד תופיע אחרי החיבור לשיחה.'}
                        </p>
                      )}
                    </>
                  )}
                  {current === 'help' && (
                    <>
                      <h3>איפה אני?</h3>
                      <p>ליד השם שלך כתוב ״אני״. אפשר לדבר עם הקבוצה כשהמיקרופון פתוח.</p>
                      <h3>איך משתתפים?</h3>
                      <p>
                        {a.pass
                          ? 'לחיצה על דמות מוסרת לה מיד. במסירה לפי הסדר משתמשים בכפתור למעלה.'
                          : a.actor
                            ? 'בתפקיד שלי אפשר לבקש הפסקה או לחזור לקהל. לא חייבים להסכים להצעות.'
                            : a.double
                              ? 'אפשר לצפות בסיפור או לבקש להצטרף ככפיל.'
                              : 'המטפלת תלווה אותנו. בכל פעילות יופיעו הכפתורים שמתאימים לה.'}
                      </p>
                      <p>אפשר לצאת מהמפגש בכל רגע. אם רוצים לחזור, צריך לבקש שוב להיכנס.</p>
                    </>
                  )}
                </div>
              </aside>
            )}
          </div>
          <footer className="child-footer">
            {!current && !drawing && a.play && d.stageOpen && !d.creationPaused && (
              <ChildStageTools key={[a.props, a.background, d.backdropLocked, me?.stage].join(':')} r={r} send={send} pencil={quick ? () => setPen(true) : undefined} />
            )}
            <ChildNotice r={r} send={send} />
            {deviceNote && <div role="status">{deviceNote}</div>}
            {quiet && preview.error && <div role="alert">{preview.error}</div>}
            {media.error && <div role="alert">{media.error}</div>}
            {media.audioBlocked && <button onClick={media.startAudio}>הפעלת שמע</button>}
            {me?.mediaLost && (
              <button onClick={() => send({ op: 'recoverMedia' })}>חיבור מחדש לשיחה</button>
            )}
            <div className="child-dock dt-control-bar" role="group" aria-label="הפעולות שלי">
              <div className="child-dock-group" role="group" aria-label="הגדרות ועזרה">
                {tab('settings', <Glyph name="gear" />)}
                {tab('help', <Icon name="guide" />)}
              </div>
              <div className="child-dock-group" role="group" aria-label="שמע ומצלמה">
                <button
                  className="child-device-control"
                  aria-label={media.microphone ? 'השתקת מיקרופון' : media.openingMicrophone ? 'ביטול הפעלת מיקרופון' : 'הפעלת מיקרופון'}
                  disabled={!connected || r.tools?.canSpeak === false}
                  aria-pressed={media.microphone}
                  onClick={media.toggleMicrophone}
                >
                  <Icon name="mic" />
                  <span>{r.tools?.canSpeak === false ? 'הקשבה' : media.microphone ? 'השתקה' : media.openingMicrophone ? 'ביטול' : 'מיקרופון'}</span>
                </button>
                <button
                  className="child-device-control"
                  aria-label={camera ? 'כיבוי מצלמה' : openingCamera ? 'ביטול הפעלת מצלמה' : 'הפעלת מצלמה'}
                  title={quiet ? 'הדגמה שקטה · רק אני רואה את המצלמה' : undefined}
                  disabled={quiet ? frozen || !r.started : !connected}
                  aria-pressed={camera}
                  onClick={quiet ? preview.toggle : media.toggleCamera}
                >
                  <Icon name="camera" />
                  <span>{camera ? 'כיבוי מצלמה' : openingCamera ? 'ביטול' : quiet ? 'מצלמה מקומית' : 'מצלמה'}</span>
                </button>
              </div>
              {((a.active && d.handEnabled) || available.move || available.tools) && (
                <div className="child-dock-group child-participation" role="group" aria-label="השתתפות במפגש">
                  {a.active && d.handEnabled && (
                    <button aria-pressed={hand} onClick={() => send(direct('hand', { value: !hand }))}>
                      <Icon name="hand" />
                      <span>{hand ? 'הורדת יד' : 'הרמת יד'}</span>
                    </button>
                  )}
                  {tab('move', <Glyph name="move" />)}
                  {tab('tools', <Glyph name="kit" />)}
                </div>
              )}
              {exit}
            </div>
          </footer>
        </>
      )}
      {leave && (
        <Modal title="רוצה לצאת מהמפגש?" close={() => ask(false)}>
          <p>הקבוצה תישאר בחדר. כדי לחזור צריך לבקש שוב להיכנס.</p>
          <div className="dt-row">
            <button onClick={() => ask(false)}>להישאר במפגש</button>
            <button className="danger" disabled={s.busy} onClick={() => void s.exitChild()}>
              יציאה
            </button>
          </div>
        </Modal>
      )}
      </DirectArtProvider>
    </main>
  );
}
