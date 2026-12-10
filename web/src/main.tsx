import { createRoot } from 'react-dom/client';
import { useState, useRef, useEffect, type ReactNode } from 'react';
import { RoomAudio, VideoFace, useStageMedia } from '@stage/media/react';
import {
  secureDeployment,
  cohostUrl,
  inviteUrl,
  lostMedia,
  notifyMedia,
  useRoom,
  type Person,
  type Snapshot,
} from './room';
import { Mark, Icon, Stage, colorNumber, colorSets, sceneNames } from './Art';
import './style.css';
import { Entrance } from './Entrance';
import { WorkshopPanel, palette } from './Workshop';
import { DemoFace, useDemoCamera } from './DemoCamera';
import './theatre.css';

type Session = ReturnType<typeof useRoom>;
type Send = Session['command'];
function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="notice">
      <Mark />
      <h1>{title}</h1>
      {children}
    </main>
  );
}
function PersonControl({
  p,
  send,
  host,
  own,
  full,
  canMove,
  room,
}: {
  room: Snapshot;
  p: Person;
  send: Send;
  host: boolean;
  own: boolean;
  full: boolean;
  canMove: boolean;
}) {
  const [role, setRole] = useState(p.role);
  useEffect(() => {
    setRole(p.role);
  }, [p.role]);
  return (
    <div className="person">
      <div className="person-line">
        <span className="dot" style={{ background: colorSets[colorNumber(p.id, room.people)][0] }} />
        <strong>
          <bdi>{p.name}</bdi>
        </strong>
        <small>
          {[
            p.isCoHost
              ? 'מנחה נוסף'
              : p.isHost
                ? p.name === 'מנחה'
                  ? ''
                  : 'מנחה'
                : p.simulated
                  ? 'הדגמה'
                  : p.stage
                    ? 'על הבמה'
                    : 'במעגל',
            own ? 'אני' : '',
            !p.online ? 'מנותק' : p.mediaLost ? 'ללא שיחה' : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
        {room.started && !room.exercise && !p.isHost && (host || (own && canMove)) && (
          <button
            className="compact"
            disabled={!p.online || (!p.stage && full)}
            onClick={() => send({ op: p.stage ? 'seat' : 'stage', id: p.id })}
          >
            {p.stage ? 'למעגל' : 'לבמה'}
          </button>
        )}
      </div>
      {room.exercise && p.stage && host && (
        <form
          className="role"
          onSubmit={(e) => {
            e.preventDefault();
            void send({ op: 'role', id: p.id, value: role });
          }}
        >
          <input
            dir="auto"
            aria-label={'תפקיד של ' + p.name}
            value={role}
            maxLength={28}
            onChange={(e) => setRole(e.target.value)}
          />
          <button className="compact" disabled={!role.trim() || p.role === role}>
            שמירה
          </button>
        </form>
      )}
      {room.exercise && p.stage && (own || (host && p.simulated)) && (
        <label className="size">
          גודל הדמות
          <select
            aria-label={'גודל הדמות של ' + p.name}
            value={p.size}
            onChange={(e) => send({ op: 'size', id: p.id, value: Number(e.target.value) })}
          >
            {[0.75, 1, 1.25, 1.5].map((n) => (
              <option key={n} value={n}>
                {Math.round(n * 100)}%
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
function Invite({ id, credential }: { id: string; credential?: string }) {
  const url = credential ? cohostUrl(id, credential) : inviteUrl(id),
    [copied, setCopied] = useState(false),
    [fallback, setFallback] = useState(false);
  return (
    <div className="invite">
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          } catch {
            setFallback(true);
          }
        }}
      >
        <Icon name="link" />
        {copied ? 'הקישור הועתק' : credential ? 'קישור למנחה נוסף' : 'העתקת קישור'}
      </button>
      <a href={url} target="_blank" rel="noopener noreferrer">
        {credential ? 'פתיחת חלון למנחה נוסף' : 'פתיחת חלון משתתף'} <Icon name="expand" />
      </a>
      {fallback && (
        <input
          aria-label={credential ? 'הזמנה להנחיה' : 'קישור להזמנה'}
          dir="ltr"
          readOnly
          value={url}
          onFocus={(e) => e.target.select()}
        />
      )}
    </div>
  );
}
function Panel({
  s,
  room: r,
  tools,
  setTools,
}: {
  s: Session;
  room: Snapshot;
  tools: boolean;
  setTools: (v: boolean) => void;
}) {
  const { command: send } = s,
    cast = r.people.filter((p) => p.stage),
    sim = cast.find((p) => p.simulated),
    self = cast.find((p) => p.id === r.selfId),
    host = r.isHost;
  return (
    <aside id="room-controls" className="panel" aria-label="ניהול החדר">
      {r.started && (host || r.workshop?.enabled) && (
        <nav className="tabs" aria-label="תפריט מפגש">
          <button aria-pressed={!tools} onClick={() => setTools(false)}>
            <Icon name="people" />
            משתתפים
          </button>
          <button aria-pressed={tools} onClick={() => setTools(true)}>
            <Icon name="tools" />
            כלי במה
          </button>
        </nav>
      )}
      {host && r.waiting.length > 0 && (
        <section className="waiting" aria-live="polite">
          <h2>ממתינים לכניסה</h2>
          {r.waiting.map((p) => (
            <div className="person-line" key={p.id}>
              <bdi>{p.name}</bdi>
              <button className="compact primary" onClick={() => send({ op: 'approve', id: p.id })}>
                אישור כניסה
              </button>
              <button className="compact" onClick={() => send({ op: 'reject', id: p.id })}>
                דחייה
              </button>
            </div>
          ))}
        </section>
      )}
      {r.started && r.workshop && (
        <div hidden={!tools || (!host && !r.workshop.enabled)}>
          <WorkshopPanel room={r} send={send} />
        </div>
      )}
      <div hidden={tools && r.started && (host || r.workshop?.enabled)}>
        <section>
          <h2>משתתפים ({r.people.filter((p) => p.online).length})</h2>
          {host && <Invite id={r.roomId} />}
          {host && r.hostInvite && <Invite id={r.roomId} credential={r.hostInvite} />}
          {r.people.map((p) => (
            <PersonControl
              room={r}
              key={p.id}
              p={p}
              send={send}
              own={p.id === r.selfId}
              host={host}
              full={cast.length === 2}
              canMove={r.movement}
            />
          ))}
          {r.started && !r.exercise && host && (
            <label className="move">
              <input
                type="checkbox"
                checked={r.movement}
                onChange={(e) => send({ op: 'movement', value: e.target.checked })}
              />
              לאפשר מעבר עצמאי לבמה ולמעגל
            </label>
          )}
        </section>
        {r.started && r.mode === 'group' && (
          <section className="exercise" aria-live="polite">
            <h2>חילוף תפקידים</h2>
            {host && cast.length === 2 && (
              <button
                className="primary compact"
                onClick={() => send({ op: 'exercise', value: !r.exercise })}
              >
                {r.exercise ? 'סיום התרגיל' : 'התחלת תרגיל'}
              </button>
            )}
            {r.swap ? (
              <>
                <p>
                  התקבלה בקשת החלפה מאת <bdi>{r.people.find((p) => p.id === r.swap)?.name}</bdi>.
                </p>
                {host && (
                  <div className="buttons">
                    <button className="primary compact" onClick={() => send({ op: 'approveSwap' })}>
                      אישור החלפה
                    </button>
                    <button className="compact" onClick={() => send({ op: 'cancelSwap' })}>
                      ביטול
                    </button>
                  </div>
                )}
              </>
            ) : cast.length < 2 ? (
              <p>
                {host ? 'כדי להתחיל, מזמינים שתי דמויות לבמה.' : 'אפשר לבקש החלפה כששתי דמויות על הבמה.'}
              </p>
            ) : !r.exercise ? (
              <p>
                {host
                  ? 'אחרי התחלת התרגיל אפשר לתת שמות לתפקידים ולבקש חילוף.'
                  : 'ממתינים לתחילת התרגיל.'}
              </p>
            ) : host && sim ? (
              <button className="compact" onClick={() => send({ op: 'requestSwap', id: sim.id })}>
                בקשת החלפה לדוגמה
              </button>
            ) : self ? (
              <button className="primary" onClick={() => send({ op: 'requestSwap' })}>
                בקשת החלפה
              </button>
            ) : (
              <p>שני המשתתפים שעל הבמה יכולים לבקש חילוף.</p>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}
function Confirm({ stop, accept, reset }: { stop: () => void; accept: () => void; reset: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={stop} aria-labelledby="confirm-heading">
      <h2 id="confirm-heading">{reset ? 'לחזור למעגל?' : 'לסיים את המפגש לכולם?'}</h2>
      <p>
        {reset
          ? 'הדמויות יחזרו למעגל. התפקידים, הרקע והגדלים יתאפסו.'
          : 'כולם ייצאו מהחדר וקישור ההזמנה יפסיק לפעול.'}
      </p>
      <div className="buttons">
        <button onClick={stop}>ביטול</button>
        <button className="danger" onClick={accept}>
          {reset ? 'חזרה למעגל' : 'כן, לסיים'}
        </button>
      </div>
    </dialog>
  );
}
function Room({ s, room: r }: { s: Session; room: Snapshot }) {
  const [confirm, setConfirm] = useState<'' | 'reset' | 'end'>('');
  const [away, setAway] = useState(false);
  const [tools, setTools] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [scenes, setScenes] = useState(false);
  useEffect(() => {
    if (r.waiting.length || r.swap) setCollapsed(false);
    if (r.swap) setTools(false);
  }, [r.waiting.length, r.swap]);
  const [picker, setPicker] = useState(false);
  const me = r.people.find((p) => p.id === r.selfId);
  const partner = r.people.find((p) => p.id !== r.selfId && p.isHost && p.online && p.supervising);
  const paused = r.status === 'paused',
    host = r.isHost,
    sim = r.seeded,
    act = s.command;
  const media = useStageMedia(
    s.ticket,
    s.online && !paused && !away && r.started,
    notifyMedia,
    lostMedia,
  );
  const frozen = paused || !s.online;
  const preview = useDemoCamera(sim && r.started && !frozen && !away);
  const [faceId, setFaceId] = useState(r.selfId);
  const faces = r.people.filter((p) => p.online && (p.id === r.selfId || (host && p.simulated)));
  const selectedFace = faces.some((p) => p.id === faceId) ? faceId : r.selfId;
  const [pen, setPen] = useState(false);
  const [ink, setInk] = useState<string>(palette[0][0]);
  const w = r.workshop;
  const artist =
    !frozen && r.started
      ? r.people.find(
          (p) =>
            p.online &&
            !p.isHost &&
            (host ? p.simulated : p.id === r.selfId) &&
            (p.stage ||
              (w?.enabled &&
                w.mode === 'scene' &&
                (w.lead === p.id || w.cast.includes(p.id) || w.double === p.id))),
        )
      : undefined;
  useEffect(() => {
    setPen(false);
  }, [artist?.id]);
  const drawing = pen && !!artist;
  const canUndo = w?.strokes.some((stroke) => stroke.author === artist?.id);
  const fullPaper = (w?.strokes.length ?? 0) >= 60;
  if (away)
    return (
      <Notice title="יצאת מהחדר">
        <p>
          {partner
            ? 'מנחה נוסף נשאר בחדר. אפשר לחזור למפגש בחלון הזה.'
            : 'אם אין מנחה פעיל בחדר, המפגש מושהה לחמש דקות. אפשר לחזור מהחלון הזה.'}
        </p>
        <button className="primary" onClick={() => location.reload()}>
          חזרה למפגש
        </button>
      </Notice>
    );
  return (
    <main className="workspace">
      <div className="toolbar">
        <div>
          <div className="room-title">
            <Mark />
            <h1>{sim ? 'חדר הדגמה' : 'חדר צוות'}</h1>
          </div>
          <small>
            {me?.name !== 'מנחה' && (
              <>
                <bdi>{me?.name}</bdi> ·{' '}
              </>
            )}
            {me?.isCoHost ? 'מנחה נוסף' : host ? 'תצוגת מנחה' : 'תצוגת משתתף'}
          </small>
        </div>
        <div className="buttons">
          {host ? (
            <>
              <button
                disabled={!s.online}
                onClick={async () => {
                  if (await act({ op: 'leave' })) setAway(true);
                }}
              >
                <Icon name="exit" />
                יציאה זמנית
              </button>
              {r.started && (
                <button disabled={!s.online} onClick={() => act({ op: paused ? 'continue' : 'pause' })}>
                  <Icon name={paused ? 'play' : 'pause'} />
                  {paused ? 'המשך המפגש' : 'השהיה'}
                </button>
              )}
              <button className="danger" disabled={!s.online} onClick={() => setConfirm('end')}>
                סיום המפגש
              </button>
            </>
          ) : (
            <button
              className="danger"
              disabled={!s.online}
              onClick={async () => {
                if (await act({ op: 'leave' })) s.home();
              }}
            >
              יציאה מהמפגש
            </button>
          )}
        </div>
      </div>
      {frozen && (
        <div className="pause-banner" role="status">
          {!s.online
            ? 'החיבור לשרת אבד. מנסים להתחבר מחדש.'
            : host
              ? 'המפגש מושהה. אפשר להמשיך כשכולם מוכנים.'
              : 'המפגש מושהה עד לחזרת המנחה.'}
        </div>
      )}
      <div className={'room-layout' + (collapsed ? ' collapsed' : '')} inert={frozen}>
        <div className="stage-area">
          {!r.started ? (
            <div className="lobby">
              <Mark />
              <h2>לפני תחילת המפגש {r.mode === 'individual' ? 'הפרטני' : 'הקבוצתי'}</h2>
              <p>
                {host
                  ? 'אפשר להזמין משתתפים ולאשר את הכניסה שלהם.'
                  : 'הכניסה אושרה. ממתינים לתחילת המפגש.'}
              </p>
              {host && (
                <button className="primary" onClick={() => act({ op: 'start' })}>
                  התחלת המפגש
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="scene-line">
                <button
                  className="panel-button compact"
                  aria-controls="room-controls"
                  aria-expanded={!collapsed}
                  onClick={() => setCollapsed(!collapsed)}
                >
                  <Icon name="panel" />
                  {collapsed ? 'הצגת התפריט' : 'הסתרת התפריט'}
                </button>
                {host ? (
                  <>
                    <label>
                      <span className="visually-hidden">{sim ? 'רקע להדגמה' : 'רקע לבמה'}</span>
                      <select
                        value={r.scene}
                        onChange={(e) => act({ op: 'scene', value: e.target.value })}
                      >
                        {Object.entries(sceneNames).map(([key, v]) => (
                          <option key={key} value={key}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="compact scenes-button"
                      aria-expanded={scenes}
                      onClick={() => setScenes(!scenes)}
                    >
                      <Icon name="picture" />
                      רקעים
                    </button>
                    <button className="plain compact" onClick={() => setConfirm('reset')}>
                      <Icon name="reset" />
                      איפוס התרגיל
                    </button>
                  </>
                ) : (
                  <strong>{sceneNames[r.scene]}</strong>
                )}
                {artist && !drawing && (
                  <button className="pen-action" onClick={() => setPen(true)}>
                    <Icon name="pencil" />
                    {host ? 'ציור בתור ' + artist.name : 'ציור'}
                  </button>
                )}
                {host && w?.strokes.length > 0 && (
                  <button
                    className="plain compact"
                    onClick={() => act({ op: 'workshop', action: 'clearDrawing' })}
                  >
                    ניקוי הציור
                  </button>
                )}
              </div>
              {host && scenes && (
                <div className="scene-options" role="group" aria-label="בחירת תפאורה">
                  {Object.entries(sceneNames).map(([id, name]) => (
                    <button
                      key={id}
                      aria-pressed={r.scene === id}
                      onClick={async () => {
                        if (await act({ op: 'scene', value: id })) setScenes(false);
                      }}
                    >
                      <span className={'thumbnail ' + id} />
                      {name}
                    </button>
                  ))}
                  <button className="compact" aria-label="סגירת הרקעים" onClick={() => setScenes(false)}>
                    <Icon name="close" />
                  </button>
                </div>
              )}
              {drawing && (
                <div className="drawing-tools" role="group" aria-label="כלי ציור">
                  {palette.map(([value, label]) => (
                    <button
                      key={value}
                      className="ink"
                      aria-label={label}
                      aria-pressed={ink === value}
                      onClick={() => setInk(value)}
                    >
                      <span style={{ background: value }} />
                    </button>
                  ))}
                  <button
                    disabled={!canUndo}
                    onClick={() => act({ op: 'workshop', action: 'undoStroke', artist: artist.id })}
                  >
                    <Icon name="reset" />
                    ביטול קו
                  </button>
                  <button onClick={() => setPen(false)}>סיימתי</button>
                  {fullPaper && (
                    <span role="status">הדף מלא. אפשר לבטל קו או לבקש מהמנחה לנקות את הציור.</span>
                  )}
                </div>
              )}
              <Stage
                drawing={
                  drawing && !fullPaper
                    ? {
                        color: ink,
                        commit: (points) =>
                          void act({
                            op: 'workshop',
                            action: 'stroke',
                            artist: artist.id,
                            color: ink,
                            points,
                          }),
                      }
                    : undefined
                }
                people={r.people}
                scene={r.scene}
                workshop={r.workshop}
                movement={{
                  host,
                  selfId: r.selfId,
                  commit: (id, value) => void act({ op: 'workshop', action: 'move', id, value }),
                }}
                center={
                  host && !r.workshop?.enabled ? (
                    <button className="stage-add" onClick={() => setPicker(true)}>
                      <Icon name="plus" />
                      העלאה לבמה
                    </button>
                  ) : null
                }
                video={(id) =>
                  sim ? (
                    preview.stream && id === selectedFace ? (
                      <DemoFace stream={preview.stream} />
                    ) : null
                  ) : !frozen && media.room ? (
                    <VideoFace room={media.room} identity={id} />
                  ) : null
                }
              />
              <div className="av">
                {!frozen && media.room && <RoomAudio room={media.room} />}
                {sim && !frozen ? (
                  <>
                    <button
                      className="compact"
                      aria-pressed={!!preview.stream}
                      onClick={() => void preview.toggle()}
                    >
                      <Icon name="camera" />
                      {preview.waiting
                        ? 'ביטול בקשת מצלמה'
                        : preview.stream
                          ? 'כיבוי מצלמה'
                          : 'הפעלת מצלמה'}
                    </button>
                    {host && (
                      <label className="demo-target">
                        הצגת הווידאו על
                        <select value={selectedFace} onChange={(e) => setFaceId(e.target.value)}>
                          {faces.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.id === r.selfId ? 'עצמי' : p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <small role="status">
                      {preview.waiting ? 'ממתינים לאישור מצלמה בדפדפן' : 'רק אצלך, ללא שמע או שידור'}
                    </small>
                    {preview.error && <small role="alert">{preview.error}</small>}
                  </>
                ) : media.status === 'connected' && !frozen ? (
                  <>
                    <button
                      className="compact"
                      aria-pressed={media.camera}
                      onClick={() => void media.toggleCamera()}
                    >
                      <Icon name="camera" />
                      {media.camera ? 'כיבוי מצלמה' : 'הפעלת מצלמה'}
                    </button>
                    <button
                      className="compact"
                      aria-pressed={media.microphone}
                      onClick={() => void media.toggleMicrophone()}
                    >
                      <Icon name="mic" />
                      {media.microphone ? 'השתקת מיקרופון' : 'הפעלת מיקרופון'}
                    </button>
                    {media.audioBlocked && (
                      <button className="compact" onClick={() => void media.startAudio()}>
                        הפעלת שמע
                      </button>
                    )}
                  </>
                ) : (
                  <small>
                    {frozen
                      ? 'השיחה מושהית'
                      : media.status === 'connecting'
                        ? 'מתחברים לשיחה…'
                        : 'וידאו ושמע אינם מחוברים. הבמה זמינה לתרגול.'}
                  </small>
                )}
                {media.error && <small role="alert">{media.error}</small>}
                {me?.mediaLost && !frozen && (
                  <button onClick={() => act({ op: 'recoverMedia' })}>חיבור מחדש לשיחה</button>
                )}
              </div>
            </>
          )}
          {host && !secureDeployment && !r.started && (
            <p className="tip">לבדיקה במחשב הזה, פתחו חלון משתתף ואשרו את הבקשה כאן.</p>
          )}
        </div>
        <Panel s={s} room={r} tools={tools} setTools={setTools} />
      </div>
      {picker && <StagePicker room={r} send={act} stop={() => setPicker(false)} />}
      {confirm && (
        <Confirm
          reset={confirm === 'reset'}
          stop={() => setConfirm('')}
          accept={() => {
            void act({ op: confirm });
            setConfirm('');
          }}
        />
      )}
    </main>
  );
}
function StagePicker({ room, send, stop }: { room: Snapshot; send: Send; stop: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const list = room.people.filter((p) => p.online && !p.isHost && !p.stage);
  return (
    <dialog className="picker" ref={ref} onCancel={stop} aria-labelledby="picker-title">
      <h2 id="picker-title">מי עולה לבמה?</h2>
      {list.length === 0 && <p>אפשר להזמין משתתפים דרך תפריט המשתתפים.</p>}
      {list.map((p) => (
        <button
          className="wide"
          key={p.id}
          onClick={async () => {
            if (await send({ op: 'stage', id: p.id })) stop();
          }}
        >
          <bdi>{p.name}</bdi>
          <Icon name="plus" />
        </button>
      ))}
      <button className="plain" onClick={stop}>
        סגירה
      </button>
    </dialog>
  );
}
function App() {
  const s = useRoom(),
    r = s.state;
  return (
    <>
      {!s.online && !r && (
        <div className="offline-bar" role="status">
          מתחברים לשרת המקומי…
        </div>
      )}
      {s.error && (
        <div className="alert" role="alert">
          {s.error}
          <button className="plain compact" onClick={() => s.setError('')}>
            סגירה
          </button>
        </div>
      )}
      {!r ? (
        <Entrance session={s} />
      ) : r.status === 'waiting' ? (
        <Notice title="ממתינים לאישור">
          <p>{s.online ? 'הבקשה נשלחה למנחה. החדר ייפתח כאן אחרי האישור.' : 'מנסים לחדש את החיבור…'}</p>
          <button
            disabled={!s.online}
            onClick={async () => {
              if (await s.command({ op: 'leave' })) s.home();
            }}
          >
            ביטול הבקשה
          </button>
        </Notice>
      ) : r.status === 'ended' || r.status === 'removed' ? (
        <Notice title={r.status === 'ended' ? 'המפגש הסתיים' : 'הכניסה לא אושרה'}>
          <button onClick={s.home}>חזרה למסך הבית</button>
        </Notice>
      ) : (
        <Room s={s} room={r} />
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
