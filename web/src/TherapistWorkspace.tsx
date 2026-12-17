import { useEffect, useRef, useState } from 'react';
import { roundQuestions } from './roundQuestions';
import { RoomAudio, VideoFace, useStageMedia } from '@stage/media/react';
import { DemoFace, useDemoCamera } from './DemoCamera';
import { Icon, Mark, RoomBrand } from './Art';
import { DirectArtProvider } from './CreativePanel';
import { send as report } from './room';
import { FeedbackBar, SummaryButton } from './SessionPanel';
import { Stage } from './StudioStage';
import { Glyph } from './Glyph';
import { MeetingClock } from './MeetingClock';
import { RoomChest } from './RoomChest';
import { Detail, Menu } from './MeetingMenu';
import { Modal, labels, swapActors, type Section, type Session, Pick } from './RoomKit';

import { readDeviceChoice, takeHostMedia } from './devices';
import { lostMedia, notifyMedia, type Snapshot } from './room';
import { can, direct } from './director';
import { palette } from './Workshop';
import { usePencil } from './InkTools';
import './therapist.css';

export function TherapistWorkspace({ s, r }: { s: Session; r: Snapshot }) {
  const d = r.director,
    host = r.isHost,
    send = s.command,
    sim = r.seeded && !r.demoMedia && host,
    me = r.people.find((x) => x.id === r.selfId);
  const [section, setSection] = useState<Section>('menu'),
    [chosen, pick] = useState(''),
    [hidden, hide] = useState(!host),
    [away, leave] = useState(false),
    [confirm, ask] = useState<'' | 'end' | 'leave'>(''),
    [face, show] = useState(r.selfId),
    [large, scale] = useState(false),
    [still, reduce] = useState(false),
    [pen, draw] = useState(false),
    [ink, color] = useState<string>(palette[0][0]),
    [events, update] = useState<string[]>([]),
    [unread, mark] = useState(false);
  const panel = useRef<HTMLElement>(null),
    prev = useRef(r.people);
  const paused = r.status === 'paused',
    frozen = paused || !s.online,
    canEnd = host && (d.primaryId === r.selfId || d.canEnd);
  const media = useStageMedia(
    s.ticket,
    s.online && !paused && !away && r.started,
    notifyMedia,
    lostMedia,
    readDeviceChoice(),
    r.demoMedia,
  );
  const since = r.tools?.summary === 'active' && !r.tools.facts?.demoEventsOnly ? r.tools.facts?.since : undefined;
  const people = useRef(r.people);
  useEffect(() => { people.current = r.people; }, [r.people]);
  useEffect(() => {
    const room = media.room;
    if (!room || since == null || frozen || away || d.primaryId !== r.selfId) return;
    const interval = window.setInterval(() => {
      const ids = people.current.filter(p => {
        if (!p.online || p.simulated) return false;
        const peer = p.id === r.selfId ? room.localParticipant : room.remoteParticipants.get(p.id);
        return peer?.isSpeaking && peer.isMicrophoneEnabled;
      }).map(p => p.id);
      if (ids.length) void report({
        op: 'session', action: 'voiceSample', roomId: r.roomId, actionId: crypto.randomUUID(), ids, since,
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [media.room, since, frozen, away, d.primaryId, r.selfId, r.roomId]);
  const preview = useDemoCamera(sim && r.started && !frozen && !away);
  const faces = r.people.filter((p) => p.online && (p.id === r.selfId || p.simulated)),
    faceId = faces.some((p) => p.id === face) ? face : r.selfId;
  const video = sim ? !!preview.stream : media.camera,
    connected = media.status === 'connected';
  useEffect(() => {
    if (frozen || away || r.seeded || media.status === 'failed') {
      takeHostMedia(r.roomId);
      return;
    }
    if (!connected || !media.room) return;
    const pending = takeHostMedia(r.roomId);
    if (pending?.camera) void media.setCamera(true);
    if (pending?.mic && r.tools?.canSpeak !== false) void media.setMicrophone(true);
  }, [r.roomId, frozen, away, r.seeded, connected, media.room, media.status, r.tools?.canSpeak]);
  const camera = sim ? preview.toggle : media.toggleCamera;
  const count = r.people.filter((x) => x.online).length;
  const requests =
    r.waiting.length +
    (d.hands?.length ?? 0) +
    Number(d.sceneReady) +
    Number(!!d.chairRequest) +
    Number(!!d.skipId) +
    (d.roleInvites?.length ?? 0) +
    Number(!!d.swap) +
    Number(!!d.double && !(d.double.approved && d.double.accepted));
  const artist = d.stageOpen && !d.creationPaused ? me : undefined;
  const drawing = artist && pen && !frozen && !d.activityPaused;
  const full = (r.workshop?.strokes.length || 0) >= 60;
  const pencil = usePencil(!!drawing, artist?.id ?? '', ink, r.workshop?.strokes ?? [], send);
  function go(v: Section, id = '') {
    if (v === 'swap') {
      const actors = swapActors(r);
      if (actors.length < 2 || d.swapBusy || d.activityPaused) return;
      if (actors.length === 2) {
        void send(direct('swap', { from: actors[0].id, to: actors[1].id, immediate: true }));
        go('menu');
      } else go('menu', 'choosePair');
      return;
    }
    if (v === 'double' && !id && !d.double) {
      go('menu', 'placeDouble');
      return;
    }
    if (!id && (v==='open'||v==='stage'||v==='checkin'||v==='sharing'||v==='warmup')) {
      draw(false);
      pick('');
      setSection('menu');
      hide(false);
      if (v === 'open') void send(direct('circle'));
      else if (v !== d.phase) {
        const round = v === 'checkin' || v === 'sharing';
        void send(direct('phase', { value:v, ...(round && {
          question:roundQuestions[v][0]
        }) }));
      }
      return;
    }
    if (v !== 'menu') draw(false);
    setSection(v);
    pick(id);
    hide(false);
    if (v === 'alerts') mark(false);
    panel.current?.scrollTo(0, 0);
  }
  const layout = useRef<Record<string, [number, number]>>({});
  const props = { r, send, go, chosen, layout };
  useEffect(() => {
    if (host) { setSection('menu'); pick(''); hide(false); }
  }, [d.phase, host]);
  useEffect(() => {
    if (section !== 'menu' || !chosen) return;
    if (frozen || hidden || d.activityPaused || d.swapBusy || !d.stageOpen ||
        (chosen === 'placeDouble' && (!d.lead || d.doubleBusy)) ||
        (chosen === 'choosePair' && swapActors(r).length < 2)) pick('');
  }, [r, section, chosen, frozen, hidden]);
  useEffect(() => {
    if (frozen && innerWidth < 800) hide(true);
  }, [frozen]);
  useEffect(() => {
    draw(false);
  }, [artist?.id, frozen, d.activityPaused, d.phase]);
  useEffect(() => {
    const messages: string[] = [];
    for (const p of r.people) {
      const old = prev.current.find((q) => q.id === p.id);
      if (p.id === r.selfId) continue;
      if (p.online !== old?.online)
        messages.push(p.name + (p.online ? ' הצטרף למפגש' : ' התנתק מהמפגש'));
      else if (p.mediaLost && !old?.mediaLost) messages.push('חיבור השיחה של ' + p.name + ' אבד');
    }
    for (const old of prev.current)
      if (!r.people.some((p) => p.id === old.id)) messages.push(old.name + ' יצא מהמפגש');
    prev.current = r.people;
    if (messages.length) {
      update((xs) => [...messages, ...xs].slice(0, 12));
      if (section !== 'alerts') mark(true);
    }
  }, [r.people, r.selfId, section]);
  useEffect(() => {
    if (!canEnd && confirm === 'end') ask('');
  }, [canEnd, confirm]);
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      s.setError('הדפדפן אינו מאפשר מסך מלא כרגע.');
    }
  }
  const partner = r.people.some((x) => x.isHost && x.id !== r.selfId && x.supervising);
  if (away)
    return (
      <main className="notice">
        <Mark />
        <h1>יצאת מהחדר</h1>
        <p>
          {partner
            ? 'המפגש ממשיך עם המטפלת השנייה.'
            : 'המפגש הושהה. אפשר לחזור מהחלון הזה כל עוד החדר זמין.'}
        </p>
        <button className="primary" onClick={() => location.reload()}>
          חזרה למפגש
        </button>
        <button onClick={s.home}>חזרה למסך הבית</button>
      </main>
    );
  const prefs = (
    <>
      <label className="dt-check">
        הגדלת טקסט בתפריט
        <input type="checkbox" checked={large} onChange={(e) => scale(e.target.checked)} />
      </label>
      <label className="dt-check">
        הפחתת תנועה
        <input type="checkbox" checked={still} onChange={(e) => reduce(e.target.checked)} />
      </label>
      <button onClick={fullscreen}>מסך מלא</button>
    </>
  );
  const end = () => ask('end');
  return (
    <main className="dt-workspace" data-still={still} data-large={large} dir="rtl">
      <DirectArtProvider room={r} send={send} enabled={!frozen && !pen} pencilActive={!!drawing} onOpen={() => go('menu')}>
      <header className="dt-top">
        <button
          className="dt-account"
          aria-label={host ? 'תפריט מטפלת' : 'תפריט משתתף'}
          onClick={() => (host ? go('settings') : hide(!hidden))}
        >
          <Icon name="people" />
          <bdi>{me?.name || 'אני'}</bdi>
          <Glyph name="down" />
        </button>
        {host && (
          <button
            aria-label={'התראות' + (requests ? ' (' + requests + ')' : '')}
            className="dt-bell"
            onClick={() => go('alerts')}
          >
            <Glyph name="bell" />
            {(requests > 0 || unread) && <b className="dt-count">{requests || '•'}</b>}
          </button>
        )}
        <button className="dt-presence" onClick={() => (host ? go('people') : hide(!hidden))}>
          <Icon name="people" />
          {count} במפגש
        </button>
        <span className="dt-signal" data-on={s.online}>
          <i />
          {!s.online
            ? 'מתחברים מחדש'
            : sim
              ? 'הדגמה שקטה'
              : connected
                ? 'השיחה מחוברת'
                : media.status === 'connecting'
                  ? 'חיבור לשיחה'
                  : 'ללא שיחת וידאו'}
        </span>
        {host && (
          <MeetingClock start={d.startedAt} duration={d.duration} onReminder={message => {
            update(xs => [message, ...xs].slice(0, 12));
            if (section !== 'alerts') mark(true);
          }} />
        )}
        {host && r.tools && !frozen &&
          <SummaryButton r={r} open={!hidden && section === 'summary'} onClick={() =>
            go(!hidden && section === 'summary' ? 'menu' : 'summary')} />}
        <div className="dt-title">
          <Icon name="people" />
          <bdi>
            {d.title === 'מפגש משותף'
              ? (r.mode === 'group' ? 'מפגש קבוצתי' : 'מפגש פרטני') +
                ' · ' +
                (d.stageOpen ? 'עבודה על הבמה' : 'חדר טיפולי')
              : d.title}
          </bdi>
        </div>
        <RoomBrand />
      </header>
      <div className="dt-body">
        <aside
          onKeyDown={(event) => {
            if (
              event.key === 'Escape' &&
              !confirm &&
              !event.defaultPrevented &&
              !event.nativeEvent.isComposing
            ) {
              if (host && (section !== 'menu' || chosen)) go('menu');
              else hide(true);
            }
          }}
          className={section === 'menu' ? 'dt-side ribbon-shell'
            : section === 'background' ? 'dt-side scenery-drawer' : 'dt-side'}
          aria-label={host ? 'כלי המטפלת' : 'כלי השתתפות'}
          hidden={hidden}
          ref={panel}
          inert={frozen}
        >
          <button
            className="dt-hide"
            title="הסתרת התפריט"
            aria-label="הסתרת התפריט"
            onClick={() => section === 'menu' ? hide(true) : go('menu')}
          >
            <Icon name="close" />
          </button>
          {section === 'menu' ? (
            <Menu {...props} />
          ) : (
            <div className="dt-stack dt-detail" key={section + chosen} id={section === 'summary' ? 'session-report' : undefined}>
              <button className="dt-back" onClick={() => go('menu')}>
                <Icon name="left" />
                חזרה לתפריט
              </button>
              <h2>
                {section === 'roles' && d.cast.length ? (
                  <>
                    <Glyph name="masks" /> ניהול משחק התפקידים
                  </>
                ) : (
                  labels[section]
                )}
              </h2>
              <Detail {...props} section={section} media={media} events={events} prefs={prefs} />
            </div>
          )}
        </aside>
        <section className="dt-stage" aria-label="מרחב המפגש">
          <div className="dt-scene" inert={frozen}>
            {!frozen && <FeedbackBar r={r} send={send} />}
            <Stage
              placingDouble={section === 'menu' && chosen === 'placeDouble' && !hidden}
              room={r}
              send={send}
              mediaRoom={media.room}
              people={r.people}
              scene={r.scene}
              workshop={r.workshop}
              movement={{
                layout,
                select: host && !drawing && !frozen ? (id) => go('people', id) : undefined,
                host,
                selfId: r.selfId,
                commit: (id, [x, y]) => void send(direct('position', { id, x, y })),
              }}
              drawing={pencil.drawing}
              video={(id) =>
                sim ? (
                  preview.stream && id === faceId ? (
                    <DemoFace stream={preview.stream} />
                  ) : null
                ) : !frozen && media.room ? (
                  <VideoFace room={media.room} identity={id} />
                ) : null
              }
            />
            {!frozen && media.room && <RoomAudio room={media.room} playback={media.playback} />}
            {host && !drawing && !frozen && section === 'menu' &&
              <RoomChest key={d.phase} {...props} />}
            {hidden && (
              <button className="dt-reveal" onClick={() => go('menu')}>
                <Icon name="panel" />
                {host ? 'הצגת התפריט' : 'כלי השתתפות'}
              </button>
            )}
            <div className="dt-float">
              {host &&
                requests > 0 &&
                (hidden || !['alerts', 'people', 'swap', 'double', 'roles'].includes(section)) && (
                  <button onClick={() => go('alerts')}>
                    <Glyph name="bell" />
                    {r.waiting.length
                      ? 'ממתינים לכניסה (' + r.waiting.length + ')'
                      : 'בקשה חדשה בפעילות'}
                  </button>
                )}
              {!host &&
                (d.avRequest ||
                  d.roleInvites?.some((x) => x.id === r.selfId) ||
                  d.swap?.pendingIds.includes(r.selfId) ||
                  (d.double?.approved && d.double.pendingIds.includes(r.selfId))) &&
                hidden && (
                  <button className="primary" onClick={() => hide(false)}>
                    בקשה שממתינה לאישור שלך
                  </button>
                )}
              {sim && preview.stream && (
                <div className="dt-source">
                  <Pick title="הצגת הווידאו על" people={faces} value={faceId} change={show} />
                  <small>רק אצלך, ללא שמע או שידור</small>
                </div>
              )}
              {preview.waiting && <span role="status">ממתינים לאישור מצלמה בדפדפן</span>}
              {(preview.error || media.error) && (
                <span role="alert">{preview.error || media.error}</span>
              )}
              {media.audioBlocked && <button onClick={media.startAudio}>הפעלת שמע</button>}
              {host && d.activityPaused && (hidden || section !== 'roles') && (
                <button onClick={() => go('roles')}>המשחק מושהה · מעבר לניהול</button>
              )}
              {me?.mediaLost && (
                <button onClick={() => send({ op: 'recoverMedia' })}>חיבור מחדש לשיחה</button>
              )}
            </div>
            {drawing && (
              <div className="dt-pen" role="group" aria-label="כלי ציור">
                {!pencil.adjusting && palette.map(([v, n]) => (
                  <button
                    key={v}
                    aria-label={n}
                    aria-pressed={ink === v}
                    style={{ background: v }}
                    onClick={() => color(v)}
                  />
                ))}
                {pencil.controls}
                {!pencil.adjusting && <button
                  disabled={!r.workshop.strokes.some((x) => x.author === artist.id)}
                  onClick={() => send({ op: 'workshop', action: 'undoStroke', artist: artist.id })}
                >
                  ביטול קו
                </button>}
                <button onClick={() => draw(false)}>סיימתי</button>
                {full && <small>הדף מלא</small>}
              </div>
            )}
          </div>
          {frozen && (
            <div className="dt-frozen">
              <div role="status">
                <Icon name="pause" />
                <h2>{paused ? 'המפגש מושהה' : 'החיבור לשרת אבד'}</h2>
                <p>
                  {!s.online
                    ? 'מנסים לחדש את החיבור.'
                    : host && me?.mediaLost
                      ? media.error || 'החיבור לשמע ולווידאו אבד. בדקו את הרשת ואת הגדרות LiveKit בשרת ונסו להתחבר שוב.'
                    : host
                      ? 'השיחה נעצרה. אפשר להמשיך כשכולם מוכנים.'
                      : 'ממתינים לחזרת המטפלת.'}
                </p>
                {s.online && r.tools && r.tools.summary !== 'off' &&
                  <button onClick={() => send({op:'session', action:'stopSummary'})}>הפסקת הסיכום</button>}
                {host && s.online && (
                  <button className="primary" onClick={() => send({ op: 'continue' })}>
                    המשך המפגש
                  </button>
                )}
              </div>
            </div>
          )}
          <div className="dt-dock dt-control-bar" role="group" aria-label="בקרי המפגש">
            {!frozen && (
              <>
                {host && (
                  <button title="הגדרות" aria-label="הגדרות שיחה" onClick={() => go('settings')}>
                    <Glyph name="gear" />
                  </button>
                )}
                {host && (
                  <button title="עזרה" aria-label="עזרה" onClick={() => go('help')}>
                    <Icon name="guide" />
                  </button>
                )}
                <button title="מסך מלא" aria-label="מסך מלא" onClick={fullscreen}>
                  <Glyph name="screen" />
                </button>
                {host && connected && (
                  <button
                    className="dt-choice"
                    title="בחירת מיקרופון"
                    aria-label="בחירת מיקרופון"
                    onClick={() => go('settings')}
                  >
                    <Glyph name="down" />
                  </button>
                )}
                <button
                  className="dt-mute"
                  title={
                    sim
                      ? 'המיקרופון כבוי בהדגמה'
                      : media.microphone
                        ? 'השתקת מיקרופון'
                        : 'הפעלת מיקרופון'
                  }
                  aria-label={media.microphone ? 'השתקת מיקרופון' : 'הפעלת מיקרופון'}
                  aria-pressed={media.microphone}
                  disabled={sim || !connected}
                  onClick={media.toggleMicrophone}
                >
                  <Icon name="mic" />
                </button>
                {host && connected && (
                  <button
                    className="dt-choice"
                    title="בחירת מצלמה"
                    aria-label="בחירת מצלמה"
                    onClick={() => go('settings')}
                  >
                    <Glyph name="down" />
                  </button>
                )}
                <button
                  className="dt-mute"
                  title={
                    sim && !preview.waiting
                      ? video
                        ? 'כיבוי התצוגה המקומית'
                        : 'תצוגת מצלמה מקומית ללא שידור'
                      : preview.waiting
                        ? 'ביטול הבקשה'
                        : video
                          ? 'כיבוי מצלמה'
                          : 'הפעלת מצלמה'
                  }
                  aria-label={preview.waiting ? 'ביטול הבקשה' : video ? 'כיבוי מצלמה' : 'הפעלת מצלמה'}
                  aria-pressed={video}
                  disabled={!sim && !connected}
                  onClick={camera}
                >
                  <Icon name="camera" />
                </button>
                {host && (
                  <>
                    <i />
                    <button aria-label="הזמנה למפגש" title="הזמנה למפגש" onClick={() => go('invite')}>
                      <Icon name="link" />
                      <span>שיתוף קישור</span>
                    </button>
                    <button aria-label="משתתפים במפגש" title="משתתפים" onClick={() => go('people')}>
                      <Icon name="people" />
                      <span>משתתפים</span>
                    </button>
                    <button title="השהיה" aria-label="השהיה" onClick={() => send({ op: 'pause' })}>
                      <Icon name="pause" />
                      <span>השהיה</span>
                    </button>
                  </>
                )}
                {artist && !pen && !d.activityPaused && (
                  <button
                    onClick={() => { go('menu'); draw(true); }}
                    title="ציור"
                    aria-label="ציור על הבמה"
                  >
                    <Icon name="pencil" />
                    <span>ציור</span>
                  </button>
                )}
              </>
            )}
            <i />
            <button aria-label="יציאה מהמפגש" title="יציאה מהמפגש" onClick={() => ask('leave')}>
              <Icon name="exit" />
            </button>
            {canEnd && (
              <button className="dt-stop" aria-label="סיום המפגש" onClick={end}>
                <Icon name="lock" />
                סיום המפגש
              </button>
            )}
          </div>
        </section>
      </div>
      {confirm && (
        <Modal
          title={confirm === 'end' ? 'לסיים את המפגש לכולם?' : 'לצאת מהמפגש?'}
          close={() => ask('')}
        >
          <p>
            {confirm === 'end'
              ? 'כל המשתתפים ייצאו מהחדר וקישור ההזמנה יפסיק לפעול.'
              : host
                ? partner
                  ? 'המפגש ימשיך עם המטפלת השנייה.'
                  : 'המפגש יושהה עד לחזרת מטפלת.'
                : 'כדי להיכנס שוב יידרש אישור מטפלת.'}
          </p>
          {confirm === 'end' && r.tools?.summaryAvailable && !r.tools.facts && (
            <p>אין כרגע נתונים לסיכום. האיסוף מתחיל רק אחרי לחיצה על ״סיכום״ בסרגל העליון והסכמת כולם. פעילויות קודמות לא יופיעו בו.</p>
          )}
          {confirm === 'end' && r.tools?.facts && (
            <p>הסיכום הזמני יימחק בסיום. <button onClick={() => {ask(''); go('summary','review')}}>לעיון בסיכום</button></p>
          )}
          <div className="dt-row">
            <button onClick={() => ask('')}>חזרה למפגש</button>
            <button
              className="danger"
              disabled={s.busy || !s.online}
              onClick={async () => {
                const action = confirm;
                ask('');
                if ((await send({ op: action })) && action === 'leave') {
                  if (host) leave(true);
                  else s.home();
                }
              }}
            >
              {confirm === 'end' ? 'סיום לכולם' : 'אישור יציאה'}
            </button>
          </div>
        </Modal>
      )}
      </DirectArtProvider>
    </main>
  );
}
