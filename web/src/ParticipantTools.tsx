import { BodySize } from './BodySize';
import { useEffect, useState } from 'react';
import { type Snapshot, type useRoom } from './room';
import { can, direct, faceChoices, type Permission } from './director';
import { ArtShortcuts, CreativePanel } from './CreativePanel';
import { WorkshopPanel } from './Workshop';

type Props = {
  r: Snapshot;
  send: ReturnType<typeof useRoom>['command'];
  toggleCamera: () => void;
  toggleMicrophone: () => void;
  camera: boolean;
  microphone: boolean;
  connected: boolean;
};
const poses = {
  neutral: 'עמידה',
  wave: 'נפנוף',
  handsUp: 'ידיים למעלה',
  sit: 'ישיבה',
  walk: 'הליכה',
  bow: 'קידה',
  dance: 'ריקוד',
};
import { childActions } from './childActions';
import { getName } from './RoomKit';
import { Icon } from './Art';
import { Glyph } from './Glyph';
function AskDevice({ r, send, toggleCamera, toggleMicrophone, camera, microphone, connected }: Props) {
  const request = r.director.avRequest;
  const [answered, setAnswered] = useState<number | null>(null);
  if (!request || answered === request.at) return null;
  const isCamera = request.device === 'camera';
  const blocked = !isCamera && request.on && r.tools?.canSpeak === false;
  const same = (isCamera ? camera : microphone) === request.on;
  const device = isCamera ? 'המצלמה' : 'המיקרופון';
  const verb = request.on ? 'להפעיל' : 'לכבות';
  function respond(accept: boolean) {
    if (!request) return;
    setAnswered(request.at);
    if (accept && !blocked && connected && !same) {
      if (isCamera) toggleCamera();
      else toggleMicrophone();
    }
    void send(direct('dismissAV'));
  }
  return (
    <section className="dt-block" aria-live="polite">
      <strong>
        המטפלת מבקשת {verb} את {device}
      </strong>
      {blocked ? <p>מצב הדיבור השתנה. כרגע אפשר רק להקשיב.</p> :
        same ? <p>ההגדרה כבר מתאימה לבקשה.</p> : <p>הבחירה שלך. אפשר גם לסרב.</p>}
      <div className="dt-row">
        {!blocked && !same && (
          <button className="primary" disabled={!connected} onClick={() => respond(true)}>
            {verb} את {device}
          </button>
        )}
        <button onClick={() => respond(false)}>{same || blocked ? 'סגירה' : 'לא עכשיו'}</button>
      </div>
    </section>
  );
}

