import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Art';
import {
  cohostUrl,
  inviteUrl,
  secureDeployment,
  type Person,
  type Snapshot,
  type useRoom,
} from './room';
import { direct, can, permissionKeys, type Permission } from './director';
export type Session = ReturnType<typeof useRoom>;
export type Send = Session['command'];
export type Base = { r: Snapshot; send: Send };
export const labels = {
  open: 'פתיחה במעגל',
  checkin: 'סבב דופק',
  warmup: 'פעילויות חימום',
  stage: 'עבודה על הבמה',
  sharing: 'שיתוף וסגירה',
  people: 'משתתפים',
  space: 'שליטה במרחב',
  roles: 'משחקי תפקידים',
  swap: 'חילופי תפקידים',
  double: 'הכפיל',
  chair: 'הכיסא הריק',
  size: 'שינוי גודל הגוף',
  props: 'אביזרים ותחפושות',
  background: 'רקעים ותפאורה',
  drawing: 'ציור ויצירה',
  permissions: 'הרשאות',
  conversation: 'דיבור ותגובות',
  summary: 'סיכום זמני',
  cohost: 'מטפלת נוספת',
  alerts: 'מרכז ההתראות',
  settings: 'הגדרות',
  invite: 'הזמנה למפגש',
  help: 'עזרה והדרכה',
  menu: 'ניהול המפגש',
};
export type Section = keyof typeof labels;
export type Panels = Base & {
  go: (v: Section, id?: string) => void;
  chosen: string;
  layout: { current: Record<string, [number, number]> };
};
export const names: Record<Permission, string> = {
  move: 'תנועה במרחב',
  role: 'משחקי תפקידים',
  swap: 'בקשות להחלפה',
  double: 'בקשות לכפיל',
  size: 'שינוי גודל הגוף',
  props: 'שימוש באביזרים',
  draw: 'ציור',
  background: 'יצירת רקע',
  warmup: 'פעילויות חימום',
};
export const active = (r: Snapshot) => r.people.filter((p) => !p.isHost && p.online);
export const swapActors = (r: Snapshot) =>
  r.people.filter(p => p.online && r.director.double?.id !== p.id &&
    r.director.cast.some(a => a.id === p.id) && can(r.director, p.id, 'swap'));
export const getName = (r: Snapshot, id: string) =>
  r.people.find((p) => p.id === id)?.name || 'משתתף שיצא';
