import { useState, useEffect, type ReactNode } from 'react';
import { useSpeakerTest } from './useSpeakerTest';
import { Icon } from './Art';
import { direct } from './director';
import {
  labels,
  type Panels,
  type Section,
  swapActors,
  Requests,
  Invite,
  Roster,
  PermissionsPanel,
} from './RoomKit';
import { WarmupPanel, Roles, Space, CastTool } from './Activities';
import { CreativePanel } from './CreativePanel';
import { WorkshopPanel } from './Workshop';
import { chooseDevices, readDeviceChoice } from './devices';
import type { useStageMedia } from '@stage/media/react';

import { Conversation, TemporarySummary, NetworkStatus } from './SessionPanel';
import { Glyph } from './Glyph';
const symbols: Partial<Record<Section, ReactNode>> = {
  people: <Icon name="people" />,
  open: <Icon name="people" />,
  checkin: <Glyph name="pulse" />,
  warmup: <Glyph name="sun" />,
  stage: <Icon name="tools" />,
  sharing: <Glyph name="chat" />,
  space: <Glyph name="move" />,
  permissions: <Glyph name="shield" />,
  conversation: <Icon name="mic" />,
  summary: <Icon name="guide" />,
  settings: <Glyph name="gear" />,
  roles: <Glyph name="masks" />,
  double: <Icon name="people" />,
  swap: <Icon name="swap" />,
  chair: <Glyph name="chair" />,
  size: <Glyph name="screen" />,
  props: <Glyph name="kit" />,
  background: <Icon name="picture" />,
  drawing: <Icon name="pencil" />,
  cohost: <Icon name="people" />,
};
const phases: Section[] = ['open', 'checkin', 'warmup', 'stage', 'sharing'];
const short: Partial<Record<Section, string>> = {
  open: 'מעגל',
  checkin: 'דופק',
  warmup: 'חימום',
  stage: 'במה',
  sharing: 'שיתוף',
  roles: 'תפקידים',
  swap: 'חילוף',
  double: 'כפיל',
  chair: 'כיסא',
  size: 'גודל',
  drawing: 'ציור',
  props: 'אביזרים',
  background: 'תפאורה',
  people: 'קבוצה',
  conversation: 'דיבור',
  summary: 'סיכום',
  space: 'מרחב',
  permissions: 'הרשאות',
  cohost: 'הנחיה',
  settings: 'הגדרות',
};
export function Menu({ r, go, send, chosen }: Panels) {
  const d = r.director;
  const [source, select] = useState('');
  const actors = swapActors(r);
  const first = actors.find(p => p.id === source);
  useEffect(() => { select(''); }, [chosen]);
  if (chosen === 'choosePair' || chosen === 'placeDouble') return (
    <nav aria-label="ניהול המפגש" className="dt-menu room-ribbon">
      <div role="group" aria-label="כלים על הבמה" className="cast-action">
        <button onClick={() => go('menu')}>ביטול</button>
        {chosen === 'choosePair' ? <>
          <span role="status">{first ? 'עם מי להחליף?' : 'בחירת שני שחקנים לחילוף'}</span>
          {actors.map(p => <button key={p.id} aria-pressed={p.id === first?.id} onClick={() => {
            if (!first || first.id === p.id) select(first ? '' : p.id);
            else {
              void send(direct('swap', { from: first.id, to: p.id, immediate: true }));
              go('menu');
            }
          }}>{p.name}</button>)}
        </> : <>
          <span role="status">לבחירת כפיל לחצו על דמות בקהל או גררו אותה לבמה</span>
          <button onClick={() => {
            void send(direct('double', { id: r.selfId, target: d.lead, immediate: true }));
            go('menu');
          }}>{d.cast.some(a => a.id === r.selfId) ? 'מעבר מהתפקיד שלי לכפיל' : 'הצטרפות שלי ככפיל'}</button>
          <button onClick={() => go('double', 'options')}>בחירה לפי שם</button>
        </>}
      </div>
    </nav>
  );
  function link(k: Section) {
    const title = k === 'stage' ? 'מעבר לבמה' : labels[k];
    return <button key={k} onClick={() => go(k)} aria-label={title} title={title}
      disabled={k === 'swap' ? actors.length < 2 || d.swapBusy || d.activityPaused :
        k === 'double' && (!d.cast.length || d.activityPaused || d.swapBusy)}
      aria-current={d.phase === k ? 'step' : undefined}>
      {symbols[k]}{short[k]}
    </button>
  }
  const playing = d.phase === 'warmup' && d.warmup !== 'choose';
  return (
    <nav aria-label="ניהול המפגש" className="dt-menu room-ribbon">
      <div role="group" aria-label="שלבי המפגש">{phases.map(link)}</div>
      {d.stageOpen && <div role="group" aria-label="כלים על הבמה">
        {link('background')}
        <button aria-label={d.chair.visible ? 'הסרת הכיסא הריק' : 'הכיסא הריק'}
          aria-pressed={d.chair.visible} disabled={d.activityPaused}
          onClick={() => send(direct('chair', d.chair.visible
            ? { visible: false, name: '' } : { visible: true, x: 50, y: 55 }))}>
          {symbols.chair}{d.chair.visible ? 'הסרת כיסא' : 'כיסא ריק'}
        </button>
        {link('swap')}
        {link('double')}
        {link('roles')}
      </div>}
      {playing && <div role="group" aria-label="בקרת חימום">
        <button onClick={() => send(direct('warmupPaused', { value: !d.warmupPaused }))}>
          {d.warmupPaused ? 'המשך חימום' : 'עצירת חימום'}
        </button>
      </div>}
    </nav>
  );
}