function ChooseAssistants({ r, send }: Pick<Props, 'r' | 'send'>) {
  const d = r.director;
  const [target, setTarget] = useState('');
  const [role, setRole] = useState('');
  const pending = d.roleInvites.filter(q => !q.byHost);
  const choices = r.people.filter(
    (p) =>
      p.online &&
      !p.isHost &&
      p.id !== r.selfId &&
      p.id !== d.double?.id &&
      !d.roleInvites.some((q) => q.id === p.id),
  );
  const chosen = choices.find((p) => p.id === target);
  const { canInviteDouble } = childActions(r);
  const locked = d.activityPaused || !!d.swapBusy || !!d.swap;
  return (
    <section className="dt-block" aria-label="בימוי הסצנה">
      <strong>בחירת שותפים לסיפור</strong>
      <p>{d.preapproveRoles ? 'אפשר להציע תפקיד. השותף יבחר אם להצטרף.' :
        'אפשר להציע תפקיד חדש או שינוי תפקיד. צריך הסכמה של השותף ואישור מהמטפלת.'}</p>
      {!locked && choices.length > 0 && (
        <form
          className="dt-stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!chosen || !role.trim()) return;
            if (await send(direct('inviteActor', { id: chosen.id, role: role.trim() }))) {
              setTarget('');
              setRole('');
            }
          }}
        >
          <label className="dt-label">
            למי להציע?
            <select
              value={chosen?.id ?? ''}
              onChange={(e) => {
                setTarget(e.target.value);
                setRole('');
              }}
            >
              <option value="">בחירת משתתף</option>
              {choices.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.role ? ' · ' + p.role : ''}
                </option>
              ))}
            </select>
          </label>
          {chosen && canInviteDouble(chosen.id) && (
            <button type="button" onClick={async () => {
              if (await send(direct('double', { id: chosen.id, target: r.selfId }))) {
                setTarget('');
                setRole('');
              }
            }}>הזמנה ככפיל</button>
          )}
          <label className="dt-label">
            התפקיד המוצע
            <input maxLength={48} value={role} onChange={(e) => setRole(e.target.value)} />
          </label>
          <button type="submit" className="primary" disabled={!chosen || !role.trim()}>
            שליחת הצעה
          </button>
        </form>
      )}
      {locked && <small>אפשר להציע תפקיד כשההפסקה או ההחלפה תסתיים.</small>}
      {!locked && !choices.length && !pending.length && <small>אין כרגע משתתפים זמינים להצעה.</small>}
      {pending.map((offer) => (
        <div className="dt-row" key={offer.ref}>
          <span>
            {offer.accepted ? 'ממתינים לאישור המטפלת עבור' : 'ממתינים לתשובה של'}{' '}
            <bdi>{r.people.find((p) => p.id === offer.id)?.name}</bdi> לתפקיד <bdi>{offer.role}</bdi>
          </span>
          <button onClick={() => void send(direct('cancelRole', { id: offer.id, ref: offer.ref }))}>
            ביטול ההצעה
          </button>
        </div>
      ))}
      {!locked && d.cast.length > 1 && (
        <>
          {can(d, r.selfId, 'move') && d.movement !== 'locked' && (
            <small>אפשר לגרור דמויות של שותפים שאישרו זאת.</small>
          )}
          {(can(d, r.selfId, 'draw') || can(d, r.selfId, 'props')) && (
            <small>אפשר לעצב דמות של שותף רק אחרי שייתן אישור.</small>
          )}
        </>
      )}
    </section>
  );
}