export function Pick({
  title,
  people,
  value,
  change,
  empty,
}: {
  title: string;
  people: Person[];
  value: string;
  change: (id: string) => void;
  empty?: string;
}) {
  return (
    <label className="dt-label">
      {title}
      <select aria-label={title} value={value} onChange={(e) => change(e.target.value)}>
        {empty && <option value="">{empty}</option>}
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} className="dt-modal" onCancel={close} aria-labelledby="dt-modal-title">
      <h2 id="dt-modal-title">{title}</h2>
      {children}
    </dialog>
  );
}
export function Invite({ r, send, staff = false }: Base & { staff?: boolean }) {
  const [copied, set] = useState(false),
    [manual, toggle] = useState(false);
  const link = staff ? (r.hostInvite ? cohostUrl(r.roomId, r.hostInvite) : '') : inviteUrl(r.guestInvite ?? r.roomId);
  const other = r.people.find((p) => p.isHost && p.id !== r.selfId);
  const primary = r.selfId === r.director.primaryId;
  useEffect(() => {
    set(false);
    toggle(false);
  }, [link]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      set(true);
      setTimeout(() => set(false), 2500);
    } catch {
      toggle(true);
    }
  }
  if (staff && !r.seeded && r.director.hosts === 1)
    return <p>המפגש הוגדר למטפלת אחת. להנחיה משותפת בוחרים שתי מטפלות בהגדרת המפגש לפני תחילתו.</p>;
  if (staff && r.seeded)
    return <p>בהדגמה המקומית יש מטפלת אחת. כדי לעבוד יחד פתחו מפגש עם שני חשבונות מטפלת נפרדים.</p>;
  return (
    <div className="dt-stack">
      {staff && (
        <>
          <strong>{primary ? 'את המטפלת הראשית' : 'את המטפלת הנוספת'}</strong>
          {other && (
            <p>
              <bdi>{other.name}</bdi> ·{' '}
              {other.supervising ? 'מחוברת למפגש' : other.online ? 'מתחברת למדיה' : 'מנותקת'}
            </p>
          )}
          {primary && (
            <label className="dt-check">
              לאפשר למטפלת נוספת לסיים לכולם
              <input
                type="checkbox"
                checked={r.director.canEnd}
                onChange={(e) => send(direct('canEnd', { value: e.target.checked }))}
              />
            </label>
          )}
          {primary && other?.online && (
            <button onClick={() => send(direct('transfer', { id: other.id }))}>
              העברת הניהול אל {other.name}
            </button>
          )}
          <p>כל עוד אחת המטפלות מחוברת לשיחה המפגש ממשיך. כששתיהן יוצאות המפגש מושהה.</p>
        </>
      )}
      {!other && staff && primary && !link && (
        <button onClick={() => send(direct('invite', { value: 'regenerate' }))}>
          יצירת הזמנה חדשה למטפלת
        </button>
      )}
      {link && (!staff || !other) && (
        <>
          <p>
            {staff
              ? 'ההזמנה מיועדת רק למטפלת מורשית בעלת חשבון נפרד.'
              : 'הכניסה דרך הקישור מחייבת אישור מטפלת. שתפו אותו רק עם המוזמנים.'}
          </p>
          <input
            aria-label={staff ? 'הזמנה להנחיה' : 'קישור להזמנה'}
            readOnly
            dir="ltr"
            value={link}
            onFocus={(e) => e.currentTarget.select()}
          />
          <button className="primary" onClick={copy}>
            <Icon name="link" />
            {copied ? 'הקישור הועתק' : staff ? 'העתקת קישור למטפלת' : 'העתקת קישור'}
          </button>
          {manual && <small>סמנו את הקישור והעתיקו באמצעות המקלדת.</small>}
          {!secureDeployment && (
            <>
              <a className="dt-link" href={link} target="_blank" rel="noreferrer noopener">
                {staff ? 'פתיחת חלון למטפלת נוספת' : 'פתיחת חלון משתתף'} <Icon name="expand" />
              </a>
              {!staff && r.seeded && (
                <small>לבדיקה משותפת פתחו לכל משתתף חלון מהקישור הזה, בחרו כינוי אחר ואשרו כניסה דרך ״משתתפים״. פתיחת הדגמה נוספת יוצרת חדר נפרד.</small>
              )}
              <small>בגרסת הפיתוח הקישור פועל במחשב הזה בלבד.</small>
            </>
          )}
          {staff && primary && (
            <button onClick={() => send(direct('invite', { value: 'revoke' }))}>ביטול ההזמנה</button>
          )}
        </>
      )}
    </div>
  );
}
export function Requests({ r, send }: Base) {
  const d = r.director,
    a = d.swap,
    b = d.double;
  const actorName = (id: string) => {
    const role = d.cast.find((x) => x.id === id)?.role;
    const name = getName(r, id);
    return role ? name + ' (' + role + ')' : name;
  };
  return (
    <>
      {d.hands?.map((id) => (
        <div className="dt-block" key={id}>
          <strong>
            יד מורמת · <bdi>{getName(r, id)}</bdi>
          </strong>
          <button onClick={() => send(direct('hand', { id, value: false }))}>הורדת יד</button>
        </div>
      ))}
      {d.skipId && <p role="status">{getName(r, d.skipId)} ביקש לדלג על התור</p>}
      {d.speakerRequest && (
        <div className="dt-block">
          <strong>הצעה של <bdi>{getName(r, d.turn)}</bdi> להעביר את התור ל<bdi>{getName(r, d.speakerRequest.id)}</bdi></strong>
          <div className="dt-row">
            {[true, false].map(value => (
              <button key={String(value)} onClick={() => send(direct('decideSpeaker', { ref: d.speakerRequest?.ref, value }))}>
                {value ? 'אישור העברת התור' : 'דחיית העברת התור'}
              </button>
            ))}
          </div>
        </div>
      )}
      {d.sceneReady && (
        <div className="dt-block">
          <strong>
            הסצנה מוכנה · <bdi>{getName(r, d.lead)}</bdi>
          </strong>
          <button onClick={() => send(direct('sceneReady', { value: false }))}>ראיתי</button>
        </div>
      )}
      {d.chairRequest && (
        <div className="dt-block">
          <strong>
            <bdi>{getName(r, d.chairRequest.id)}</bdi> ·{' '}
            {d.chairRequest.kind === 'name'
              ? 'הצעת שם לכיסא'
              : d.chairRequest.kind === 'swap'
                ? 'בקשת החלפת מקום עם הכיסא'
                : 'בקשה לחזור לקהל'}
          </strong>
          {d.chairRequest.kind === 'name' && <bdi>{d.chairRequest.name}</bdi>}
          <div className="dt-row">
            {[true, false].map((value) => (
              <button
                key={String(value)}
                onClick={() => send(direct('respondChair', { ref: d.chairRequest?.ref, value }))}
              >
                {value ? 'אישור בקשת הכיסא' : 'דחיית בקשת הכיסא'}
              </button>
            ))}
          </div>
        </div>
      )}
      {d.roleInvites?.map(({ id, role, ref, approved, accepted }) => (
        <div className="dt-block" key={ref}>
          <strong>
            הצעת תפקיד עבור <bdi>{getName(r, id)}</bdi>
          </strong>
          <small>
            {accepted ? 'התקבלה הסכמה לתפקיד' : 'ממתינים לתשובה על התפקיד'} ״<bdi>{role}</bdi>״
          </small>
          {!approved && (
            <button className="primary" onClick={() => send(direct('approveRole', { ref }))}>
              אישור הצעת התפקיד
            </button>
          )}
          <button onClick={() => send(direct('cancelRole', { id, ref }))}>ביטול הצעת התפקיד</button>
        </div>
      ))}
      {r.waiting.map((p) => (
        <div className="dt-block" key={p.id}>
          <strong>
            <bdi>{p.name}</bdi> ממתין לכניסה
          </strong>
          <div className="dt-row">
            <button className="primary" onClick={() => send({ op: 'approve', id: p.id })}>
              אישור כניסה
            </button>
            <button onClick={() => send({ op: 'reject', id: p.id })}>דחייה</button>
          </div>
        </div>
      ))}
      {a && (
        <div className="dt-block" aria-live="polite">
          <strong>בקשת חילופי תפקידים</strong>
          <p>
            {actorName(a.from)} עם {actorName(a.to)}
          </p>
          {a.approved && a.pendingIds.includes(r.selfId) ? (
            <button className="primary" onClick={() => send(direct('acceptSwap', { ref: a.ref }))}>
              השתתפות בחילוף
            </button>
          ) : a.approved ? (
            <small>ממתינים להסכמה של {a.pendingIds.map(id => getName(r,id)).join(', ')}</small>
          ) : (
            <button className="primary" onClick={() => send(direct('approveSwap', { ref: a.ref }))}>
              אישור החלפה
            </button>
          )}
          <button onClick={() => send(direct('cancelSwap', { ref: a.ref }))}>
            {a.approved ? 'ביטול הבקשה' : 'דחיית החלפה'}
          </button>
        </div>
      )}
      {b && !(b.accepted && b.approved) && (
        <div className="dt-block">
          <strong>
            {b.invitedByLead || b.requestedHost
              ? <><bdi>{getName(r, b.target)}</bdi> רוצה להזמין את <bdi>{getName(r, b.id)}</bdi> ככפיל</>
              : <><bdi>{getName(r, b.id)}</bdi> רוצה להצטרף ככפיל של <bdi>{getName(r, b.target)}</bdi></>}
          </strong>
          {b.requestedHost && b.id === r.selfId && d.cast.some(a => a.id === r.selfId) &&
            <small>אישור הבקשה יסיים את התפקיד שלך ויעביר אותך לצד המשתתף ככפיל.</small>}
          {b.approved && b.pendingIds.includes(r.selfId) ? (
            <button className="primary" onClick={() => send(direct('acceptDouble', { ref: b.ref }))}>
              הסכמה לכפיל
            </button>
          ) : b.approved ? (
            <small>ממתינים להסכמה של {b.pendingIds.map(id => getName(r,id)).join(', ')}</small>
          ) : (
            <button className="primary" onClick={() => send(direct('approveDouble', { ref: b.ref }))}>
              אישור כפיל
            </button>
          )}
          <button onClick={() => send(direct('stopDouble', { ref: b.ref }))}>ביטול בקשת הכפיל</button>
        </div>
      )}
    </>
  );
}
export function Roster({ r, send, go, chosen }: Panels) {
  const selected = useRef<HTMLElement>(null);
  useEffect(() => {
    if (chosen) {
      selected.current?.scrollIntoView({ block: 'nearest' });
      selected.current?.querySelector('button')?.focus({ preventScroll: true });
    }
  }, [chosen]);
  const [expanded, set] = useState(chosen),
    [remove, ask] = useState<Person>(),
    [sent, info] = useState('');
  const d = r.director;
  const manualCast = !d.cast.length && r.people.some(p => p.stage);
  async function moveActor(p: Person) {
    if (manualCast) return send({ op: p.stage ? 'seat' : 'stage', id: p.id });
    if (!d.stageOpen && !await send(direct('stageOpen', { value: true }))) return;
    return send(direct('stageActor', { id: p.id, value: !p.stage }));
  }
  async function request(id: string, device: string, on = true) {
    if (await send(direct('requestAV', { id, device, on })))
      info(on ? 'הבקשה נשלחה. הבחירה נשארת אצל המשתתף.' :
        device === 'camera' ? 'נשלחה הוראה לכיבוי המצלמה.' : 'נשלחה הוראה להשתקת המיקרופון.');
  }
  return (
    <>
      <Requests r={r} send={send} />
      <button className="primary" onClick={() => go('invite')}>
        <Icon name="plus" />
        הזמנת משתתף
      </button>
      <button onClick={() => go('cohost')}>ניהול מטפלת נוספת</button>
      <h3>מחוברים ({r.people.filter((p) => p.online).length})</h3>
      {r.people.map((p) => (
        <section className="dt-person" key={p.id} ref={chosen === p.id ? selected : undefined}>
          <div className="dt-row">
            <span className="dt-avatar" aria-hidden>
              {p.name[0]}
            </span>
            <div>
              <strong>
                <bdi>{p.name}</bdi>
                {p.id === r.selfId ? ' (אני)' : ''}
              </strong>
              <small>
                {!p.online
                  ? 'מנותק'
                  : p.isHost
                    ? p.id === d.primaryId
                      ? 'מטפלת ראשית'
                      : 'מטפלת נוספת'
                    : p.stage
                      ? p.role || 'על הבמה'
                      : p.simulated
                        ? 'דמות הדגמה'
                        : 'במעגל'}
              </small>
            </div>
            {!p.isHost && (
              <button
                className="dt-more"
                aria-label={'פעולות עבור ' + p.name}
                aria-expanded={expanded === p.id}
                onClick={() => {
                  set(expanded === p.id ? '' : p.id);
                  info('');
                }}
              >
                •••
              </button>
            )}
          </div>
          {expanded === p.id && (
            <div className="dt-stack">
              {p.online && (
                <>
                  {!p.stage && !d.stageOpen && (
                    <button
                      onClick={() => send(direct('center', { id: d.centerId === p.id ? '' : p.id }))}
                    >
                      {d.centerId === p.id ? 'החזרה למקום' : 'העברה למרכז'}
                    </button>
                  )}
                  {!r.workshop?.enabled && !d.activityPaused && !d.swapBusy && d.double?.id !== p.id &&
                    !d.roleInvites.some(i => i.id === p.id) && (p.stage || can(d, p.id, 'role')) && (
                    <button onClick={() => moveActor(p)}>
                      {p.stage ? 'החזרה לקהל' : 'העברה לבמה'}
                    </button>
                  )}
                  <button onClick={() => go('roles', p.id)}>
                    {p.stage ? 'ניהול התפקיד' : 'בחירה לתפקיד'}
                  </button>
                  <button
                    onClick={() =>
                      send(direct('permission', { key: 'move', id: p.id, value: !can(d, p.id, 'move') }))
                    }
                  >
                    {can(d, p.id, 'move') ? 'נעילת תנועה' : 'שחרור תנועה'}
                  </button>
                  <button onClick={() => go('conversation', p.id)}>בחירת דוברים ותגובות</button>
                  <button onClick={() => go('permissions', p.id)}>הרשאות אישיות</button>
                  {!p.simulated && (
                    <>
                      <button onClick={() => request(p.id, 'camera')}>בקשה להפעלת מצלמה</button>
                      <button onClick={() => request(p.id, 'mic')}>בקשה להפעלת מיקרופון</button>
                      <button onClick={() => request(p.id, 'mic', false)}>השתקת המיקרופון של {p.name}</button>
                      <button onClick={() => request(p.id, 'camera', false)}>כיבוי המצלמה של {p.name}</button>
                      {sent && <small role="status">{sent}</small>}
                    </>
                  )}
                </>
              )}
              <button className="dt-danger" onClick={() => ask(p)}>
                הסרה מהמפגש
              </button>
            </div>
          )}
        </section>
      ))}
      {remove && (
        <Modal title={'להסיר את ' + remove.name + ' מהמפגש?'} close={() => ask(undefined)}>
          <p>החיבור של המשתתף ייסגר. יתר המשתתפים יישארו במפגש.</p>
          <div className="dt-row">
            <button onClick={() => ask(undefined)}>ביטול</button>
            <button
              className="danger"
              onClick={async () => {
                if (await send(direct('remove', { id: remove.id }))) ask(undefined);
              }}
            >
              אישור הסרה
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function PermissionsPanel({ r, send, chosen }: Panels) {
  const [who, set] = useState(chosen),
    kids = active(r),
    id = kids.some((p) => p.id === who) ? who : '',
    d = r.director;
  return (
    <>
      <Pick title="ההרשאות של" people={kids} value={id} change={set} empty="כל הקבוצה" />
      <p>
        {id
          ? 'אפשר לשנות כל הרשאה בנפרד או לחזור להגדרות הקבוצה.'
          : 'הרשאה מאפשרת שימוש כשהכלי פעיל. שינויים אישיים גוברים על ברירת המחדל.'}
      </p>
      {!id && (
        <label className="dt-check">
          הרמת יד
          <input
            type="checkbox"
            checked={!!d.handEnabled}
            onChange={(e) => send(direct('allowHand', { value: e.target.checked }))}
          />
        </label>
      )}
      {permissionKeys.map((key) => (
        <label key={key} className="dt-check">
          <span>
            {names[key]}
            {id && d.overrides[id]?.[key] !== undefined && <small>הגדרה אישית</small>}
          </span>
          <input
            type="checkbox"
            checked={can(d, id, key)}
            onChange={(e) => send(direct('permission', { key, id, value: e.target.checked }))}
          />
        </label>
      ))}
      <div className="dt-row">
        <button onClick={() => send(direct('all', { value: true, id }))}>
          {id ? 'לאפשר הכול' : 'לאפשר לכולם'}
        </button>
        <button onClick={() => send(direct('all', { value: false, id }))}>נעילת פעילויות</button>
      </div>
      <button onClick={() => send(direct('restore', { id }))}>
        {id ? 'חזרה להרשאות הקבוצה' : 'שחזור ההרשאות ההתחלתיות'}
      </button>
      <small>
        נעילת הפעילויות בקבוצה מאפסת גם הגדרות אישיות. אפשר להגביל דיבור בנפרד. כל משתתף יכול לכבות מצלמה ומיקרופון או לצאת בכל עת.
      </small>
    </>
  );
}
