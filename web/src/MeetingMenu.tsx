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
  getName,
} from './RoomKit';
import { Round, WarmupPanel, Roles, Space, CastTool } from './Activities';
import { CreativePanel } from './CreativePanel';
import { WorkshopPanel } from './Workshop';
import { chooseDevices, readDeviceChoice } from './devices';
import type { useStageMedia } from '@stage/media/react';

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
export function Menu({ r, go, end, canEnd }: Panels & { end: () => void; canEnd: boolean }) {
  const d = r.director;
  function link(k: Section) {
    return (
      <button className="dt-mainlink" key={k} onClick={() => go(k)} aria-label={labels[k]}>
        {symbols[k]}
        {labels[k]}
        {k === 'people' && <span>({r.people.filter((p) => p.online).length})</span>}
        {k === 'people' && r.waiting.length > 0 && <b className="dt-count">{r.waiting.length}</b>}
        <Glyph name="down" />
      </button>
    );
  }
  return (
    <nav aria-label="ניהול המפגש" className="dt-menu">
      <h2>
        <Glyph name="calendar" />
        {d.cast.length ? 'ניהול משחק התפקידים' : 'ניהול המפגש'}
      </h2>
      {link('people')}
      {d.cast.length > 0 && (
        <button className="dt-current" onClick={() => go('roles')}>
          {d.cast.map((a) => getName(r, a.id) + ' · ' + a.role).join(' / ')}
          <Icon name="left" />
        </button>
      )}
      <details open>
        <summary>
          <Glyph name="calendar" />
          שלבי המפגש
          <Glyph name="down" />
        </summary>
        {phases.map((k) => (
          <button
            className="dt-phase"
            aria-current={d.phase === k ? 'step' : undefined}
            key={k}
            onClick={() => go(k)}
          >
            {symbols[k]}
            {k === 'stage' ? 'מעבר לבמה' : labels[k]}
            <i />
          </button>
        ))}
        {canEnd && (
          <button className="dt-phase" onClick={end}>
            <Glyph name="flag" />
            סיום מפגש
            <i />
          </button>
        )}
      </details>
      <details open>
        <summary>
          <Glyph name="kit" />
          ארגז כלים טיפולי
          <Glyph name="down" />
        </summary>
        <div className="dt-toolbox">
          {tools.map((k) => (
            <button
              key={k}
              onClick={() => go(k)}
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
              {labels[k]}
            </button>
          ))}
        </div>
      </details>
      {(['space', 'permissions', 'cohost', 'settings'] as Section[]).map(link)}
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
          <button className="primary" onClick={() => go('roles')}>
            {d.cast.length ? 'ניהול המשחק' : 'הגדרת משחק תפקידים'}
          </button>
          {d.cast.length > 0 ? (
            <div className="dt-toolbox">
              {tools
                .filter((key) => key !== 'roles')
                .map((key) => (
                  <button key={key} onClick={() => go(key)}>
                    {symbols[key]}
                    {labels[key]}
                  </button>
                ))}
            </div>
          ) : (
            <p>במשחק תפקידים אפשר לשלב כפיל, להחליף תפקידים ולעבוד עם הכיסא הריק.</p>
          )}
          {!d.stageOpen ? (
            <button onClick={() => send(direct('stageOpen', { value: true }))}>
              פתיחת במה ללא משחק
            </button>
          ) : (
            <>
              {!d.cast.length &&
                active(r).map((x) => (
                  <button key={x.id} onClick={() => send({ op: x.stage ? 'seat' : 'stage', id: x.id })}>
                    {x.name} · {x.stage ? 'החזרה לקהל' : 'העלאה לבמה'}
                  </button>
                ))}
              {!d.cast.length && <button onClick={() => go('background')}>בחירת תפאורה</button>}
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
    case 'permissions':
      return <PermissionsPanel {...p} />;
    case 'settings':
      return (
        <>
          <h3>וידאו ושמע</h3>
          {r.seeded ? (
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