export function RoleTools(props: Props) {
  const { r, send } = props,
    d = r.director,
    id = r.selfId;
  const [partner, setPartner] = useState('');
  const { actor: mine, play, swap: maySwap, double: mayDouble, hostDoubles, directing } = childActions(r);
  const { swap, double } = d;
  const name = (who: string) => getName(r, who);
  const act = (action: string, args: Record<string, unknown> = {}) => void send(direct(action, args));
  const prompting = swap && (swap.from === id || swap.to === id);
  const offeredRole = swap && d.cast.find(a => a.id === (id === swap.from ? swap.to : swap.from))?.role;
  const involved = double && (double.id === id || double.target === id);
  const activeDouble = !!double?.accepted && double.approved;
  const others = d.cast.filter((a) => a.id !== id && r.people.some((p) => p.id === a.id && p.online));
  const target = others.find((a) => a.id === partner)?.id || others[0]?.id;
  const canAsk = !!target && (maySwap || mayDouble);
  const offer = d.roleInvites?.find((q) => q.id === id);
  const onBreak = d.pausedBy.includes(id);
  const sharedArt = d.artConsent.includes(id);
  const lead = d.lead === id;
  const allowed = (key: Permission) => can(d, id, key);
  return (
    <div className="dt-stack">
      <AskDevice {...props} />
      {mine && (
        <div className="child-role">
          <small>{lead ? 'הסיפור שלי' : 'בסיפור של ' + name(d.lead)}</small>
          {mine.role && <strong><bdi>{mine.role}</bdi></strong>}
        </div>
      )}
      {offer?.accepted && <p role="status">הסכמת לתפקיד. עכשיו מחכים לאישור המטפלת.</p>}
      {prompting && (
        <section key={swap.ref} className="dt-block" aria-live="polite">
          <strong>
            החלפת תפקידים עם <bdi>{name(swap.to === id ? swap.from : swap.to)}</bdi>
          </strong>
          {swap.pendingIds.includes(id) && !d.activityPaused ? (
            <>
              <p>{offeredRole ? 'רוצה לקבל את התפקיד ״' + offeredRole + '״?' : 'רוצה להחליף תפקידים?'}</p>
              <p>גם המקום על הבמה, הגוף והאביזרים של התפקיד יתחלפו. השם והמצלמה שלך נשארים איתך.</p>
              <button
                className="primary"
                disabled={!swap.ref}
                onClick={() => act('acceptSwap', { ref: swap.ref })}
              >
                כן, להחליף
              </button>
            </>
          ) : (
            <p>{swap.approved ? 'ממתינים להסכמה של הצד השני.' : 'ממתינים לאישור המטפלת.'}</p>
          )}
          <button disabled={!swap.ref} onClick={() => act('cancelSwap', { ref: swap.ref })}>
            {swap.pendingIds.includes(id) ? 'לא להחליף' : 'ביטול הבקשה'}
          </button>
        </section>
      )}
      {involved && (
        <section key={double.ref} className="dt-block" aria-live="polite">
          <strong>{activeDouble ? 'כפיל פעיל' : double.requestedHost ? 'בקשה לכפיל מהצוות' : double.invitedByLead ? 'הזמנה ככפיל' : 'בקשה להצטרף ככפיל'}</strong>
          <p>
            <bdi>{name(double.id)}</bdi> לצד <bdi>{name(double.target)}</bdi>
          </p>
          {!activeDouble &&
            (!double.approved ? (
              <p>ממתינים לאישור המטפלת.</p>
            ) : double.pendingIds.includes(id) && !d.activityPaused ? (
              <button
                className="primary"
                disabled={!double.ref}
                onClick={() => act('acceptDouble', { ref: double.ref })}
              >
                {double.id === id ? 'כן, להצטרף ככפיל' : 'כן, אפשר להצטרף'}
              </button>
            ) : (
              <p>ממתינים להסכמה של הצד השני.</p>
            ))}
          <button disabled={!double.ref} onClick={() => act('stopDouble', { ref: double.ref })}>
            {activeDouble ? 'סיום הכפיל' : double.pendingIds.includes(id) ? (double.target === id ? 'לא לצרף' : 'לא להצטרף') : 'ביטול הבקשה'}
          </button>
        </section>
      )}
      {hostDoubles.map(host => (
        <button key={host.id} onClick={() => act('double', { id: host.id, target: id })}>
          בקשה לכפיל מהמטפלת{hostDoubles.length > 1 && <> · <bdi>{host.name}</bdi></>}
        </button>
      ))}
      {d.chair.visible && d.chair.actor === id && play && <Chair r={r} send={send} />}
      {mine && Array.isArray(d.pausedBy) && (
        <section className="dt-block" aria-label="השתתפות במשחק">
          <div className="dt-row">
            <button onClick={() => act('roleBreak', { value: !onBreak })}>
              {onBreak ? 'אפשר להמשיך מבחינתי' : 'אני רוצה הפסקה'}
            </button>
            <details>
              <summary>יציאה מהתפקיד</summary>
              <p>{lead ? 'הסצנה תסתיים לכולם. נשארים יחד בחדר.' : 'הדמות שלי תחזור לקהל ואשאר בחדר.'}</p>
              <button onClick={() => act('declineRole')}>{lead ? 'סיום הסצנה' : 'חזרה לקהל'}</button>
            </details>
          </div>
          {onBreak && <p role="status">המשחק נעצר. אפשר לסמן כשמתאים לך לחזור.</p>}
          {!lead && d.leadMayMove && allowed('role') && (
            <label className="dt-row">
              <input type="checkbox" checked={d.moveConsent.includes(id)}
                disabled={!d.moveConsent.includes(id) && !play}
                onChange={e => act('moveConsent', {lead:d.lead, value:e.target.checked})} />
              <span>לאפשר ל<bdi>{name(d.lead)}</bdi> להזיז את הדמות שלי בסצנה</span>
            </label>
          )}
          {!lead && d.leadDirecting && allowed('role') && (
            <label className="dt-row">
              <input
                type="checkbox"
                checked={!!sharedArt}
                disabled={!sharedArt && !play}
                onChange={(e) => act('artConsent', { lead: d.lead, value: e.target.checked })}
              />
              <span>
                לאפשר ל<bdi>{name(d.lead)}</bdi> לצייר על הדמות שלי ולהוסיף לה אביזרים
              </span>
            </label>
          )}
        </section>
      )}
      {offer && !offer.accepted && (
        <section className="dt-block" key={offer.ref} aria-live="polite">
          <strong>
            הצעת תפקיד מאת <bdi>{offer.byHost ? 'המטפלת' : name(d.lead)}</bdi>
          </strong>
          <p>
            {mine ? 'לשנות את התפקיד שלי ל' : 'להצטרף לסצנה בתפקיד '}
            <bdi>{offer.role}</bdi>?
          </p>
          <div className="dt-row">
            <button
              className="primary"
              disabled={!play}
              onClick={() => act('respondRole', { ref: offer.ref, value: true })}
            >
              {mine ? 'כן, לשנות' : 'כן, להצטרף'}
            </button>
            <button onClick={() => act('respondRole', { ref: offer.ref, value: false })}>
              לא עכשיו
            </button>
          </div>
        </section>
      )}

      {directing && (
        <>
          <ChooseAssistants r={r} send={send} />
          <button className="primary" onClick={() => act('sceneReady', { value: !d.sceneReady })}>
            {d.sceneReady ? 'הודעתי למטפלת · ביטול' : 'הסצנה מוכנה'}
          </button>
        </>
      )}
      {canAsk && (
        <section className="dt-block">
          <label className="dt-label">
            {maySwap ? 'עם מי להחליף תפקיד?' : 'למי להצטרף ככפיל?'}
            <select value={target} onChange={(e) => setPartner(e.target.value)}>
              {others.map((q) => (
                <option key={q.id} value={q.id}>
                  {name(q.id)}{q.role && ' · ' + q.role}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={() =>
              maySwap ? act('swap', { from: id, to: target }) : act('double', { id, target, body: true })
            }
          >
            {maySwap ? 'בקשת החלפת תפקידים' : 'בקשה להצטרף ככפיל'}
          </button>
        </section>
      )}

      {r.workshop?.enabled && !d.cast.length && play && <WorkshopPanel room={r} send={send} />}
    </div>
  );
}

function Chair({ r, send }: Pick<Props, 'r' | 'send'>) {
  const [name, set] = useState('');
  const d = r.director;
  return (
    <section className="dt-block">
      <strong>הכיסא הריק</strong>
      {d.chairRequest ? (
        <>
          <p>הבקשה עברה למטפלת.</p>
          <button
            onClick={() => send(direct('respondChair', { ref: d.chairRequest?.ref, value: false }))}
          >
            ביטול בקשת הכיסא
          </button>
        </>
      ) : (
        <>
          <label className="dt-label">
            שם לדמות על הכיסא
            <input value={name} maxLength={40} onChange={(e) => set(e.target.value)} />
          </label>
          <button
            disabled={!name.trim()}
            onClick={() => send(direct('chairRequest', { kind: 'name', name: name.trim() }))}
          >
            הצעת שם לכיסא
          </button>
          {can(d, r.selfId, 'move') && d.movement !== 'locked' && (
            <>
              <button onClick={() => send(direct('chairNear'))}>מעבר ליד הכיסא</button>
              <button onClick={() => send(direct('chairRequest', { kind: 'swap' }))}>
                בקשה להחליף מקום עם הכיסא
              </button>
            </>
          )}
          <button onClick={() => send(direct('chairRequest', { kind: 'return' }))}>
            בקשה לחזור לקהל
          </button>
        </>
      )}
    </section>
  );
}

export function PersonalTools({ r, send }: Pick<Props, 'r' | 'send'>) {
  const a = childActions(r),
    d = r.director,
    me = r.people.find((p) => p.id === r.selfId)!;
  const [chosen, select] = useState('');
  const tools = [
    {
      id: 'body',
      name: a.body ? 'הגוף שלי' : a.motion ? 'תנועות והבעות' : 'תנוחות',
      icon: <Glyph name="masks" />,
      show: a.pose || a.size,
    },
    { id: 'props', name: 'אביזרים', icon: <Glyph name="crown" />, show: a.props },
    { id: 'background', name: 'רקע', icon: <Icon name="picture" />, show: a.background },
  ] as const;
  const available = tools.filter((t) => t.show);
  // Even with drawing as the only permission, opening the menu must never
  // start a private draft. The two primary actions use the same pen as the dock.
  const single = !a.draw && available.length === 1;
  const tool = a.draw && chosen === 'drawing'
    ? 'drawing'
    : available.find((t) => t.id === chosen)?.id ?? (single ? available[0].id : undefined);
  useEffect(() => {
    if (!a.draw && chosen === 'drawing') select('');
  }, [a.draw, chosen]);
  return (
    <>
      {d.stageOpen && a.props && !a.draw && (!tool || tool === 'props') && (
        <small>כדי לצייר צריך אישור מהמטפלת.</small>
      )}
      {a.draw && tool !== 'drawing' && (
        <>
          <div className="child-toolgrid child-art">
            <ArtShortcuts room={r} includePartners />
          </div>
          <small>כל קו מופיע אצל כולם מיד כשמסיימים לצייר אותו.</small>
        </>
      )}
      {available.length > 0 && !single && (
        <div className="child-toolgrid child-options">
          {available.map((t) => (
            <button
              key={t.id}
              aria-label={t.name}
              aria-pressed={tool === t.id}
              onClick={() => select(tool === t.id ? '' : t.id)}
            >
              {t.icon}
              {t.name}
            </button>
          ))}
        </div>
      )}
      {a.draw && (!tool || tool === 'drawing') && (
        <button aria-expanded={tool === 'drawing'} onClick={() => select(tool === 'drawing' ? '' : 'drawing')}>
          {tool === 'drawing' ? 'חזרה לציור ישיר' : 'אפשרויות ציור נוספות'}
        </button>
      )}
      {tool === 'body' ? (
        <>
          {a.size && (
            <section className="dt-block">
              <strong>גודל הגוף שלי</strong>
              <BodySize person={me} send={send} label="גודל הגוף שלי" />
              <small>רק הגוף משתנה. הפנים נשארות באותו גודל.</small>
            </section>
          )}
          {a.motion && (
            <>
              <h3>בחירת הבעה</h3>
              <div className="child-toolgrid">
                {Object.entries(faceChoices).map(([value, item]) => (
                  <button key={value} aria-pressed={d.motionFaces?.[me.id] === value}
                    onClick={() => send(direct('motionFace', { value }))}>
                    <span aria-hidden="true">{item.icon}</span> {item.label}
                  </button>
                ))}
              </div>
            </>
          )}
          {a.pose && (
            <>
              <h3>בחירת תנוחה</h3>
              <div className="child-toolgrid">
                {Object.entries(poses).map(([value, label]) => (
                  <button
                    key={value}
                    aria-pressed={d.poses[me.id] === value}
                    onClick={() => send(direct('pose', { id: me.id, value }))}
                  >
                    {label}
                  </button>
                ))}
                <button onClick={() => send(direct('pose', { id: me.id, value: '' }))}>איפוס</button>
              </div>
            </>
          )}
        </>
      ) : tool ? (
        <CreativePanel key={tool} room={r} send={send} section={tool} />
      ) : null}
    </>
  );
}
