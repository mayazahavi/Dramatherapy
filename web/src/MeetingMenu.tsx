import { useState, useEffect, type ReactNode } from 'react';
import { Icon } from './Art';
import { direct } from './director';
import {
  labels,
  type Panels,
  type Section,
  active,
  Requests,
  Invite,
  Roster,
  PermissionsPanel,
} from './RoomKit';
import { startWarmup, Round, WarmupPanel, Roles, Space, CastTool } from './Activities';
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
const tools: Section[] = ['roles', 'swap', 'double', 'chair', 'size', 'drawing', 'props', 'background'];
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
export function Menu({ r, go, send }: Panels) {
  const d = r.director;
  const settings: Section[] = [
    'people',
    'conversation',
    'summary',
    'space',
    'permissions',
    'cohost',
    'settings',
  ];
  function link(k: Section) {
    const title = k === 'stage' ? 'מעבר לבמה' : labels[k];
    if (k === 'summary' && !r.tools?.summaryAvailable) return null;
    return (
      <button
        key={k}
        onClick={() => go(k)}
        aria-label={title}
        title={title}
        aria-current={d.phase === k ? 'step' : undefined}
        aria-pressed={
          k === 'double'
            ? !!d.double
            : k === 'chair'
              ? d.chair.visible
              : k === 'roles'
                ? !!d.cast.length
                : undefined
        }
      >
        {symbols[k]}
        {short[k]}
        {k === 'people' && r.waiting.length > 0 && <b className="dt-count">{r.waiting.length}</b>}
      </button>
    );
  }
  return (
    <nav aria-label="ניהול המפגש" className="dt-menu room-ribbon">
      <div role="group" aria-label="שלבי המפגש">
        {phases.map(link)}
      </div>
      <div role="group" aria-label="פעולות במרחב" className="instant-actions">
        {d.stageOpen ? (
          !d.cast.length &&
          !r.workshop?.enabled && <button onClick={() => send(direct('circle'))}>חזרה למעגל</button>
        ) : d.phase === 'warmup' ? (
          <>
            <button onClick={() => send(direct('warmupPaused', { value: !d.warmupPaused }))}>
              {d.warmupPaused ? 'המשך חימום' : 'עצירת חימום'}
            </button>
            <button onClick={() => send(direct('circle'))}>חזרה למעגל</button>
          </>
        ) : d.phase === 'sharing' || d.phase === 'checkin' ? (
          <button onClick={() => send(direct('circle'))}>חזרה למעגל</button>
        ) : (
          <>
            <button onClick={() => startWarmup({ r, send }, 'ball')}>התחלת כדור</button>
            <button onClick={() => startWarmup({ r, send }, 'object')}>העברת חפץ</button>
            <button onClick={() => send(direct('stageOpen', { value: true }))}>עלייה לבמה</button>
          </>
        )}
      </div>
      <div role="group" aria-label="ארגז כלים טיפולי">
        {tools.map(link)}
      </div>
      <div role="group" aria-label="ניהול">
        {settings.map(link)}
      </div>
    </nav>
  );
}

type Media = ReturnType<typeof useStageMedia>;
export function Devices({ media }: { media: Media }) {
  const [list, update] = useState<MediaDeviceInfo[]>([]),
    [choices, set] = useState(readDeviceChoice);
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
            !d.chairRequest &&
            !d.roleInvites?.length &&
            !d.swap &&
            !(d.double && !(d.double.approved && d.double.accepted)) &&
            !events.length &&
            !media.error && <p>אין התראות חדשות.</p>}
          <button onClick={() => go('people')}>מעבר למשתתפים</button>
        </>
      );
    case 'open':
      return (
        <>
          <p>במעגל הפתיחה כל הקבוצה יכולה לשוחח. אפשר להזמין משתתף למרכז או לעבור לסבב דופק.</p>
          {d.phase !== 'open' && (
            <button className="primary" onClick={() => send(direct('circle'))}>
              סיום הפעילות וחזרה למעגל
            </button>
          )}
          <button onClick={() => go('space')}>הזמנה למרכז</button>
          <button onClick={() => go('checkin')}>סבב דופק</button>
        </>
      );
    case 'checkin':
    case 'sharing':
      return <Round {...p} key={k} sharing={k === 'sharing'} />;
    case 'warmup':
      return <WarmupPanel {...p} />;
    case 'stage':
      return (
        <>
          {!d.stageOpen ? (
            <button className="primary" onClick={() => send(direct('stageOpen', { value: true }))}>
              מעבר לבמה
            </button>
          ) : (
            <>
              <div className="dt-grid" role="group" aria-label="פעילויות וכלים על הבמה">
                {tools.map((key) => (
                  <button key={key} onClick={() => go(key)}>
                    {symbols[key]}{' '}
                    {key === 'roles' && !d.cast.length ? 'הגדרת משחק תפקידים' : labels[key]}
                  </button>
                ))}
              </div>
              {!d.cast.length &&
                active(r).map((x) => (
                  <button key={x.id} onClick={() => send({ op: x.stage ? 'seat' : 'stage', id: x.id })}>
                    {x.name} · {x.stage ? 'החזרה לקהל' : 'העלאה לבמה'}
                  </button>
                ))}
              <button onClick={() => send(direct('circle'))}>סיום וחזרה למעגל</button>
            </>
          )}
          {!d.cast.length && (
            <details open={!!r.workshop?.enabled}>
              <summary>{r.seeded ? 'בחירת שחקנים בהובלת משתתף' : 'התנדבות לסיפור וכלי תרגול'}</summary>
              <WorkshopPanel room={r} send={send} />
            </details>
          )}
        </>
      );
    case 'space':
      return <Space {...p} />;
    case 'roles':
      return <Roles {...p} />;
    case 'swap':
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
      return <TemporarySummary r={r} send={send} />;
    case 'permissions':
      return <PermissionsPanel {...p} />;
    case 'settings':
      return (
        <>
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
            במשחקי תפקידים בחרי את בעל הסיפור והשחקנים, כתבי תפקיד לכל דמות ופתחי את הבמה. אפשר לגרור
            דמות או להזיז אותה בחצים.
          </p>
          <button onClick={() => go('roles')}>משחקי תפקידים</button>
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