type Media = ReturnType<typeof useStageMedia>;
export function Devices({ media }: { media: Media }) {
  const [list, update] = useState<MediaDeviceInfo[]>([]),
    [choices, set] = useState(readDeviceChoice);
  const { sound, testing, checkSound } = useSpeakerTest(choices.speakerId);
  useEffect(() => {
    let live = true;
    const api = navigator.mediaDevices;
    const refresh = () =>
      api
        ?.enumerateDevices()
        .then((xs) => {
          if (live) update(xs);
        })
        .catch(() => {});
    refresh();
    api?.addEventListener('devicechange', refresh);
    return () => {
      live = false;
      api?.removeEventListener('devicechange', refresh);
    };
  }, [media.camera, media.microphone]);
  return (
    <>
      {media.playback.siblings.size > 0 && (
        <>
          <label className="dt-check">
            השמעת חלונות אחרים בדפדפן הזה
            <input
              type="checkbox"
              checked={media.playback.listen}
              onChange={e => media.playback.setListen(e.target.checked)}
            />
          </label>
          <small role="status">{media.playback.listen
            ? 'השמע בין החלונות פועל. כדאי להשתמש באוזניות כדי למנוע הד.'
            : 'השמע בין החלונות בדפדפן הזה מושתק כדי למנוע הד. לבדיקה עם אוזניות אפשר להפעיל אותו כאן.'}</small>
        </>
      )}
      {(
        [
          ['videoinput', 'cameraId', 'מצלמה'],
          ['audioinput', 'microphoneId', 'מיקרופון'],
          ['audiooutput', 'speakerId', 'רמקול'],
        ] as const
      ).map(([kind, key, title]) => {
        const options = list.filter((x) => x.kind === kind && x.deviceId);
        if (!options.length || (kind === 'audiooutput' && !('setSinkId' in HTMLMediaElement.prototype)))
          return null;
        return (
          <label key={key} className="dt-label">
            {title}
            <select
              value={choices[key]}
              onChange={async (e) => {
                const id = e.target.value;
                if (await media.switchDevice(kind, id)) {
                  const next = { ...readDeviceChoice(), [key]: id };
                  chooseDevices(next);
                  set(next);
                }
              }}
            >
              <option value="">ברירת המחדל</option>
              {options.map((x, i) => (
                <option key={x.deviceId} value={x.deviceId}>
                  {x.label || title + ' ' + (i + 1)}
                </option>
              ))}
            </select>
          </label>
        );
      })}
      <button type="button" onClick={() => void checkSound()} disabled={testing}>
        {testing ? 'משמיע צליל' : 'בדיקת רמקולים'}
      </button>
      {sound && <small role="status">{sound}</small>}
    </>
  );
}
export function Detail(
  p: Panels & { section: Section; media: Media; events: string[]; prefs: ReactNode },
) {
  const { r, send, go, section: k, media, events } = p,
    d = r.director;
  switch (k) {
    case 'people':
      return <Roster {...p} />;
    case 'invite':
    case 'cohost':
      return <Invite r={r} send={send} staff={k === 'cohost'} />;
    case 'alerts':
      return (
        <>
          <Requests {...p} />
          {d.activityPaused && <button onClick={() => go('roles')}>הפעילות מושהית · ניהול המשחק</button>}
          {media.error && (
            <>
              <p>{media.error}</p>
              <button onClick={() => go('settings')}>בדיקת הגדרות מדיה</button>
            </>
          )}
          {events.map((x, i) => (
            <p key={i}>{x}</p>
          ))}
          {!r.waiting.length &&
            !d.activityPaused &&
            !d.hands?.length &&
            !d.sceneReady &&
            !d.skipId &&
            !d.speakerRequest &&
            !d.chairRequest &&
            !d.roleInvites?.length &&
            !d.swap &&
            !(d.double && !(d.double.approved && d.double.accepted)) &&
            !events.length &&
            !media.error && <p>אין התראות חדשות.</p>}
          <button onClick={() => go('people')}>מעבר למשתתפים</button>
        </>
      );
    case 'warmup':
      return <WarmupPanel {...p} />;
    case 'stage':
      return <WorkshopPanel room={r} send={send} />;
    case 'space':
      return <Space {...p} />;
    case 'roles':
      return <Roles {...p} />;
    case 'size':
    case 'double':
      return <CastTool {...p} kind={k} />;
    case 'chair':
    case 'drawing':
    case 'props':
    case 'background':
      return (
        <>
          {k === 'drawing' && !!r.workshop?.strokes.length && (
            <button onClick={() => send({ op: 'workshop', action: 'clearDrawing' })}>
              ניקוי הציור המשותף
            </button>
          )}
          {k === 'chair' && d.chairRequest && <Requests r={r} send={send} />}
          <CreativePanel room={r} send={send} section={k} />
        </>
      );
    case 'conversation':
      return <Conversation r={r} send={send} />;
    case 'summary':
      return <TemporarySummary r={r} send={send} review={p.chosen === 'review'} />;
    case 'permissions':
      return <PermissionsPanel {...p} />;
    case 'settings':
      return (
        <>
          <div className="dt-grid">
            {(['conversation','permissions','space'] as const).map(key=>
              <button key={key} onClick={() => go(key)}>{symbols[key]}{labels[key]}</button>)}
            {r.tools?.summaryAvailable && <button onClick={() => go('summary')}>איסוף לסיכום</button>}
          </div>
          {d.stageOpen && <details><summary>כלים נוספים לבמה</summary>
            <div className="dt-stack">
            <button onClick={()=>go('props')}>עריכת אביזרים ותחפושות</button>
            <button onClick={()=>go('drawing')}>יצירה על דמות או רקע</button>
            <button onClick={()=>go('chair')}>הגדרות הכיסא הריק</button>
            {!d.cast.length && <button onClick={()=>go('roles')}>הכנת תפקידים מראש</button>}
            {!d.cast.length && <button onClick={()=>go('stage','workshop')}>התנדבות לסיפור וכלי תרגול</button>}
            </div>
          </details>}
          <h3>וידאו ושמע</h3>
          <NetworkStatus quality={media.quality} />
          {r.seeded && !r.demoMedia ? (
            <p>בהדגמה אפשר להציג את המצלמה על דמות לבחירה. התמונה נשארת בחלון הזה והמיקרופון כבוי.</p>
          ) : media.status === 'connected' ? (
            <>
              <p>
                המצלמה {media.camera ? 'פועלת' : 'כבויה'} · המיקרופון{' '}
                {media.microphone ? 'פועל' : 'כבוי'}
              </p>
              <p>השמע והווידאו מוצפנים מקצה לקצה. פעולות הבמה עוברות דרך שרת המפגש.</p>
              <Devices media={media} />
            </>
          ) : (
            <p>אין כרגע חיבור לשיחת וידאו.</p>
          )}
          <h3>תצוגת החדר</h3>
          {p.prefs}
          <button onClick={() => go('help')}>עזרה והדרכה</button>
        </>
      );
    case 'help':
      return (
        <>
          <h3>איך מתחילים?</h3>
          <p>
            שתפי את הקישור עם המשתתפים ואשרי כל בקשת כניסה בתפריט המשתתפים. בהדגמה אפשר להתחיל עם הדמויות
            שכבר במעגל.
          </p>
          <button onClick={() => go('invite')}>הזמנה למפגש</button>
          <h3>איך מעלים סצנה?</h3>
          <p>
            בחרי במה וגררי את בעל הסיפור מהקהל אל הבמה. אפשר לצרף שחקנים באותה הדרך ולהחזיר אותם לקהל בגרירה. בשלוש הנקודות ליד הדמות אפשר לשנות את בעל הסיפור.
          </p>
          <h3>איך עובדים במעגל?</h3>
          <p>בדופק ובשיתוף לוחצים על השאלה כדי לערוך אותה ועל דמות כדי לתת לה את התור. בחימום אפשר לגרור חפץ מהארגז למעגל או לבחור בו בלחיצה.</p>
          <h3>איך נותנים לבעל הסיפור לביים?</h3>
          <p>
            אחרי פתיחת המשחק הפעילי ״בימוי בידי בעל הסיפור״. בחלון ההשתתפות אפשר להציע תפקידים. לכל שחקן
            יש אפשרות לסרב, לבקש הפסקה או לצאת מהתפקיד.
          </p>
          <p>
            כדי לאפשר הזזה, בחרי תנועה מודרכת או חופשית ואשרי תנועה לבעל הסיפור. לציור על דמות אחרת צריך
            גם הרשאת ציור וגם את הסכמת השחקן.
          </p>
          <button onClick={() => go('permissions', d.lead)}>פתיחת הרשאות</button>
          <h3>מה קורה כשעוצרים?</h3>
          <p>
            השהיית פעילות עוצרת את המשחק בלבד. השהיית המפגש עוצרת גם את השיחה. בחזרה למפגש כל אחד מפעיל
            את המצלמה והמיקרופון בעצמו.
          </p>
        </>
      );
  }
}
